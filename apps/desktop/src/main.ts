import { app, BrowserWindow, ipcMain } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
let host: ChildProcess | null = null; let window: BrowserWindow | null = null;
function distDir(): string { return __dirname; }
function webDir(): string {
  const candidates = [process.env.LMS_STATIC_DIR, path.resolve(distDir(), '../../web/dist'), path.resolve(distDir(), 'web')].filter((x): x is string => Boolean(x));
  const found = candidates.find((p) => existsSync(path.join(p, 'index.html'))); if (!found) throw new Error('找不到前端构建产物，请先执行前端构建。'); return found;
}
function hostBundle(): string { const bundled = path.join(distDir(), 'host.mjs'); if (existsSync(bundled)) return bundled; throw new Error('找不到已构建的宿主，请先运行桌面构建脚本。'); }
async function startHost(): Promise<{ url: string; proc: ChildProcess }> {
  const workspace = process.env.LMS_WORKSPACE ?? path.join(app.getPath('userData'), 'workspace');
  const args = [hostBundle(), '--port', '0', '--static-dir', webDir(), '--workspace', workspace];
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', LMS_STATIC_DIR: webDir(), NODE_NO_WARNINGS: '1' };
  const proc = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stdout = ''; let stderr = ''; proc.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('学习宿主启动超时。' + (stderr ? '\n' + stderr.slice(-1200) : ''))), 15000);
    proc.stdout!.on('data', (chunk: Buffer) => { stdout += chunk.toString(); for (const line of stdout.split(/\r?\n/)) { if (!line.trim().startsWith('{')) continue; try { const message = JSON.parse(line) as { event?: string; url?: string }; if (message.event === 'lms-host-ready' && message.url) { clearTimeout(timer); resolve(message.url); return; } } catch {} } });
    proc.once('exit', (code) => { clearTimeout(timer); reject(new Error(`学习宿主提前退出 (${code ?? 'unknown'})。` + (stderr ? '\n' + stderr.slice(-1200) : ''))); });
  });
  return { url, proc };
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function runCaptureScript(win: BrowserWindow, outDir: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const snap = async (name: string) => { const image = await win.webContents.capturePage(); writeFileSync(path.join(outDir, name + '.png'), image.toPNG()); const text = await win.webContents.executeJavaScript('document.body.innerText'); writeFileSync(path.join(outDir, name + '.txt'), String(text)); };
  await wait(1000); await snap('01-initial');
  await win.webContents.executeJavaScript("document.querySelector('.welcome__action')?.click()"); await wait(500); await snap('02-started');
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'P', modifiers: ['control', 'shift'] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'P', modifiers: ['control', 'shift'] }); await wait(400); await snap('03-command-palette');
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await wait(250);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'P', modifiers: ['control'] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'P', modifiers: ['control'] }); await wait(400); await snap('04-quick-open');
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await wait(250);
  for (let check = 0; check < 2; check += 1) { await win.webContents.executeJavaScript("[...document.querySelectorAll('button')].find(b => b.textContent?.includes('检查这一步'))?.click()"); await wait(7000); } await snap('05-completed');
  await win.webContents.executeJavaScript("[...document.querySelectorAll('button')].find(b => b.textContent?.includes('导出学习存档'))?.click()"); await wait(900); await snap('06-exported');
  await win.webContents.executeJavaScript("[...document.querySelectorAll('button')].find(b => b.textContent?.includes('查看日志'))?.click()"); await wait(800); await win.webContents.executeJavaScript("document.querySelector('.logs-card')?.scrollIntoView({block:'center'})"); await wait(350); await snap('07-system-logs');
}
async function createWindow(): Promise<void> {
  const started = await startHost(); host = started.proc;
  window = new BrowserWindow({ width: Number(process.env.LMS_WINDOW_WIDTH ?? 1180), height: Number(process.env.LMS_WINDOW_HEIGHT ?? 820), minWidth: 360, minHeight: 560, show: true, backgroundColor: '#f4f1e8', autoHideMenuBar: true, title: '高级学习系统', webPreferences: { preload: path.join(distDir(), 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false } });
  window.once('ready-to-show', () => { window?.show(); });
  window.webContents.on('before-input-event', (event, input) => {
    const modifier = process.platform === 'darwin' ? input.meta : input.control;
    if (modifier && !input.alt && input.key.toLowerCase() === 'p') { event.preventDefault(); window?.webContents.send('lms:accelerator', input.shift ? 'CommandOrControl+Shift+P' : 'CommandOrControl+P'); }
    const terminalKey = input.key === '`' || input.key === '~' || input.code === 'Backquote';
    if (modifier && !input.alt && !input.shift && terminalKey) { event.preventDefault(); if (input.type === 'keyDown') window?.webContents.send('lms:accelerator', 'CommandOrControl+`'); }
  });
  window.on('closed', () => { window = null; });
  await window.loadURL(started.url);
  if (process.env.LMS_CAPTURE_DIR) { await runCaptureScript(window, process.env.LMS_CAPTURE_DIR).catch((error) => { console.error('capture failed', error); }); app.quit(); }
}
const single = app.requestSingleInstanceLock();
if (!single) app.quit(); else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(createWindow).catch((error) => { console.error(error); app.quit(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { if (host && !host.killed) host.kill(); host = null; });
  ipcMain.handle('lms:platform', () => os.platform());
}
