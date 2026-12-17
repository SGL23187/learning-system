export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export interface LogEntry { seq: number; timestamp: string; level: LogLevel; scope: string; message: string; data?: Record<string, unknown>; }
const LEVEL_WEIGHT: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
export interface ChildLogger { debug(message: string, data?: Record<string, unknown>): LogEntry; info(message: string, data?: Record<string, unknown>): LogEntry; warn(message: string, data?: Record<string, unknown>): LogEntry; error(message: string, data?: Record<string, unknown>): LogEntry; }
export interface LogFilter { afterSeq?: number; limit?: number; minLevel?: LogLevel; scope?: string; }
/** Bounded in-memory system log. It records operation and failure context, never course evidence. */
export class DiagnosticsLog {
  private readonly entries: LogEntry[] = []; private sequence = 0;
  constructor(readonly capacity = 500) { if (!Number.isInteger(capacity) || capacity < 1) throw new Error('日志容量必须是正整数'); }
  write(level: LogLevel, scope: string, message: string, data?: Record<string, unknown>): LogEntry { const entry: LogEntry = { seq: ++this.sequence, timestamp: new Date().toISOString(), level, scope, message: message.slice(0, 2000), ...(data ? { data: structuredClone(data) } : {}) }; this.entries.push(entry); if (this.entries.length > this.capacity) this.entries.splice(0, this.entries.length - this.capacity); return structuredClone(entry); }
  debug(scope: string, message: string, data?: Record<string, unknown>): LogEntry { return this.write('debug', scope, message, data); } info(scope: string, message: string, data?: Record<string, unknown>): LogEntry { return this.write('info', scope, message, data); } warn(scope: string, message: string, data?: Record<string, unknown>): LogEntry { return this.write('warn', scope, message, data); } error(scope: string, message: string, data?: Record<string, unknown>): LogEntry { return this.write('error', scope, message, data); }
  query(filter: LogFilter = {}): LogEntry[] { const after = Math.max(0, filter.afterSeq ?? 0); const limit = Math.max(1, Math.min(filter.limit ?? 200, this.capacity)); const min = LEVEL_WEIGHT[filter.minLevel ?? 'debug']; let selected = this.entries.filter((entry) => entry.seq > after && LEVEL_WEIGHT[entry.level] >= min && (!filter.scope || entry.scope === filter.scope)); if (after === 0 && selected.length > limit) selected = selected.slice(-limit); else if (selected.length > limit) selected = selected.slice(0, limit); return selected.map((entry) => structuredClone(entry)); }
  child(scope: string): ChildLogger { return { debug: (message, data) => this.debug(scope, message, data), info: (message, data) => this.info(scope, message, data), warn: (message, data) => this.warn(scope, message, data), error: (message, data) => this.error(scope, message, data) }; }
  clear(): void { this.entries.splice(0); }
}
export interface DiagnosticProbe { id: string; title: string; run(): Promise<{ ok: boolean; summary: string; details?: Record<string, unknown> }> | { ok: boolean; summary: string; details?: Record<string, unknown> }; }
export interface HealthCheckResult { id: string; title: string; ok: boolean; summary: string; details?: Record<string, unknown>; durationMs: number; }
export interface HealthReport { generatedAt: string; ok: boolean; checks: HealthCheckResult[]; }
export class DiagnosticsService {
  private readonly probes = new Map<string, DiagnosticProbe>();
  constructor(readonly log: DiagnosticsLog = new DiagnosticsLog()) {}
  registerProbe(probe: DiagnosticProbe): () => void { if (this.probes.has(probe.id)) throw new Error(`诊断探针重复注册: ${probe.id}`); this.probes.set(probe.id, probe); return () => { this.probes.delete(probe.id); }; }
  async health(): Promise<HealthReport> { const checks: HealthCheckResult[] = []; for (const probe of this.probes.values()) { const started = Date.now(); try { const result = await probe.run(); checks.push({ id: probe.id, title: probe.title, ok: result.ok, summary: result.summary, ...(result.details ? { details: structuredClone(result.details) } : {}), durationMs: Date.now() - started }); } catch (error) { const summary = error instanceof Error ? error.message : '探针执行失败'; this.log.error('diagnostics', `健康探针失败: ${probe.id}`, { summary }); checks.push({ id: probe.id, title: probe.title, ok: false, summary, durationMs: Date.now() - started }); } } return { generatedAt: new Date().toISOString(), ok: checks.every((check) => check.ok), checks }; }
}
