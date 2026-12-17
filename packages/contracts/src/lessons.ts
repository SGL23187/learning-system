import { z } from 'zod';
import { capabilityRequirementSchema } from './manifests.ts';
import { idSchema, jsonObjectSchema, revealKeySchema, semverSchema } from './common.ts';

export const checkDefinitionSchema = z.object({
  id: idSchema,
  title: z.string().min(1).max(160),
  checker: idSchema,
  params: jsonObjectSchema.default({}),
  producesKind: z.string().min(1).max(80),
  description: z.string().max(500).default(''),
});
export type CheckDefinition = z.infer<typeof checkDefinitionSchema>;
export const evidencePolicySchema = z.object({ requiredKinds: z.array(z.string().min(1)).min(1), minCount: z.number().int().positive().default(1) });
export type EvidencePolicy = z.infer<typeof evidencePolicySchema>;
export const stepDefinitionSchema = z.object({
  id: idSchema,
  title: z.string().min(1).max(160),
  objective: z.string().min(1).max(1000),
  guidance: z.string().min(1),
  requires: z.array(capabilityRequirementSchema).default([]),
  allowedCommands: z.array(idSchema).default([]),
  checks: z.array(checkDefinitionSchema).default([]),
  evidencePolicy: evidencePolicySchema,
  unlockOnEnter: z.array(revealKeySchema).default([]),
  unlockOnComplete: z.array(revealKeySchema).default([]),
  recoveryHint: z.string().max(1000).optional(),
});
export type StepDefinition = z.infer<typeof stepDefinitionSchema>;
export const lessonDefinitionSchema = z.object({
  id: idSchema,
  version: semverSchema,
  title: z.string().min(1).max(120),
  summary: z.string().max(1000).default(''),
  requires: z.array(capabilityRequirementSchema).default([]),
  initialUnlock: z.array(revealKeySchema).default([]),
  steps: z.array(stepDefinitionSchema).min(1),
});
export type LessonDefinition = z.infer<typeof lessonDefinitionSchema>;
export const coursePackManifestSchema = z.object({
  schemaVersion: z.literal(1), id: idSchema, version: semverSchema, title: z.string().min(1).max(120),
  description: z.string().max(1000).default(''), requires: z.array(capabilityRequirementSchema).default([]), lessons: z.array(lessonDefinitionSchema).min(1),
});
export type CoursePackManifest = z.infer<typeof coursePackManifestSchema>;

export const stepStatusSchema = z.enum(['locked', 'active', 'blocked', 'completed']);
export type StepStatus = z.infer<typeof stepStatusSchema>;
export const checkResultSchema = z.object({ checkId: idSchema, status: z.enum(['not_run', 'passed', 'failed']), evidenceId: z.string().optional(), summary: z.string().optional() });
export type CheckResult = z.infer<typeof checkResultSchema>;
export const stepViewSchema = z.object({ id: idSchema, title: z.string(), objective: z.string(), guidance: z.string(), status: stepStatusSchema, checks: z.array(checkResultSchema), allowedCommands: z.array(idSchema) });
export type StepView = z.infer<typeof stepViewSchema>;
export const lessonRunStatusSchema = z.enum(['not_started', 'in_progress', 'completed']);
export type LessonRunStatus = z.infer<typeof lessonRunStatusSchema>;
export const lessonRunViewSchema = z.object({
  runId: z.string().optional(), courseId: idSchema, lessonId: idSchema, title: z.string(), status: lessonRunStatusSchema,
  currentStepId: idSchema.optional(), steps: z.array(stepViewSchema), revision: z.number().int().nonnegative(),
});
export type LessonRunView = z.infer<typeof lessonRunViewSchema>;
