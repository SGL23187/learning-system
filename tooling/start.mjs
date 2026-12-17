import { spawn } from 'node:child_process';
import electron from 'electron';

// The host child sets ELECTRON_RUN_AS_NODE only for itself. The desktop shell must start as Electron.
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ['apps/desktop/dist/main.cjs'], { stdio: 'inherit', env });
child.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
child.on('exit', (code) => { process.exitCode = code ?? 0; });
