import { observedWslLines, wslRecoveryGuidance, type WslFailureKind } from '@lms/protocol';
import { WslEnvironmentProvider } from '@lms/provider-wsl';
import { WslCommandExecutor } from '@lms/provider-wsl/executor';
export interface LessonObservation { summary: string; data: Record<string, unknown>; artifact?: { bytes: Uint8Array; contentType: string; filename: string }; }
export type LessonOutput = (line: string) => void;
export interface LessonEnvironment { observe(checker: string, params: Record<string, unknown>, emit?: LessonOutput): Promise<LessonObservation>; /** Last real observation from this check; the host may include its state and summary in the command result. */ lastWslReport?(): { state: string; summary: string } | null; }
export type { WslFailureKind };
type ProbeReport = Awaited<ReturnType<WslEnvironmentProvider['probe']>>;
const textOf = (value: unknown): string => typeof value === 'string' ? value : '';
/** Observed failure first, then only the installation teaching for that failure kind. */
function reportFailure(report: ProbeReport, emit: LessonOutput): never {
  const details = report.details; const stage = textOf(details.stage); const reason = textOf(details.reason);
  const raw = observedWslLines(details); for (const line of raw) emit(`  ${line.replace(/\n/g, '\n  ')}`); emit(`✗ ${report.summary}`);
  const listFailure = stage === 'list' && details.listConfirmedAbsent !== true && !(Array.isArray(details.distributions) && details.distributions.length === 0) && details.errorCode !== 'ENOENT';
  const absentDistros = details.listConfirmedAbsent === true || (Array.isArray(details.distributions) && details.distributions.length === 0);
  const kind: WslFailureKind = (report.state === 'unavailable' || reason === 'command-not-found') ? 'missing-wsl' : absentDistros ? 'no-distribution' : 'wsl-not-ready';
  const heading = ['本次检查未通过。', `本次环境报告（${report.state}）：${report.summary}`, '', '本次真实观测：', ...raw];
  if (listFailure) heading.push('', '上面的发行版列表命令未成功；WSL 状态探测已经成功，但发行版列表仍不可用。先按原始输出处理问题；WSL 已安装，只需处理发行版。');
  heading.push('', kind === 'wsl-not-ready' && listFailure ? wslRecoveryGuidance('no-usable-distribution') : wslRecoveryGuidance(kind));
  throw new Error(heading.join('\n'));
}

