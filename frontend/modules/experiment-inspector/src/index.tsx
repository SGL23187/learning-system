import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ExperimentObservation, FrontendModuleManifest, Operation, SurfaceSnapshot } from '@lms/contracts';
import type { ClientModule, ModuleComponentProps } from '@lms/frontend-runtime/react';
import { useLearning } from '@lms/frontend-runtime/react';
import { Button, Spinner } from '@lms/ui-kit';
import './styles.css';

export type ExperimentInspectorProps = Partial<Omit<ModuleComponentProps, 'surface'>> & {
  /** Explicit host snapshot override, including null before the first state load. */
  surface?: SurfaceSnapshot | null;
  /** Standalone/custom-host surface; registration reads the LearningProvider live projection. */
  observationSurface?: SurfaceSnapshot;
  /** A test or host adapter may supply the explicit observe action. */
  refreshObservation?: () => Promise<unknown>;
};
const contributions = [{ id: 'experiment.inspector', moduleId: 'frontend.experiment-inspector', slot: 'primary' as const, componentKey: 'ExperimentInspector', requiresRevealKey: 'ui.lab' as const, order: 100, labelKey: '实验' }];
const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'frontend.experiment-inspector', version: '0.1.0', title: '实验观察', engineRange: '^0.1.0', requiresCapabilities: [], contributions };

const KIND: Record<FocusKind, string> = { learn: '学习', lab: '实验', operation: '操作' };
type FocusAction = NonNullable<NonNullable<ExperimentObservation['focus']>['action']>;
type FocusKind = NonNullable<ExperimentObservation['focus']>['kind'];
const FOCUS_ACTION: Record<FocusAction, string> = { reading: '阅读中', observing: '观察中', checking: '检查中', running: '运行中', waiting: '等待中', succeeded: '已完成', failed: '遇到错误' };
const TOOL_STATUS: Record<string, string> = { available: '可用', unavailable: '不可用', unknown: '未知', error: '探测出错' };
const FILE_KIND: Record<string, string> = { file: '文件', directory: '目录', symlink: '符号链接', other: '其他' };
const SOURCE: Record<ExperimentObservation['source'], string> = { workspace: '工作目录', lesson: '学习内容', lab: '学习操作', terminal: '终端', probe: '状态探测' };
const SOURCE_TOOL = /[\u0000-\u001f\u007f]/;
const formatSize = (bytes: number) => `${bytes.toLocaleString('en-US')} 字节`;
const formatTime = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : `${date.toLocaleDateString('zh-CN')} ${date.toLocaleTimeString('zh-CN', { hour12: false })}`; };

function Panel({ id, title, meta, children }: { id: string; title: string; meta?: ReactNode; children: ReactNode }) {
  return <section className="inspector__panel" aria-labelledby={`inspector-${id}`} data-observer-section={id}>
    <header className="inspector__panel-head"><h3 id={`inspector-${id}`}>{title}</h3>{meta ? <span className="inspector__meta">{meta}</span> : null}</header>
    {children}
  </section>;
}

function Directory({ observation }: { observation?: ExperimentObservation }) {
  const directory = observation?.directory;
  if (!observation) {
    return <Panel id="files" title="文件与工作目录"><p className="inspector__empty">尚无可查看的文件观察。</p></Panel>;
  }
  return <Panel id="files" title="文件与工作目录" meta={directory ? `${directory.entries.length} 项` : undefined}>
    {directory?.dir ? <div className="inspector__path"><span className="inspector__path-key">当前目录</span><code>{directory.dir}</code></div>
      : observation.explorationDir ? <div className="inspector__path"><span className="inspector__path-key">最近目录</span><code>{observation.explorationDir}</code><p className="inspector__hint">尚无目录探测结果。</p></div>
        : <p className="inspector__empty">尚无目录探测结果。</p>}
    {directory && !directory.exists ? <p className="inspector__empty">目录不存在。</p> : null}
    {directory?.exists && directory.entries.length === 0 ? <p className="inspector__empty">目录为空。</p> : null}
    {directory?.exists && directory.entries.length > 0 ? <ul className="inspector__files" aria-label="目录条目">{directory.entries.map((entry, index) => <li className="inspector__file" key={`${index}:${entry.name}`} data-entry-kind={entry.kind}>
      <span className={`inspector__glyph inspector__glyph--${entry.kind}`} aria-hidden="true" />
      <span className="inspector__file-name">{entry.name}</span><span className="inspector__file-kind">{FILE_KIND[entry.kind] ?? entry.kind}</span><span className="inspector__file-size">{entry.sizeBytes === undefined ? '大小未返回' : formatSize(entry.sizeBytes)}</span>
    </li>)}</ul> : null}
    {directory && directory.entries.length >= 10000 ? <p className="inspector__footnote">已返回 {formatSize(directory.entries.length)}，结果达到 10,000 项上限，列表可能有截断。</p> : null}
  </Panel>;
}

