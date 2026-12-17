import { useEffect, useMemo, useRef, useState } from 'react';
import type { FrontendModuleManifest } from '@lms/contracts';
import { ContributionSlot, WorkspaceContentSlot, useLearning, type ClientModule } from '@lms/frontend-runtime/react';
import { WORKSPACE_ACTIVITIES, createWorkspaceSelection, preferredWorkspace, workspaceActivitiesFor, workspaceForDestination, type WorkspaceActivity } from '@lms/frontend-runtime';
import { Button, Pill, Spinner } from '@lms/ui-kit';

const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'shell', version: '0.1.0', title: '学习外壳', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [] };

/** The bottom command trigger lives below the native scroller and the terminal dock, not inside either one. */
export function CommandFooterSlot() { return <ContributionSlot slot="command-footer" />; }

export const WORKSPACE_LABELS: Record<WorkspaceActivity, { label: string; description: string; icon: string }> = {
  learn: { label: '学习', description: '学习指南、课程步骤与学习存档', icon: '▤' },
  lab: { label: '实验', description: '当前实验的目录、运行状态与调试工具', icon: '◈' },
  practice: { label: '练习', description: '在编辑器中修改 C 代码，编译、运行并比对输出', icon: '⌨' },
  environment: { label: '环境', description: '实验环境、系统日志与诊断', icon: '⬡' },
};
const WORKSPACE_TITLES: Record<WorkspaceActivity, string> = { learn: '学习', lab: '实验', practice: '编程练习', environment: '环境' };
type StoredScroll = { top?: number; workspace?: WorkspaceActivity; byWorkspace?: Partial<Record<WorkspaceActivity, number>> };
const SCROLL_STORAGE_KEY = 'lms.workspace.scroll';
function readScrollBook(): StoredScroll { try { const value = JSON.parse(sessionStorage.getItem(SCROLL_STORAGE_KEY) ?? '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } }
function writeScrollBook(value: StoredScroll) { try { sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(value)); } catch { /* per-tab position is optional */ } }

export function ShellFrame() {
  const { client, state } = useLearning(); const surface = state.surface;
  const hasTerminalDock = surface?.contributions.some((c) => c.slot === 'terminal-dock') ?? false;
  const activities = useMemo(() => workspaceActivitiesFor(surface ?? { contributions: [] }), [surface]);
  const hadAvailableRef = useRef(false);
  const [storage] = useState(() => { try { return globalThis.sessionStorage; } catch { return null; } });
  const [selection] = useState(() => createWorkspaceSelection(storage));
  const [saved, refreshSelection] = useState<WorkspaceActivity>(() => selection.get());
  useEffect(() => selection.subscribe((next) => refreshSelection(next)), [selection]);
  const active = preferredWorkspace(saved, activities);
  const [loaded, setLoaded] = useState(false); const scrollerRef = useRef<HTMLDivElement>(null); const scrollBookRef = useRef<StoredScroll>(readScrollBook());
  const shown = activities.includes(active) ? active : null; useEffect(() => { if (shown !== 'lab' || !surface || surface.observation || state.observingExperiment || state.observationError) return; void client.observeExperiment(); }, [shown, surface?.revision, client]); const selectedRef = useRef<WorkspaceActivity>(shown ?? 'learn'); selectedRef.current = shown ?? 'learn';

  useEffect(() => {
    if (activities.length === 0) return;
    if (!hadAvailableRef.current) { hadAvailableRef.current = true; if (!activities.includes(active)) selection.set('learn'); }
    else if (saved !== active) { selection.set(active); refreshSelection(active); }
  }, [activities, active, saved, selection]);

  useEffect(() => {
    const navigate = (event: Event) => {
      const destination = (event as CustomEvent<{ id?: string }>).detail;
      const next = workspaceForDestination(destination?.id); if (!next || !activities.includes(next)) return;
      const change = next !== selectedRef.current;
      // Host commands remain available from any workspace. A shortcut targeting the working surface opens it;
      // shortcuts for a missing archive or an activity not yet revealed leave the current workspace intact.
      if (!change) {
        if (next === 'lab') { scrollerRef.current?.scrollTo({ top: 0, behavior: 'auto' }); requestAnimationFrame(() => scrollerRef.current?.querySelector<HTMLElement>('#lms-workspace-lab h1, #lms-workspace-lab h2, #lms-workspace-lab [role="heading"]')?.focus({ preventScroll: true })); return; }
        if (next === 'environment') { scrollerRef.current?.scrollTo({ top: 0, behavior: 'auto' }); requestAnimationFrame(() => scrollerRef.current?.querySelector<HTMLElement>('#lms-workspace-environment')?.focus({ preventScroll: true })); return; }
        scrollerRef.current?.querySelector<HTMLElement>(destination?.id?.startsWith('artifact.') ? '[data-destination="archive"]' : '[data-destination="lesson"]')?.focus({ preventScroll: true }); return;
      }
      selection.set(next); refreshSelection(next);
    };
    window.addEventListener('lms:navigate', navigate);
    return () => window.removeEventListener('lms:navigate', navigate);
  }, [activities, selection, client, surface?.lab, surface?.labCatalog]);

  const notStarted = surface?.lesson?.status === 'not_started';
  // Persist scroll positions by workspace. This runs only after React has shown the selected tab panel.
  useEffect(() => {
    const scroller = scrollerRef.current; if (!shown || !scroller) return;
    if (!loaded) { setLoaded(true); return; }
    const before = scrollBookRef.current;
    const byWorkspace = { ...(before.byWorkspace ?? {}), ...(before.workspace && typeof before.top === 'number' ? { [before.workspace]: before.top } : {}) };
    const nextTop = notStarted && shown === 'learn' ? 0 : (byWorkspace[shown] ?? 0);
    scrollBookRef.current = { ...before, workspace: shown, top: nextTop, byWorkspace };
    scroller.scrollTop = nextTop;
    writeScrollBook(scrollBookRef.current);
  }, [shown, notStarted, loaded]);
  // A newly started lesson begins at its top. Status updates in other workspaces leave their positions alone.
  useEffect(() => { if (surface?.lesson?.runId) return; scrollBookRef.current = { ...scrollBookRef.current, top: 0, byWorkspace: { ...(scrollBookRef.current.byWorkspace ?? {}), learn: 0 } }; if (shown === 'learn') { scrollerRef.current?.scrollTo({ top: 0, behavior: 'auto' }); writeScrollBook(scrollBookRef.current); } }, [shown, surface?.lesson?.runId]);
  // Persist scroll positions by workspace for this browser tab. Restoring is done in the same effect frame as the switch.
  const rememberScroll = () => { const scroller = scrollerRef.current; if (!scroller || !shown) return; const book = scrollBookRef.current; scrollBookRef.current = { ...book, workspace: shown, top: scroller.scrollTop, byWorkspace: { ...(book.byWorkspace ?? {}), [shown]: scroller.scrollTop } }; writeScrollBook(scrollBookRef.current); };
  const choose = (next: WorkspaceActivity) => {
    if (!activities.includes(next)) return; rememberScroll();
    if (next === active) return;
    selection.set(next); refreshSelection(next);
  };
  const onTabKey = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); const to = event.key === 'Home' ? 0 : event.key === 'End' ? activities.length - 1 : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (index + 1) % activities.length : (index - 1 + activities.length) % activities.length;
    const next = activities[to]; if (!next) return; choose(next); requestAnimationFrame(() => document.getElementById(`lms-activity-${next}`)?.focus());
  };
  const title = !surface?.lesson || !shown ? WORKSPACE_LABELS.learn.label : (state.phase === 'ready' && surface.lesson.status === 'not_started' ? WORKSPACE_LABELS.learn.label : WORKSPACE_TITLES[shown]);
  const titleDescription = !surface?.lesson || shown === 'learn' || surface.lesson.status === 'not_started' || !shown ? WORKSPACE_LABELS.learn.description : WORKSPACE_LABELS[shown].description;
  return <div className={`shell web-shell ${hasTerminalDock ? 'shell--with-terminal' : ''}`} data-terminal-layout={hasTerminalDock ? 'dock' : 'none'} data-workspace-active={shown ?? 'learn'} data-active-workspace={shown ?? 'learn'} data-workspace-route={shown ? 'workspace' : undefined}>
    <div className="shell__glow" aria-hidden="true" />
    {surface?.contributions.some((c) => c.slot === 'top-navigation') && <header className="shell__header" aria-label="页面导航"><ContributionSlot slot="top-navigation" /></header>}
    {(shown === 'learn') && surface?.lesson && <div className="shell__mark" aria-hidden="true"><span /></div>}
    {shown && <aside className="lms-activitybar" aria-label="工作区活动栏" data-workspace-bar={shown}>
      <div className="lms-activitybar__brand" aria-hidden="true"><span className="lms-activitybar__glyph">OS</span><small>工作区</small></div>
      <div className="lms-activitybar__items" role="tablist" aria-label="工作区" aria-orientation="vertical">
        {WORKSPACE_ACTIVITIES.filter((id) => activities.includes(id)).map((id, index) => <button key={id} id={`lms-activity-${id}`} type="button" role="tab" aria-selected={shown === id} aria-controls={`lms-workspace-${id}`} tabIndex={shown === id ? 0 : -1} data-activity={id} className={`lms-activitybar__item ${shown === id ? 'is-active' : ''}`} title={WORKSPACE_LABELS[id].description} onClick={() => choose(id)} onKeyDown={(event) => onTabKey(event, index)}>
          <span className="lms-activitybar__icon" aria-hidden="true">{WORKSPACE_LABELS[id].icon}</span><span>{WORKSPACE_LABELS[id].label}</span>
        </button>)}
      </div>
      <span className="lms-activitybar__brandline" title="学习工作区">高级学习系统</span>
    </aside>}
    <div className="lms-workspace-chrome">
      <div className="lms-workspace-title" aria-live="polite"><span className="lms-workspace-title__marker" aria-hidden="true" /><strong id="lms-workspace-title">{title}</strong><span className="lms-workspace-title__description">{titleDescription}</span><span className="lms-workspace-title__resume" aria-hidden="true">本地工作区</span></div>
    </div>
    <div className="shell__scroller" ref={scrollerRef} onScroll={rememberScroll} tabIndex={-1}>
      <main className="shell__stage" aria-label={`${title}工作区`} aria-live="polite">
        {state.phase === 'connecting' && <div className="shell__loading shell__loading--progress" role="status" aria-live="polite"><Spinner label="正在连接学习宿主" /><div className="loading-log">{state.progress.length === 0 ? <div>正在启动学习客户端…</div> : state.progress.map((line, index) => <div key={index} className={index === state.progress.length - 1 ? 'is-current' : ''}>{line}</div>)}</div></div>}
        {state.phase === 'idle' && <div className="shell__loading"><Spinner label="启动中" /><span>正在启动…</span></div>}
        {state.phase === 'error' && <section className="notice-card" role="alert"><Pill tone="bad">连接中断</Pill><h1>学习宿主还没有回应</h1><p>{state.error}</p><Button variant="primary" onClick={() => { client.dispose(); void client.start(); }}>重新连接</Button></section>}
        {state.phase === 'ready' && surface && surface.revision === 0 && surface.contributions.length === 0 && !surface.lesson && <div className="shell__loading"><Spinner label="读取课程" /><span>正在读取课程安排…</span></div>}
        {state.phase === 'ready' && surface && WORKSPACE_ACTIVITIES.filter((id) => activities.includes(id)).map((id) => <div key={id} id={`lms-workspace-${id}`} className="lms-workspace-scope" data-workspace-for={id} hidden={shown !== id} role="tabpanel" aria-labelledby={`lms-activity-${id}`} tabIndex={shown === id ? 0 : -1}>
          {id === 'environment' && <header className="lms-environment-heading"><span className="lms-environment-heading__eyebrow">ENVIRONMENT</span><div><h1>环境控制台</h1><p>检查本机的 Linux 运行环境，查看环境探测、健康检查与系统日志。</p></div></header>}
          <WorkspaceContentSlot slot="primary" activity={id} />
          {id === 'environment' && <div className="context-panels" aria-label="实验环境与系统日志"><WorkspaceContentSlot slot="context-panel" activity={id} /></div>}
        </div>)}
        {state.phase === 'ready' && surface && state.lastCommandError && <div className="inline-alert" role="alert">{state.lastCommandError}</div>}
        {state.phase === 'ready' && surface?.notices.filter((notice) => shown === 'learn' || notice.id === 'notice.last-export').map((n) => <section key={n.id} className={`notice-card notice-card--${n.severity}`} role={n.severity === 'error' ? 'alert' : 'status'}><Pill tone={n.severity === 'error' ? 'bad' : n.severity === 'warning' ? 'warn' : 'neutral'}>{n.severity === 'error' ? '需要处理' : n.severity === 'warning' ? '等待中' : '提示'}</Pill><h2>{n.title}</h2><p>{n.message}</p>{n.recoveryCommandId && <Button variant="secondary" onClick={() => void client.run(n.recoveryCommandId!)}>尝试恢复</Button>}</section>)}
      </main>
    </div>
    <div className="shell__controls"><CommandFooterSlot /></div>
    <ContributionSlot slot="terminal-dock" />
    <ContributionSlot slot="overlay" />
    {state.phase === 'ready' && !state.connected && <div className="reconnect-banner" role="status"><Spinner /> 连接暂时中断，正在重新接上…</div>}
  </div>;
}
export const shellModule: ClientModule = { manifest, components: {}, activate: () => {} };
export { ShellFrame as default };