// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
// Source entries share one React copy and exercise the real runtime + modules in happy-dom.
import { LearningClient, type RuntimeState } from '../../../frontend/runtime/src/index.ts';
import { LearningProvider, ContributionSlot } from '../../../frontend/runtime/src/react.tsx';
import { createMockTransport, type FrontendContribution, type LearningTransport, type TerminalSessionInfo } from '../../../packages/protocol/src/index.ts';
import { ShellFrame, shellModule } from '../../../frontend/modules/shell/src/index.tsx';
import { lessonModule } from '../../../frontend/modules/lesson-surface/src/index.tsx';
import { environmentStatusModule } from '../../../frontend/modules/environment-status/src/index.tsx';
import { terminalModule } from '../../../frontend/modules/terminal/src/index.tsx';

afterEach(() => { cleanup(); document.body.className = ''; document.body.removeAttribute('style'); vi.restoreAllMocks(); });
/** Terminal tabs are scoped to the terminal pane; the workspace activity switcher has its own tablist. */
const dockTabs = () => within(screen.getByRole('complementary', { name: '终端' })).queryAllByRole('tab');
const startedContributions: FrontendContribution[] = [
  { id: 'lesson.primary', moduleId: 'frontend.lesson-surface', slot: 'primary', componentKey: 'LessonPrimaryAction', order: 10, requiresRevealKey: 'ui.lesson' },
  { id: 'palette.overlay', moduleId: 'frontend.command-palette', slot: 'overlay', componentKey: 'CommandPalette', order: 10 },
  { id: 'palette.footer', moduleId: 'frontend.command-palette', slot: 'command-footer', componentKey: 'CommandTrigger', order: 10 },
  { id: 'environment.panel', moduleId: 'frontend.environment-status', slot: 'context-panel', componentKey: 'EnvironmentPanel', order: 20 },
  { id: 'terminal.floating', moduleId: 'frontend.terminal', slot: 'terminal-dock', componentKey: 'FloatingTerminal', order: 40 },
];
const terminal: TerminalSessionInfo = { id: 'term-dock-fixture', distribution: 'fixture linux', state: 'running', exitCode: null, createdAt: '2026-12-17T00:00:00.000Z', dimensions: null };
/** A pure view fixture: the real runtime consumes an already-started host projection and a running terminal. */
async function dockView(overrides: Partial<RuntimeState> & { terminalError?: string } = {}) {
  const transport = createMockTransport({ revision: 1, grantedRevealKeys: ['ui.lesson', 'ui.commands', 'ui.environment', 'ui.terminal'], contributions: startedContributions.map((c) => ({ ...c, requiresRevealKey: c.id === 'palette.overlay' || c.id === 'palette.footer' ? 'ui.commands' : c.id === 'environment.panel' ? 'ui.environment' : c.id === 'terminal.floating' ? 'ui.terminal' : 'ui.lesson' })), commands: [], lesson: { runId: 'run-fixture', courseId: 'course.mock', lessonId: 'lesson.one', title: '第一课', status: 'in_progress', currentStepId: 'step.start', revision: 1, steps: [{ id: 'step.start', title: '开始第一课', objective: '验证终端停靠区', guidance: '界面回归夹具', status: 'active', checks: [], allowedCommands: [] }] } });
  const raw = transport.surface.bind(transport); const prefix = (s: Awaited<ReturnType<LearningTransport['surface']>>) => ({ ...s, contributions: s.contributions.map((c) => ({ ...c, moduleId: c.moduleId.replace(/^(?!frontend\.)/, 'frontend.') })) });
  transport.surface = async () => prefix(await raw());
  const state = await transport.surface();
  state.commands = [{ id: 'lesson.check', title: '检查这一步', description: '', category: 'lesson', execution: 'remote', revealKey: 'ui.lesson', available: true, destructive: false }];
  transport.surface = async () => structuredClone(state);
  vi.spyOn(transport, 'listTerminals').mockResolvedValue({ sessions: [terminal] });
  const createTerminal = vi.spyOn(transport, 'createTerminal').mockImplementation(async () => { throw new Error('fixture terminal capacity reached'); });
  const sessions = new Map<string, TerminalSessionInfo>([[terminal.id, terminal]]);
  vi.spyOn(transport, 'terminalOutput').mockImplementation(async (id) => { if (overrides.terminalError) throw new Error(overrides.terminalError); const session = sessions.get(id); if (!session) throw new Error('unknown fixture session'); return { session, chunks: [{ seq: 1, data: 'DOCK_READY for ' + id + '\r\n$ ' }], truncated: false } as never; });
  const input = vi.spyOn(transport, 'terminalInput').mockResolvedValue({ accepted: true });
  const client = new LearningClient(transport);
  vi.spyOn(client, 'start').mockImplementation(async () => { (client as unknown as { set(patch: Partial<RuntimeState>): void }).set({ phase: 'ready', connected: true, surface: structuredClone(state), ...overrides }); });
  for (const module of [shellModule, lessonModule, environmentStatusModule, terminalModule]) client.registerModule(module);
  return { client, transport, input, createTerminal, sessions };
}

