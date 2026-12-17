import { z } from 'zod';

export const SCHEMA_VERSION = 1 as const;
export const idSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'invalid id');
export const semverSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'invalid semver');
export const semverRangeSchema = z.string().min(1).max(64);
export const isoDateTimeSchema = z.string().datetime({ offset: true });
export const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/, 'invalid sha256');
export const revealKeySchema = z.string().regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/, 'invalid reveal key');
export const capabilityIdSchema = z.string().regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/, 'invalid capability id');
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export const jsonObjectSchema = z.record(z.string(), z.unknown());

// Shared structural types only; errors use stable codes so clients do not parse prose.
export const errorCodeSchema = z.enum([
  'INVALID_INPUT', 'NOT_FOUND', 'CONFLICT', 'NOT_AVAILABLE', 'NOT_REVEALED',
  'CAPABILITY_MISSING', 'INVALID_STATE', 'OPERATION_CANCELLED', 'TIMEOUT',
  'IO_ERROR', 'INTEGRITY_ERROR', 'INCOMPATIBLE_VERSION', 'PLUGIN_FAILED', 'INTERNAL_ERROR',
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;
export const domainErrorSchema = z.object({ code: errorCodeSchema, message: z.string(), details: jsonObjectSchema.optional() });
export type DomainError = z.infer<typeof domainErrorSchema>;
export type Result<T> = { ok: true; value: T } | { ok: false; error: DomainError };
export function ok<T>(value: T): Result<T> { return { ok: true, value }; }
export function fail<T = never>(code: ErrorCode, message: string, details?: Record<string, unknown>): Result<T> {
  return { ok: false, error: { code, message, ...(details ? { details } : {}) } };
}