function Tools({ observation }: { observation?: ExperimentObservation }) {
  const tools = observation?.tools;
  return <Panel id="tools" title="工具与调试器" meta={tools && tools.length > 0 ? `${tools.length} 项` : undefined}>
    <p className="inspector__description">本区展示工具的安装可用性，以及调试或设备工具的探测结果。</p>
    {tools && tools.length > 0 ? <ul className="inspector__tools" aria-label="工具可用性">{tools.map((tool) => <li key={tool.tool} className="inspector__tool" data-tool={tool.tool} data-tool-status={tool.status}>
      <div className="inspector__tool-row"><code className="inspector__tool-name">{tool.tool}</code><span className={`inspector__state inspector__state--${tool.status}`}>{TOOL_STATUS[tool.status] ?? tool.status}</span></div>
      {tool.version ? <p className="inspector__version"><span>版本</span><code>{tool.version}</code></p> : null}
      {tool.reason ? <p className="inspector__reason">{tool.reason}</p> : null}
      {tool.probeCommand?.length ? <div className="inspector__probe"><span>探测命令</span><code>{tool.probeCommand.map((arg, index) => <span key={index} className="inspector__arg">{index === 0 ? '' : ' '}{arg}</span>)}</code></div> : null}
    </li>)}</ul> : <p className="inspector__empty">尚无工具探测记录。</p>}
  </Panel>;
}

function LiveOperations({ operations, pendingCommandIds, finishedIds }: { operations: Operation[]; pendingCommandIds: string[]; finishedIds: string[] }) {
  const activeIds = operations.map((operation) => operation.id);
  const liveOutput = useRef<Record<string, HTMLPreElement | null>>({});
  const latestText = JSON.stringify(operations.map((operation) => [operation.id, operation.status, operation.message ?? '']));
  useEffect(() => { for (const operation of operations) { const pre = liveOutput.current[operation.id]; if (pre && operation.message) pre.scrollTop = pre.scrollHeight; } }, [latestText]);
  return <Panel id="operations" title="实时运行状态" meta={operations.length > 0 ? `${operations.length} 项活动` : undefined}>
    <p className="inspector__description">来自学习状态的操作消息。下方的运行记录用于查看执行过程。</p>
    {pendingCommandIds.length > 0 ? <p className="inspector__pending"><Spinner label="命令请求正在发送" /><span>命令请求已发起：{pendingCommandIds.map((id, index) => <span key={`${index}:${id}`}>{index > 0 ? '、' : ''}<code>{id}</code></span>)}</span></p> : null}
    {operations.length > 0 ? <ul className="inspector__operations" aria-label="正在运行的操作">{operations.map((operation, index) => { const running = operation.status === 'running'; return <li key={`${index}:${operation.id}:${operation.status}`} className="inspector__operation" data-operation-status={operation.status}>
      <header className="inspector__operation-head"><span className="inspector__op-status">{running ? '运行中' : '排队中'}</span><h4>{operation.title}</h4></header>
      <p className="inspector__command-id">{operation.id}</p>
      {finishedIds.includes(operation.id) && operation.message ? <p className="inspector__follow">本次运行已结束，保留最后收到的输出。</p> : null}
      {operation.message ? <div className="inspector__output-wrap"><pre className="inspector__output" ref={(node) => { liveOutput.current[operation.id] = node; }} tabIndex={0} aria-label={`${operation.title} 实时输出`}>{operation.message}</pre><p className="inspector__follow">{SOURCE_TOOL.test(operation.message) ? '最新输出在文末。下方显示学习宿主返回的原文。' : '最新输出在末尾，内容随学习宿主返回更新。'}</p></div> : <p className="inspector__empty">该操作尚未返回消息。</p>}
    </li>; })}</ul> : !pendingCommandIds.length ? <p className="inspector__empty">尚无运行或排队的操作。</p> : null}
  </Panel>;
}