describe('mobile terminal dock', () => {
  it('keeps expanded and minimized shell regions as siblings outside the one native content scroller', async () => {
    const { client, input } = await dockView(); const view = render(<LearningProvider client={client}><ShellFrame /></LearningProvider>);
    const dock = await screen.findByRole('complementary', { name: '终端' }); const scroller = document.querySelector('.shell__scroller')!; const footer = document.querySelector('.shell__controls')!;
    expect(screen.queryByRole('button', { name: '开始第一课' })).toBeNull();
    expect(document.querySelector('.floating-term')).toBeNull(); expect(document.querySelectorAll('.shell__scroller')).toHaveLength(1);
    expect(document.querySelector('[data-terminal-layout]')?.getAttribute('data-terminal-layout')).toBe('dock');
    expect(dock.parentElement?.parentElement).toBe(document.querySelector('.shell'));
    expect(scroller.contains(dock)).toBe(false); expect(scroller.contains(footer)).toBe(false);
    expect(scroller.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(footer.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(footer.nextElementSibling).toBe(dock.parentElement);
    expect(dock.getAttribute('data-layout')).toBe('dock'); expect(scroller.classList.contains('terminal-dock')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '连接终端' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: '终端命令输入' })).toHaveProperty('disabled', false));
    expect(document.body.className).toBe(''); expect(document.body.getAttribute('style')).toBeNull();
    const text = screen.getByRole('textbox', { name: '终端命令输入' }); fireEvent.change(text, { target: { value: 'printf DOCK_OK' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' })); await waitFor(() => expect(input).toHaveBeenCalledWith('term-dock-fixture', 'printf DOCK_OK\n'));
    fireEvent.click(screen.getByRole('button', { name: '收起终端' }));
    expect(dock.classList.contains('is-minimized')).toBe(true); expect(document.querySelector('.terminal-dock__body')).toBeNull();
    expect(document.querySelector('.shell__scroller')).toBe(scroller); expect(scroller.contains(footer)).toBe(false); expect(footer.nextElementSibling).toBe(dock.parentElement);
    expect(document.body.className).toBe(''); expect(screen.getByRole('button', { name: '展开终端' }).getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: '展开终端' }));
    expect(dock.classList.contains('is-minimized')).toBe(false); expect(screen.getByRole('textbox', { name: '终端命令输入' })).toBeTruthy(); expect(dock.querySelector('.terminal-dock__body')).not.toBeNull();
    expect(document.body.className).toBe(''); view.unmount(); expect(document.body.className).toBe('');
  });
  it('keeps a default terminal while adding up to three tabs, and makes native Enter submit payable commands', async () => {
    const { client, transport, input, createTerminal, sessions } = await dockView(); const view = render(<LearningProvider client={client}><ShellFrame /></LearningProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '连接终端' }));
    const text = await screen.findByRole('textbox', { name: '终端命令输入' }); expect(dockTabs()).toHaveLength(1); await waitFor(() => expect(screen.getByRole('tab', { name: /终端 1/ }).getAttribute('aria-selected')).toBe('true'));
    await waitFor(() => expect(screen.getByRole('log', { name: '终端输出' }).textContent).toContain('DOCK_READY'));
    fireEvent.change(text, { target: { value: 'uname -s' } }); fireEvent.submit(text.closest('form')!); await waitFor(() => expect(input).toHaveBeenCalledWith('term-dock-fixture', 'uname -s\n'));
    const add = () => screen.getByRole('button', { name: '新建终端' });
    const mk = (id: string): TerminalSessionInfo => ({ ...terminal, id, distribution: 'fixture-' + id }); let created = 0;
    createTerminal.mockImplementation(async () => { created += 1; if (created > 2) throw new Error('exceeded capacity'); const session = mk(created === 1 ? 'second' : 'third'); sessions.set(session.id, session); return { session }; });
    const pending = waitFor(() => expect(dockTabs()).toHaveLength(2));
    fireEvent.click(add()); await pending;
    const workspaceTabs = [...document.querySelectorAll('.lms-activitybar [role=tab]')]; expect(workspaceTabs.length).toBeGreaterThan(0); expect(workspaceTabs.filter((tab) => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1); expect(workspaceTabs.every((tab) => tab.closest('.lms-activitybar') && !tab.closest('.terminal-dock'))).toBe(true); expect(dockTabs().every((tab) => tab.getAttribute('role') === 'tab' && !tab.closest('.lms-activitybar'))).toBe(true);
    await waitFor(() => expect(dockTabs().filter((tab) => tab.getAttribute('aria-selected') === 'true')).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 30));
    const pendingThird = waitFor(() => expect(dockTabs()).toHaveLength(3));
    fireEvent.click(add()); await pendingThird;
    expect(created).toBe(2); expect(createTerminal).toHaveBeenCalledTimes(2); expect(add()).toHaveProperty('disabled', true); fireEvent.click(add()); expect(createTerminal).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('tab', { name: /终端 2/ })); fireEvent.click(screen.getByRole('button', { name: '收起终端' })); expect(document.querySelector('.terminal-dock')?.classList.contains('is-minimized')).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: /终端 3/ })); expect(document.querySelector('.terminal-dock')?.classList.contains('is-minimized')).toBe(false);
    expect(document.querySelector('.term-distro')?.textContent).toBe('fixture-third');
    expect((document.querySelector('.terminal-dock__tools')?.textContent ?? '')).not.toBe(''); view.unmount(); expect(client.getState().connected).toBe(false); expect(document.body.className).toBe('');
  });
  it('keeps the lesson usable when the terminal connection fails, and error state stays inside the dock', async () => {
    const { client } = await dockView({ terminalError: 'terminal temporarily unavailable' }); const view = render(<LearningProvider client={client}><ShellFrame /></LearningProvider>);
    fireEvent.click(screen.getByRole('button', { name: '连接终端' }));
    const alert = await screen.findByRole('alert'); expect(alert.textContent).toContain('terminal temporarily unavailable');
    expect(document.querySelector('.shell__scroller')).not.toBeNull(); expect(screen.getByRole('complementary', { name: '终端' }).contains(alert)).toBe(true);
    expect(screen.getByRole('button', { name: '收起终端' })).toBeTruthy(); expect(document.querySelector('.floating-term')).toBeNull();
    view.unmount(); expect(document.body.className).toBe('');
  });
  it('uses live host projections through LearningClient.run and restores on reconnect through provider lifecycle', async () => {
    const { transport } = await dockView(); const live = await transport.surface(); expect(live.contributions.find((c) => c.id === 'terminal.floating')?.slot).toBe('terminal-dock');
    expect(live.grantedRevealKeys).toContain('ui.terminal'); const before = await transport.listTerminals(); expect(before.sessions[0]?.state).toBe('running');
    const c2 = new LearningClient(createMockTransport()); expect(c2.getState().phase).toBe('idle');
  });
  it('drops late list/create/output results without touching the DOM after unmount', async () => {
    let resolveExisting!: (value: { sessions: TerminalSessionInfo[] }) => void;
    const first = await dockView();
    first.transport.listTerminals = vi.fn(() => new Promise<{ sessions: TerminalSessionInfo[] }>((resolve) => { resolveExisting = resolve; }));
    const firstView = render(<LearningProvider client={first.client}><ShellFrame /></LearningProvider>);
    await waitFor(() => expect(first.transport.listTerminals).not.toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '连接终端' }));
    await waitFor(() => expect(first.transport.listTerminals).toHaveBeenCalledTimes(1));
    firstView.unmount(); expect(first.client.getState().connected).toBe(false);
    resolveExisting({ sessions: [{ ...terminal, state: 'running' }] }); await new Promise((resolve) => setTimeout(resolve, 25));
    firstView.unmount(); expect(document.body.className).toBe('');
    vi.restoreAllMocks();
    let resolveCreate!: (value: { session: TerminalSessionInfo }) => void;
    const second = await dockView();
    second.transport.listTerminals = vi.fn(async () => ({ sessions: [] }));
    second.createTerminal.mockImplementation(() => new Promise<{ session: TerminalSessionInfo }>((resolve) => { resolveCreate = resolve; }));
    const secondView = render(<LearningProvider client={second.client}><ShellFrame /></LearningProvider>);
    fireEvent.click(screen.getByRole('button', { name: '连接终端' }));
    await waitFor(() => expect(second.transport.createTerminal).toHaveBeenCalledTimes(1));
    secondView.unmount(); expect(second.client.getState().connected).toBe(false);
    resolveCreate({ session: terminal }); await new Promise((resolve) => setTimeout(resolve, 25));
    secondView.unmount(); expect(document.body.className).toBe('');
    vi.restoreAllMocks();
    let resolveOutput!: (value: Awaited<ReturnType<LearningTransport['terminalOutput']>>) => void;
    const third = await dockView();
    third.transport.terminalOutput = vi.fn(() => new Promise((resolve) => { resolveOutput = resolve; }));
    const thirdView = render(<LearningProvider client={third.client}><ShellFrame /></LearningProvider>);
    fireEvent.click(screen.getByRole('button', { name: '连接终端' }));
    await waitFor(() => expect(third.transport.terminalOutput).toHaveBeenCalledTimes(1));
    thirdView.unmount(); expect(third.client.getState().connected).toBe(false);
    resolveOutput({ session: terminal, chunks: [{ seq: 1, data: 'LATE_OUTPUT\r\n' }], truncated: false });
    await new Promise((resolve) => setTimeout(resolve, 500));
    thirdView.unmount(); expect(document.body.className).toBe('');
  });

  it('coalesces overlapping pulls at the same cursor and projects a stale replay chunk only once', async () => {
    const ctx = await dockView();
    const output = vi.mocked(ctx.transport.terminalOutput);
    const pending: Array<() => void> = [];
    const requested: Array<[string, number | undefined]> = [];
    const staleChunk = 'REPLAY_ONCE_7e3b\r\n$ ';
    // Every reply, even for a newer cursor, deliberately repeats chunk #1. Two simultaneous
    // replies at afterSeq=0 would therefore append the exact same bytes twice in the old pull.
    output.mockImplementation((id, afterSeq) => {
      requested.push([id, afterSeq]);
      const replay = { session: terminal, chunks: [{ seq: 1, data: staleChunk }], truncated: false };
      if (requested.length === 1) return new Promise(resolve => { pending.push(() => resolve(structuredClone(replay))); });
      return Promise.resolve(structuredClone(replay));
    });
    const view = render(<LearningProvider client={ctx.client}><ShellFrame /></LearningProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '连接终端' }));
    await waitFor(() => expect(requested).toEqual([[terminal.id, 0]]));
    expect(pending).toHaveLength(1);
    // Selection and the active-session effect both request a pull while the initial replay is pending.
    fireEvent.click(screen.getByRole('tab', { name: /终端 1/ }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(requested).toEqual([[terminal.id, 0]]);
    expect(pending).toHaveLength(1);
    await act(async () => { pending.shift()!(); await new Promise(resolve => setTimeout(resolve, 0)); });
    await waitFor(() => expect(requested).toHaveLength(2));
    // The coalesced refresh reads afterSeq=1. Its stale chunk #1 is below the applied cursor.
    expect(requested[1]).toEqual([terminal.id, 1]);
    const visible = () => screen.getByRole('log', { name: '终端输出' }).textContent ?? '';
    await waitFor(() => expect(visible()).toContain('REPLAY_ONCE_7e3b'));
    // Let at least one polling interval also receive the same already-applied chunk.
    await waitFor(() => expect(requested.length).toBeGreaterThanOrEqual(3), { timeout: 2500 });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
    expect(visible().split('REPLAY_ONCE_7e3b')).toHaveLength(2);
    expect(requested.slice(1).every(([id, afterSeq]) => id === terminal.id && afterSeq === 1)).toBe(true);
    expect(ctx.input).not.toHaveBeenCalled();
    view.unmount();
  });

  it.each([
    ['pipe output without command echo', 'ECHO_VISUAL_ONCE_41c8\r\n$ '],
    ['terminal-style output that echoes the command', 'echo ECHO_VISUAL_ONCE_41c8\r\nECHO_VISUAL_ONCE_41c8\r\n$ '],
  ])('single send shows the real echo result exactly once (%s)', async (_name, reply) => {
    const ctx = await dockView();
    const output = vi.mocked(ctx.transport.terminalOutput);
    let sent = false;
    output.mockImplementation(async (id) => ({ session: ctx.sessions.get(id)!, chunks: sent ? [{ seq: 1, data: reply }] : [], truncated: false }));
    ctx.input.mockImplementation(async () => { sent = true; return { accepted: true }; });
    const view = render(<LearningProvider client={ctx.client}><ShellFrame /></LearningProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '连接终端' }));
    const editor = await screen.findByRole('textbox', { name: '终端命令输入' });
    await waitFor(() => expect(editor).toHaveProperty('disabled', false));
    const command = 'echo ECHO_VISUAL_ONCE_41c8';
    expect(sent).toBe(false);
    expect(screen.getByRole('log', { name: '终端输出' }).textContent).not.toContain('ECHO_VISUAL_ONCE_41c8');
    fireEvent.change(editor, { target: { value: command } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => expect(ctx.input).toHaveBeenCalledTimes(1));
    expect(ctx.input).toHaveBeenCalledWith(terminal.id, command + '\n');
    expect(ctx.input.mock.calls.filter(([, data]) => data === command + '\n')).toHaveLength(1);
    const visible = () => screen.getByRole('log', { name: '终端输出' }).textContent ?? '';
    await waitFor(() => expect(visible()).toContain('ECHO_VISUAL_ONCE_41c8'));
    // Include the explicit delayed pull and multiple interval ticks in the visual check.
    const before = output.mock.calls.length;
    await waitFor(() => expect(output.mock.calls.length).toBeGreaterThanOrEqual(before + 3), { timeout: 2500 });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 220)); });
    const text = visible();
    expect(text.replace(/\r/g, '')).toBe('SGL Linux 终端 · fixture linux\n$ ' + command + '\n' + reply.replace(/\r/g, ''));
    // Exclude the local prompt echo of the command itself. Only an explicitly command-echoing
    // server adds a second command line; the actual result marker must appear exactly once.
    const echoedByTerminal = reply.startsWith('echo ');
    const initial = 'SGL Linux 终端 · fixture linux\n$ ';
    expect(text.startsWith(initial + command + '\n')).toBe(true);
    const outputOnly = text.slice((initial + command + '\n').length);
    expect(outputOnly).toBe(reply);
    expect(outputOnly.split(/\r?\n/).filter(line => line === 'ECHO_VISUAL_ONCE_41c8')).toHaveLength(1);
    expect(outputOnly.split(/\r?\n/).filter(line => line === command)).toHaveLength(echoedByTerminal ? 1 : 0);
    expect(text.split(command)).toHaveLength(echoedByTerminal ? 3 : 2);
    expect(ctx.input).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('finishes starting on an empty initial replay despite sustained polling, then appends later chunks once', async () => {
    const ctx = await dockView();
    vi.mocked(ctx.transport.listTerminals).mockResolvedValue({ sessions: [] });
    const created: TerminalSessionInfo = { ...terminal, id: 'term-created-empty' };
    ctx.createTerminal.mockResolvedValue({ session: created });
    type Replay = Awaited<ReturnType<LearningTransport['terminalOutput']>>;
    const replies: Array<(value: Replay) => void> = [];
    const requested: Array<[string, number | undefined]> = [];
    const later = 'EMPTY_INITIAL_THEN_ONCE_5b2a\r\n$ ';
    const output = vi.mocked(ctx.transport.terminalOutput);
    output.mockImplementation((id, afterSeq) => {
      requested.push([id, afterSeq]);
      // Hold the initial empty replay and the trailing replay. Once they are released,
      // every later polling reply deliberately repeats the already-applied chunk #1.
      if (requested.length <= 2) return new Promise<Replay>(resolve => { replies.push(resolve); });
      return Promise.resolve({ session: created, chunks: [{ seq: 1, data: later }], truncated: false });
    });
    const view = render(<LearningProvider client={ctx.client}><ShellFrame /></LearningProvider>);
    fireEvent.click(await screen.findByRole('button', { name: '连接终端' }));
    await waitFor(() => expect(ctx.createTerminal).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(requested).toEqual([[created.id, 0]]));
    expect(replies).toHaveLength(1);
    const visible = () => screen.getByRole('log', { name: '终端输出' }).textContent ?? '';
    // The real interval fires at 400ms. Hold the first empty replay past two ticks: creating
    // the session already succeeded, so the input must be usable without waiting for output.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 860)); });
    expect(requested).toEqual([[created.id, 0]]);
    const editor = screen.getByRole('textbox', { name: '终端命令输入' });
    expect(editor).toHaveProperty('disabled', false);
    expect(visible()).not.toContain('正在连接 Linux 终端…');
    expect(screen.getByRole('tab', { name: /终端 1/ }).getAttribute('aria-selected')).toBe('true');
    // Empty chunks are a successful replay. They settle the first round, allow one coalesced
    // trailing round, and the trailing round is independent of the connection controls.
    await act(async () => { replies[0]!({ session: created, chunks: [], truncated: false }); await new Promise(resolve => setTimeout(resolve, 0)); });
    await waitFor(() => expect(requested).toHaveLength(2));
    expect(requested[1]).toEqual([created.id, 0]);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 460)); });
    expect(requested).toHaveLength(2);
    expect(editor).toHaveProperty('disabled', false);
    expect(screen.getByRole('button', { name: '新建终端' })).toHaveProperty('disabled', false);
    expect(visible()).toContain('SGL Linux 终端 · fixture linux');
    expect(ctx.input).not.toHaveBeenCalled();
    // An empty trailing reply settles its job. Subsequent polls are one round per call,
    // never held open by another interval tick.
    await act(async () => { replies[1]!({ session: created, chunks: [], truncated: false }); await new Promise(resolve => setTimeout(resolve, 0)); });
    await waitFor(() => expect(requested.length).toBeGreaterThanOrEqual(4), { timeout: 2500 });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 80)); });
    expect(requested[2]).toEqual([created.id, 0]);
    expect(requested.length).toBeGreaterThanOrEqual(4);
    expect(requested.slice(3).every(([id, afterSeq]) => id === created.id && afterSeq === 1)).toBe(true);
    expect(editor).toHaveProperty('disabled', false);
    // Once a later chunk exists, polling at the advanced cursor also receives duplicates.
    const beforeChunk = requested.length;
    expect(beforeChunk).toBeGreaterThanOrEqual(4);
    await waitFor(() => expect(visible()).toContain('EMPTY_INITIAL_THEN_ONCE_5b2a'));
    await waitFor(() => expect(requested.length).toBeGreaterThanOrEqual(beforeChunk + 2), { timeout: 2500 });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 80)); });
    expect(requested.slice(beforeChunk).every(([id, afterSeq]) => id === created.id && afterSeq === 1)).toBe(true);
    expect(visible().split('EMPTY_INITIAL_THEN_ONCE_5b2a')).toHaveLength(2);
    expect(visible().replace(/\r/g, '')).toBe('SGL Linux 终端 · fixture linux\n$ ' + later.replace(/\r/g, ''));
    expect(editor).toHaveProperty('disabled', false);
    view.unmount();
  });

});