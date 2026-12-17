// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExperimentObservation, Operation, SurfaceSnapshot } from '@lms/contracts';
import type { LearningTransport, RpcResponse } from '@lms/protocol';
import { emptySurface, LearningClient } from '@lms/frontend-runtime';
import { LearningProvider, type ModuleComponentProps } from '@lms/frontend-runtime/react';
import { experimentInspectorModule, ExperimentInspector, ExperimentInspectorView, type ExperimentInspectorProps } from './index.tsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
type Event = { type: 'snapshot'; surface: SurfaceSnapshot } | { type: 'operation'; operation: Operation };
type OperationView = ExperimentInspectorProps & { operations: Operation[]; pendingCommandIds: string[] };
const snapshot = (observation?: ExperimentObservation): SurfaceSnapshot => ({ ...emptySurface(), revision: 3, contributions: [experimentInspectorModule.manifest.contributions[0]!], ...(observation ? { observation } : {}) });
const observed = (): ExperimentObservation => ({ schemaVersion: 1, observedAt: '2026-12-17T11:48:00.000Z', source: 'probe', explorationDir: '/repo/实验', directory: { dir: '/repo/实验', exists: true, entries: [{ name: 'a_very_long_measurement_without_spaces_or_slashes_and_linux_source.c', kind: 'file', sizeBytes: 2048 }, { name: '中文目录', kind: 'directory' }, { name: 'latest.log', kind: 'symlink', sizeBytes: 0 }] }, focus: { kind: 'operation', operationId: 'op.observe', title: '观察当前试验目标：进程与文件', objective: '核对进程运行后的实际目录与工具探测结果。', action: 'observing' }, tools: [{ tool: 'gdb', status: 'available', version: 'GNU gdb 15.0' }, { tool: 'adb', status: 'unavailable', reason: '未找到 adb', probeCommand: ['adb', 'version'] }] });
const operation = (overrides: Partial<Operation> = {}): Operation => ({ id: 'op.observe', commandId: 'experiment.observe', invocationId: 'inv-test-001', title: '检查试验目录', status: 'running', message: '实际运行输出第一行', startedAt: '2026-12-17T11:48:00.000Z', updatedAt: '2026-12-17T11:48:01.000Z', ...overrides });

class FixtureTransport implements LearningTransport {
  readonly surfaceData: SurfaceSnapshot; reveal?: () => void; revealForOperation?: (op: Operation) => void; received: unknown[] = [];
  constructor(data: SurfaceSnapshot) { this.surfaceData = structuredClone(data); }
  async bootstrap() { return { protocolVersion: 1 as const, engineVersion: 'test', workspaceName: 'local-test', token: 'placeholder-token' }; }
  async surface() { return structuredClone(this.surfaceData); }
  subscribe(listener: (event: Event) => void) { this.reveal = () => listener({ type: 'snapshot', surface: structuredClone(this.surfaceData) }); return () => { this.reveal = undefined; }; }

  observeReply?: ExperimentObservation | null; observePending?: Promise<ExperimentObservation | null>; observeCalls = 0;
  async invoke(): Promise<RpcResponse> { throw new Error('Unexpected command'); }
  observeExperiment(): Awaited<ReturnType<NonNullable<LearningTransport['observeExperiment']>>> { this.observeCalls++; if (this.observePending) return this.observePending; return this.observeReply as NonNullable<Awaited<ReturnType<NonNullable<LearningTransport['observeExperiment']>>>>; }
  async diagnostics(): ReturnType<LearningTransport['diagnostics']> { throw new Error('Diagnostics not used'); } async environment(): ReturnType<LearningTransport['environment']> { throw new Error('Environment not used'); }
  async listTerminals() { return { sessions: [] }; } async createTerminal(): ReturnType<LearningTransport['createTerminal']> { throw new Error('Terminal not used'); }
  async terminalOutput(): ReturnType<LearningTransport['terminalOutput']> { throw new Error('Terminal not used'); } async terminalInput() { return { accepted: false }; } async closeTerminal() { return { closed: false }; }
}
async function mount(data: SurfaceSnapshot) {
  const transport = new FixtureTransport(data);
  vi.spyOn(transport, 'subscribe').mockImplementation((listener) => { transport.revealForOperation = (op) => listener({ type: 'operation', operation: structuredClone(op) }); return () => {}; });
  const client = new LearningClient(transport);
  const observeExperiment = vi.spyOn(transport, 'observeExperiment');
  await client.start();
  client.registerModule(experimentInspectorModule);
  await waitFor(() => expect(transport.revealForOperation).toBeTypeOf('function'));
  const view = render(<LearningProvider client={client}><ExperimentInspector /></LearningProvider>);
  const root = await screen.findByRole('region', { name: '运行与观察' });
  return { client, transport: transport as FixtureTransport & { revealForOperation: (event: Operation) => void }, observeExperiment, root, view };
}
const observeButton = () => screen.getByRole('button', { name: '开始观察' });

