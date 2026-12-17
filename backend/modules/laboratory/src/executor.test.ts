import { describe, expect, it } from 'vitest';
import { decodeLabWslOutput, WslLabExecutor } from './executor.ts';

describe('WSL lab command bridge stderr decoding', () => {
  it('separates a UTF-16LE wsl.exe native diagnostic prefix from raw UTF-8 child stderr', () => {
    const native = Buffer.from('wsl: 中文警告仍然正常\r\n', 'utf16le'); const child = Buffer.from('stderr_visible_here\n中文子进程stderr\n', 'utf8'); const decoded = decodeLabWslOutput(Buffer.concat([native, child])); expect(decoded).toBe('wsl: 中文警告仍然正常\r\nstderr_visible_here\n中文子进程stderr\n'); expect(decoded).not.toContain('瑳敤');
  });
  it('keeps pure UTF-8 and pure UTF-16LE outputs intact', () => {
    expect(decodeLabWslOutput(Buffer.from('stderr_visible_here\n中文stderr\n', 'utf8'))).toBe('stderr_visible_here\n中文stderr\n'); expect(decodeLabWslOutput(Buffer.from('wsl: 纯 UTF16 警告\r\n', 'utf16le'))).toBe('wsl: 纯 UTF16 警告\r\n');
  });
  it('preserves real child stderr bytes as stderr_visible_here through the actual WSL executor', async () => {
    const result = await new WslLabExecutor('Ubuntu-24.04').run({ runtime: 'wsl-shell', script: "printf 'stderr_visible_here\\n' >&2; printf 'stdout_ok\\n'", timeoutMs: 10000 }); expect(result.exitCode).toBe(0); expect(result.stdout).toBe('stdout_ok\n'); expect(result.stderr).toContain('stderr_visible_here\n'); expect(result.stderr).not.toContain('瑳敤牲癟獩扩敬桟牥੥'); if (result.stderr.startsWith('wsl:')) expect(result.stderr).toContain('localhost');
  }, 30000);
});
