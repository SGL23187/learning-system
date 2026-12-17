import { z } from 'zod';
import { idSchema, isoDateTimeSchema, jsonObjectSchema, SCHEMA_VERSION, sha256Schema } from './common.ts';
import { checkResultSchema, lessonRunStatusSchema, stepViewSchema, type LessonRunView, type StepView } from './lessons.ts';

export const artifactRefSchema = z.object({ sha256: sha256Schema, size: z.number().int().nonnegative(), contentType: z.string().min(1).max(120), filename: z.string().min(1).max(255).optional() });
export type ArtifactRef = z.infer<typeof artifactRefSchema>;
export const evidenceKindSchema = z.string().regex(/^[a-z][a-z0-9._-]*$/).max(80);
export const evidenceInputSchema = z.object({
  runId: idSchema, courseId: idSchema, lessonId: idSchema, stepId: idSchema, checkId: idSchema.optional(),
  kind: evidenceKindSchema, source: z.enum(['checker', 'runtime', 'learner', 'system']), observedAt: isoDateTimeSchema,
  summary: z.string().max(2000), data: jsonObjectSchema.default({}), artifacts: z.array(artifactRefSchema).default([]),
});
export type EvidenceInput = z.infer<typeof evidenceInputSchema>;
export const evidenceRecordSchema = evidenceInputSchema.extend({
  schemaVersion: z.literal(SCHEMA_VERSION), id: idSchema, integrity: z.object({ algorithm: z.literal('sha256'), digest: sha256Schema }),
});
export type EvidenceRecord = z.infer<typeof evidenceRecordSchema>;
export function evidenceDigestPayload(record: Omit<EvidenceRecord, 'id' | 'integrity'>): string {
  // Stable key ordering makes the digest reproducible across processes.
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]));
    return value;
  };
  return JSON.stringify(canonical(record));
}

export const reportSectionSchema = z.object({ id: idSchema, title: z.string().min(1).max(200), markdown: z.string(), evidenceIds: z.array(idSchema).default([]) });
export type ReportSection = z.infer<typeof reportSectionSchema>;
export const reportModelSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION), title: z.string().min(1).max(200), generatedAt: isoDateTimeSchema,
  course: z.object({ id: idSchema, version: z.string() }), lesson: z.object({ id: idSchema, version: z.string(), title: z.string() }),
  status: lessonRunStatusSchema, sections: z.array(reportSectionSchema), evidenceIds: z.array(idSchema), artifactDigests: z.array(sha256Schema),
});
export type ReportModel = z.infer<typeof reportModelSchema>;
export const ARCHIVE_FORMAT_VERSION = '1.0.0' as const;
export const archiveEntrySchema = z.object({ path: z.string().min(1).regex(/^(?![\/\\])(?!.*\.\.)[^\\]+$/, 'archive path must be relative posix'), kind: z.enum(['report', 'evidence', 'artifact', 'metadata']), sha256: sha256Schema, size: z.number().int().nonnegative() });
export type ArchiveEntry = z.infer<typeof archiveEntrySchema>;
export const archiveManifestSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION), formatVersion: z.literal(ARCHIVE_FORMAT_VERSION), generatedAt: isoDateTimeSchema,
  engineVersion: z.string().min(1), course: z.object({ id: idSchema, version: z.string() }), lesson: z.object({ id: idSchema, version: z.string(), title: z.string() }),
  entries: z.array(archiveEntrySchema).min(1), reportPath: z.string().min(1), evidencePath: z.string().min(1),
});
export type ArchiveManifest = z.infer<typeof archiveManifestSchema>;
// Re-exported view helper so consumers can validate a step projection without importing lessons.
export const lessonProjectionSchema = z.object({ status: lessonRunStatusSchema, steps: z.array(stepViewSchema), currentStepId: z.string().optional(), checks: z.array(checkResultSchema).optional() });
export type LessonProjection = Pick<LessonRunView, 'status' | 'currentStepId'> & { steps: StepView[] };
