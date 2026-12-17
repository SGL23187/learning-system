import { randomUUID } from 'node:crypto';
import type { ZodType } from 'zod';
import { commandDescriptorSchema, commandInvocationSchema, commandOutcomeSchema, type CommandDescriptor, type CommandInvocation, type CommandOutcome, type Operation, type OperationProgress } from '@lms/contracts';

export interface CommandContext { operationId: string; signal: AbortSignal; report(progress: OperationProgress, message?: string, result?: Record<string, unknown>): void; }
export interface CommandGuardResult { available: boolean; reason?: string; }
export interface CommandRegistration { descriptor: Omit<CommandDescriptor, 'available' | 'unavailableReason' | 'execution'> & { execution?: 'remote' }; handler(args: Record<string, unknown>, ctx: CommandContext): unknown | Promise<unknown>; inputSchema?: ZodType; guard?: () => CommandGuardResult; longRunning?: boolean; }
interface Registered { descriptor: CommandDescriptor; handler: CommandRegistration['handler']; inputSchema?: ZodType; guard?: CommandRegistration['guard']; longRunning: boolean; }
interface InvocationRecord { commandId: string; argsKey: string; promise: Promise<CommandOutcome>; }
const now = (): string => new Date().toISOString(); const clone = <T>(value: T): T => structuredClone(value); const argsKey = (args: Record<string, unknown>): string => JSON.stringify(Object.fromEntries(Object.entries(args).sort(([a], [b]) => a.localeCompare(b))));

