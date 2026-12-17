import type { HostEvent, LearningTransport } from '@lms/protocol';

export interface KeyLike { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; target?: EventTarget | null; preventDefault(): void; stopPropagation?(): void; }
/** Uses injected target lookup so the routing rules can be unit-tested without a browser DOM. */
export function routeKey(event: KeyLike, hasCommands: boolean, canClaim: (target: EventTarget | null) => boolean = () => true): 'commands' | 'destinations' | null {
  if (!hasCommands || !canClaim(event.target ?? null)) return null;
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'p') return null;
  event.preventDefault(); event.stopPropagation?.();
  return event.shiftKey ? 'commands' : 'destinations';
}

/** Terminal open/close accelerator. Works in web browsers and in the desktop input bridge, including in terminal input. */
export function isTerminalShortcut(event: Pick<KeyLike, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
  const isBackquote = event.code === 'Backquote' || event.key === '`' || event.key === '~';
  if (!isBackquote || (!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey) return false;
  return true;
}
export function terminalShortcutFromNative(accelerator: string): boolean { return /^(?:CommandOrControl|CommandOrAlt|Ctrl|Control)\+`$/i.test(accelerator); }
export function isEditableTarget(target: EventTarget | null): boolean { const el = target as { tagName?: string; isContentEditable?: boolean; getAttribute?: (name: string) => string | null } | null; if (!el) return false; if (el.isContentEditable) return true; if (el.getAttribute?.('data-key-scope') === 'terminal') return true; return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'; }
export function installKeyboardRouter(getCommandsRevealed: () => boolean): () => void {
  const onTerminalShortcut = () => window.dispatchEvent(new CustomEvent('lms:terminal-shortcut'));
  // Capture phase: terminal input, palette search and contenteditable cannot swallow the terminal shortcut.
  const handler = (event: KeyboardEvent) => {
    if (isTerminalShortcut(event) && !event.isComposing) { event.preventDefault(); event.stopPropagation(); if (!event.repeat) onTerminalShortcut(); return; }
    const target = event.target; const typing = isEditableTarget(target); const paletteInput = (target as HTMLElement | null)?.closest?.('.palette');
    const mode = routeKey(event, getCommandsRevealed(), (t) => !typing || Boolean(paletteInput) || !isEditableTarget(t)); if (!mode) return;
    window.dispatchEvent(new CustomEvent('lms:open-palette', { detail: mode }));
  };
  window.addEventListener('keydown', handler, true);
  const native = (window as unknown as { lmsNative?: { onAccelerator?: (callback: (accelerator: string) => void) => () => void } }).lmsNative;
  const offNative = native?.onAccelerator?.((accelerator) => {
    if (terminalShortcutFromNative(accelerator)) { onTerminalShortcut(); return; }
    if (!getCommandsRevealed()) return;
    if (accelerator === 'CommandOrControl+P') window.dispatchEvent(new CustomEvent('lms:open-palette', { detail: 'destinations' }));
    else if (accelerator === 'CommandOrControl+Shift+P') window.dispatchEvent(new CustomEvent('lms:open-palette', { detail: 'commands' }));
  });
  return () => { window.removeEventListener('keydown', handler, true); offNative?.(); };
}

export function createBrowserTransport(): LearningTransport { const params = new URLSearchParams(window.location.search); const mock = params.get('mock') === '1'; if (mock) return createMockLazy(); const origin = window.location.origin; return createHttpLazy(origin); }
import { createMockTransport, HttpLearningTransport } from '@lms/protocol';
function createMockLazy(): LearningTransport { return createMockTransport(); }
function createHttpLazy(origin: string): LearningTransport { return new HttpLearningTransport(origin); }
export type { HostEvent };