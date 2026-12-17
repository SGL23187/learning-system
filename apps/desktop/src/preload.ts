import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('lmsNative', { onAccelerator: (callback: (accelerator: string) => void): (() => void) => { const listener = (_event: unknown, accelerator: string) => callback(accelerator); ipcRenderer.on('lms:accelerator', listener); return () => { ipcRenderer.removeListener('lms:accelerator', listener); }; } });
