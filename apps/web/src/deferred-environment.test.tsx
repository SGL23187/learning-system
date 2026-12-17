// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { EnvironmentReport, FrontendContribution, TerminalSessionInfo } from '../../../packages/protocol/src/index.ts';
import { LearningClient, type RuntimeState } from '../../../frontend/runtime/src/index.ts';
import { LearningProvider, ContributionSlot } from '../../../frontend/runtime/src/react.tsx';
import { createMockTransport } from '../../../packages/protocol/src/index.ts';
import { ShellFrame, shellModule } from '../../../frontend/modules/shell/src/index.tsx';
import { lessonModule } from '../../../frontend/modules/lesson-surface/src/index.tsx';
import { environmentStatusModule } from '../../../frontend/modules/environment-status/src/index.tsx';
import { terminalModule } from '../../../frontend/modules/terminal/src/index.tsx';
afterEach(() => { cleanup(); vi.restoreAllMocks(); try { sessionStorage.removeItem('lms.workspace.active'); } catch { /* no browser storage in this harness */ } });
const contributions: FrontendContribution[] = [
  { id: 'lesson.primary', moduleId: 'frontend.lesson-surface', slot: 'primary', componentKey: 'LessonPrimaryAction', order: 10, requiresRevealKey: 'ui.lesson' },
  { id: 'environment.panel', moduleId: 'frontend.environment-status', slot: 'context-panel', componentKey: 'EnvironmentPanel', order: 20, requiresRevealKey: 'ui.environment' },
  { id: 'terminal.floating', moduleId: 'frontend.terminal', slot: 'terminal-dock', componentKey: 'FloatingTerminal', order: 40, requiresRevealKey: 'ui.terminal' },
];
const readyReport: EnvironmentReport = { providerId: 'wsl', title: 'Windows Subsystem for Linux', state: 'ready', summary: 'WSL 已就绪，检测到发行版：Ubuntu-24.04', observedAt: '2026-12-17T02:45:00.000Z', offers: [{ id: 'linux.shell', version: '1.0.0' }], availableCapabilities: [{ id: 'linux.shell', version: '1.0.0' }], details: { distributions: ['Ubuntu-24.04'] } };
const missingReport: EnvironmentReport = { ...readyReport, state: 'unavailable', summary: '未找到 wsl.exe：这台机器上尚未安装 WSL。', availableCapabilities: [], details: { reason: 'command-not-found', stage: 'status', command: 'wsl.exe --status', exitCode: null, errorCode: 'ENOENT', stdout: '', stderr: '' } };
const fixtureSession: TerminalSessionInfo = { id: 'term-fixture', distribution: 'Ubuntu-24.04', state: 'running', exitCode: null, createdAt: '2026-12-17T02:45:00.000Z', dimensions: null };
async function mount(options: { report?: EnvironmentReport | Error; terminalError?: string } = {}) {
  const transport = createMockTransport({ revision: 1, grantedRevealKeys: ['ui.lesson', 'ui.environment', 'ui.terminal'], contributions, commands: [], lesson: { runId: 'run-deferred', courseId: 'course.fixture', lessonId: 'lesson.one', title: '第一课', status: 'in_progress', currentStepId: 'step.start', revision: 1, steps: [{ id: 'step.start', title: '让 WSL 成为你的 Linux 实验室', objective: '确认环境', guidance: '点击下方「检查这一步」，查看这台电脑的准备结果。', status: 'active', checks: [], allowedCommands: [] }] } });
  const state = await transport.surface();
  // The real fixture uses its actual host-shaped command id so a click exercises LearningClient.run → outcome.
  state.commands = [{ id: 'lesson.check', title: '检查这一步', description: '', category: 'lesson', execution: 'remote', revealKey: 'ui.lesson', available: true, destructive: false }];
  transport.surface = async () => structuredClone(state);
  const environment = vi.spyOn(transport, 'environment').mockImplementation(async () => { if (options.report instanceof Error) throw options.report; return structuredClone(options.report ?? missingReport); });
  const listTerminals = vi.spyOn(transport, 'listTerminals').mockResolvedValue({ sessions: [fixtureSession] });
  const createTerminal = vi.spyOn(transport, 'createTerminal').mockImplementation(async () => { throw new Error('这台电脑还没有可用的 WSL 发行版'); });
  const terminalOutput = vi.spyOn(transport, 'terminalOutput').mockImplementation(async () => { if (options.terminalError) throw new Error(options.terminalError); return { session: fixtureSession, chunks: [{ seq: 1, data: 'fixture-linux ready\n$ ' }], truncated: false }; });
  const client = new LearningClient(transport);
  vi.spyOn(client, 'start').mockImplementation(async () => { (client as unknown as { set(patch: Partial<RuntimeState>): void }).set({ phase: 'ready', connected: true, surface: structuredClone(state) }); });
  for (const module of [shellModule, lessonModule, environmentStatusModule, terminalModule]) client.registerModule(module);
  const view = render(<LearningProvider client={client}><ShellFrame /></LearningProvider>);
  await screen.findByRole('heading', { name: '让 WSL 成为你的 Linux 实验室' });
  // Each real browser tab starts in Learning; environment tests switch to the separate environment workspace explicitly.
  try { sessionStorage.removeItem('lms.workspace.active'); } catch { /* memory fallback in this harness */ }
  return { client, transport, environment, listTerminals, createTerminal, terminalOutput, view };
}
const envCard = () => { const card = document.querySelector('.env-card') as HTMLElement | null; if (!card) throw new Error('环境面板尚未显示'); if (card.closest('[hidden]')) throw new Error('环境面板仍隐藏'); return card; };
const enterEnvironment = async () => { fireEvent.click(screen.getByRole('tab', { name: /环境/ })); await probe(); };
// The environment panel is the owner of this test. Wait until its workspace is actually visible before acting.
const probe = async () => { await waitFor(() => { expect(screen.getByRole('tab', { name: /环境/ }).getAttribute('aria-selected')).toBe('true'); expect(envCard()).toBeTruthy(); }); };
const dock = () => screen.getByRole('complementary', { name: '终端' });
describe('environment panel and terminal defer expected errors until explicit user action', () => {
  it('mounts neutral without calling environment or terminal APIs and contains no installation instructions before a click', async () => {
    const ctx = await mount({ report: missingReport });
    expect(screen.getByRole('heading', { name: '让 WSL 成为你的 Linux 实验室' }).closest('[hidden]')).toBeNull(); expect(screen.queryByRole('heading', { name: '环境控制台' })).toBeNull();
    await enterEnvironment();
    expect(ctx.environment).not.toHaveBeenCalled(); expect(ctx.listTerminals).not.toHaveBeenCalled(); expect(ctx.createTerminal).not.toHaveBeenCalled(); expect(ctx.terminalOutput).not.toHaveBeenCalled();
    expect(document.querySelector('[data-workspace-for="environment"] .env-card')).not.toBeNull(); expect(document.querySelector('[data-workspace-for="learn"] .env-card')).toBeNull(); expect((document.getElementById('lms-workspace-environment') as HTMLElement).hidden).toBe(false); expect((document.getElementById('lms-workspace-learn') as HTMLElement).hidden).toBe(true);
    const workspace = screen.getByRole('tablist', { name: '工作区' }); const tabs = within(workspace).getAllByRole('tab'); expect(tabs.map((tab) => tab.textContent?.trim().replace(/^[▤⌘⬡]/, ''))).toEqual(['学习', '环境']); expect(within(workspace).getByRole('tab', { name: /学习/ }).getAttribute('aria-selected')).toBe('false'); expect(within(workspace).getByRole('tab', { name: /环境/ }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(envCard()).toBeTruthy()); expect((document.getElementById('lms-workspace-learn') as HTMLElement).hidden).toBe(true); expect((document.getElementById('lms-workspace-environment') as HTMLElement).hidden).toBe(false); expect(screen.getByRole('heading', { level: 1, name: '环境控制台' })).toBeTruthy(); expect(await screen.findByRole('button', { name: '检查环境' })).toBeTruthy(); expect(ctx.environment).not.toHaveBeenCalled();
    for (const id of ['学习', '环境']) expect(document.getElementById(`lms-activity-${id === '学习' ? 'learn' : 'environment'}`)?.getAttribute('aria-controls')).toBeTruthy();
    const before = envCard().textContent ?? ''; for (const banned of ['缺少 WSL', '安装教学', 'wsl --install', '不可用', '尚未探测', '需要准备']) expect(before).not.toContain(banned); expect(envCard().getAttribute('role')).toBeNull();
    const insideDock = within(dock()).getByRole('log', { name: '终端输出' }); expect(insideDock.textContent).toContain('点击「连接终端」进入 Linux 终端。');
    const text = dock().textContent ?? ''; for (const banned of ['缺少 WSL', '未安装', '不可用', '安装教学', 'wsl --install', '不可用']) expect(text).not.toContain(banned); expect(within(dock()).queryByRole('alert')).toBeNull(); expect(insideDock.querySelector('.ui-spinner')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull(); ctx.view.unmount();
    expect(ctx.environment).not.toHaveBeenCalled(); expect(ctx.listTerminals).not.toHaveBeenCalled(); expect(ctx.createTerminal).not.toHaveBeenCalled();
  });
  it('EnvironmentPanel probes only on click, shows real report and kind-specific guidance, and clears failure guidance on ready retry', async () => {
    const ctx = await mount({ report: missingReport }); await enterEnvironment(); fireEvent.click(screen.getByRole('button', { name: '检查环境' }));
    await waitFor(() => expect(ctx.environment).toHaveBeenCalledTimes(1)); await waitFor(() => expect(envCard().textContent).toContain('WSL 与 Linux 环境'.length ? '尚未安装 WSL。' : ''));
    expect(within(envCard()).queryByRole('alert')).toBeNull(); expect(envCard().querySelector('.env-card__summary')?.textContent).toContain('未找到 wsl.exe：这台机器上尚未安装 WSL。'); expect(envCard().textContent).toContain('本次真实观测');
    const observed = envCard().querySelector('.env-card__observed pre')?.textContent ?? ''; expect(observed).toContain('阶段：检查 WSL 状态'); expect(observed).toContain('wsl.exe --status'); expect(observed).toContain('ENOENT');
    const instructions = envCard().querySelector('.env-card__recovery pre')?.textContent ?? ''; expect(instructions).toContain('完成后点击上方「重新检测」。'); expect(instructions).toContain('管理员'); expect(instructions).toContain('wsl --install --no-distribution'); expect(instructions).toContain('重启'); expect(instructions).toContain('wsl --install -d Ubuntu-24.04 --no-launch'); expect(instructions).toContain('初始化'); expect(instructions).not.toMatch(/\bat .*\.ts:\d+/);
    expect(ctx.listTerminals).not.toHaveBeenCalled(); expect(ctx.createTerminal).not.toHaveBeenCalled(); expect(within(dock()).getByRole('log').textContent).not.toContain('wsl --install');
    const reportBeforeRetry = envCard().querySelector('.env-card__body')?.textContent ?? ''; expect(reportBeforeRetry).toContain('wsl --install --no-distribution'); ctx.environment.mockResolvedValue({ ...readyReport }); fireEvent.click(screen.getByRole('button', { name: '重新检测' }));
    await waitFor(() => expect(envCard().textContent).toContain('WSL 已就绪，检测到发行版：Ubuntu-24.04')); expect(ctx.environment).toHaveBeenCalledTimes(2);
    expect(within(envCard()).queryByRole('alert')).toBeNull(); expect(envCard().querySelector('.env-card__observed')).toBeNull(); expect(envCard().querySelector('.env-card__recovery')).toBeNull(); const after = envCard().textContent ?? ''; for (const banned of ['安装教学', 'wsl --install', '管理员', 'wsl.exe --status']) expect(after).not.toContain(banned);
    expect(screen.getByText('已就绪')).toBeTruthy(); await waitFor(() => expect(ctx.listTerminals).toHaveBeenCalledTimes(1));
  });
  it.each([
    ['needs-setup status', { ...missingReport, state: 'needs-setup', summary: 'WSL 还需要准备：请启用虚拟机平台并重新启动。', details: { stage: 'status', command: 'wsl.exe --status', exitCode: 1, stdout: '', stderr: '请启用虚拟机平台并重新启动。' } }, ['标准错误（stderr）：', '请启用虚拟机平台并重新启动。', '退出码：1'], ['wsl --install --no-distribution', '重启', 'wsl --install -d Ubuntu-24.04 --no-launch']],
    ['installed with zero distribution', { ...missingReport, state: 'needs-setup', summary: 'WSL 组件可用，但还没有安装 Linux 发行版。', details: { stage: 'list', command: 'wsl.exe --list --quiet', exitCode: 0, stdout: '', stderr: '', distributions: [], listConfirmedAbsent: true } }, ['WSL 组件可用，但还没有安装 Linux 发行版。', '退出码：0'], ['wsl --install -d Ubuntu-24.04 --no-launch', '初始化']],
    ['installed with only docker-desktop', { ...missingReport, state: 'needs-setup', summary: 'WSL 已安装，但只检测到辅助发行版：docker-desktop；尚无可用的普通 Linux 发行版。', details: { distributions: ['docker-desktop'], stage: 'list', command: 'wsl.exe --list --quiet', exitCode: 0, stdout: 'docker-desktop', stderr: '' } }, ['docker-desktop', '标准输出（stdout）：\ndocker-desktop', '退出码：0'], ['wsl --install -d Ubuntu-24.04 --no-launch', '初始化']],
  ] as Array<[string, EnvironmentReport, string[], string[]]>)('shows pure real details then correct guidance after explicit check: %s', async (_name, report, actual, teaching) => {
    await mount({ report }); await enterEnvironment(); fireEvent.click(screen.getByRole('button', { name: '检查环境' })); await waitFor(() => expect(envCard().querySelector('.env-card__observed')).not.toBeNull());
    const card = envCard(); expect(card.querySelector('.env-card__observed pre')?.textContent ?? '').toContain('wsl.exe --'); for (const text of actual) expect(card.textContent).toContain(text);
    const recovery = card.querySelector('.env-card__recovery pre')?.textContent ?? ''; expect(recovery).toContain('安装教学'); for (const text of teaching) expect(recovery).toContain(text); expect(recovery).toContain('完成后点击上方「重新检测」。'); expect(recovery).not.toContain('回到这里'); for (const reassurance of ['无需', '不用', '不必', '不需要', '不用担心', '无须', '重做', '重复']) expect(recovery).not.toContain(reassurance);
    if (_name.includes('installed')) { expect(recovery).not.toContain('--no-distribution'); expect(recovery).not.toContain('重启'); expect(recovery).toContain('WSL 已安装'); } else { expect(recovery).toContain('管理员'); expect(recovery).toContain('--no-distribution'); expect(recovery).toContain('重启'); }
  });
  it('EnvironmentPanel keeps a generic neutral retry on error/timeout and shows no install steps; a fetch rejection is a real alert only after click', async () => {
    const ctx = await mount({ report: missingReport }); await enterEnvironment(); ctx.environment.mockRejectedValueOnce(new Error('读取实验环境失败 (503)')); fireEvent.click(screen.getByRole('button', { name: '检查环境' }));
    const alert = await within(envCard()).findByRole('alert'); expect(alert.textContent).toBe('读取实验环境失败 (503)'); expect(envCard().querySelector('.env-card__recovery')).toBeNull(); expect(envCard().textContent).not.toContain('wsl --install');
    ctx.environment.mockResolvedValue({ ...missingReport, state: 'error', summary: '探测 WSL 状态超时，稍后可以重试。', details: { reason: 'timeout', stage: 'status', command: 'wsl.exe --status', exitCode: null, errorCode: 'ETIMEDOUT' } }); fireEvent.click(screen.getByRole('button', { name: '检查环境' })); await waitFor(() => expect(envCard().textContent).toContain('探测 WSL 状态超时')); expect(envCard().querySelector('.env-card__recovery')).toBeNull(); expect(envCard().textContent).not.toContain('wsl --install');
  });
  it('keeps the previous environment report and tutorial unchanged when a later explicit recheck is in flight or fails', async () => {
    const ctx = await mount({ report: missingReport }); await enterEnvironment(); fireEvent.click(screen.getByRole('button', { name: '检查环境' })); await waitFor(() => expect(envCard().querySelector('.env-card__body')?.textContent).toContain('尚未安装 WSL。'));
    const before = envCard().querySelector('.env-card__body')?.textContent ?? ''; expect(before).toContain('管理员'); expect(before).toContain('wsl --install --no-distribution');
    ctx.environment.mockRejectedValueOnce(new Error('探测暂时失败')); fireEvent.click(screen.getByRole('button', { name: '重新检测' }));
    await waitFor(() => expect(envCard().querySelector('.env-card__error')?.textContent).toContain('探测暂时失败')); expect(envCard().querySelector('.env-card__body')?.textContent).toBe(before);
  });
  it('Terminal creates only after explicit connect and reports the real server error inside the dock, with neutral state on failed retry', async () => {
    const ctx = await mount({ terminalError: 'fixture terminal gateway unreachable' }); expect(ctx.listTerminals).not.toHaveBeenCalled();
    expect(dock().querySelector('.term-input')).toBeNull(); expect(within(dock()).getByRole('button', { name: '新建终端' })).toHaveProperty('disabled', true);
    // A successful terminal list can still have no running session; the first explicit connection creates one and surfaces the real error without leaking lesson layout.
    ctx.listTerminals.mockResolvedValue({ sessions: [] }); fireEvent.click(within(dock()).getByRole('button', { name: '连接终端' }));
    await waitFor(() => expect(ctx.createTerminal).toHaveBeenCalledTimes(1)); expect(ctx.listTerminals).toHaveBeenCalledTimes(1); const alert = await within(dock()).findByRole('alert'); expect(alert.textContent).toBe('这台电脑还没有可用的 WSL 发行版'); expect(document.querySelector('.shell__scroller')?.contains(dock())).toBe(false);
    expect(within(dock()).getByRole('button', { name: '重试连接' })).toBeTruthy(); expect(dock().textContent).not.toContain('安装教学');
  });
  it('Terminal explicit connect on a ready machine attaches existing sessions and restores input/output', async () => {
    const ctx = await mount(); fireEvent.click(within(dock()).getByRole('button', { name: '连接终端' }));
    await waitFor(() => expect(ctx.listTerminals).toHaveBeenCalledTimes(1)); expect(ctx.createTerminal).not.toHaveBeenCalled(); expect(await within(dock()).findByRole('tab', { name: /终端 1/ })).toBeTruthy();
    await waitFor(() => expect(within(dock()).getByRole('textbox', { name: '终端命令输入' })).toHaveProperty('disabled', false));
    expect(await within(dock()).findByRole('log')).toBeTruthy(); expect(within(dock()).getByRole('textbox', { name: '终端命令输入' })).toBeTruthy();
    fireEvent.click(within(dock()).getByRole('button', { name: '收起终端' })); expect(within(dock()).getByRole('button', { name: '展开终端' })).toBeTruthy(); fireEvent.click(within(dock()).getByRole('button', { name: '展开终端' }));
    expect(within(dock()).getByRole('button', { name: '发送' })).toBeTruthy(); expect(ctx.createTerminal).not.toHaveBeenCalled();
  });
});
