import path from 'node:path';
import { startLearningHost } from './server.ts';
const args = process.argv.slice(2); const arg = (name: string): string | undefined => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const workspaceDir = arg('--workspace') ?? process.env.LMS_WORKSPACE ?? path.resolve(process.cwd(), '.runtime/workspace'); const port = Number(arg('--port') ?? process.env.LMS_PORT ?? 47831);
const staticDir = arg('--static-dir') ?? process.env.LMS_STATIC_DIR; const running = await startLearningHost({ workspaceDir, port, ...(staticDir ? { staticDir } : {}) });
console.log(JSON.stringify({ event: 'lms-host-ready', url: running.url, port: running.port, engineVersion: '0.1.0' }));
let stopping = false; const stop = async () => { if (stopping) return; stopping = true; await running.close(); process.exit(0); }; process.on('SIGINT', () => void stop()); process.on('SIGTERM', () => void stop());
