import { runWslCommand, type WslCommandRunner } from './index.ts';
export interface WslExecOptions { cwd?: string; env?: Record<string, string>; stdin?: string; timeoutMs?: number; signal?: AbortSignal; }
export interface WslExecResult { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; cancelled: boolean; durationMs: number; }
const DISTRO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function assertDistro(distro: string): void { if (!DISTRO.test(distro)) throw new Error('WSL 发行版名称无效'); }
function assertCwd(cwd: string | undefined): void { if (cwd !== undefined && !cwd.startsWith('/')) throw new Error('WSL 工作目录必须是绝对路径'); }

/** Runs one program through a specific WSL distribution. Arguments stay an argv array; no shell is involved unless requested explicitly. */
export class WslCommandExecutor {
  constructor(private readonly distribution: string, private readonly runner: WslCommandRunner = runWslCommand, private readonly defaultTimeoutMs = 30000) { assertDistro(distribution); }
  async exec(program: string, args: string[] = [], options: WslExecOptions = {}): Promise<WslExecResult> {
    if (!program || program.startsWith('-')) throw new Error('要执行的程序名称无效'); assertCwd(options.cwd);
    const wslArgs = ['--distribution', this.distribution]; if (options.cwd) wslArgs.push('--cd', options.cwd); wslArgs.push('--exec'); const entries = Object.entries(options.env ?? {}); if (entries.length) { wslArgs.push('env', ...entries.map(([key, value]) => { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || value.includes('\0')) throw new Error('WSL 环境变量无效'); return `${key}=${value}`; })); } wslArgs.push(program, ...args);
    const started = Date.now(); const result = await this.runner(wslArgs, options.timeoutMs ?? this.defaultTimeoutMs, { ...(options.stdin !== undefined ? { stdin: options.stdin } : {}), ...(options.signal ? { signal: options.signal } : {}) });
    if (result.errorCode === 'ENOENT') throw new Error('这台机器上还没有找到 WSL。'); if (result.errorCode === 'ETIMEDOUT') return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr || '命令执行超时', timedOut: true, cancelled: false, durationMs: Date.now() - started }; if (result.errorCode === 'EABORTED') return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr || '操作已取消', timedOut: false, cancelled: true, durationMs: Date.now() - started }; if (result.errorCode) throw new Error(`无法启动 WSL：${result.stderr}`);
    return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr, timedOut: false, cancelled: false, durationMs: Date.now() - started };
  }
  /** Explicit shell form for course commands that genuinely use shell syntax. */
  shell(script: string, options: WslExecOptions = {}): Promise<WslExecResult> { return this.exec('sh', ['-lc', script], options); }
}
