import type { CommandDescriptor, CommandInvocation, ExperimentObservation, FrontendContribution, Operation, SurfaceSnapshot } from '@lms/contracts';
import { commandInvocationSchema, commandOutcomeSchema } from '@lms/contracts';
import { PROTOCOL_VERSION, type BootstrapInfo, type DiagnosticsResponse, type EnvironmentReport, type HostEvent, type LearningTransport, type RpcResponse, type TerminalSessionInfo, type TerminalReplay } from './wire.ts';

const contribution = (id: string, moduleId: string, slot: FrontendContribution['slot'], componentKey: string, requiresRevealKey?: string): FrontendContribution => ({ id, moduleId, slot, componentKey, order: 0, ...(requiresRevealKey ? { requiresRevealKey } : {}) });
const command = (id: string, title: string, category: CommandDescriptor['category'], execution: CommandDescriptor['execution'], revealKey?: string): CommandDescriptor => ({ id, title, description: '', category, execution, available: true, destructive: false, ...(revealKey ? { revealKey } : {}) });

/** Deterministic in-memory host used for frontend-only development. It intentionally owns no real filesystem or WSL state. */
export class MockLearningTransport implements LearningTransport {
  private current: SurfaceSnapshot;
  private listeners = new Set<(event: HostEvent) => void>();
  private started = false;
  constructor(initial?: Partial<SurfaceSnapshot>) {
    this.current = { revision: 0, grantedRevealKeys: [], contributions: [contribution('shell.primary', 'shell', 'primary', 'PrimaryStage'), contribution('lesson.primary', 'lesson-surface', 'primary', 'LessonPrimaryAction', 'ui.lesson')], commands: [command('lesson.start', '开始第一课', 'lesson', 'remote', 'ui.lesson')], destinations: [], operations: [], notices: [], lesson: null, lessonCatalog: [], ...initial };
  }
  async bootstrap(): Promise<BootstrapInfo> { return { protocolVersion: PROTOCOL_VERSION, engineVersion: '0.1.0-mock', workspaceName: '演示工作区', token: 'mock-only-token-not-a-secret' }; }
  async surface(): Promise<SurfaceSnapshot> { return structuredClone(this.current); }
  async invoke(raw: CommandInvocation): Promise<RpcResponse> {
    const parsed = commandInvocationSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: { code: 'INVALID_INPUT', message: '命令格式无效' } };
    const inv = parsed.data;
    const found = this.current.commands.find((c) => c.id === inv.commandId);
    if (!found) return { ok: false, error: { code: 'NOT_FOUND', message: '命令不存在' } };
    const outcome = commandOutcomeSchema.parse({ invocationId: inv.invocationId, commandId: inv.commandId, status: 'succeeded' });
    if (inv.commandId === 'lesson.start' && !this.started) {
      this.started = true;
      const now = new Date().toISOString();
      const operation: Operation = { id: 'op-mock-start', commandId: 'lesson.start', invocationId: inv.invocationId, title: '开始第一课', status: 'succeeded', startedAt: now, updatedAt: now, finishedAt: now, progress: { completed: 1, total: 1 } };
      this.current = { ...this.current, revision: this.current.revision + 1, grantedRevealKeys: [...new Set([...this.current.grantedRevealKeys, 'ui.lesson', 'ui.commands', 'ui.environment', 'ui.terminal'])], contributions: [...this.current.contributions, contribution('palette.overlay', 'command-palette', 'overlay', 'CommandPalette', 'ui.commands'), contribution('palette.footer', 'command-palette', 'command-footer', 'CommandTrigger', 'ui.commands'), contribution('environment.panel', 'environment-status', 'context-panel', 'EnvironmentPanel', 'ui.environment'), contribution('terminal.floating', 'terminal', 'terminal-dock', 'FloatingTerminal', 'ui.terminal')], commands: [...this.current.commands, command('lesson.check', '检查当前步骤', 'lesson', 'remote', 'ui.lesson'), command('navigation.quick-open', '快速跳转', 'navigation', 'local', 'ui.commands'), command('palette.open', '打开命令面板', 'navigation', 'local', 'ui.commands'), command('archive.export', '导出学习存档', 'archive', 'remote', 'ui.archive')].map((c) => ({ ...c, available: c.id !== 'lesson.check', ...(c.id === 'lesson.check' ? { unavailableReason: '模拟宿主只演示开始指令' } : {}) })), operations: [operation], lesson: { runId: 'run-mock', courseId: 'course.first-lesson', lessonId: 'lesson.one', title: '第一课', status: 'in_progress', currentStepId: 'step.start', revision: 1, steps: [{ id: 'step.start', title: '开始第一课', objective: '启动学习工作区', guidance: '这是模拟宿主的演示步骤。连接真实宿主后会显示课程内容。', status: 'active', checks: [], allowedCommands: [] }] }, lessonCatalog: [{ courseId: 'course.first-lesson', lessonId: 'lesson.one', title: '第一课', summary: '', status: 'in_progress' }] };
      this.emit({ type: 'snapshot', surface: this.snapshot() });
      return { ok: true, outcome: { ...outcome, result: { operationId: operation.id } } };
    }
    return { ok: true, outcome };
  }
  async diagnostics(afterSeq = 0): Promise<DiagnosticsResponse> { const now = new Date().toISOString(); return { entries: [{ seq: 1, timestamp: now, level: 'info' as const, scope: 'mock', message: '模拟宿主已就绪' }, { seq: 2, timestamp: now, level: 'info' as const, scope: 'mock', message: '仅用于界面独立开发，不读写真实环境' }].filter((entry) => entry.seq > afterSeq), health: { generatedAt: now, ok: true, checks: [{ id: 'mock', title: '模拟宿主', ok: true, summary: '测试夹具正常', durationMs: 0 }] } }; }
  async environment(): Promise<EnvironmentReport> { return { providerId: 'mock', title: '模拟 Linux 环境', state: 'ready', summary: '仅用于界面演示的模拟环境', observedAt: new Date().toISOString(), offers: [{ id: 'linux.shell', version: '1.0.0' }], availableCapabilities: [{ id: 'linux.shell', version: '1.0.0' }], details: { distributions: ['demo-linux'] } }; }
  private terminals: Array<{ info: TerminalSessionInfo; chunks: Array<{ seq: number; data: string }> }> = [];
  async observeExperiment(): Promise<ExperimentObservation> { throw new Error('模拟宿主不提供真实实验观察。'); }
  async listTerminals() { return { sessions: this.terminals.map((t) => structuredClone(t.info)) }; }
  async createTerminal() { if (this.terminals.length >= 3) throw new Error('同时运行的终端会话已达上限'); const info: TerminalSessionInfo = { id: 'term-mock-' + (this.terminals.length + 1), distribution: 'demo-linux', state: 'running', exitCode: null, createdAt: new Date().toISOString(), dimensions: null }; this.terminals.push({ info, chunks: [{ seq: 1, data: '模拟 Linux 终端已连接。输入命令体验界面。\n$ ' }] }); return { session: structuredClone(info) }; }
  async terminalOutput(id: string, afterSeq = 0): Promise<TerminalReplay> { const t = this.terminals.find((x) => x.info.id === id); if (!t) throw new Error('终端会话不存在'); return { session: structuredClone(t.info), chunks: t.chunks.filter((c) => c.seq > afterSeq).map((c) => ({ ...c })), truncated: false }; }
  async terminalInput(id: string, data: string) { const t = this.terminals.find((x) => x.info.id === id); if (!t || t.info.state !== 'running') return { accepted: false }; const next = (t.chunks.at(-1)?.seq ?? 0) + 1; const command = data.replace(/[\r\n]+$/g, ''); t.chunks.push({ seq: next, data: command ? `\r\n（模拟）已执行：${command}\r\n$ ` : '\r\n$ ' }); return { accepted: true }; }
  async closeTerminal(id: string) { const t = this.terminals.find((x) => x.info.id === id); if (!t) return { closed: false }; t.info.state = 'closed'; return { closed: true }; }
  subscribe(listener: (event: HostEvent) => void): () => void { this.listeners.add(listener); queueMicrotask(() => listener({ type: 'snapshot', surface: this.snapshot() })); return () => { this.listeners.delete(listener); }; }
  private snapshot(): SurfaceSnapshot { return structuredClone(this.current); }
  private emit(event: HostEvent): void { for (const listener of this.listeners) listener(structuredClone(event)); }
}
export function createMockTransport(initial?: Partial<SurfaceSnapshot>): LearningTransport { return new MockLearningTransport(initial); }