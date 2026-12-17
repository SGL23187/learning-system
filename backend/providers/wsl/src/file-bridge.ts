import { Buffer } from 'node:buffer';
import { posix } from 'node:path';
import type { WslCommandExecutor } from './executor.ts';
/** File transfer scoped under one Linux directory. Paths are normalized as POSIX paths; escape attempts are rejected. */
export class WslFileBridge {
  private readonly root: string;
  constructor(private readonly executor: WslCommandExecutor, root: string) { if (!root.startsWith('/') || root.includes('\0')) throw new Error('文件桥根目录必须是绝对路径'); this.root = posix.normalize(root).replace(/\/+$/, '') || '/'; }
  resolve(relativePath: string): string { if (!relativePath || relativePath.includes('\0') || relativePath.includes('\\') || posix.isAbsolute(relativePath)) throw new Error('文件桥只接受作用域内的相对 POSIX 路径'); const target = posix.resolve(this.root, relativePath); if (target !== this.root && !target.startsWith(this.root + '/')) throw new Error('路径超出工作区文件桥范围'); return target; }
  async write(relativePath: string, bytes: Uint8Array): Promise<void> { const target = this.resolve(relativePath); const encoded = Buffer.from(bytes).toString('base64'); const result = await this.executor.exec('sh', ['-c', 'mkdir -p -- "$(dirname -- "$1")" && base64 -d > "$1"', 'lms-file-bridge', target], { stdin: encoded, timeoutMs: 30000 }); if (result.exitCode !== 0 || result.timedOut || result.cancelled) throw new Error(`写入 WSL 工作区失败：${result.stderr || '退出码 ' + String(result.exitCode)}`); }
  async read(relativePath: string): Promise<Uint8Array> { const target = this.resolve(relativePath); const result = await this.executor.exec('sh', ['-c', 'base64 -- "$1"', 'lms-file-bridge', target], { timeoutMs: 30000 }); if (result.exitCode !== 0 || result.timedOut || result.cancelled) throw new Error(`读取 WSL 工作区失败：${result.stderr || '退出码 ' + String(result.exitCode)}`); return new Uint8Array(Buffer.from(result.stdout.replace(/\s+/g, ''), 'base64')); }
}
