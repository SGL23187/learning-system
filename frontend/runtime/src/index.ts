import type { CodingPracticeState, CommandDescriptor, ExperimentObservation, FrontendContribution, FrontendModuleManifest, SurfaceSnapshot } from '@lms/contracts';
import type { LearningTransport } from '@lms/protocol';

/** User-action signals for cross-module readiness. No provider/terminal call happens until an explicit action or a verified success. */
export type EnvironmentNotice =
  | { kind: 'check-failed'; commandId: string; operationId?: string }
  | { kind: 'environment-ready'; source: 'check' | 'probe'; summary: string; signal: number };
export interface RuntimeState { phase: 'idle' | 'connecting' | 'ready' | 'error'; surface: SurfaceSnapshot | null; connected: boolean; error: string | null; pendingCommandIds: string[]; lastCommandError: string | null; lastCommandResult: unknown; progress: string[]; environmentNotice: EnvironmentNotice | null; observationError: string | null; observingExperiment: boolean; }
export interface ModuleComponentProps { client: LearningClient; surface: SurfaceSnapshot; contribution: FrontendContribution; }
export type ModuleComponent = (props: ModuleComponentProps) => import('react').ReactNode;
export interface ClientModule { manifest: FrontendModuleManifest; components: Record<string, ModuleComponent>; activate?: (client: LearningClient) => void | (() => void); }
const EMPTY_SURFACE: SurfaceSnapshot = { revision: 0, grantedRevealKeys: [], contributions: [], commands: [], destinations: [], operations: [], notices: [], lesson: null, lessonCatalog: [] };
function makeInvocationId(): string { const c = globalThis.crypto; if (c && 'randomUUID' in c) return c.randomUUID(); return 'inv-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }

/** Client-side plugin host. Domain state belongs to the server projection; only ephemeral UI state lives here. */
export class LearningClient {
  private state: RuntimeState = { phase: 'idle', surface: null, connected: false, error: null, pendingCommandIds: [], lastCommandError: null, lastCommandResult: null, progress: [], environmentNotice: null, observationError: null, observingExperiment: false };
  private observingExperiment = false;
  private readonly modules = new Map<string, ClientModule>(); private readonly moduleDisposers = new Map<string, () => void>(); private readonly localHandlers = new Map<string, (args: Record<string, unknown>) => void | Promise<void>>();
  private readonly listeners = new Set<() => void>(); private unsubscribeTransport: (() => void) | null = null;
  constructor(private readonly transport: LearningTransport) {}
  getState = (): RuntimeState => this.state;
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private set(patch: Partial<RuntimeState>): void { this.state = { ...this.state, ...patch }; for (const l of this.listeners) l(); }
  registerModule(module: ClientModule): () => void {
    if (this.modules.has(module.manifest.id)) throw new Error(`前端模块重复注册: ${module.manifest.id}`);
    for (const c of module.manifest.contributions) if (!module.components[c.componentKey]) throw new Error(`模块 ${module.manifest.id} 缺少组件 ${c.componentKey}`);
    this.modules.set(module.manifest.id, module); const disposeActivation = module.activate?.(this); this.moduleDisposers.set(module.manifest.id, typeof disposeActivation === 'function' ? disposeActivation : () => {});
    return () => { this.moduleDisposers.get(module.manifest.id)?.(); this.moduleDisposers.delete(module.manifest.id); this.modules.delete(module.manifest.id); };
  }
  resolveComponent(contribution: FrontendContribution): ModuleComponent | undefined { return this.modules.get(contribution.moduleId)?.components[contribution.componentKey]; }
  getRegisteredModuleIds(): string[] { return [...this.modules.keys()].sort(); }
  registerLocalCommand(id: string, handler: (args: Record<string, unknown>) => void | Promise<void>): () => void { this.localHandlers.set(id, handler); return () => { this.localHandlers.delete(id); }; }
  async start(): Promise<void> {
    if (this.state.phase !== 'idle' && this.state.phase !== 'error') return;
    this.set({ phase: 'connecting', error: null, progress: ['正在连接本机学习宿主…'] });
    try { const info = await this.transport.bootstrap(); this.set({ progress: [...this.state.progress, `宿主已响应：协议 v${info.protocolVersion}，引擎 ${info.engineVersion}`, '正在读取课程进度与学习状态…'] }); const surface = await this.transport.surface(); this.set({ progress: [...this.state.progress, `学习状态已载入：修订 ${surface.revision}，${surface.lessonCatalog.length} 门课程`], surface, phase: 'ready', connected: true }); this.unsubscribeTransport?.(); this.unsubscribeTransport = this.transport.subscribe((event) => { if (event.type === 'snapshot') this.set({ surface: event.surface }); else if (event.type === 'operation' && this.state.surface) { const exists = this.state.surface.operations.some((o) => o.id === event.operation.id); this.set({ surface: { ...this.state.surface, operations: exists ? this.state.surface.operations.map((o) => o.id === event.operation.id ? event.operation : o) : [...this.state.surface.operations, event.operation] } }); } }, (connected) => this.set({ connected })); } catch (error) { this.set({ progress: [...this.state.progress, `连接失败：${error instanceof Error ? error.message : '未知错误'}`], phase: 'error', connected: false, error: error instanceof Error ? error.message : '连接学习宿主失败' }); }
  }
  diagnostics(afterSeq = 0, limit = 200): ReturnType<LearningTransport['diagnostics']> { return this.transport.diagnostics(afterSeq, limit); }
  /** Returns the raw observation plus a signal when the ready report is actually usable. */
  async environment(): Promise<Awaited<ReturnType<LearningTransport['environment']>>> {
    const report = await this.transport.environment();
    if (report.state === 'ready') { const previous = this.state.environmentNotice; const signal = previous?.kind === 'environment-ready' ? previous.signal + 1 : 1; this.set({ environmentNotice: { kind: 'environment-ready', source: 'probe', summary: report.summary, signal } }); }
    return report;
  }
  getEnvironmentNotice = (): EnvironmentNotice | null => this.state.environmentNotice;
  /** Called by the lesson surface for a readiness result returned by an explicit lesson action. */
  noteLessonEnvironment(result: { passed: boolean; commandId: string; operationId?: string; environment?: { state: string; summary?: string } | null }): void {
    if (result.passed && result.environment?.state === 'ready') { const previous = this.state.environmentNotice; const signal = previous?.kind === 'environment-ready' ? previous.signal + 1 : 1; this.set({ environmentNotice: { kind: 'environment-ready', source: 'check', summary: result.environment.summary ?? 'WSL 已就绪', signal } }); }
    else if (!result.passed) this.set({ environmentNotice: { kind: 'check-failed', commandId: result.commandId, ...(result.operationId ? { operationId: result.operationId } : {}) } });
  }
  /** Explicit action only: reads the selected experiment's real public observation, retaining the last good result if refresh fails. */
  private async practiceBridge<T>(action: () => Promise<T>): Promise<T | null> { try { return await action(); } catch (cause) { this.set({ lastCommandError: cause instanceof Error ? cause.message : String(cause) }); return null; } }
  getCodingPractice = (): Promise<CodingPracticeState | null> => this.codingPractice();
  async codingPractice() { return this.practiceBridge(async () => { const p = this.transport.codingPractice; if (!p) throw new Error('当前宿主尚未提供编程练习。'); return await p.call(this.transport); }); }
  async saveCodingPractice(source: string) { return this.practiceBridge(async () => { const p = this.transport.saveCodingPractice; if (!p) throw new Error('当前宿主尚未提供编程练习。'); return await p.call(this.transport, source); }); }
  async compileCodingPractice(source: string) { return this.practiceBridge(async () => { const p = this.transport.compileCodingPractice; if (!p) throw new Error('当前宿主尚未提供编程练习。'); return await p.call(this.transport, source); }); }

  async observeExperiment(): Promise<ExperimentObservation | null> { if (this.state.observingExperiment) return null; if (!this.transport.observeExperiment) { this.set({ observationError: '当前客户端未提供实验观察通道。' }); return null; } this.set({ observingExperiment: true, observationError: null }); try { const observation = await this.transport.observeExperiment(); const surface = this.state.surface; if (surface) { const next = { ...surface, observation }; this.set({ surface: next, observationError: null }); } return observation; } catch (error) { this.set({ observationError: error instanceof Error ? error.message : '读取当前实验状态失败' }); return null; } finally { this.set({ observingExperiment: false }); } }
  listTerminals() { return this.transport.listTerminals(); }
  createTerminal() { return this.transport.createTerminal(); }
  terminalOutput(id: string, afterSeq = 0) { return this.transport.terminalOutput(id, afterSeq); }
  terminalInput(id: string, data: string) { return this.transport.terminalInput(id, data); }
  closeTerminal(id: string) { return this.transport.closeTerminal(id); }
  dispose(): void { for (const d of this.moduleDisposers.values()) d(); this.unsubscribeTransport?.(); this.unsubscribeTransport = null; this.set({ connected: false }); }
  command(id: string): CommandDescriptor | undefined { return this.state.surface?.commands.find((c) => c.id === id); }
  async run(commandId: string, args: Record<string, unknown> = {}): Promise<boolean> {
    const descriptor = this.command(commandId); if (!descriptor) { this.set({ lastCommandError: '命令尚未显现或不存在' }); return false; } if (!descriptor.available) { this.set({ lastCommandError: descriptor.unavailableReason ?? '当前条件不满足' }); return false; }
    if (this.state.pendingCommandIds.includes(commandId)) return false;
    if (descriptor.execution === 'local') { const handler = this.localHandlers.get(commandId); if (!handler) { this.set({ lastCommandError: '本地命令处理器缺席' }); return false; } try { await handler(args); return true; } catch (error) { this.set({ lastCommandError: error instanceof Error ? error.message : '本地命令失败' }); return false; } }
    this.set({ pendingCommandIds: [...this.state.pendingCommandIds, commandId], lastCommandError: null, lastCommandResult: null, ...(this.state.environmentNotice?.kind === 'check-failed' ? { environmentNotice: null } : {}) });
    try { const result = await this.transport.invoke({ invocationId: makeInvocationId(), commandId, args }); if (!result.ok) { this.set({ lastCommandError: result.error.message }); if (commandId === 'lesson.check') this.noteLessonEnvironment({ passed: false, commandId }); return false; } if (result.outcome.status === 'failed') { this.set({ lastCommandError: result.outcome.error?.message ?? '命令执行失败' }); if (commandId === 'lesson.check') this.noteLessonEnvironment({ passed: false, commandId, ...(result.outcome.operationId ? { operationId: result.outcome.operationId } : {}) }); return false; }
      const value = result.outcome.result as { passed?: boolean; environment?: { state: string; summary?: string } | null } | undefined;
      if (commandId === 'lesson.check') this.noteLessonEnvironment({ passed: value?.passed === true, commandId, ...(result.outcome.operationId ? { operationId: result.outcome.operationId } : {}), environment: value?.environment });
      this.set({ lastCommandResult: result.outcome.result ?? null });
      return true; } catch (error) { this.set({ lastCommandError: error instanceof Error ? error.message : '命令请求失败' }); if (commandId === 'lesson.check') this.noteLessonEnvironment({ passed: false, commandId }); return false; } finally { this.set({ pendingCommandIds: this.state.pendingCommandIds.filter((id) => id !== commandId) }); }  }
}
export function emptySurface(): SurfaceSnapshot { return structuredClone(EMPTY_SURFACE); }
export { WORKSPACE_ACTIVITIES, createWorkspaceSelection, preferredWorkspace, workspaceActivitiesFor, workspaceForContribution, workspaceForDestination, type WorkspaceActivity, type WorkspaceStorage } from './workspace';