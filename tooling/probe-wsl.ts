import { randomUUID } from 'node:crypto';
import { WslEnvironmentProvider } from '../backend/providers/wsl/src/index.ts';
import { WslCommandExecutor } from '../backend/providers/wsl/src/executor.ts';
import { WslFileBridge } from '../backend/providers/wsl/src/file-bridge.ts';
const report = await new WslEnvironmentProvider().probe();
console.log(JSON.stringify({ state: report.state, summary: report.summary, distributions: report.details.distributions ?? [] }));
const distribution = process.argv[2];
if (distribution) { const executor = new WslCommandExecutor(distribution); const result = await executor.exec('sh', ['-c', 'printf lms-exec-ok'], { timeoutMs: 10000 }); console.log(JSON.stringify({ distribution, exitCode: result.exitCode, stdout: result.stdout, timedOut: result.timedOut, cancelled: result.cancelled, durationMs: result.durationMs })); if (process.argv[3] === 'bridge') { const root = `/tmp/lms-bridge-${randomUUID()}`; const bridge = new WslFileBridge(executor, root); try { const bytes = new TextEncoder().encode('学习工作区 · bridge ok'); await bridge.write('notes/probe.txt', bytes); const read = await bridge.read('notes/probe.txt'); console.log(JSON.stringify({ bridge: 'ok', bytes: read.length, equal: Buffer.from(read).equals(Buffer.from(bytes)) })); } finally { await executor.exec('rm', ['-rf', '--', root], { timeoutMs: 10000 }); } } }
