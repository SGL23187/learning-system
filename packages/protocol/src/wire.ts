import { z } from 'zod';
import type { CodingPracticeState } from '@lms/contracts';
import { commandInvocationSchema, commandOutcomeSchema, domainErrorSchema, idSchema, isoDateTimeSchema, operationSchema, surfaceSnapshotSchema } from '@lms/contracts';

export const PROTOCOL_VERSION = 1 as const;
export const DEFAULT_HOST_PORT = 47831;
export const LOOPBACK_HOST = '127.0.0.1';
export const authHeader = 'x-lms-token';

export const bootstrapInfoSchema = z.object({ protocolVersion: z.literal(PROTOCOL_VERSION), engineVersion: z.string(), workspaceName: z.string(), token: z.string().min(16) });
export type BootstrapInfo = z.infer<typeof bootstrapInfoSchema>;
export const rpcRequestSchema = z.object({ invocation: commandInvocationSchema });
export type RpcRequest = z.infer<typeof rpcRequestSchema>;
export const rpcResponseSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), outcome: commandOutcomeSchema }),
  z.object({ ok: z.literal(false), error: domainErrorSchema }),
]);
export type RpcResponse = z.infer<typeof rpcResponseSchema>;
export const hostEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('snapshot'), surface: surfaceSnapshotSchema }),
  z.object({ type: z.literal('operation'), operation: operationSchema }),
  z.object({ type: z.literal('ping'), at: isoDateTimeSchema }),
]);
export type HostEvent = z.infer<typeof hostEventSchema>;
export const terminalFrameSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('data'), streamId: idSchema, data: z.string() }),
  z.object({ type: z.literal('exit'), streamId: idSchema, exitCode: z.number().int().nullable() }),
]);
export type TerminalFrame = z.infer<typeof terminalFrameSchema>;
export const logLevelSchema = z.enum(['debug', 'info', 'warn', 'error']);
export const diagnosticLogEntrySchema = z.object({ seq: z.number().int().positive(), timestamp: isoDateTimeSchema, level: logLevelSchema, scope: z.string(), message: z.string(), data: z.record(z.string(), z.unknown()).optional() });
export type DiagnosticLogEntry = z.infer<typeof diagnosticLogEntrySchema>;
export const healthCheckResultSchema = z.object({ id: z.string(), title: z.string(), ok: z.boolean(), summary: z.string(), details: z.record(z.string(), z.unknown()).optional(), durationMs: z.number().nonnegative() });
export const healthReportSchema = z.object({ generatedAt: isoDateTimeSchema, ok: z.boolean(), checks: z.array(healthCheckResultSchema) });
export const diagnosticsResponseSchema = z.object({ entries: z.array(diagnosticLogEntrySchema), health: healthReportSchema });
export type DiagnosticsResponse = z.infer<typeof diagnosticsResponseSchema>;
export const environmentReportSchema = z.object({ providerId: z.string(), title: z.string(), state: z.enum(['unknown', 'ready', 'needs-setup', 'waiting-restart', 'unavailable', 'error']), summary: z.string(), observedAt: isoDateTimeSchema, offers: z.array(z.object({ id: z.string(), version: z.string() })), availableCapabilities: z.array(z.object({ id: z.string(), version: z.string() })), details: z.record(z.string(), z.unknown()) });
export type EnvironmentReport = z.infer<typeof environmentReportSchema>;
export const terminalSessionInfoSchema = z.object({ id: z.string(), distribution: z.string(), state: z.enum(['running', 'exited', 'closed']), exitCode: z.number().int().nullable(), createdAt: z.string(), dimensions: z.object({ cols: z.number(), rows: z.number() }).nullable() });
export const terminalReplaySchema = z.object({ session: terminalSessionInfoSchema, chunks: z.array(z.object({ seq: z.number().int().positive(), data: z.string() })), truncated: z.boolean() });
export const terminalSessionListSchema = z.object({ sessions: z.array(terminalSessionInfoSchema) });
export type TerminalSessionInfo = z.infer<typeof terminalSessionInfoSchema>;
export type TerminalReplay = z.infer<typeof terminalReplaySchema>;
export const protocolPaths = { bootstrap: '/api/bootstrap', surface: '/api/surface', invoke: '/api/invoke', events: '/api/events', operation: (id: string) => `/api/operations/${encodeURIComponent(id)}`, cancel: (id: string) => `/api/operations/${encodeURIComponent(id)}/cancel`, health: '/api/health', diagnostics: '/api/diagnostics', environments: '/api/environments', experimentObservation: '/api/experiment-observation' } as const;

export interface LearningTransport {
  bootstrap(): Promise<BootstrapInfo>;
  surface(): Promise<SurfaceSnapshot>;
  invoke(invocation: z.input<typeof commandInvocationSchema>): Promise<RpcResponse>;
  diagnostics(afterSeq?: number, limit?: number): Promise<DiagnosticsResponse>;
  environment(): Promise<EnvironmentReport>;
  /** Read-only observation of the current experiment. Only the explicit refresh action calls this endpoint. */
  observeExperiment?(): Promise<import('@lms/contracts').ExperimentObservation>;
  listTerminals(): Promise<{ sessions: TerminalSessionInfo[] }>;
  createTerminal(): Promise<{ session: TerminalSessionInfo }>;
  terminalOutput(id: string, afterSeq?: number): Promise<TerminalReplay>;
  terminalInput(id: string, data: string): Promise<{ accepted: boolean }>;
  closeTerminal(id: string): Promise<{ closed: boolean }>;
  codingPractice?(): Promise<CodingPracticeState>;
  saveCodingPractice?(source: string): Promise<CodingPracticeState>;
  compileCodingPractice?(source: string): Promise<CodingPracticeState>;
  subscribe(listener: (event: HostEvent) => void, onConnection?: (connected: boolean) => void): () => void;
}
import type { SurfaceSnapshot } from '@lms/contracts';
