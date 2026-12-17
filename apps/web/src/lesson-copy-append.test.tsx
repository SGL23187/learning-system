// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EnvironmentReport, FrontendContribution, TerminalSessionInfo } from '../../../packages/protocol/src/index.ts';
import { LearningClient, type LearningTransport } from '../../../frontend/runtime/src/index.ts';
import { LearningProvider } from '../../../frontend/runtime/src/react.tsx';
import { createMockTransport } from '../../../packages/protocol/src/index.ts';
import { ShellFrame, shellModule } from '../../../frontend/modules/shell/src/index.tsx';
import { lessonModule } from '../../../frontend/modules/lesson-surface/src/index.tsx';
import { environmentStatusModule } from '../../../frontend/modules/environment-status/src/index.tsx';
import { terminalModule } from '../../../frontend/modules/terminal/src/index.tsx';
afterEach(() => cleanup());
const contributions: FrontendContribution[] = [{ id: 'lesson.primary', moduleId: 'frontend.lesson-surface', slot: 'primary', componentKey: 'LessonPrimaryAction', order: 10, requiresRevealKey: 'ui.lesson' }, { id: 'environment.panel', moduleId: 'frontend.environment-status', slot: 'context-panel', componentKey: 'EnvironmentPanel', order: 20, requiresRevealKey: 'ui.environment' }, { id: 'terminal.floating', moduleId: 'frontend.terminal', slot: 'terminal-dock', componentKey: 'FloatingTerminal', order: 40, requiresRevealKey: 'ui.terminal' }];
const report: EnvironmentReport = { providerId: 'wsl', title: 'WSL', state: 'ready', summary: 'WSL 已就绪，检测到发行版：Ubuntu-24.04', observedAt: '2026-12-17T07:00:00Z', offers: [], availableCapabilities: [], details: { distributions: ['Ubuntu-24.04'] } };
const session: TerminalSessionInfo = { id: 'term-lesson-copy', distribution: 'Ubuntu-24.04', state: 'running', exitCode: null, createdAt: '2026-12-17T07:00:00Z', dimensions: null };
function step(id: string, title: string, objective: string, guidance: string, status: 'completed' | 'active' | 'locked', checkStatus: 'passed' | 'not_run' | 'failed' = 'not_run') { return { id, title, objective, guidance, status, allowedCommands: [], checks: [{ checkId: 'check.' + id, status: checkStatus, ...(checkStatus === 'passed' ? { summary: '已通过 · 保存了证据 ev-copy-001…' } : {}) }] }; }
describe('button output is appended; previously shown tutorial is never replaced', () => {
  it('keeps step-two guidance and objective live while its check is appended and then through lesson completion', async () => {
    const transport = createMockTransport({ revision: 1, grantedRevealKeys: ['ui.lesson', 'ui.environment', 'ui.terminal'], contributions, commands: [], lesson: { runId: 'run-copy', courseId: 'course.first', lessonId: 'lesson.first', title: '第一课 · 在 WSL 中准备 Linux 环境', status: 'in_progress', currentStepId: 'step.first-command', revision: 1, steps: [] } });
    const state = await transport.surface(); state.grantedRevealKeys = ['ui.lesson', 'ui.environment', 'ui.terminal'];
    const originalGuidance = '点击「检查这一步」，学习系统会自动使用这台电脑已就绪的 Linux 发行版，在其用户态中运行一段只读问候命令，读出内核版本、系统名称与当前用户，再把真实输出保存成命令证据。\n\n观察输出：`uname` 报告的是 Linux 内核，`/etc/os-release` 描述的是发行版用户态。';
    const first = step('step.wsl-ready', '让 WSL 成为你的 Linux 实验室', '确认这台 Windows 已经有可用的 WSL 组件和一个 Linux 发行版。', '先读这一句。\n\n点击下方「检查这一步」，查看这台电脑的准备结果。', 'completed', 'passed');
    const second = step('step.first-command', '在 Linux 里运行第一条命令', '把一条只读命令送进这台电脑可用的 Linux 发行版，并读懂它返回的系统信息。', originalGuidance, 'active');
    Object.assign(transport, { current: state });
    const originalLesson = { ...state.lesson!, status: 'in_progress' as const, currentStepId: 'step.first-command', steps: [first as never, second as never] }; state.lesson = originalLesson; const originalCommands = [{ id: 'lesson.check', title: '检查这一步', description: '运行当前步骤的检查并保存证据。', category: 'lesson' as const, execution: 'remote' as const, revealKey: 'ui.lesson', available: true, destructive: false }]; state.commands = originalCommands;
    transport.surface = async () => structuredClone(state);
    const beforeProbe = transport.environment as unknown as () => Promise<unknown>;  transport.environment = (async () => structuredClone(report)) as unknown as typeof transport.environment; transport.listTerminals = async () => ({ sessions: [session] }); transport.terminalOutput = async () => ({ session, chunks: [], truncated: false });
    const originalSteps = () => state.lesson!.steps;
    let endCheck!: () => void; const waiting = new Promise<void>((resolve) => { endCheck = resolve; });
    const origInvoke = transport.invoke.bind(transport);
    transport.invoke = async (request) => { if (request.commandId !== 'lesson.check') return origInvoke(request); await waiting; const passed = { ...second, status: 'completed', checks: [{ checkId: 'check.first-command', status: 'passed', summary: '已通过 · 保存了证据 ev-copy-002…' }] }; const passedStep = { ...second, status: 'completed', checks: [{ checkId: 'check.first-command', status: 'passed', summary: '已通过 · 保存了证据 ev-copy-002…' }] }; (client as unknown as { set(patch: Record<string, unknown>): void }).set({ surface: { ...state, revision: state.revision + 1, lesson: { ...originalLesson, status: 'completed', currentStepId: '', steps: [first, passedStep] }, commands: [{ ...originalCommands[0]!, available: false, unavailableReason: '当前没有待检查的步骤' }], operations: [{ id: 'op-copy', commandId: 'lesson.check', invocationId: request.invocationId, title: '检查这一步', status: 'succeeded', message: 'WSL_READY\nLinux 6.6.87.2-microsoft-standard-WSL2\nNAME="Ubuntu"\nlearner\nfixture', startedAt: '2026-12-17T07:00:01Z', updatedAt: '2026-12-17T07:00:02Z' }] } }); return { ok: true as const, invocationId: request.invocationId, outcome: { invocationId: request.invocationId, commandId: 'lesson.check', status: 'succeeded', operationId: 'op-copy', result: { passed: true } } } as never; };
    const client = new LearningClient(transport); for (const module of [shellModule, lessonModule, environmentStatusModule, terminalModule]) client.registerModule(module);
    const view = render(<LearningProvider client={client}><ShellFrame /></LearningProvider>); await client.start(); await screen.findByRole('heading', { name: '在 Linux 里运行第一条命令' });
    const stepBefore = Array.from(document.querySelectorAll('.step')).map((node) => ({ node, html: node.outerHTML, text: node.textContent })); const tutorialBefore = Array.from(document.querySelectorAll('.step__guidance')).map((node) => ({ node, html: node.outerHTML, text: node.textContent })); const titleBefore = Array.from(document.querySelectorAll('.step__title')).map((node) => ({ node, html: node.outerHTML }));
    expect(stepBefore).toHaveLength(2); expect(document.querySelector('[data-step-id="step.wsl-ready"]')?.textContent).toContain('先读这一句。'); const guidanceBefore = document.querySelector('[data-step-id="step.first-command"] .step__guidance')?.textContent; expect(guidanceBefore?.replace(/\s+/g, '')).toBe(originalGuidance.replace(/\s+/g, ''));
    fireEvent.click(screen.getByRole('button', { name: '检查这一步' })); await waitFor(() => expect(screen.getByRole('button', { name: /正在检查/ })).toBeTruthy());
    for(const item of [...tutorialBefore, ...titleBefore]) { expect(item.node.isConnected).toBe(true); expect(item.node.outerHTML).toBe(item.html); }
    expect(Array.from(document.querySelectorAll('.step__guidance')).map((node) => node.textContent)).toEqual(tutorialBefore.map((item) => item.text));
    endCheck(); await waitFor(() => expect(screen.getByText('这一课已经完成。')).toBeTruthy());
    for (const item of [...tutorialBefore, ...titleBefore]) { expect(item.node.isConnected).toBe(true); expect(item.node.outerHTML).toBe(item.html); } const after = Array.from(document.querySelectorAll('.step__guidance')).map((node) => node.textContent); expect(after[0]?.replace(/\s+/g, '')).toBe('先读这一句。点击下方「检查这一步」，查看这台电脑的准备结果。'); expect(after[1]).toBe(guidanceBefore); expect(document.body.textContent).toContain('这一课已经完成。'); expect(document.body.textContent).toContain('已通过 · 保存了证据 ev-copy-002…');
    for (const item of stepBefore) { expect(item.node.isConnected).toBe(true); expect(item.node.parentElement).toBe(document.querySelector('.lesson-card')); }
    const finalSteps = Array.from(document.querySelectorAll('.step')); expect(finalSteps.map((node) => node.getAttribute('data-step-id'))).toEqual(['step.wsl-ready','step.first-command']); expect(screen.getByRole('button', { name: '检查这一步' })).toHaveProperty('disabled', true); expect(document.querySelector('.step--active')).toBeNull(); expect(document.querySelectorAll('.step')).toHaveLength(2); expect(Array.from(document.querySelectorAll('.step')).every((node) => node.getAttribute('data-step-state') === 'completed')).toBe(true); view.unmount();
  });
});