/** Generic local command execution: validated domain commands, idempotent retries, observable operations and cancellation. */
export class CommandRuntime {
  private readonly commands = new Map<string, Registered>(); private readonly invocations = new Map<string, InvocationRecord>(); private readonly operations = new Map<string, Operation>(); private readonly controllers = new Map<string, AbortController>(); private readonly listeners = new Set<(operation: Operation) => void>();
  register(registration: CommandRegistration): () => void {
    const base = commandDescriptorSchema.parse({ ...registration.descriptor, execution: 'remote', available: true }); if (this.commands.has(base.id)) throw new Error(`命令重复注册: ${base.id}`);
    this.commands.set(base.id, { descriptor: base, handler: registration.handler, ...(registration.inputSchema ? { inputSchema: registration.inputSchema } : {}), ...(registration.guard ? { guard: registration.guard } : {}), longRunning: Boolean(registration.longRunning) });
    return () => { this.commands.delete(base.id); };
  }
  private view(registered: Registered): CommandDescriptor { let guard: CommandGuardResult = { available: true }; try { guard = registered.guard?.() ?? guard; } catch (error) { guard = { available: false, reason: error instanceof Error ? error.message : '当前不可用' }; } return commandDescriptorSchema.parse({ ...registered.descriptor, available: guard.available, ...(guard.reason ? { unavailableReason: guard.reason } : {}) }); }
  list(): CommandDescriptor[] { return [...this.commands.values()].map((registered) => this.view(registered)); }
  getOperation(id: string): Operation | undefined { const operation = this.operations.get(id); return operation ? clone(operation) : undefined; }
  listOperations(): Operation[] { return [...this.operations.values()].map(clone); }
  onOperation(listener: (operation: Operation) => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private update(operation: Operation, patch: Partial<Operation>): void { Object.assign(operation, patch, { updatedAt: now() }); for (const listener of this.listeners) { try { listener(clone(operation)); } catch { /* a broken observer does not stop the command */ } } }
  private failed(inv: CommandInvocation, code: 'NOT_FOUND' | 'NOT_AVAILABLE' | 'INVALID_INPUT' | 'INTERNAL_ERROR', message: string): CommandOutcome { return commandOutcomeSchema.parse({ invocationId: inv.invocationId, commandId: inv.commandId, status: 'failed', error: { code, message } }); }
  execute(input: CommandInvocation): Promise<CommandOutcome> {
    let invocation: CommandInvocation; try { invocation = commandInvocationSchema.parse(input); } catch (error) { return Promise.resolve(this.failed(input, 'INVALID_INPUT', '命令调用格式无效')); }
    const key = argsKey(invocation.args); const prior = this.invocations.get(invocation.invocationId); if (prior) return prior.commandId === invocation.commandId && prior.argsKey === key ? prior.promise : Promise.resolve(this.failed(invocation, 'INVALID_INPUT', '同一调用标识被用于不同请求'));
    const registered = this.commands.get(invocation.commandId); if (!registered) return Promise.resolve(this.failed(invocation, 'NOT_FOUND', '命令不存在')); const descriptor = this.view(registered); if (!descriptor.available) return Promise.resolve(this.failed(invocation, 'NOT_AVAILABLE', descriptor.unavailableReason ?? '当前条件不满足'));
    let args: Record<string, unknown> = invocation.args; if (registered.inputSchema) { const parsed = registered.inputSchema.safeParse(invocation.args); if (!parsed.success) return Promise.resolve(this.failed(invocation, 'INVALID_INPUT', parsed.error.issues[0]?.message ?? '命令参数无效')); args = parsed.data as Record<string, unknown>; }
    const promise = registered.longRunning ? Promise.resolve(this.launch(invocation, registered, args)) : this.runShort(invocation, registered, args); const record = { commandId: invocation.commandId, argsKey: key, promise }; this.invocations.set(invocation.invocationId, record); promise.catch(() => { /* every branch maps errors to outcomes */ }); return promise;
  }
  private async runShort(invocation: CommandInvocation, registered: Registered, args: Record<string, unknown>): Promise<CommandOutcome> {
    const id = 'op-' + randomUUID(); const startedAt = now(); const controller = new AbortController(); const operation: Operation = { id, commandId: invocation.commandId, invocationId: invocation.invocationId, title: registered.descriptor.title, status: 'running', startedAt, updatedAt: startedAt }; this.operations.set(id, operation); this.controllers.set(id, controller);
    const ctx: CommandContext = { operationId: id, signal: controller.signal, report: (progress, message, extra) => this.update(operation, { progress: clone(progress), ...(message ? { message } : {}), ...(extra ?? {}) }) };
    try { const result = await registered.handler(args, ctx); const finishedAt = now(); this.update(operation, { status: 'succeeded', result, finishedAt }); return commandOutcomeSchema.parse({ invocationId: invocation.invocationId, commandId: invocation.commandId, status: 'succeeded', operationId: id, result }); } catch (error) { if (controller.signal.aborted) return commandOutcomeSchema.parse({ invocationId: invocation.invocationId, commandId: invocation.commandId, status: 'failed', error: { code: 'OPERATION_CANCELLED', message: '操作已取消' } }); const message = error instanceof Error ? error.message : '命令执行失败'; const finishedAt = now(); this.update(operation, { status: 'failed', error: { code: 'INTERNAL_ERROR', message }, finishedAt }); return this.failed(invocation, 'INTERNAL_ERROR', message); } finally { this.controllers.delete(id); }
  }
  private launch(invocation: CommandInvocation, registered: Registered, args: Record<string, unknown>): CommandOutcome {
    const id = 'op-' + randomUUID(); const startedAt = now(); const controller = new AbortController(); const operation: Operation = { id, commandId: invocation.commandId, invocationId: invocation.invocationId, title: registered.descriptor.title, status: 'running', startedAt, updatedAt: startedAt }; this.operations.set(id, operation); this.controllers.set(id, controller);
    const ctx: CommandContext = { operationId: id, signal: controller.signal, report: (progress, message, extra) => { if (operation.status === 'running') this.update(operation, { progress: clone(progress), ...(message ? { message } : {}), ...(extra ?? {}) }); } };
    queueMicrotask(async () => { try { const result = await registered.handler(args, ctx); if (operation.status === 'cancelled') return; const finishedAt = now(); this.update(operation, { status: 'succeeded', result, finishedAt }); } catch (error) { if (operation.status === 'cancelled' || controller.signal.aborted) return; const message = error instanceof Error ? error.message : '命令执行失败'; this.update(operation, { status: 'failed', error: { code: 'INTERNAL_ERROR', message }, finishedAt: now() }); } finally { this.controllers.delete(id); } });
    return commandOutcomeSchema.parse({ invocationId: invocation.invocationId, commandId: invocation.commandId, status: 'accepted', operationId: id });
  }
  cancel(operationId: string): boolean { const operation = this.operations.get(operationId); if (!operation || (operation.status !== 'running' && operation.status !== 'queued' && operation.status !== 'waiting')) return false; const controller = this.controllers.get(operationId); this.update(operation, { status: 'cancelled', finishedAt: now(), message: '操作已取消' }); controller?.abort(); return true; }
}