export function ExperimentInspector(props: ExperimentInspectorProps) {
  const learning = useLearning();
  const observationSurface = props.observationSurface ?? props.surface ?? learning.state.surface;
  return <ExperimentInspectorView client={props.client ?? learning.client} surface={observationSurface} operations={learning.state.surface?.operations ?? []} pendingCommandIds={learning.state.pendingCommandIds} refreshObservation={props.refreshObservation} clientObserving={learning.state.observingExperiment ?? false} clientError={props.client ? null : learning.state.observationError ?? null} />;
}
/** Explicit projection for a custom host and hook-only tests; no automatic API request on mount. */
type ProjectionProps = ExperimentInspectorProps & { operations: Operation[]; pendingCommandIds: string[]; clientObserving?: boolean; clientError?: string | null };
export function ExperimentInspectorView({ client: providedClient, surface, observationSurface: explicitSurface, operations, pendingCommandIds, refreshObservation, clientObserving = false, clientError = null }: ProjectionProps) {
  const observation = explicitSurface !== undefined ? explicitSurface?.observation : surface?.observation;
  const [observing, setObserving] = useState(false);
  const [observeError, setObserveError] = useState<string | null>(null);
  const [finishedEarlier, setFinishedEarlier] = useState<string[]>([]);
  const sawRunning = useRef(new Set<string>());
  useEffect(() => { const ids = new Set(operations.map((operation) => operation.id)); const completed = [...sawRunning.current].filter((id) => !ids.has(id)); if (completed.length) setFinishedEarlier((previous) => Array.from(new Set([...previous, ...completed]))); sawRunning.current = new Set(operations.map((operation) => operation.id)); }, [operations]);
  const mounted = useRef(false);
  const active = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const refresh = useCallback(async () => {
    if (clientObserving || active.current) return;
    active.current = true;
    if (mounted.current) { setObserving(true); setObserveError(null); }
    try {
      if (refreshObservation) await refreshObservation();
      else if (providedClient) await providedClient.observeExperiment();
      else setObserveError('客户端尚未提供观察通道。');
    } catch (cause) {
      if (mounted.current) setObserveError(cause instanceof Error ? cause.message || '观察请求失败。' : typeof cause === 'string' && cause ? cause : '观察请求失败。');
    } finally {
      active.current = false;
      if (mounted.current) setObserving(false);
    }
  }, [providedClient, refreshObservation, clientObserving]);
  const loading = observing || clientObserving;
  const error = observeError ?? clientError;
  const focus = observation?.focus;
  return <section className="inspector" aria-labelledby="inspector-title" data-observation-source={observation?.source} data-observing={loading}>
    <header className="inspector__bar">
      <div className="inspector__heading"><span className="inspector__eyebrow">实验</span><h2 id="inspector-title">运行与观察</h2></div>
      <div className="inspector__controls"><span className="inspector__role">只读观察面板</span><Button type="button" variant="secondary" disabled={loading} aria-busy={loading} onClick={() => void refresh()}>{loading ? '正在更新观察…' : observation ? '更新观察' : '开始观察'}</Button></div>
    </header>
    {loading ? <p className="inspector__notice inspector__notice--loading" role="status"><Spinner label="正在获取实时观察" />正在获取实时观察，等待学习宿主返回。</p> : null}
    {error ? <p className="inspector__notice inspector__notice--error" role="alert">观察请求未成功：{error}</p> : null}
    {observation && observation.tools && observation.tools.some((tool) => tool.status === 'unknown' && /WSL 未知|观察已取消/.test(tool.reason ?? '')) ? <p className="inspector__hint">暂时没有取得 Linux 环境状态，目录和调试工具保持未知；可稍后更新观察。</p> : null}
    <Panel id="current" title="当前实验" meta={observation ? `${SOURCE[observation.source]} 来源` : undefined}>
      {!observation ? <p className="inspector__empty">尚未观察。点击「开始观察」，读取当前实验的目录、工具和焦点状态。</p> : !focus ? <p className="inspector__empty">本次观察未返回当前焦点。</p> : <>
        <div className="inspector__focus">
          <div className="inspector__focus-tags"><span className="inspector__kind">{KIND[focus.kind]}</span><span className={`inspector__state inspector__state--${focus.action ?? 'unknown'}`}>{focus.action ? FOCUS_ACTION[focus.action] ?? '状态未定义' : '未返回当前状态'}</span></div>
          <h4 className="inspector__focus-title">{focus.title ?? '标题未返回'}</h4>
          <div className="inspector__objective"><span>目标</span><p>{focus.objective ?? '目标未返回'}</p></div>
        </div>
      </>}
      {observation ? <p className="inspector__observed-at">观察时间 <time dateTime={observation.observedAt}>{formatTime(observation.observedAt)}</time></p> : null}
    </Panel>
    {observation ? <div className="inspector__body"><Directory observation={observation} /><Tools observation={observation} /></div> : <div className="inspector__body"><Directory /><Tools /></div>}
    <LiveOperations operations={operations.filter((operation) => operation.status === 'running' || operation.status === 'queued')} pendingCommandIds={pendingCommandIds} finishedIds={finishedEarlier} />
  </section>;
}
export const experimentInspectorModule: ClientModule = { manifest, components: { ExperimentInspector }, activate: () => {} };
export default ExperimentInspector;