import { describe, expect, it, vi } from 'vitest';
import { firstLessonCoursePack } from '@lms/course-first-lesson';
import { WslCommandExecutor } from '@lms/provider-wsl/executor';
import { WslLessonEnvironment } from './lesson-environment.ts';
import type { WslEnvironmentProvider } from '@lms/provider-wsl';
const readyReport = { state: 'ready' as const, summary: 'WSL 已就绪，检测到发行版：Ubuntu-24.04', availableCapabilities: [{ id: 'linux.shell', version: '1.0.0' }], details: { distributions: ['Ubuntu-24.04'] } };
const fakeProvider = (report: any) => ({ probe: vi.fn(async () => structuredClone(report)) }) as unknown as WslEnvironmentProvider;
async function failedCheck(report: any) { const env = new WslLessonEnvironment(fakeProvider(report)); const emitted: string[] = []; let error = ''; try { await env.observe('wsl.ready', {}, (line) => emitted.push(line)); } catch (reason) { error = reason instanceof Error ? reason.message : String(reason); } return { env, error, transcript: emitted.join('\n') }; }
const admin = (text: string, command: string) => { const index = text.indexOf(command); expect(index).toBeGreaterThan(-1); const nearby = text.slice(Math.max(0, index - 100), index + command.length + 40); expect(nearby).toMatch(/管理员/); };
const distroOnly = (text: string) => { expect(text).toContain('wsl --install -d Ubuntu-24.04 --no-launch'); expect(text).toContain('初始化'); expect(text).toContain('Ubuntu 24.04'); expect(text).not.toContain('wsl --install --no-distribution'); expect(text).not.toContain('管理员身份运行'); expect(text).not.toContain('重启'); expect(text).not.toContain('安装 WSL 组件'); };
describe('first lesson guidance and real observation before installation teaching', () => {
  it('keeps step-one pre-click guidance free of WSL installation commands and troubleshooting', () => {
    const pack = firstLessonCoursePack; const step = pack.lessons[0]!.steps[0]!;
    expect(step.guidance).toContain('检查这一步');
    for (const banned of ['如果', '提示', '缺少', '未安装', 'wsl --install', '管理员', 'PowerShell', '重启', 'no-distribution', '发行版名', 'no-launch', '排障', '不可用', '准备不会要求重做']) expect(step.guidance).not.toContain(banned);
  });
  it('command-not-found: shows actual missing command and exit info before teaching WSL install, reboot, distro install and initialization', async () => {
    const { error, transcript } = await failedCheck({ state: 'unavailable', summary: '未找到 wsl.exe：这台机器上尚未安装 WSL。', availableCapabilities: [], details: { reason: 'command-not-found', stage: 'status', command: 'wsl.exe --status', exitCode: null, errorCode: 'ENOENT', stdout: '', stderr: '' } });
    expect(transcript).toContain('wsl.exe --status'); expect(transcript).not.toContain('wsl --install');
    expect(error).toContain('本次环境报告（unavailable）'); expect(error).toContain('未找到 wsl.exe'); expect(error).toContain('阶段：检查 WSL 状态'); expect(error).toContain('wsl.exe --status'); expect(error).toContain('ENOENT'); expect(error).toContain('退出码：无');
    const observedAt = error.indexOf('本次真实观测'); const teachingAt = error.indexOf('安装教学'); expect(observedAt).toBeGreaterThan(-1); expect(teachingAt).toBeGreaterThan(observedAt);
    const teaching = error.slice(teachingAt); admin(teaching, 'wsl --install --no-distribution'); expect(teaching).toContain('重启'); admin(teaching, 'wsl --install -d Ubuntu-24.04 --no-launch'); expect(teaching).toContain('初始化'); expect(teaching).toContain('用户名和密码'); expect(teaching).toContain('重新检查');
    expect(error).not.toMatch(/\bat .*\.ts:\d+/);
  });
  it('needs-setup: shows actual stderr, exit code and stage before teaching; status and list failures keep the two paths distinct', async () => {
    const { error, transcript } = await failedCheck({ state: 'needs-setup', summary: 'WSL 还需要准备：请启用虚拟机平台并重新启动。', availableCapabilities: [], details: { stage: 'status', command: 'wsl.exe --status', exitCode: 1, stdout: '', stderr: '请启用虚拟机平台并重新启动。' } });
    expect(transcript).not.toContain('wsl --install'); expect(error).toContain('本次环境报告（needs-setup）'); expect(error).toContain('阶段：检查 WSL 状态'); expect(error).toContain('$ wsl.exe --status'); expect(error).toContain('标准错误（stderr）：\n请启用虚拟机平台并重新启动。'); expect(error).toContain('退出码：1');
    const teaching = error.slice(error.indexOf('安装教学')); admin(teaching, 'wsl --install --no-distribution'); admin(teaching, 'wsl --install -d Ubuntu-24.04 --no-launch'); expect(teaching).toContain('重启'); expect(teaching).toContain('初始化');
    const listFailure = await failedCheck({ state: 'needs-setup', summary: '读取 WSL 发行版列表失败：WSL_E_DISTRO not registered', availableCapabilities: [], details: { stage: 'list', command: 'wsl.exe --list --quiet', exitCode: 1, stdout: '', stderr: 'WSL_E_DISTRO not registered' } });
    expect(listFailure.error).toContain('阶段：读取已安装的发行版列表'); expect(listFailure.error).toContain('$ wsl.exe --list --quiet'); expect(listFailure.error).toContain('WSL_E_DISTRO not registered'); expect(listFailure.error).toContain('退出码：1');
    const listTeaching = listFailure.error.slice(listFailure.error.indexOf('安装教学')); for (const reassurance of ['无需', '不必', '不需要', '不用担心', '不用', '不会要求重做']) expect(listTeaching).not.toContain(reassurance); expect(listTeaching).toContain('重新检查'); expect(listTeaching).not.toContain('--no-distribution'); expect(listTeaching).not.toContain('管理员身份运行');
  });
  it('WSL installed but zero distributions: shows actual needs-setup report and only teaches distro install + init', async () => {
    const report = { state: 'needs-setup', summary: 'WSL 组件可用，但还没有安装 Linux 发行版。', availableCapabilities: [], details: { stage: 'list', command: 'wsl.exe --list --quiet', exitCode: 0, stdout: '', stderr: '', distributions: [], listConfirmedAbsent: true } };
    const { error, transcript } = await failedCheck(report); expect(transcript).not.toContain('wsl --install'); expect(error).toContain('本次环境报告（needs-setup）'); expect(error).toContain('WSL 组件可用，但还没有安装 Linux 发行版。'); expect(error).toContain('读取已安装的发行版列表'); expect(error).toContain('退出码：0'); expect(error.indexOf('退出码：0')).toBeLessThan(error.indexOf('安装教学'));
    const teaching = error.slice(error.indexOf('安装教学')); expect(teaching).toContain('WSL 已安装'); distroOnly(teaching); expect(error).not.toContain('这台电脑缺少 WSL');
  });
  it('WSL installed with no usable distro (only helper, or all registered distributions fail launch) shows actual failures then teaches only distro repair/install', async () => {
    const helper = await failedCheck({ ...readyReport, state: 'needs-setup', summary: 'WSL 已安装，但只检测到辅助发行版：docker-desktop；尚无可用的普通 Linux 发行版。', availableCapabilities: [], details: { distributions: ['docker-desktop'], stage: 'list', command: 'wsl.exe --list --quiet', exitCode: 0, stdout: 'docker-desktop', stderr: '' } });
    expect(helper.error).toContain('本次环境报告（needs-setup）'); expect(helper.error).toContain('docker-desktop'); expect(helper.error).toContain('退出码：0'); expect(helper.error.indexOf('docker-desktop')).toBeLessThan(helper.error.indexOf('安装教学')); distroOnly(helper.error.slice(helper.error.indexOf('安装教学')));
    const exec = vi.spyOn(WslCommandExecutor.prototype, 'exec').mockResolvedValue({ exitCode: 1, stdout: '', stderr: 'The specified virtual disk was not found.', timedOut: false, cancelled: false, durationMs: 4 } as never);
    try { const { error } = await failedCheck({ ...readyReport, summary: 'WSL 已就绪，检测到发行版：openEuler-24.03、Ubuntu-24.04', details: { distributions: ['openEuler-24.03', 'Ubuntu-24.04'] } });
      expect(error).toContain('本次环境报告（needs-setup）'); expect(error).toContain('openEuler-24.03'); expect(error).toContain('The specified virtual disk was not found.'); expect(error).toContain('失败输出：The specified virtual disk was not found.'); expect(error).toContain('退出码：1'); expect(error).toContain('阶段：尝试启动已注册的发行版'); expect(error).toContain('wsl.exe --distribution Ubuntu-24.04 --exec sh -c "printf LMS_ENV_OK"');
      const teaching = error.slice(error.indexOf('安装教学')); expect(teaching).toContain('WSL 已安装'); distroOnly(teaching); expect(error).not.toContain('这台电脑缺少 WSL'); expect(exec).toHaveBeenCalledTimes(2);
    } finally { exec.mockRestore(); }
  });
  it('ready succeeds through the real sh probe path without any failure teaching, and exposes the real ready state for terminal gating', async () => {
    const exec = vi.spyOn(WslCommandExecutor.prototype, 'exec').mockResolvedValue({ exitCode: 0, stdout: 'LMS_ENV_OK', stderr: '', timedOut: false, cancelled: false, durationMs: 3 } as never);
    try { const env = new WslLessonEnvironment(fakeProvider(readyReport)); const emitted: string[] = []; const observed = await env.observe('wsl.ready', {}, (line) => emitted.push(line)); const result = JSON.stringify(observed); expect(observed.summary).toContain('Ubuntu-24.04'); for (const banned of ['安装教学', 'wsl --install', '--no-distribution', '--no-launch', '缺少 WSL', '管理员', '重启', '排障']) { expect(result).not.toContain(banned); expect(emitted.join('\n')).not.toContain(banned); } expect(env.lastWslReport()).toEqual({ state: 'ready', summary: readyReport.summary });
    } finally { exec.mockRestore(); }
  });
});