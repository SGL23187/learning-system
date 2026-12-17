import { execFileSync } from 'node:child_process';
import { chmod, chown, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { experimentObservationSchema, type ExperimentObservation } from '@lms/contracts';
import { DIRECTORY_READER_SCRIPT, ObservationError, createExperimentObserver, parseDirectoryListing, parseToolVersion, type ObservationRunner } from './index.ts';

let fixture: string; let linuxRoot: string | undefined; let hasPosixEnv = false;
const goodGdb = (tool: string) => tool === 'adb' ? 'Android Debug Bridge version 1.0.41\nVersion 35.0.2-1234\n' : `GNU ${tool} (Ubuntu 15.0.1-1) 15.0.1\nCopyright`;
const missing = () => ({ program: 'python3', errorCode: undefined as string | undefined, exitCode: 0, stdout: '', stderr: '' });
const toolFromArgs = (args: string[]) => { const first = args.at(-2); const second = args.at(-1); return first === '--version' ? second ?? '' : first ?? ''; };
beforeAll(async () => {
  fixture = await realpath(await mkdtemp(path.join(tmpdir(), 'lms-observer-')));
  await mkdir(path.join(fixture, '中文 空 格', '资料'), { recursive: true });
  await writeFile(path.join(fixture, '中文 空 格', '报告 一.txt'), 'abc');
  await writeFile(path.join(fixture, '中文 空 格', '报告 二.txt'), 'hello');
  await writeFile(path.join(fixture, '中文 空 格', 'x; touch PWNED #.txt'), 'inert');
  await writeFile(path.join(fixture, '中文 空 格', '$HOME.txt'), 'inert');
  // Windows symbol links require Developer Mode/admin; Linux fixture below creates real links.
  if (process.platform !== 'win32') {
    hasPosixEnv = true;
    linuxRoot = await realpath(await mkdtemp(path.join(tmpdir(), 'lms-observer-linux-')));
    await mkdir(path.join(linuxRoot, '作业 空格', '资料'), { recursive: true });
    await writeFile(path.join(linuxRoot, '作业 空格', '报告 一.txt'), 'abc');
    await writeFile(path.join(linuxRoot, '作业 空格', '报告 二.txt'), 'hello');
    await writeFile(path.join(linuxRoot, '作业 空格', 'x; touch PWNED #.txt'), 'inert');
    await symlink('/etc/passwd', path.join(linuxRoot, '作业 空格', 'file-link'));
    await symlink('/etc', path.join(linuxRoot, '作业 空格', 'dir-link'));
    await symlink('/tmp', path.join(linuxRoot, '作业 空格', 'escape'));
    await symlink(linuxRoot, path.join(linuxRoot, 'own-tree'));
  }
});
afterAll(async () => {
  if (fixture) await rm(fixture, { recursive: true, force: true });
  if (linuxRoot) await rm(linuxRoot, { recursive: true, force: true });
});

describe('real Linux directory observation (do not invoke on Windows)', () => {
  it.skipIf(!hasPosixEnv)('lists real spaces and Chinese without exposing linked content or files beyond the focused tree', async () => {
    const run: ObservationRunner = async (program, args, { cwd, env, timeoutMs }) => {
      const out = execFileSync(program, args, { cwd, timeout: timeoutMs, env: { PATH: env!.PATH!, LMS_OBSERVATION_SCRIPT: env!.LMS_OBSERVATION_SCRIPT! }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return { exitCode: 0, stdout: out, stderr: '' };
    };
    const observer = createExperimentObserver({ workspaceDir: linuxRoot!, exploration: '作业 空格/资料', distribution: 'Ubuntu-24.04', runner: run });
    const result = await observer.observe();
    expect(experimentObservationSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({ source: 'probe', explorationDir: linuxRoot + '/作业 空格/资料', directory: { exists: true, entries: [] } });
    expect(result.tools).toHaveLength(5);
    const top = await createExperimentObserver({ workspaceDir: linuxRoot!, distribution: 'Ubuntu-24.04', runner: run }).observe();
    expect(top.directory!.entries).toEqual([
      { name: 'own-tree', kind: 'symlink' }, { name: '作业 空格', kind: 'directory', sizeBytes: expect.any(Number) },
    ]);
    const entries = (await createExperimentObserver({ workspaceDir: linuxRoot!, exploration: '作业 空格', distribution: 'Ubuntu-24.04', runner: run }).observe()).directory!.entries;
    expect(entries).toEqual([
      { name: 'dir-link', kind: 'symlink' }, { name: 'escape', kind: 'symlink' }, { name: 'file-link', kind: 'symlink' },
      { name: 'x; touch PWNED #.txt', kind: 'file', sizeBytes: 5 }, { name: '报告 一.txt', kind: 'file', sizeBytes: 3 }, { name: '报告 二.txt', kind: 'file', sizeBytes: 5 }, { name: '资料', kind: 'directory', sizeBytes: expect.any(Number) },
    ]);
    expect(JSON.stringify(entries)).not.toContain('PRIVATE_VALUE');
    expect(JSON.stringify(entries)).not.toContain('root:');
  });
  it.skipIf(!hasPosixEnv)('distinguishes empty and missing directories and caps enumeration', async () => {
    const run: ObservationRunner = async (program, args, { cwd, env, timeoutMs }) => {
      try { const out = execFileSync(program, args, { cwd, timeout: timeoutMs, env: { PATH: env!.PATH!, LMS_OBSERVATION_SCRIPT: env!.LMS_OBSERVATION_SCRIPT! }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); return { exitCode: 0, stdout: out, stderr: '' }; }
      catch (e) { return { exitCode: (e as { status: number }).status, stdout: '', stderr: '' }; }
    };
    const missingObs = await createExperimentObserver({ workspaceDir: linuxRoot!, exploration: '不存在', distribution: 'Ubuntu', runner: run, maxEntries: 2 }).observe();
    expect(missingObs).toMatchObject({ explorationDir: linuxRoot + '/不存在', directory: { exists: false, entries: [] } });
    const capped = await createExperimentObserver({ workspaceDir: linuxRoot!, exploration: '作业 空格', distribution: 'Ubuntu', runner: run, maxEntries: 2 }).observe();
    expect(capped.directory?.entries.map((e) => e.name)).toEqual(['dir-link', 'escape']);
  });
});

describe('public observation contract and tool probes', () => {
  it('rejects traversal, invalid focus and malformed signals before observation', async () => {
    const runner = vi.fn<ObservationRunner>();
    for (const exploration of ['../escape', '/etc', 'a/../b', 'hidden/.secret', 'a\\..\\b', '..']) await expect(createExperimentObserver({ workspaceDir: fixture, exploration, distribution: 'Demo', runner }).observe()).rejects.toMatchObject({ code: 'INVALID_WORKSPACE' });
    expect(runner).toHaveBeenCalledTimes(0);
    const observer = createExperimentObserver({ workspaceDir: fixture, distribution: 'Demo', runner, environment: {} });
    await expect(observer.observe({ focus: { kind: 'lab' } })).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
    await expect(observer.observe({ signal: {} as AbortSignal })).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
    expect(() => createExperimentObserver({ workspaceDir: fixture, runner, maxEntries: 0 })).toThrow(ObservationError);
    expect(runner).toHaveBeenCalledTimes(0);
  });
  it('keeps a public focus and reports known unavailable WSL without inventing files or versions', async () => {
    const run: ObservationRunner = async (program, args) => program === 'wsl.exe' ? { exitCode: 127, stdout: '', stderr: 'missing' } : (() => { throw new Error('unexpected tool'); })();
    const observer = createExperimentObserver({ workspaceDir: fixture, runner: run });
    const focus = { kind: 'operation', operationId: 'active-1', action: 'checking' } as const;
    const result = await observer.observe({ focus });
    expect(experimentObservationSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({ source: 'probe', focus, directory: null });
    expect(result.tools).toHaveLength(5);
    for (const t of result.tools!) { expect(t).toMatchObject({ status: 'unknown', reason: expect.stringContaining('WSL') }); expect(t.version).toBeUndefined(); }
  });
  it('probes real installed Linux versions using the directory reader only on the POSIX test fixture', async () => {
    if (process.platform === 'win32') return;
    const runner: ObservationRunner = async (program, args, { cwd, env, timeoutMs }) => {
      const tool = toolFromArgs(args); if (!/^[a-z][a-z0-9._-]*$/.test(tool)) throw new Error('unexpected reader');
      try { const out = execFileSync(tool, args, { cwd, timeout: timeoutMs, env: { PATH: env!.PATH! } as NodeJS.ProcessEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return { exitCode: 0, stdout: out, stderr: '' }; }
      catch (e) { const p = e as { status: number | null; stdout?: string; stderr?: string; code?: string }; return { exitCode: p.status, stdout: p.stdout ?? '', stderr: p.stderr ?? '', errorCode: p.code }; }
    };
    const result = await createExperimentObserver({ workspaceDir: fixture, distribution: 'TestLinux', environment: { PATH: process.env.PATH }, runner }).observe();
    expect(result.source).toBe('probe');
    expect(result.tools?.map((t) => t.status)).not.toContain('connected');
    expect(result.tools?.map((t) => t.tool)).toEqual(['gdb', 'gdb-multiarch', 'gdbserver', 'arm-none-eabi-gdb', 'adb']);
    expect(result.tools?.every((t) => t.status !== 'available' || (t.version !== undefined && t.reason?.includes('WSL TestLinux')))).toBe(true);
  });
  it('maps exit codes, exceptions, cancellation and timeout without treating status 0 as debugger ready', async () => {
    const run: ObservationRunner = async (program, args, options) => {
      const t = options.env?.LMS_OBSERVATION_TOOL ?? '';
      if (program === 'python3' && args.includes('DIR') && args.at(-1) === '1') return { exitCode: 0, stdout: '{"name":"样例 空格.txt","kind":"file","sizeBytes":0}' + String.fromCharCode(10) + 'END' + String.fromCharCode(10), stderr: '' };
      if (program !== 'python3') throw new Error('unexpected executable');
      if (program !== 'python3' || !['--version','version'].includes(args.at(-1) ?? '')) throw new Error('unexpected probe');
      if (t === 'gdb') return { exitCode: 0, stdout: goodGdb(t), stderr: '' };
      if (t === 'adb') return { exitCode: 127, stdout: '', stderr: 'adb: command not found' };
      if (t === 'gdbserver') throw new Error('runner failed PRIVATE_SHOULD_NOT_LEAK');
      return { exitCode: 0, stdout: 'attached', stderr: '' };
    };
    const observer = createExperimentObserver({ workspaceDir: fixture, distribution: 'Ubuntu', runner: run, environment: { PATH: '/custom/bin' } });
    const result = await observer.observe(); expect(result.directory).not.toBeNull(); expect(result.tools?.length).toBe(5); expect(experimentObservationSchema.parse(result)).toEqual(result);
    expect(result.directory?.entries).toEqual([{ name: '样例 空格.txt', kind: 'file', sizeBytes: 0 }]);
    expect(result.tools?.find((t) => t.tool === 'gdb')).toMatchObject({ status: 'available', version: 'GNU gdb (Ubuntu 15.0.1-1) 15.0.1', probeCommand: ['gdb', '--version'] });
    expect(result.tools?.find((t) => t.tool === 'adb')).toMatchObject({ status: 'unavailable' }); // no version output: no executable version proof to expose
    expect(result.tools?.find((t) => t.tool === 'gdbserver')).toMatchObject({ status: 'error' });
    expect(result.tools?.find((t) => t.tool === 'gdb-multiarch')).toMatchObject({ status: 'available', reason: expect.stringContaining('未识别') });
    expect(result.tools?.find((t) => t.tool === 'gdb-multiarch')?.version).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain('PRIVATE_SHOULD_NOT_LEAK');
    const aborted = new AbortController(); aborted.abort();
    const cancelled = await observer.observe({ signal: aborted.signal });
    expect(cancelled.directory).toBeNull();
    expect(cancelled.tools?.every((item) => item.status === 'unknown' && item.version === undefined)).toBe(true);
  });
});

describe('version and listing parsers', () => {
  it.each([
    ['gdb', goodGdb('gdb'), 'available', 'GNU gdb (Ubuntu 15.0.1-1) 15.0.1'],
    ['adb', goodGdb('adb'), 'available', 'Android Debug Bridge version 1.0.41'],
    ['gdb', '', 'available', undefined],
    ['gdb', goodGdb('adb'), 'available', undefined],
    ['adb', 'fake\n', 'available', undefined],
    ['gdb', 'GNU gdb 1.0\ni am\nVersion\nCopyright\nPRIVATE_TAIL', 'available', undefined],
    ['gdb', 'GNU gdb ' + '1234567890'.repeat(16), 'available', undefined],
  ])('does not fabricate a version from unexpected stdout (%s)', (tool, stdout, status, version) => {
    const result = parseToolVersion(tool, { exitCode: 0, stdout, stderr: '' }, 32768);
    expect(result.status).toBe(status); expect(result.version).toBe(version);
  });
  it('keeps errors separate from unknown and never includes stderr in the projection', () => {
    expect(parseToolVersion('adb', { exitCode: 127, stdout: goodGdb('adb'), stderr: '' }, 1024)).toEqual({ status: 'unavailable', reason: expect.stringContaining('未找到命令') });
    expect(parseToolVersion('adb', { exitCode: null, stdout: '', stderr: 'taken from hostile stdout', errorCode: 'EPERM' }, 1024).status).toBe('error');
    expect(parseToolVersion('adb', { exitCode: null, stdout: '', stderr: 'taken', errorCode: 'ETIMEDOUT' }, 1024).status).toBe('error');
    expect(parseToolVersion('adb', { exitCode: 1, stdout: goodGdb('adb'), stderr: '' }, 1024).status).toBe('error');
  });
  it('accepts spaces, Unicode and shell metacharacters in names, and rejects malformed metadata', () => {
    const ascii = (value: string) => Array.from(value).map((c) => c.charCodeAt(0) < 128 ? c : String.fromCharCode(92) + 'u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join(''); const metadata = (kind: string, name: string, size?: number) => ('{"kind":"' + kind + '","name":"' + ascii(name) + '"' + (size !== undefined ? ',"sizeBytes":' + size : '') + '}' + String.fromCharCode(10));
    const end = 'END' + String.fromCharCode(10);
    expect(parseDirectoryListing(metadata('file', '安全; rm -rf *.txt', 12) + metadata('symlink', '链接 空格') + metadata('other', '特殊') + end, 4)).toEqual([{ name: '安全; rm -rf *.txt', kind: 'file', sizeBytes: 12 }, { name: '链接 空格', kind: 'symlink' }, { name: '特殊', kind: 'other' }]);
    for (const invalid of ['ENDgarbage', metadata('file','a')+'ENDgarbage', 'Fnot-a-number', metadata('file','a/../../b')+end, metadata('file','..')+end, metadata('file','a')+'extraEND'+end, metadata('file','a')+'END'+String.fromCharCode(10)+'x', metadata('file','bad'+String.fromCharCode(92)+'name')+end, metadata('symlink','x',1)+end, '{"kind":"file","name":"a","secret":1}'+end, '', String.fromCharCode(10)+'END'+String.fromCharCode(10)]) expect(() => parseDirectoryListing(invalid, 4), JSON.stringify(invalid)).toThrow(ObservationError);
    expect(() => parseDirectoryListing(metadata('file','a')+metadata('file','b')+'END'+String.fromCharCode(10), 1)).toThrow(ObservationError);
    expect(DIRECTORY_READER_SCRIPT).toContain('follow_symlinks=False');
  });
});