const pure = (client?: Omit<ModuleComponentProps,'client'>['client'], observation = observed(), extra: Partial<OperationView> = {}) => render(<ExperimentInspectorView client={client as ModuleComponentProps['client']} surface={snapshot(observation)} operations={[]} pendingCommandIds={[]} {...extra} />);
const makeRender = (client?: ModuleComponentProps['client']) => (next: SurfaceSnapshot, action?: () => Promise<unknown>) => render(<ExperimentInspectorView client={client} surface={next} refreshObservation={action} operations={[]} pendingCommandIds={[]} />);

describe('experiment inspector', () => {
  it('registers in the primary slot, defers observation and starts with neutral real-client state', async () => {
    const { transport, observeExperiment, root } = await mount(snapshot());
    expect(observeExperiment).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '开始观察' })).toHaveProperty('disabled', false);
    expect(within(root).getByText(/尚未观察/)).toBeTruthy();
    expect(within(root).getByText('尚无可查看的文件观察。')).toBeTruthy();
    expect(within(root).getByText('尚无工具探测记录。')).toBeTruthy();
    expect(within(root).getByText('尚无运行或排队的操作。')).toBeTruthy();
    expect(root.querySelectorAll('input,textarea,[contenteditable=true]')).toHaveLength(0);
    expect(screen.getAllByRole('button').map((node) => node.textContent)).toEqual(['开始观察']);
    expect(screen.queryByText(/hello\.c|makefile|main\.c/i)).toBeNull();
    pure();
    expect(screen.getAllByRole('region', { name: '运行与观察' })[0]?.getAttribute('aria-labelledby')).toBe('inspector-title');
  });

  it('distinguishes no directory observation, latest path without a probe, absent and empty directories, and truncation', () => {
    const baseline = observed();
    const { rerender } = pure(undefined, { ...baseline, explorationDir: '/probe', directory: undefined });
    const files = screen.getByRole('region', { name: '文件与工作目录' });
    expect(within(files).getByText('最近目录')).toBeTruthy();
    expect(within(files).getByText('/probe')).toBeTruthy();
    expect(within(files).getByText(/尚无目录探测结果/)).toBeTruthy();
    expect(files.querySelectorAll('.inspector__file')).toHaveLength(0);
    const view = (observation: ExperimentObservation) => <ExperimentInspectorView {...({ client: { observeExperiment: vi.fn() } as unknown as ModuleComponentProps['client'], surface: snapshot(observation), operations: [], pendingCommandIds: [] })} />;
    rerender(view({ ...baseline, directory: { ...baseline.directory!, exists: false, entries: [] } }));
    expect(screen.getByText('目录不存在。')).toBeTruthy();
    expect(screen.queryByText('目录为空。')).toBeNull();
    rerender(view({ ...baseline, directory: { ...baseline.directory!, entries: [] } }));
    expect(screen.getByText('目录为空。')).toBeTruthy();
    rerender(view({ ...baseline, directory: { dir: '/repo/实验', exists: true, entries: Array.from({ length: 10000 }, (_, index) => ({ name: `entry-${index}`, kind: 'file' as const })) } }));
    expect(screen.getByText(/达到 10,000 项上限/)).toBeTruthy();
    expect(screen.getByText(/列表可能有截断/)).toBeTruthy();
  });

  it('shows the four tool statuses, only returned versions and reasons, empty arrays and missing focus fields', () => {
    const base = observed();
    const { rerender } = pure(undefined, { ...base, focus: undefined, tools: [] });
    expect(screen.getByText('本次观察未返回当前焦点。')).toBeTruthy();
    expect(screen.getByText('尚无工具探测记录。')).toBeTruthy();
    const other = observed();
    other.focus = { kind: 'learn', courseId: 'course.test', action: 'waiting' };
    other.tools = [{ tool: 'gdb', status: 'available' }, { tool: 'adb', status: 'unavailable' }, { tool: 'gdbserver', status: 'unknown' }, { tool: 'probe', status: 'error', reason: '无响应' }];
    const toolsView = (data: ExperimentObservation) => <ExperimentInspectorView {...({ client: { observeExperiment: vi.fn() } as unknown as ModuleComponentProps['client'], surface: snapshot(data), operations: [], pendingCommandIds: [] })} />;
    rerender(toolsView(other));
    expect(Array.from(screen.getByRole('list', { name: '工具可用性' }).querySelectorAll('.inspector__state')).map((node) => node.textContent)).toEqual(['可用', '不可用', '未知', '探测出错']);
    expect(screen.queryByText('版本')).toBeNull();
    expect(screen.getByText('无响应')).toBeTruthy();
    expect(screen.getByRole('region', { name: '当前实验' }).textContent).toContain('学习');
    expect(screen.getByRole('region', { name: '当前实验' }).textContent).toContain('等待中');
    expect(screen.getByRole('region', { name: '当前实验' }).textContent).toContain('标题未返回');
    expect(screen.getByRole('region', { name: '当前实验' }).textContent).toContain('目标未返回');
  });

  it('calls the actual client observeExperiment and displays returned snapshot and initial and appended operation messages', async () => {
    const { client, transport, observeExperiment, root } = await mount(snapshot());
    const later = observed();
    later.observedAt = '2026-12-17T11:52:00.000Z';
    later.directory!.entries.push({ name: 'newly_observed.log', kind: 'file', sizeBytes: 38 });
    transport.observeReply = later;
    fireEvent.click(screen.getByRole('button', { name: '开始观察' }));
    await waitFor(() => expect(within(root).getByRole('region', { name: '当前实验' }).querySelector('time')?.dateTime).toBe(later.observedAt));
    expect(observeExperiment).toHaveBeenCalledTimes(1);
    expect(observeExperiment).toHaveBeenCalledWith();
    expect(within(root).getByText('newly_observed.log')).toBeTruthy();
    expect(observeExperiment.mock.contexts).toEqual([transport]);
    expect(transport.received).toHaveLength(0);
    const first = operation();
    await act(async () => { transport.revealForOperation!(first); });
    const output = screen.getByLabelText('检查试验目录 实时输出');
    expect(output.textContent).toBe('实际运行输出第一行');
    expect(within(root).getByText('运行中')).toBeTruthy();
    await act(async () => { transport.revealForOperation!({ ...first, message: first.message + '\n真实追加行', updatedAt: '2026-12-17T11:48:03.000Z' }); });
    expect(screen.getByLabelText('检查试验目录 实时输出').textContent).toBe('实际运行输出第一行\n真实追加行');
    expect(screen.getByText('本区展示工具的安装可用性，以及调试或设备工具的探测结果。')).toBeTruthy();
    expect(client.getState().surface?.observation?.directory?.entries).toHaveLength(4);
    expect(root.querySelectorAll('[data-observer-section]')).toHaveLength(4);
  });

  it('holds current observation while a refresh is pending, ignores a double click, and shows a rejected request', async () => {
    let finish!: (result: ExperimentObservation | null) => void; const next = new Promise<ExperimentObservation | null>((resolve) => { finish = resolve; });
    const request = vi.fn<() => Promise<ExperimentObservation | null>>()
      .mockImplementationOnce(() => next)
      .mockRejectedValueOnce(new Error('读取超时'))
      .mockResolvedValueOnce(null);
    const view = render(<ExperimentInspectorView surface={snapshot(observed())} operations={[]} pendingCommandIds={[]} refreshObservation={request} />);
    const before = within(view.container).getByRole('region', { name: '当前实验' }).innerHTML;
    const button = within(view.container).getByRole('button', { name: '更新观察' }); fireEvent.click(button);
    const pending = within(view.container).getByRole('button', { name: '正在更新观察…' }); expect(pending).toHaveProperty('disabled', true);
    fireEvent.click(pending); expect(request).toHaveBeenCalledTimes(1); expect(within(view.container).getByRole('region', { name: '当前实验' }).innerHTML).toBe(before);
    await act(async () => { finish(null); }); expect(within(view.container).queryByRole('alert')).toBeNull(); expect(within(view.container).getByRole('region', { name: '当前实验' }).innerHTML).toBe(before);
    fireEvent.click(within(view.container).getByRole('button', { name: '更新观察' }));
    expect((await within(view.container).findByRole('alert')).textContent).toContain('读取超时'); expect(within(view.container).getByRole('region', { name: '当前实验' }).innerHTML).toBe(before);
    fireEvent.click(within(view.container).getByRole('button', { name: '更新观察' })); await waitFor(() => expect(within(view.container).queryByRole('alert')).toBeNull()); expect(within(view.container).getByRole('button', { name: '更新观察' })).toHaveProperty('disabled', false);
  });
  it('exposes failed native client polls through runtime observationError and lets the button retry', async () => {
    const { client, transport } = await mount(snapshot());
    transport.observePending = Promise.reject(new Error('实际观察通道断开'));
    fireEvent.click(screen.getByRole('button', { name: '开始观察' }));
    expect((await screen.findByRole('alert')).textContent).toContain('实际观察通道断开');
    await waitFor(() => expect(screen.getByRole('button', { name: '开始观察' })).toHaveProperty('disabled', false));
    transport.observePending = undefined; transport.observeReply = observed();
    fireEvent.click(screen.getByRole('button', { name: '开始观察' }));
    expect(await screen.findByRole('heading', { level: 4, name: /观察当前试验目标/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(client.getState().surface?.lesson).toBeNull();
  });
});
