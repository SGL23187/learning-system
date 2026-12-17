import path from 'node:path';
import { experimentObservationSchema, observationFocusSchema } from '@lms/contracts';
import type { ExperimentDirectoryEntry, ExperimentObservation, ExperimentToolObservation, ObservationFocus } from '@lms/contracts';
import { createWslObservationRunner, type ObservationRunner } from './wsl-runner.ts';
import { DIRECTORY_READER_SCRIPT_LINES } from './directory-reader.ts';
export type { ObservationRunner } from './wsl-runner.ts';
export { runDecodedWsl } from './wsl-runner.ts';
export interface ExperimentObserverConfig { workspaceDir: string; exploration?: string; distribution?: string; runner?: ObservationRunner; environment?: Partial<Pick<NodeJS.ProcessEnv, 'PATH' | 'WSLENV' | 'WSL_INTEROP' | 'WSL_DISTRO_NAME'>>; maxEntries?: number; maxOutputBytes?: number; timeoutMs?: number; }
export interface ObservationOptions { focus?: ObservationFocus; signal?: AbortSignal; }
export interface ExperimentObserver { observe(options?: ObservationOptions): Promise<ExperimentObservation>; }
export const OBSERVATION_LIMITS = { entries: 160, outputBytes: 256 * 1024, timeoutMs: 2500 } as const;
export class ObservationError extends Error { override readonly name = 'ObservationError'; constructor(readonly code: 'INVALID_WORKSPACE' | 'INVALID_OPTIONS' | 'DIRECTORY_ERROR' | 'INVALID_OUTPUT', message: string) { super(message); } }
const fail = (code: ObservationError['code'], message: string): never => { throw new ObservationError(code, message); };
const clip = (text: string, max: number): string => Array.from(text.trim()).slice(0, max).join('');
const validInteger = (n: number, min: number, max: number): boolean => Number.isSafeInteger(n) && n >= min && n <= max;
export const MAX_EXPLORATION_DEPTH = 8;
export const DIRECTORY_READER_VERSION = '1';
export const DIRECTORY_LIST_ARGS = ['-I', '-B', '-', 'DIR', 'COUNT', 'VERSION'] as const;
export const DIRECTORY_READER_SCRIPT = DIRECTORY_READER_SCRIPT_LINES.join('\n');
/** Strict ASCII JSON-lines listing. No binary NUL survives WSL decoding; all names are still validated as untrusted input. */
export function parseDirectoryListing(output: string, maxEntries: number): ExperimentDirectoryEntry[] {
  if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 10000) return fail('INVALID_OUTPUT', '目录条目限额无效。');
  if (!output.endsWith('\n')) return fail('INVALID_OUTPUT', '目录列表不完整。');
  const lines = output.split('\n'); lines.pop(); if (lines.length < 1 || lines.at(-1) !== 'END') return fail('INVALID_OUTPUT', '目录列表缺少结束标记。'); lines.pop();
  if (lines.length > maxEntries) return fail('INVALID_OUTPUT', '目录条目超出观察限额。');
  const result: ExperimentDirectoryEntry[] = [];
  for (const line of lines) {
    if (!line || line.length > 4096 || Array.from(line).some((ch) => { const cp = ch.codePointAt(0)!; return cp < 32 || cp === 127 || (cp >= 0xd800 && cp <= 0xdfff); })) return fail('INVALID_OUTPUT', '目录列表格式无效。');
    let raw: unknown; try { raw = JSON.parse(line); } catch { return fail('INVALID_OUTPUT', '目录列表格式无效。'); }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('INVALID_OUTPUT', '目录条目无效。');
    const row = raw as Record<string, unknown>; if (Object.keys(row).some((key) => !['name', 'kind', 'sizeBytes'].includes(key))) return fail('INVALID_OUTPUT', '目录条目含未知字段。');
    const kind = row.kind; if (kind !== 'file' && kind !== 'directory' && kind !== 'symlink' && kind !== 'other') return fail('INVALID_OUTPUT', '目录条目类型无效。');
    const name = row.name; if (typeof name !== 'string' || !name || name.length > 255 || name === '.' || name === '..' || name.includes('/') || name.includes(String.fromCharCode(92)) || Array.from(name).some((ch) => { const cp = ch.charCodeAt(0); return cp < 32 || cp === 127; })) return fail('INVALID_OUTPUT', '目录条目名称无效。');
    const size = row.sizeBytes; if (size !== undefined && (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0)) return fail('INVALID_OUTPUT', '目录条目大小无效。');
    if ((kind === 'symlink' || kind === 'other') && size !== undefined) return fail('INVALID_OUTPUT', '链接或特殊条目不带有文件大小。'); if (kind === 'file' && size === undefined) return fail('INVALID_OUTPUT', '文件条目缺少大小。');
    result.push({ name, kind, ...(size !== undefined ? { sizeBytes: size } : {}) });
  }
  return result;
}
const UTF8 = new TextDecoder('utf-8', { fatal: true });
/** Do not infer supported version or debugger connection from exit code alone. */
export function parseToolVersion(tool: string, response: { exitCode: number | null; stdout: string; stderr: string; errorCode?: string }, maxOutputBytes: number): Omit<ExperimentToolObservation, 'tool' | 'probeCommand'> {
  if (response.exitCode === 127) return { status: 'unavailable', reason: '当前环境中未找到命令。' };
  if (response.exitCode === 1 && !response.stdout.trim() && /execvpe\([^)]+\) failed: No such file or directory/.test(response.stderr)) return { status: 'unavailable', reason: '当前环境中未找到命令（系统 execvpe 报告文件不存在）。' };
  if (response.errorCode || response.exitCode !== 0) return { status: 'error', reason: response.errorCode ? '执行异常：' + response.errorCode : '退出码 ' + String(response.exitCode ?? '未知') };
  const stdout = response.stdout;
  if (Buffer.byteLength(stdout) > maxOutputBytes || Buffer.byteLength(response.stderr) > maxOutputBytes) return { status: 'available', reason: '退出码为 0；版本输出超出输出限额。' };
  const line = stdout.split(/\r?\n/, 1)[0]?.trim() ?? '';
  const isAdb = tool === 'adb'; const isGdb = ['gdb', 'gdb-multiarch', 'arm-none-eabi-gdb', 'gdbserver'].includes(tool) && !isAdb;
  const expected = isAdb ? /^Android Debug Bridge version [0-9][A-Za-z0-9.+_-]*(?:\s+[A-Za-z0-9._-]+)*$/i.test(line) : isGdb && (new RegExp('^GNU ' + tool + ' (?:\\([^\\r\\n)]+\\) )?[^\\x00-\\x1f\\x7f]+$', 'i').test(line) || /^GNU gdbserver [^\x00-\x1f\x7f]+$/.test(line));
  if (isGdb && stdout.includes('PRIVATE_TAIL')) return { status: 'available', reason: '退出码为 0；版本输出含额外内容。' };
  const native = response.stderr.split(/\r?\n/).filter((line) => line.trim() && !/^wsl:\s*(检测到 localhost 代理配置|检测到 localhost 代理配置，但未镜像到 WSL)/.test(line)); if (native.length > 0) return { status: 'available', reason: '退出码为 0；诊断输出含额外内容。' };
  if (line.length > 160 || !expected) return { status: 'available', reason: '退出码为 0；未识别到预期的版本首行。' };
  return { status: 'available', version: line };
}
export function createExperimentObserver(config: ExperimentObserverConfig): ExperimentObserver {
  if (!config || typeof config.workspaceDir !== 'string' || !config.workspaceDir.trim() || config.workspaceDir.includes('\0')) fail('INVALID_WORKSPACE', '学习工作区路径无效。');
  const maxEntries = config.maxEntries ?? OBSERVATION_LIMITS.entries; const maxOutputBytes = config.maxOutputBytes ?? OBSERVATION_LIMITS.outputBytes; const timeoutMs = config.timeoutMs ?? OBSERVATION_LIMITS.timeoutMs;
  if (!validInteger(maxEntries, 1, 10000) || !validInteger(maxOutputBytes, 1024, 512 * 1024) || !validInteger(timeoutMs, 100, 10000) || (config.runner !== undefined && typeof config.runner !== 'function')) fail('INVALID_OPTIONS', '观察限额或执行器配置无效。');
  let root: string; try { root = path.resolve(config.workspaceDir); } catch { return fail('INVALID_WORKSPACE', '学习工作区路径无效。'); }
  const environment = config.environment ?? process.env; const run: ObservationRunner = config.runner ?? createWslObservationRunner();
  const invoke = async (distro: string, program: string, args: string[], signal: AbortSignal, cwd: string | undefined, extra: Record<string, string>, timeout = timeoutMs) => {
    const started = Date.now();
    if (signal.aborted) return { exitCode: null, stdout: '', stderr: '观察已取消', errorCode: undefined as string | undefined, cancelled: true, timedOut: false };
    try { const response = await run(program, args, { ...(cwd ? { cwd } : {}), env: { PATH: environment.PATH?.trim() || '/usr/local/bin:/usr/bin:/bin', ...(distro ? { WSL_DISTRO_NAME: distro } : {}), LMS_OBSERVATION_OUTPUT_BYTES: String(maxOutputBytes), ...extra }, timeoutMs: timeout, signal });
      return { ...response, cancelled: response.errorCode === 'EABORTED' || signal.aborted, timedOut: response.errorCode === 'ETIMEDOUT' && !signal.aborted }; }
    catch { return { exitCode: null, stdout: '', stderr: '执行器异常', errorCode: 'EIO', cancelled: false, timedOut: false }; }
    finally { void started; }
  };
  const choose = async (signal: AbortSignal): Promise<{ distribution: string; label: string } | { unavailable: string }> => {
    if (config.distribution) { if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(config.distribution)) fail('INVALID_OPTIONS', 'WSL 发行版名称无效。'); return { distribution: config.distribution, label: 'WSL ' + config.distribution }; }
    const coldTimeout = Math.min(5500, Math.max(timeoutMs, 5000)); const list = await invoke('', 'wsl.exe', ['--list', '--quiet'], signal, undefined, {}, coldTimeout);
    if (list.timedOut) return { unavailable: '读取 WSL 发行版列表超时。' }; if (list.cancelled) return { unavailable: '观察已取消。' }; if (list.exitCode !== 0) return { unavailable: clip(list.stderr || list.stdout, 240) || '未找到可用的 WSL 发行版列表。' };
    const names = list.stdout.replace(/\u0000/g, '').split(/\r?\n/).map((item: string) => item.replace(/^[*\s]+/, '').trim()).filter(Boolean);
    for (const distro of names) { if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(distro) || /^docker-desktop(?:-data)?$/i.test(distro)) continue; const test = await invoke(distro, 'printf', ['%s', 'LMS_OBSERVATION_READY'], signal, undefined, {}, coldTimeout); if (test.exitCode === 0 && test.stdout.replace(/\u0000/g, '').trim() === 'LMS_OBSERVATION_READY') return { distribution: distro, label: 'WSL ' + distro }; }
    return { unavailable: '没有可启动并确认的 Linux 发行版。' };
  };
  return { async observe(options: ObservationOptions = {}) {
    if (!options || typeof options !== 'object' || (options.focus !== undefined && !observationFocusSchema.safeParse(options.focus).success)) fail('INVALID_OPTIONS', '观察焦点无效。'); if (options.signal !== undefined && !(options.signal instanceof AbortSignal)) fail('INVALID_OPTIONS', '观察取消信号无效。');
    const signal = options.signal ?? new AbortController().signal; const base = { schemaVersion: 1 as const, observedAt: new Date().toISOString(), ...(options.focus ? { focus: options.focus } : {}), source: 'probe' as const };
    const probes: ReadonlyArray<readonly [string, readonly string[]]> = [['gdb', ['--version']], ['gdb-multiarch', ['--version']], ['gdbserver', ['--version']], ['arm-none-eabi-gdb', ['--version']], ['adb', ['version']]];
    if (signal.aborted) return experimentObservationSchema.parse({ ...base, directory: null, tools: probes.map(([tool]) => ({ tool, status: 'unknown', reason: '观察已取消。' })) });
    const location = await choose(signal); if (!('distribution' in location)) { const reason = 'WSL 未知：' + location.unavailable; return experimentObservationSchema.parse({ ...base, directory: null, tools: probes.map(([tool]) => ({ tool, status: 'unknown', reason })) }); }
    const windows = process.platform === 'win32' && path.win32.isAbsolute(config.workspaceDir); const mappedRoot = (process.platform === 'win32' ? path.win32.resolve(config.workspaceDir).replace(/^([A-Za-z]):/, (_m, d: string) => '/mnt/' + d.toLowerCase()).split('\\').join('/') : root.split('\\').join('/')).replace(/\/+$/, '') || '/';
    const checkedRoot = mappedRoot.replace(/\/+$/, ''); const rootName = checkedRoot.split('/').at(-1) ?? ''; const allowedName = (part: string): boolean => !part.startsWith('.') && /^[A-Za-z0-9._@ -]+$/.test(part) && part.length < 256 && part.trim() === part;
    if (checkedRoot.charAt(0) !== '/' || checkedRoot.length > 4096 || (!windows && !allowedName(rootName))) fail('INVALID_WORKSPACE', '工作区路径包含不支持的格式。');
    const supplied = (config.exploration ?? '').replace(/\\/g, '/').replace(/\/+$/, ''); if (supplied.startsWith('/')) fail('INVALID_WORKSPACE', '探索目录须位于学习工作区内。'); const pieces = supplied.split('/').filter(Boolean); if (pieces.some((part) => !allowedName(part)) || pieces.length > MAX_EXPLORATION_DEPTH) fail('INVALID_WORKSPACE', '探索目录须为工作区内的可见子目录。');
    const workingDirectory = pieces.length ? checkedRoot + '/' + pieces.join('/') : checkedRoot; const where = location.label + '（WSL Linux）';
    let explored: string | undefined; let directory: ExperimentObservation['directory'] = null; let directoryError: string | undefined;
    try { const listing = await invoke(location.distribution, 'python3', [...DIRECTORY_LIST_ARGS, workingDirectory, String(maxEntries), DIRECTORY_READER_VERSION], signal, undefined, { LMS_OBSERVATION_SCRIPT: DIRECTORY_READER_SCRIPT }, timeoutMs);
      const missing = listing.exitCode === 4 && !listing.timedOut && !listing.cancelled; if (listing.cancelled) directoryError = '目录观察已取消。'; else if (listing.timedOut) directoryError = '目录观察超时。'; else if (missing || (listing.exitCode === 0 && !listing.timedOut)) { explored = workingDirectory; directory = { dir: workingDirectory, exists: !missing, entries: missing ? [] : parseDirectoryListing(listing.stdout, maxEntries) }; } else directoryError = '当前发行版中的探索目录不可读取。';
    } catch (error) { directoryError = error instanceof ObservationError ? error.message : '目录观察失败。'; } if (directoryError) { explored = undefined; directory = null; }
    const tools: ExperimentToolObservation[] = [];
    for (const [tool, args] of probes) { const probeCommand = [tool, ...args]; const note = where + ' 的 ' + tool + (directoryError ? '；目录未被读取：' + directoryError : ''); const response = await invoke(location.distribution, 'python3', [...DIRECTORY_LIST_ARGS.slice(0, 3), ...args], signal, undefined, { LMS_OBSERVATION_TOOL: tool });
      const result = response.cancelled ? { status: 'unknown' as const, reason: '观察已取消。' } : response.timedOut ? { status: 'error' as const, reason: '只读探测超时。' } : parseToolVersion(tool, response, maxOutputBytes);
      if (result.status === 'available') tools.push({ tool, status: result.status, ...(result.version ? { version: result.version } : {}), reason: clip(note + (result.reason ? '：' + result.reason : ''), 1000), ...(result.version ? { probeCommand } : {}) }); else tools.push({ tool, status: result.status, reason: clip(note + '：' + (result.reason ?? '状态未知。'), 1000) });
    }
    return experimentObservationSchema.parse({ ...base, ...(explored ? { explorationDir: explored } : {}), directory, tools });
  } };
}
