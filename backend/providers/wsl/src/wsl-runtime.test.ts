import { afterEach, describe, expect, it, vi } from 'vitest';
import { WslCommandExecutor } from './executor.ts';
import { WslFileBridge } from './file-bridge.ts';
import type { WslCommandResult, WslCommandRunner } from './index.ts';
const saved = process.env.LMS_TEST_REAL_WSL; afterEach(() => { if (saved === undefined) delete process.env.LMS_TEST_REAL_WSL; else process.env.LMS_TEST_REAL_WSL = saved; });
describe('WslCommandExecutor', () => {
  it('passes program arguments without a shell and maps timeout/cancel results', async () => {
    const calls: Array<{ args: string[]; options: unknown }> = []; const runner: WslCommandRunner = vi.fn(async (args, _timeout, options) => { calls.push({ args, options }); if (args.includes('slow')) return { exitCode: null, stdout: '', stderr: 'late', errorCode: 'ETIMEDOUT' } satisfies WslCommandResult; if (args.includes('abort')) return { exitCode: null, stdout: '', stderr: 'cancelled', errorCode: 'EABORTED' } satisfies WslCommandResult; return { exitCode: 0, stdout: 'hi', stderr: '' }; });
    const executor = new WslCommandExecutor('Ubuntu-24.04', runner, 1000); const ok = await executor.exec('printf', ['%s', 'hi'], { cwd: '/home/learner', env: { A: 'b' }, stdin: 'input' }); expect(ok).toMatchObject({ exitCode: 0, stdout: 'hi', timedOut: false, cancelled: false }); expect(calls[0]?.args).toEqual(['--distribution', 'Ubuntu-24.04', '--cd', '/home/learner', '--exec', 'env', 'A=b', 'printf', '%s', 'hi']); expect(calls[0]?.options).toMatchObject({ stdin: 'input' });
    expect((await executor.exec('slow')).timedOut).toBe(true); expect((await executor.exec('abort')).cancelled).toBe(true); expect(() => new WslCommandExecutor('--bad')).toThrow(); await expect(executor.exec('pwd', [], { cwd: 'relative' })).rejects.toThrow();
  });
});
describe('WslFileBridge', () => {
  it('writes and reads bytes under its scoped POSIX directory', async () => {
    let written = ''; let readTarget = ''; const runner: WslCommandRunner = async (args, _timeout, options) => { if (args.some((arg) => arg.includes('base64 -d'))) { written = options?.stdin ?? ''; return { exitCode: 0, stdout: '', stderr: '' }; } readTarget = args[args.length - 1]!; return { exitCode: 0, stdout: Buffer.from('hello 世界').toString('base64') + '\r\n', stderr: '' }; };
    const bridge = new WslFileBridge(new WslCommandExecutor('Ubuntu-24.04', runner), '/home/learner/.learning-system/workspaces/demo'); const data = new TextEncoder().encode('报告 bytes'); await bridge.write('notes/report.txt', data); expect(written).toBe(Buffer.from(data).toString('base64')); expect(await bridge.read('notes/report.txt')).toEqual(new Uint8Array(Buffer.from('hello 世界'))); expect(readTarget).toBe('/home/learner/.learning-system/workspaces/demo/notes/report.txt');
  });
  it('rejects traversal, absolute paths and failed transfers', async () => {
    const runner: WslCommandRunner = async () => ({ exitCode: 1, stdout: '', stderr: 'denied' }); const bridge = new WslFileBridge(new WslCommandExecutor('Ubuntu-24.04', runner), '/home/learner/work'); expect(() => bridge.resolve('../outside')).toThrow('超出'); expect(() => bridge.resolve('/etc/passwd')).toThrow(); expect(() => bridge.resolve('a\\b')).toThrow(); await expect(bridge.read('missing.txt')).rejects.toThrow('读取 WSL 工作区失败'); await expect(bridge.write('x', new Uint8Array([1]))).rejects.toThrow('写入 WSL 工作区失败');
  });
});