/** Real first-lesson checks. Every visible wait emits the concrete command and its real result. */
export class WslLessonEnvironment implements LessonEnvironment {
  private lastReport: ProbeReport | null = null;
  constructor(private readonly provider = new WslEnvironmentProvider()) {}
  lastWslReport(): { state: string; summary: string } | null { return this.lastReport ? { state: this.lastReport.state, summary: this.lastReport.summary } : null; }
  async resolveDistribution(emit: LessonOutput = () => {}): Promise<string> { return (await this.selectDistribution(emit)).distribution; }
  private async selectDistribution(emit: LessonOutput): Promise<{ report: ProbeReport; distribution: string; distributions: string[] }> {
    emit('$ wsl.exe --status');
    const report = await this.provider.probe(); this.lastReport = report.state === 'ready' ? report : null;
    const probedDistros = Array.isArray(report.details.distributions) ? (report.details.distributions as unknown[]).filter((name): name is string => typeof name === 'string') : [];
    const onlyHelper = report.state === 'ready' && probedDistros.length > 0 && probedDistros.every((name) => /^docker-desktop$/i.test(name));
    if (report.state !== 'ready' || onlyHelper) reportFailure(onlyHelper ? { ...report, state: 'needs-setup', details: { ...report.details, stage: 'list', command: 'wsl.exe --list --quiet', listConfirmedAbsent: true } } : report, emit);
    const distributions = Array.isArray(report.details.distributions) ? (report.details.distributions as string[]) : []; emit(`  ${report.summary}`);
    emit('$ wsl.exe --list --quiet'); for (const name of distributions) emit(`  ${name}`);
    const registered = distributions.filter((name) => !/^docker-desktop$/i.test(name));
    if (registered.length === 0) {
      const detail = distributions.length > 0 ? `注册的发行版：${distributions.join('、')}（只有辅助发行版，没有普通 Linux 发行版）` : '发行版列表为空';
      const summary = `WSL 已安装，但还没有可用的普通 Linux 发行版。${detail}`; emit(`✗ ${summary}`);
      const observed = ['阶段：读取已安装的发行版列表', '$ wsl.exe --list --quiet', '退出码：0', '标准输出（stdout）：', ...(distributions.length ? distributions : ['（空）'])]; throw new Error(['本次检查未通过。', `本次环境报告（needs-setup）：${summary}`, '', '本次真实观测：', ...observed, '', wslRecoveryGuidance('no-distribution')].join('\n'));
    }
    const ordered = [...registered.filter((name) => /openEuler/i.test(name)), ...registered.filter((name) => !/openEuler/i.test(name))]; const failures: string[] = [];
    const probeLines: string[] = [];
    for (const candidate of ordered) { emit(`# 尝试启用发行版 ${candidate}`); const command = `wsl.exe --distribution ${candidate} --exec sh -c "printf LMS_ENV_OK"`; emit(`$ ${command}`); const probe = await new WslCommandExecutor(candidate).exec('sh', ['-c', 'printf LMS_ENV_OK'], { timeoutMs: 10000 }); if (probe.exitCode === 0 && probe.stdout.includes('LMS_ENV_OK')) { emit(`  ✓ ${candidate} 可以运行，输出：${probe.stdout.trim()}`); return { report, distribution: candidate, distributions }; } const detail = (probe.stderr || probe.stdout || '没有错误输出').trim().slice(0, 400); emit(`  ✗ ${candidate} 不可用：${detail}（退出码 ${String(probe.exitCode)}）`); failures.push(`${candidate}：${detail}`); probeLines.push(`$ ${command}`, `退出码：${String(probe.exitCode)}`, `失败输出：${detail}`); }
    const summary = `检测到 WSL，但没有可用的 Linux 发行版：${failures.join('；')}`; emit(`✗ ${summary}`);
    throw new Error(['本次检查未通过。', `本次环境报告（needs-setup）：${summary}`, '', '本次真实观测：', '阶段：尝试启动已注册的发行版', ...probeLines, '', wslRecoveryGuidance('no-usable-distribution')].join('\n'));
  }
  async observe(checker: string, _params: Record<string, unknown>, emit: LessonOutput = () => {}): Promise<LessonObservation> {
    const { report, distribution, distributions } = await this.selectDistribution(emit);
    if (checker === 'wsl.ready') { const snapshot = { state: report.state, summary: report.summary, detectedDistributions: distributions, selectedDistribution: distribution, observedAt: new Date().toISOString() }; emit(`✓ WSL 可用；本课选用 ${distribution}，保存环境报告。`); return { summary: `WSL 已就绪，学习将使用发行版 ${distribution}。`, data: snapshot, artifact: { bytes: new TextEncoder().encode(JSON.stringify(snapshot, null, 2)), contentType: 'application/json', filename: 'wsl-environment.json' } }; }
    if (checker === 'wsl.first-command') { const executor = new WslCommandExecutor(distribution); const script = "printf 'WSL_READY\\n'; uname -srm; head -n 4 /etc/os-release 2>/dev/null || true; printf 'user='; id -un; printf 'host='; uname -n"; emit(`$ wsl.exe --distribution ${distribution} --exec sh -lc "${script}"`); emit('  … 正在 Linux 用户态中运行并等待输出'); const result = await executor.shell(script, { timeoutMs: 15000 }); if (result.timedOut) throw new Error('Linux 命令执行超时，发行版可能还在首次初始化。'); if (result.cancelled) throw new Error('Linux 命令已取消。'); if (result.exitCode !== 0) { emit(`  ✗ 退出码 ${String(result.exitCode)} ${result.stderr.trim()}`); throw new Error(`Linux 命令返回退出码 ${String(result.exitCode)}：${result.stderr.trim() || '没有错误输出'}`); } const stdout = result.stdout.trim(); for (const line of stdout.split(/\r?\n/)) emit(`  ${line}`); if (!stdout.includes('WSL_READY')) throw new Error('命令已经返回，但没有观察到预期的问候标记。'); emit(`✓ 退出码 0，耗时 ${result.durationMs} ms；真实输出已保存为命令证据。`); return { summary: `在 ${distribution} 中执行成功：${stdout.split(/\r?\n/)[0]}，内核信息 ${stdout.split(/\r?\n/)[1] ?? '已记录'}。`, data: { distribution, exitCode: result.exitCode, stdout, stderr: result.stderr.trim(), durationMs: result.durationMs, command: script }, artifact: { bytes: new TextEncoder().encode(stdout + '\n'), contentType: 'text/plain; charset=utf-8', filename: 'first-command-output.txt' } }; }
    throw new Error(`未知的课程检查器：${checker}`);
  }
}