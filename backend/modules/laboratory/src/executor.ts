import path from 'node:path';
import { spawn } from 'node:child_process';
import { WslEnvironmentProvider, type WslCommandResult, type WslCommandRunner, type WslRunOptions } from '@lms/provider-wsl';
import { WslCommandExecutor } from '@lms/provider-wsl/executor';

/** Content-free phase callback for UI observers; it contains no lab source, tests, expected outputs or grading data. */
export type LabExecPhase = { stage: 'starting' | 'running'; runtime: LabExecRequest['runtime'] };
export interface LabExecRequest { runtime: 'wsl-shell' | 'wsl-python'; script: string; cwd?: string; timeoutMs?: number; signal?: AbortSignal; beforeExec?: (phase: LabExecPhase) => void; }
export interface LabExecResult { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; cancelled: boolean; durationMs: number; }
export interface LabExecutor { run(request: LabExecRequest): Promise<LabExecResult>; }

/** Translate a Windows workspace directory into its WSL automount path. Only the lab-owned sandbox is ever passed as cwd. */
export function toWslPath(windowsPath: string): string {
  const resolved = path.resolve(windowsPath); const match = /^([A-Za-z]):\\(.*)$/.exec(resolved); if (!match) throw new Error('实验沙箱必须位于带盘符的本地工作区：' + resolved);
  return `/mnt/${match[1]!.toLowerCase()}/${match[2]!.replace(/\\/g, '/')}`;
}

/** Decode raw wsl.exe bytes even when its UTF-16LE native diagnostic prefix and Linux child's UTF-8 stderr are concatenated in one buffer. */
export function decodeLabWslOutput(buffer: Uint8Array): string {
  if (buffer.length === 0) return ''; let data = Buffer.from(buffer); if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) data = data.subarray(2);
  let oddZeros = 0; for (let index = 1; index < data.length; index += 2) if (data[index] === 0) oddZeros += 1;
  // Native wsl.exe lines are UTF-16LE and terminate with 0A 00. Child stderr appended afterwards is raw UTF-8 without NUL padding. Choose the last UTF-16LE newline followed by raw non-NUL bytes (or end-of-buffer).
  for (let index = data.length - 2; index >= 0; index -= 1) {
    if (data[index] === 0x0a && data[index + 1] === 0 && (index + 2 >= data.length || data[index + 2] !== 0)) {
      const prefix = data.subarray(0, index + 2); let prefixOddZeros = 0; for (let cursor = 1; cursor < prefix.length; cursor += 2) if (prefix[cursor] === 0) prefixOddZeros += 1;
      if (prefixOddZeros > 0) { const native = prefix.toString('utf16le').replace(/^\uFEFF/, '').replace(/\u0000/g, ''); const child = data.subarray(index + 2).toString('utf8').replace(/^\uFEFF/, ''); return native + child; }
    }
  }
  const utf16 = oddZeros > data.length / 8; return data.toString(utf16 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replace(/\u0000/g, '');
}

/** Raw-byte WSL runner for laboratories: preserves real child stderr after native diagnostics instead of decoding a mixed buffer with one guessed encoding. */
export const runLabWslCommand: WslCommandRunner = (args, timeoutMs, options: WslRunOptions = {}) => new Promise((resolve) => {
  if (options.signal?.aborted) { resolve({ exitCode: null, stdout: '', stderr: '操作已取消', errorCode: 'EABORTED' }); return; }
  const child = spawn('wsl.exe', args, { windowsHide: true, stdio: [options.stdin !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'] }); const out: Buffer[] = []; const err: Buffer[] = []; let settled = false;
  const finish = (result: WslCommandResult) => { if (settled) return; settled = true; clearTimeout(timer); options.signal?.removeEventListener('abort', onAbort); resolve(result); };
  const stop = (code: string, message: string) => { try { child.kill(); } catch {} finish({ exitCode: null, stdout: decodeLabWslOutput(Buffer.concat(out)), stderr: decodeLabWslOutput(Buffer.concat(err)) || message, errorCode: code }); };
  const onAbort = () => stop('EABORTED', '操作已取消'); options.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => stop('ETIMEDOUT', 'WSL 命令超时'), timeoutMs);
  child.stdout?.on('data', (chunk: Buffer) => out.push(chunk)); child.stderr?.on('data', (chunk: Buffer) => err.push(chunk));
  child.once('error', (error: NodeJS.ErrnoException) => finish({ exitCode: null, stdout: decodeLabWslOutput(Buffer.concat(out)), stderr: error.message, errorCode: error.code }));
  child.once('exit', (code) => finish({ exitCode: code, stdout: decodeLabWslOutput(Buffer.concat(out)), stderr: decodeLabWslOutput(Buffer.concat(err)) }));
  if (options.stdin !== undefined && child.stdin) { child.stdin.on('error', () => {}); child.stdin.end(options.stdin, 'utf8'); }
});

/** Real execution through the installed WSL distribution. Python labs read the learner program from stdin (python3 -I -), never from a shell-interpolated command line. */
export class WslLabExecutor implements LabExecutor {
  private readonly provider = new WslEnvironmentProvider(); private toolchain: Promise<WslCommandExecutor> | null = null;
  constructor(private readonly distribution?: string) {}
  private resolveExecutor(): Promise<WslCommandExecutor> {
    if (!this.toolchain) this.toolchain = (async () => {
      const explicit = this.distribution; if (explicit) return new WslCommandExecutor(explicit, runLabWslCommand);
      const report = await this.provider.probe(); if (report.state !== 'ready') throw new Error('WSL 尚未就绪：' + report.summary);
      const names = Array.isArray(report.details.distributions) ? (report.details.distributions as string[]).filter((name) => !/^docker-desktop$/i.test(name)) : [];
      const ordered = [...names.filter((name) => /openEuler/i.test(name)), ...names.filter((name) => !/openEuler/i.test(name))];
      for (const name of ordered) { const probe = await new WslCommandExecutor(name, runLabWslCommand).exec('sh', ['-c', 'printf LMS_LAB_OK'], { timeoutMs: 8000 }); if (probe.exitCode === 0 && probe.stdout.includes('LMS_LAB_OK')) return new WslCommandExecutor(name, runLabWslCommand); }
      throw new Error('没有可用于实验的 WSL 发行版。');
    })().catch((error) => { this.toolchain = null; throw error; });
    return this.toolchain;
  }
  async run(request: LabExecRequest): Promise<LabExecResult> {
    const executor = await this.resolveExecutor(); const options = { ...(request.cwd ? { cwd: request.cwd } : {}), ...(request.timeoutMs ? { timeoutMs: request.timeoutMs } : {}), ...(request.signal ? { signal: request.signal } : {}) };
    request.beforeExec?.({ stage: 'running', runtime: request.runtime });
    if (request.runtime === 'wsl-shell') return executor.shell(request.script, options);
    return executor.exec('python3', ['-I', '-'], { ...options, stdin: request.script });
  }
}
