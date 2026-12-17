import { spawn } from 'node:child_process';
import type { CapabilityOffer } from '@lms/contracts';
import type { EnvironmentProvider, EnvironmentReport } from '@lms/environments';
export interface WslCommandResult { exitCode: number | null; stdout: string; stderr: string; errorCode?: string; }
export interface WslRunOptions { stdin?: string; signal?: AbortSignal; }
export type WslCommandRunner = (args: string[], timeoutMs: number, options?: WslRunOptions) => Promise<WslCommandResult>;
const OFFERS: CapabilityOffer[] = [{ id: 'linux.shell', version: '1.0.0' }, { id: 'workspace.files', version: '1.0.0' }, { id: 'linux.terminal', version: '1.0.0' }];
export function decodeWslOutput(buffer: Uint8Array): string { let zeros = 0; for (let i = 1; i < buffer.length; i += 2) if (buffer[i] === 0) zeros += 1; const text = zeros > buffer.length / 8 ? Buffer.from(buffer).toString('utf16le') : Buffer.from(buffer).toString('utf8'); return text.replace(/^\uFEFF/, '').replace(/\u0000/g, ''); }
export const runWslCommand: WslCommandRunner = (args, timeoutMs, options = {}) => new Promise((resolve) => {
  if (options.signal?.aborted) { resolve({ exitCode: null, stdout: '', stderr: '操作已取消', errorCode: 'EABORTED' }); return; }
  const child = spawn('wsl.exe', args, { windowsHide: true, stdio: [options.stdin !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'] }); const out: Buffer[] = []; const err: Buffer[] = []; let settled = false;
  const finish = (result: WslCommandResult) => { if (settled) return; settled = true; clearTimeout(timer); options.signal?.removeEventListener('abort', onAbort); resolve(result); };
  const stop = (code: string, message: string) => { try { child.kill(); } catch {} finish({ exitCode: null, stdout: decodeWslOutput(Buffer.concat(out)), stderr: decodeWslOutput(Buffer.concat(err)) || message, errorCode: code }); };
  const onAbort = () => stop('EABORTED', '操作已取消'); options.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => stop('ETIMEDOUT', 'WSL 命令超时'), timeoutMs);
  child.stdout?.on('data', (chunk: Buffer) => out.push(chunk)); child.stderr?.on('data', (chunk: Buffer) => err.push(chunk));
  child.once('error', (error: NodeJS.ErrnoException) => finish({ exitCode: null, stdout: decodeWslOutput(Buffer.concat(out)), stderr: error.message, errorCode: error.code }));
  child.once('exit', (code) => finish({ exitCode: code, stdout: decodeWslOutput(Buffer.concat(out)), stderr: decodeWslOutput(Buffer.concat(err)) }));
  if (options.stdin !== undefined && child.stdin) { child.stdin.on('error', () => {}); child.stdin.end(options.stdin, 'utf8'); }
});

function firstLine(text: string): string { return text.split(/\r?\n/).map((line) => line.trim()).find(Boolean)?.slice(0, 240) ?? ''; }
type ProbeResult = Omit<EnvironmentReport, 'providerId' | 'title' | 'observedAt' | 'offers'>;
const bounded = (text: string, limit = 2000): string => text.trim().slice(0, limit);
/** Read-only WSL capability probe. It never installs features, changes configuration or launches a distribution. */
export class WslEnvironmentProvider implements EnvironmentProvider {
  readonly id = 'wsl'; readonly title = 'Windows Subsystem for Linux'; readonly offers = OFFERS;
  constructor(private readonly runner: WslCommandRunner = runWslCommand, private readonly platform: NodeJS.Platform = process.platform) {}
  async probe(): Promise<ProbeResult> {
    if (this.platform !== 'win32') return { state: 'unavailable', summary: 'WSL 只在 Windows 宿主上可用。', availableCapabilities: [], details: { reason: 'unsupported-platform', platform: this.platform } };
    const statusCommand = 'wsl.exe --status';
    const status = await this.runner(['--status'], 5000);
    if (status.errorCode === 'ENOENT') return { state: 'unavailable', summary: '未找到 wsl.exe：这台机器上尚未安装 WSL。', availableCapabilities: [], details: { reason: 'command-not-found', stage: 'status', command: statusCommand, exitCode: status.exitCode, errorCode: status.errorCode, stdout: bounded(status.stdout), stderr: bounded(status.stderr) } };
    if (status.errorCode === 'ETIMEDOUT') return { state: 'error', summary: '探测 WSL 状态超时，稍后可以重试。', availableCapabilities: [], details: { reason: 'timeout', stage: 'status', command: statusCommand, exitCode: status.exitCode, errorCode: status.errorCode } };
    if (status.exitCode !== 0) { const stdout = bounded(status.stdout); const stderr = bounded(status.stderr); const detail = firstLine(stderr) || firstLine(stdout) || status.errorCode || `退出码 ${status.exitCode ?? '未知'}`; return { state: 'needs-setup', summary: `WSL 还需要准备：${detail}`, availableCapabilities: [], details: { stage: 'status', command: statusCommand, exitCode: status.exitCode, ...(status.errorCode ? { errorCode: status.errorCode } : {}), stdout, stderr } }; }
    const listCommand = 'wsl.exe --list --quiet';
    const list = await this.runner(['--list', '--quiet'], 5000);
    if (list.errorCode === 'ETIMEDOUT') return { state: 'error', summary: '读取 WSL 发行版列表超时。', availableCapabilities: [], details: { reason: 'timeout', stage: 'list', command: listCommand, exitCode: list.exitCode, errorCode: list.errorCode } };
    const listOutput = { stdout: bounded(list.stdout), stderr: bounded(list.stderr) };
    if (list.errorCode === 'ENOENT') return { state: 'unavailable', summary: '再次读取发行版列表时未找到 wsl.exe，WSL 状态发生了变化。', availableCapabilities: [], details: { reason: 'command-not-found', stage: 'list', command: listCommand, exitCode: list.exitCode, errorCode: list.errorCode, ...listOutput } };
    if (list.exitCode !== 0) { const detail = firstLine(list.stderr) || firstLine(list.stdout) || list.errorCode || `退出码 ${list.exitCode ?? '未知'}`; return { state: 'needs-setup', summary: `读取 WSL 发行版列表失败：${detail}`, availableCapabilities: [], details: { stage: 'list', command: listCommand, exitCode: list.exitCode, ...(list.errorCode ? { errorCode: list.errorCode } : {}), ...listOutput } }; }
    const distributions = list.stdout.split(/\r?\n/).map((line) => line.replace(/^[*\s]+/, '').trim()).filter(Boolean);
    if (distributions.length === 0) return { state: 'needs-setup', summary: 'WSL 组件可用，但还没有安装 Linux 发行版。', availableCapabilities: [], details: { distributions: [], stage: 'list', command: listCommand, exitCode: list.exitCode, listConfirmedAbsent: true, ...listOutput } };
    if (distributions.every((name) => /^docker-desktop$/i.test(name))) return { state: 'needs-setup', summary: `WSL 已安装，但只检测到辅助发行版：${distributions.join('、')}；尚无可用的普通 Linux 发行版。`, availableCapabilities: [], details: { distributions, stage: 'list', command: listCommand, exitCode: list.exitCode, ...listOutput } };
    return { state: 'ready', summary: `WSL 已就绪，检测到发行版：${distributions.join('、')}`, availableCapabilities: OFFERS.map((offer) => ({ ...offer })), details: { distributions } };
  }
}