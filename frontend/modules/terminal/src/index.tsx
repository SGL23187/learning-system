import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { FrontendModuleManifest } from '@lms/contracts';
import type { ClientModule, LearningClient, ModuleComponentProps } from '@lms/frontend-runtime/react';
import type { TerminalSessionInfo } from '@lms/protocol';

const contribution = { id: 'terminal.floating', moduleId: 'frontend.terminal', slot: 'terminal-dock' as const, componentKey: 'FloatingTerminal', requiresRevealKey: 'ui.terminal', order: 40 };
const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'frontend.terminal', version: '0.1.0', title: '浮动终端', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [contribution] };
const stripAnsi = (text: string): string => text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '').split('\n').filter((line) => !(/localhost/i.test(line) && /WSL|NAT/i.test(line))).join('\n').replace(/^wsl:\s*$/gim, '');


// User-facing terminal preferences shared through a small browser event bus. The actual terminal state
// (including collapsed/expanded) stays owned here, so the settings menu and toolbar button cannot drift.
export type TerminalPreferences = { fontSize: number; height: 'compact' | 'standard' | 'tall' }; // compact / standard / tall: real short / medium / full-height dock.
const preferredDefaults: TerminalPreferences = { fontSize: 12, height: 'tall' };
function readPreferences(): TerminalPreferences {
  try {
    const raw = globalThis.localStorage?.getItem('lms.terminal.preferences'); if (!raw) return { ...preferredDefaults };
    const parsed = JSON.parse(raw) as Partial<TerminalPreferences>;
    const fontSize = Number.isFinite(parsed.fontSize) ? Math.min(20, Math.max(11, Math.round(parsed.fontSize!))) : preferredDefaults.fontSize;
    return { fontSize, height: parsed.height === 'compact' || parsed.height === 'standard' || parsed.height === 'tall' ? parsed.height : 'tall' };
  } catch { return { ...preferredDefaults }; }
}
let preferences: TerminalPreferences = readPreferences();
export function getTerminalPreferences(): TerminalPreferences { return { ...preferences }; }
export function closeTerminalSettings(): void { preferences = { fontSize: 12, height: 'tall' }; if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('lms:terminal-preferences', { detail: preferences })); }
export function setTerminalPreferences(patch: Partial<TerminalPreferences>): void {
  preferences = { fontSize: patch.fontSize === undefined ? preferences.fontSize : Math.min(20, Math.max(11, Math.round(patch.fontSize))), height: patch.height ?? preferences.height };
  try { globalThis.localStorage?.setItem('lms.terminal.preferences', JSON.stringify(preferences)); } catch { /* storage may be disabled; the current session still uses the values */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('lms:terminal-preferences', { detail: preferences }));
}
export type TerminalCommandEvent = 'lms:terminal-toggle' | 'lms:terminal-focus' | 'lms:terminal-select';

