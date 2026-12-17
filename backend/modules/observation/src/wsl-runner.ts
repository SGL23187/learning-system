import { runWslCommand, type WslCommandResult, type WslCommandRunner } from '@lms/provider-wsl';
import { spawn } from 'node:child_process';
import type { WslExecOptions } from '@lms/provider-wsl/executor';
export type ObservationRunner = (program: string, args: string[], options: WslExecOptions) => Promise<{ exitCode: number | null; stdout: string; stderr: string; errorCode?: string; durationMs?: number }>;
const INVALID = { exitCode: null, stdout: '', stderr: '只读探测参数无效', errorCode: 'EINVAL' };
const SAFE_DISTRO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; const SAFE_CWD = /^\/(?:[A-Za-z0-9._@+ -]+(?:\/[A-Za-z0-9._@+ -]+)*)?$/;
/** Fixed allow-list bridge for WSL: distro health check, version-only probes and the directory metadata script. */
/** Preserve raw bytes. WSL native UTF-16LE lines (LF 00) precede UTF-8 child stderr; decode at that boundary, never mix. */
export function decodeObservationOutput(buf: Buffer, _isUtf16 = false): string {
  if (buf.length === 0) return '';
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  let zeros = 0; for (let i = 1; i < buf.length; i += 2) if (buf[i] === 0) zeros += 1;
  const u16 = zeros > buf.length / 8;
  if (!u16) return buf.toString('utf8').replace(/^\uFEFF/, '');
  const parts: string[] = []; let start = 0;
  for (let i = 1; i < buf.length - 1; i += 2) if (buf[i] === 0 && buf[i - 1] === 0x0a && i + 1 < buf.length && buf[i + 1] !== 0) { parts.push(buf.subarray(start, i + 1).toString('utf16le')); start = i + 1; }
  if (start < buf.length) { const rest = buf.subarray(start); let rstZeros = 0; for (let i = 1; i < rest.length; i += 2) if (rest[i] === 0) rstZeros += 1; parts.push(rest.toString(rstZeros > rest.length / 8 ? 'utf16le' : 'utf8')); }
  return parts.join('').replace(/^\uFEFF/, '').replace(/\u0000/g, '');
}
export const runDecodedWsl: WslCommandRunner = (args, timeoutMs, options = {}) => new Promise((resolve) => {
  if (options.signal?.aborted) { resolve({ exitCode: null, stdout: '', stderr: '操作已取消', errorCode: 'EABORTED' }); return; }
  const cp = spawn('wsl.exe', args, { windowsHide: true, stdio: [options.stdin !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'], env: process.env }); const out: Buffer[] = []; const err: Buffer[] = []; let done = false;
  let timer: ReturnType<typeof setTimeout>;
  const finish = (r: WslCommandResult) => { if (done) return; done = true; clearTimeout(timer); options.signal?.removeEventListener('abort', abort); resolve(r); };
  const abort = () => { try { cp.kill(); } catch { /* already exited */ } finish({ exitCode: null, stdout: '', stderr: '操作已取消', errorCode: 'EABORTED' }); };
  timer = setTimeout(() => { try { cp.kill(); } catch { /* already exited */ } finish({ exitCode: null, stdout: decodeObservationOutput(Buffer.concat(out), false), stderr: decodeObservationOutput(Buffer.concat(err), true), errorCode: 'ETIMEDOUT' }); }, timeoutMs);
  options.signal?.addEventListener('abort', abort, { once: true }); cp.stdout?.on('data', (buf: Buffer) => out.push(buf)); cp.stderr?.on('data', (buf: Buffer) => err.push(buf)); // Inspect only a bounded stderr tail for the child's own UTF-8 traceback.
  cp.once('error', (e: NodeJS.ErrnoException) => finish({ exitCode: null, stdout: '', stderr: e.message, errorCode: e.code })); cp.once('exit', (code) => finish({ exitCode: code, stdout: decodeObservationOutput(Buffer.concat(out), false), stderr: decodeObservationOutput(Buffer.concat(err), true) }));
  if (options.stdin !== undefined && cp.stdin) { cp.stdin.on('error', () => { /* exit is reported by wsl */ }); cp.stdin.end(options.stdin, 'utf8'); }
});
const withDuration = async <T extends object>(promise: Promise<T>, started: number): Promise<Omit<T, 'durationMs'> & { durationMs?: number }> => ({ ...await promise, durationMs: Math.max(0, Date.now() - started) });
export function createWslObservationRunner(base: WslCommandRunner = runDecodedWsl): ObservationRunner {
  return async (program, args, options) => { const started = Date.now();
    const distro = options.env?.WSL_DISTRO_NAME; const cwd = options.cwd; const env = options.env ?? {}; const script = env.LMS_OBSERVATION_SCRIPT;
    if (program === 'wsl.exe') { if (distro || cwd || args.join(' ') !== '--list --quiet' || env.LMS_OBSERVATION_SCRIPT !== undefined || env.LMS_OBSERVATION_TOOL !== undefined) return InvalidResult; return runDecodedWsl(['--list', '--quiet'], options.timeoutMs ?? 2500, { signal: options.signal }); }
    if (!distro || !SAFE_DISTRO.test(distro) || (cwd !== undefined && !SAFE_CWD.test(cwd))) return InvalidResult;
    if (program === 'printf') { if (cwd !== undefined || args.length !== 2 || args[0] !== '%s' || args[1] !== 'LMS_OBSERVATION_READY' || script !== undefined) return InvalidResult; return withDuration(base(['--distribution', distro, '--exec', 'printf', '%s', 'LMS_OBSERVATION_READY'], options.timeoutMs ?? 2500, { signal: options.signal }), started); }
    if (program !== 'python3' || cwd !== undefined) return InvalidResult; const limit = env.LMS_OBSERVATION_OUTPUT_BYTES; if (limit !== undefined && (!/^[0-9]+$/.test(limit) || Number(limit) < 1024 || Number(limit) > 512 * 1024)) return InvalidResult;
    const argv = ['--distribution', distro, '--exec'];
    if (script !== undefined) { if (env.LMS_OBSERVATION_TOOL !== undefined || !/^[\x09\x0a\x0d\x20-\x7e]+$/.test(script) || script.length > 8192 || args.length !== 9 || args.slice(0, 6).join('|') !== '-I|-B|-|DIR|COUNT|VERSION' || !SAFE_CWD.test(args[6] ?? '') || args[6]!.length > 4096 || !/^[0-9]{1,5}$/.test(args[7] ?? '') || Number(args[7]) < 1 || Number(args[7]) > 10000 || args[8] !== '1') return InvalidResult; argv.push('python3', '-I', '-B', ...args); return withDuration(base(argv, options.timeoutMs ?? 2500, { signal: options.signal, stdin: script }), started); }
    const tool = env.LMS_OBSERVATION_TOOL; const versionArg = tool === 'adb' ? 'version' : '--version'; const allowedTools = ['gdb', 'gdb-multiarch', 'arm-none-eabi-gdb', 'gdbserver', 'adb']; if (!tool || !allowedTools.includes(tool) || args.length !== 4 || args[0] !== '-I' || args[1] !== '-B' || args[2] !== '-' || args[3] !== versionArg) return InvalidResult; argv.push(tool, versionArg); return withDuration(base(argv, options.timeoutMs ?? 2500, { signal: options.signal }), started);
  };
}
const InvalidResult = Promise.resolve(INVALID);
