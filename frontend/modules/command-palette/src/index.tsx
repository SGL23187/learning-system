import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CommandDescriptor, FrontendModuleManifest, NavigationTarget } from '@lms/contracts';
import type { ClientModule, LearningClient, ModuleComponentProps } from '@lms/frontend-runtime/react';
import { Button, Pill } from '@lms/ui-kit';

type Mode = 'commands' | 'destinations';
type PaletteState = { open: boolean; mode: Mode };
let paletteState: PaletteState = { open: false, mode: 'commands' }; const paletteListeners = new Set<() => void>();
function setPalette(next: PaletteState) { paletteState = next; for (const l of paletteListeners) l(); }
function subscribePalette(listener: () => void) { paletteListeners.add(listener); return () => { paletteListeners.delete(listener); }; }
export function openPalette(mode: Mode = 'commands') { setPalette({ open: true, mode }); }
export function closePalette() { if (paletteState.open) setPalette({ ...paletteState, open: false }); }
if (typeof window !== 'undefined') window.addEventListener('lms:open-palette', ((event: CustomEvent<Mode>) => openPalette(event.detail ?? 'commands')) as EventListener);

const commandsContribution = { id: 'palette.overlay', moduleId: 'frontend.command-palette', slot: 'overlay' as const, componentKey: 'CommandPalette', requiresRevealKey: 'ui.commands', order: 10 };
const footerContribution = { id: 'palette.footer', moduleId: 'frontend.command-palette', slot: 'command-footer' as const, componentKey: 'CommandTrigger', requiresRevealKey: 'ui.commands', order: 10 };
const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'frontend.command-palette', version: '0.1.0', title: '命令面板', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [commandsContribution, footerContribution] };

function matches(text: string, query: string): boolean { const q = query.trim().toLocaleLowerCase(); return q === '' || text.toLocaleLowerCase().includes(q); }
export function CommandPalette({ client, surface }: ModuleComponentProps) {
  const palette = useSyncExternalStore(subscribePalette, () => paletteState, () => paletteState);
  const [query, setQuery] = useState(''); const [index, setIndex] = useState(0); const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (palette.open) { setQuery(''); setIndex(0); requestAnimationFrame(() => inputRef.current?.focus()); } }, [palette.open, palette.mode]);
  const commands = useMemo(() => surface.commands.filter((c) => matches(`${c.title} ${c.description} ${c.id}`, query)), [surface.commands, query]);
  const destinations = useMemo(() => surface.destinations.filter((d) => matches(`${d.title} ${d.subtitle ?? ''}`, query)), [surface.destinations, query]);
  const count = palette.mode === 'commands' ? commands.length : destinations.length;
  useEffect(() => { if (index >= count) setIndex(Math.max(0, count - 1)); }, [count, index]);
  if (!palette.open) return null;
  const choose = (command: CommandDescriptor) => { if (!command.available) return; closePalette(); void client.run(command.id); };
  const chooseDestination = (destination: NavigationTarget) => { closePalette(); window.dispatchEvent(new CustomEvent('lms:navigate', { detail: destination })); };
  const onKeyDown = (event: React.KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); closePalette(); } else if (event.key === 'ArrowDown') { event.preventDefault(); setIndex((i) => count ? (i + 1) % count : 0); } else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex((i) => count ? (i - 1 + count) % count : 0); } else if (event.key === 'Enter') { event.preventDefault(); if (palette.mode === 'commands' && commands[index]) choose(commands[index]!); else if (palette.mode === 'destinations' && destinations[index]) chooseDestination(destinations[index]!); } };
  return <div className="palette-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) closePalette(); }}><section className="palette" role="dialog" aria-modal="true" aria-label={palette.mode === 'commands' ? '命令面板' : '快速跳转'} onKeyDown={onKeyDown}>
    <div className="palette__search"><span className="palette__mode">{palette.mode === 'commands' ? '命令' : '跳转'}</span><input ref={inputRef} value={query} onChange={(e) => { setQuery(e.target.value); setIndex(0); }} placeholder={palette.mode === 'commands' ? '输入要执行的事情…' : '去往课程里的某个位置…'} aria-label={palette.mode === 'commands' ? '搜索命令' : '搜索跳转目标'} autoComplete="off" spellCheck={false} /><kbd>Esc</kbd></div>
    <div className="palette__results" role="listbox" aria-label={palette.mode === 'commands' ? '命令列表' : '跳转目标'}>
      {count === 0 && <div className="palette__empty">{palette.mode === 'commands' ? '现在还没有可以执行的命令。' : '还没有可以跳转的位置。'}</div>}
      {palette.mode === 'commands' && commands.map((command, i) => <button key={command.id} type="button" role="option" aria-selected={i === index} disabled={!command.available} className={`palette__item ${i === index ? 'is-selected' : ''} ${!command.available ? 'is-unavailable' : ''}`} onMouseMove={() => setIndex(i)} onClick={() => choose(command)}><span className="palette__item-main"><span className="palette__item-title">{command.title}</span>{command.description && <span className="palette__item-desc">{command.description}</span>}{!command.available && command.unavailableReason && <span className="palette__item-desc">{command.unavailableReason}</span>}</span><Pill>{command.category === 'lesson' ? '课程' : command.category === 'environment' ? '环境' : command.category === 'archive' ? '存档' : command.category === 'navigation' ? '导航' : '系统'}</Pill></button>)}
      {palette.mode === 'destinations' && destinations.map((d, i) => <button key={d.id} type="button" role="option" aria-selected={i === index} className={`palette__item ${i === index ? 'is-selected' : ''}`} onMouseMove={() => setIndex(i)} onClick={() => chooseDestination(d)}><span className="palette__item-main"><span className="palette__item-title">{d.title}</span>{d.subtitle && <span className="palette__item-desc">{d.subtitle}</span>}</span><Pill>{d.kind === 'step' ? '步骤' : d.kind === 'lesson' ? '课次' : d.kind === 'artifact' ? '产物' : '面板'}</Pill></button>)}
    </div>
    <footer className="palette__hint"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>Enter</kbd> 确认</span><span><kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>P</kbd> 命令</span><span><kbd>Ctrl</kbd> <kbd>P</kbd> 跳转</span></footer>
  </section></div>;
}
export function CommandTrigger() { return <button type="button" className="command-trigger" onClick={() => openPalette('commands')} aria-label="打开命令面板"><span className="command-trigger__glyph" aria-hidden="true">⌘</span><span>命令</span><kbd>Ctrl Shift P</kbd></button>; }
function activate(client: LearningClient) { const off = [client.registerLocalCommand('palette.open', () => openPalette('commands')), client.registerLocalCommand('navigation.quick-open', () => openPalette('destinations'))]; return () => { for (const d of off) d(); closePalette(); }; }
export const commandPaletteModule: ClientModule = { manifest, components: { CommandPalette, CommandTrigger }, activate };