export function FloatingTerminal({ client }: ModuleComponentProps) {
  const [sessions, setSessions] = useState<TerminalSessionInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [buffers, setBuffers] = useState<Record<string, string>>({});
  const [minimized, setMinimized] = useState(false);
  const [look, setLook] = useState<TerminalPreferences>(() => getTerminalPreferences());
  const minimizedRef = useRef(false); const restoredFocusRef = useRef<'input' | 'toggle' | null>(null); const toggleRef = useRef<HTMLButtonElement>(null); const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { minimizedRef.current = minimized; }, [minimized]);
  const toggleMinimized = useCallback((force?: boolean) => { const next = force ?? !minimizedRef.current; minimizedRef.current = next; setMinimized(next); }, []);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // Idle until an explicit click or a verified readiness signal. Never list/create just because this component mounted.
  const [connection, setConnection] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const connectingRef = useRef(false); const connectedRef = useRef(false); const seenSignalRef = useRef(0);
  const seqRef = useRef<Record<string, number>>({});
  const bufferRef = useRef<Record<string, string>>({});
  const sessionsRef = useRef<TerminalSessionInfo[]>([]);
  const activeRef = useRef<string | null>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(false);
  const delayedPullsRef = useRef<Set<number>>(new Set());
  // One replay request per session at a time; a trigger arriving meanwhile asks for one trailing refresh.
  const inFlightPullsRef = useRef<Record<string, Promise<void>>>({});
  const queuedPullsRef = useRef<Set<string>>(new Set());

  // Unmount invalidates every in-flight request and delayed state update. The backend keeps existing sessions.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const timer of delayedPullsRef.current) globalThis.clearTimeout(timer);
      delayedPullsRef.current.clear();
      queuedPullsRef.current.clear();
    };
  }, []);

  // Shortcuts and settings talk to the same state as the visible toolbar button. The shortcut is handled in
  // the capture phase by apps/web keyboard router, including while an input inside the terminal is focused.
  useEffect(() => {
    // This is a browser transient UI command, not a domain command in the server projection. Keyboard,
    // settings and the toolbar all call the SAME toggleMinimized; never depend on a remote command list.
    const offToggle = client.registerLocalCommand('terminal.toggle', () => {
      const next = !minimizedRef.current;
      restoredFocusRef.current = next ? 'toggle' : 'input';
      toggleMinimized(next);
    });
    const offFocus = client.registerLocalCommand('terminal.focus', () => { if (minimizedRef.current) { restoredFocusRef.current = 'input'; toggleMinimized(false); } else { inputRef.current?.focus(); } });
    const onShortcut = () => { restoredFocusRef.current = minimizedRef.current ? 'input' : 'toggle'; toggleMinimized(); };
    window.addEventListener('lms:terminal-shortcut', onShortcut);
    const onLook = () => setLook(getTerminalPreferences());
    window.addEventListener('lms:terminal-preferences', onLook as EventListener);
    return () => { offToggle(); offFocus(); window.removeEventListener('lms:terminal-shortcut', onShortcut); window.removeEventListener('lms:terminal-preferences', onLook as EventListener); };
  }, [client, toggleMinimized]);
  useEffect(() => { const pending = restoredFocusRef.current; if (!pending) return; restoredFocusRef.current = null; if (minimized) { if (pending === 'toggle') toggleRef.current?.focus(); } else if (pending === 'input') inputRef.current?.focus(); else if (pending === 'toggle') toggleRef.current?.focus(); }, [minimized]);

  // The terminal is a normal-flow dock owned by ShellFrame. It never changes body/document overflow.
  useEffect(() => { const output = outputRef.current; if (output) output.scrollTop = output.scrollHeight; }, [buffers, activeId]);
  useEffect(() => { sessionsRef.current = sessions; }, [sessions]);
  useEffect(() => { activeRef.current = activeId; }, [activeId]);
  const syncBuffer = (id: string, value: string) => { bufferRef.current = { ...bufferRef.current, [id]: value }; setBuffers(bufferRef.current); };
  // Each pull settles after exactly one replay round. While a round is in flight, other triggers
  // only mark one trailing round; it starts after the current promise has settled and been removed.
  const pull = useCallback((id: string): Promise<void> => {
    const pending = inFlightPullsRef.current[id];
    if (pending) { if (mountedRef.current) queuedPullsRef.current.add(id); return pending; }
    let job!: Promise<void>;
    job = Promise.resolve().then(async () => {
      try {
        queuedPullsRef.current.delete(id);
        try {
          const result = await client.terminalOutput(id, seqRef.current[id] ?? 0);
          if (!mountedRef.current) return;
          let cursor = seqRef.current[id] ?? 0;
          let text = bufferRef.current[id] ?? '';
          let appended = false;
          for (const chunk of [...result.chunks].sort((x, y) => x.seq - y.seq)) {
            // A seq at or below the server cursor is already projected, even if a late or duplicate reply repeats it.
            if (chunk.seq <= cursor) continue;
            text += stripAnsi(chunk.data);
            cursor = chunk.seq;
            seqRef.current[id] = cursor;
            appended = true;
          }
          if (appended) syncBuffer(id, text);
          setSessions((previous) => { const next = previous.some((s) => s.id === id) ? previous.map((s) => s.id === id ? result.session : s) : [...previous, result.session]; sessionsRef.current = next; return next; });
          setError(null);
        } catch (reason) { if (mountedRef.current && activeRef.current === id) setError(reason instanceof Error ? reason.message : '终端连接已中断'); }
      } finally {
        if (inFlightPullsRef.current[id] === job) {
          const next = { ...inFlightPullsRef.current }; delete next[id]; inFlightPullsRef.current = next;
          // Coalesce any number of triggers during this round into at most one independent trailing round.
          if (mountedRef.current && queuedPullsRef.current.delete(id)) void pull(id);
        }
      }
    });
    inFlightPullsRef.current = { ...inFlightPullsRef.current, [id]: job };
    return job;
  }, [client]);
  const addTerminal = useCallback(async () => {
    if (!mountedRef.current || starting || sessionsRef.current.length >= 3) return;
    setStarting(true); setError(null);
    try {
      const { session } = await client.createTerminal();
      if (!mountedRef.current) return;
      seqRef.current[session.id] = 0;
      syncBuffer(session.id, `SGL Linux 终端 · ${session.distribution}\n$ `);
      const next = [...sessionsRef.current, session]; sessionsRef.current = next; setSessions(next); activeRef.current = session.id; setActiveId(session.id); setMinimized(false);
      connectedRef.current = true; setConnection('connected');
      // A slow or empty initial replay must not hold the connection UI or the create action open.
      void pull(session.id).catch((reason) => { if (mountedRef.current) setError(reason instanceof Error ? reason.message : '终端连接已中断'); });
    } catch (reason) { if (mountedRef.current) { setError(reason instanceof Error ? reason.message : '无法启动终端'); if (!connectedRef.current) setConnection('error'); } }
    finally { if (mountedRef.current) setStarting(false); }
  }, [client, pull, starting]);
  /** Connect only after an explicit action: the terminal's 「连接终端」 button or a verified successful environment check. */
  const connect = useCallback(async () => {
    if (!mountedRef.current || connectingRef.current || connectedRef.current || starting) return;
    connectingRef.current = true; setConnection('connecting'); setStarting(true); setError(null);
    try {
      const { sessions: existing } = await client.listTerminals(); if (!mountedRef.current) return;
      if (existing.length === 0) {
        connectingRef.current = false; // addTerminal owns the create request and its own starting flag
        await addTerminal(); return;
      }
      connectedRef.current = true; sessionsRef.current = existing; setSessions(existing); setConnection('connected');
      for (const session of existing) { seqRef.current[session.id] ??= 0; syncBuffer(session.id, `SGL Linux 终端 · ${session.distribution}\n$ `); }
      const selected = existing.find((session) => session.state === 'running') ?? existing[0]!;
      activeRef.current = selected.id; setActiveId(selected.id);
    } catch (reason) { if (mountedRef.current) { connectedRef.current = false; setConnection('error'); setError(reason instanceof Error ? reason.message : '终端暂时不可用'); } }
    finally { connectingRef.current = false; if (mountedRef.current) setStarting(false); }
  }, [addTerminal, client, pull, starting]);
  // A real successful lesson check or explicit environment probe is enough to start the verified ready path.
  useEffect(() => {
    const syncNotice = (notice: ReturnType<LearningClient['getEnvironmentNotice']>) => {
      if (notice?.kind !== 'environment-ready' || notice.signal <= seenSignalRef.current || connectedRef.current || connectingRef.current) return;
      seenSignalRef.current = notice.signal; void connect();
    };
    syncNotice(client.getEnvironmentNotice());
    return client.subscribe(() => syncNotice(client.getEnvironmentNotice()));
  }, [client, connect]);
  useEffect(() => {
    if (!activeId || minimized) return;
    void pull(activeId);
    const timer = globalThis.setInterval(() => {
      if (!mountedRef.current) return;
      const current = sessionsRef.current.find((s) => s.id === activeId);
      if (current?.state === 'running') void pull(activeId);
    }, 400);
    return () => globalThis.clearInterval(timer);
  }, [activeId, pull, minimized]);
  const active = sessions.find((session) => session.id === activeId) ?? null;
  const buffer = activeId ? buffers[activeId] ?? '' : '';
  const running = active?.state === 'running';
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!mountedRef.current || !activeId || !running || starting) return;
    const command = input; setInput(''); let text = bufferRef.current[activeId] ?? ''; if (!text.endsWith('$ ')) text += '\n$ '; syncBuffer(activeId, text + command + '\n');
    try {
      await client.terminalInput(activeId, command + '\n');
      if (!mountedRef.current) return;
      const timer = window.setTimeout(() => {
        delayedPullsRef.current.delete(timer);
        if (mountedRef.current) void pull(activeId);
      }, 180);
      delayedPullsRef.current.add(timer);
    } catch (reason) { if (mountedRef.current) setError(reason instanceof Error ? reason.message : '发送失败'); }
  };
  return <aside className={`terminal-dock ${minimized ? 'is-minimized' : ''}`} aria-label="终端" data-layout="dock" data-terminal-size={look.height} data-terminal-font={look.fontSize} style={{ '--term-font-size': look.fontSize + 'px' } as CSSProperties}>
    <header className="terminal-dock__bar">
      <div className="terminal-dock__tabs" role="tablist" aria-label="选择要显示的终端">
        {sessions.map((session, index) => <button key={session.id} type="button" role="tab" aria-selected={session.id === activeId} className={session.id === activeId ? 'is-active' : ''} onClick={() => { activeRef.current = session.id; setActiveId(session.id); setMinimized(false); void pull(session.id); }}><span className={`term-dot term-dot--${session.state}`} aria-hidden="true" />终端 {index + 1}</button>)}
        <button type="button" className="term-add" aria-label="新建终端" disabled={starting || connection !== 'connected' || sessions.length >= 3} onClick={() => void addTerminal()} title={sessions.length >= 3 ? '最多同时显示 3 个终端' : connection !== 'connected' ? '先连接终端' : '新建终端'}>{starting ? '…' : '＋'}</button>
      </div>
      <div className="terminal-dock__tools"><span className="term-distro">{active?.distribution ?? (connection === 'idle' ? '终端' : 'Linux')}</span><button ref={toggleRef} type="button" className="term-min" aria-label={minimized ? '展开终端' : '收起终端'} aria-expanded={!minimized} aria-controls="lms-terminal-body" title={minimized ? '展开终端（Ctrl+`）' : '收起终端（Ctrl+`）'} onClick={() => { restoredFocusRef.current = null; toggleMinimized(); }}>{minimized ? '⌃' : '⌄'}</button></div>
    </header>
    {!minimized && <div className="terminal-dock__body" id="lms-terminal-body">
      <div className="term-output" ref={outputRef} role="log" aria-live="polite" tabIndex={0} aria-label="终端输出"><pre>{starting ? '正在连接 Linux 终端…' : connection === 'idle' ? '点击「连接终端」进入 Linux 终端。' : buffer}</pre></div>
      {connection === 'idle' && <div className="term-connect"><button type="button" className="term-connect__button" disabled={starting} onClick={() => void connect()}>连接终端</button></div>}
      {connection === 'error' && <div className="term-connect"><p className="term-error" role="alert">{error}</p><button type="button" className="term-connect__button" disabled={starting} onClick={() => void connect()}>重试连接</button></div>}
      {error && connection === 'connected' && <div className="term-error" role="alert">{error}</div>}
      {active && !running && <div className="term-exited">终端已结束（退出码 {active.exitCode ?? '未知'}）。可以新建一个终端继续。</div>}
      {connection === 'connected' && <form className="term-input" onSubmit={(event) => void submit(event)}><span aria-hidden="true">$</span><input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); restoredFocusRef.current = null; toggleMinimized(true); } }} disabled={!running || starting} aria-label="终端命令输入" placeholder={running ? '输入 Linux 命令，回车执行…' : '终端不可输入'} autoComplete="off" autoCapitalize="off" spellCheck={false} /><button type="submit" disabled={!running || starting || !input.length}>发送</button></form>}
    </div>}
  </aside>;
}
export const terminalModule: ClientModule = { manifest, components: { FloatingTerminal }, activate: () => {} };