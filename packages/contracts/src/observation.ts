import { z } from 'zod';
import { idSchema, isoDateTimeSchema } from './common.ts';

/** Public observation data only: no execution API, arbitrary arguments, or private grading material. */
const linuxPathSchema = z.string().min(1).max(4096)
  .refine((value) => /^\/(?:[A-Za-z0-9._@+-]+(?:\/[A-Za-z0-9._@+-]+)*)?$/.test(value)
    && !/\/(?:\.{1,2})(?:\/|$)/.test(value), 'expected a normalized absolute Linux directory path');

export const experimentDirectoryEntrySchema = z.object({
  name: z.string().min(1).max(255).refine((name) => !name.includes('\0') && !name.includes('/') && !name.includes('\\'), 'invalid directory entry name')
    .refine((name) => name !== '.' && name !== '..', 'reserved directory entry name'),
  kind: z.enum(['file', 'directory', 'symlink', 'other']),
  sizeBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
}).strict();
export type ExperimentDirectoryEntry = z.infer<typeof experimentDirectoryEntrySchema>;

export const experimentDirectoryObservationSchema = z.object({
  dir: linuxPathSchema,
  exists: z.boolean().default(false),
  entries: z.array(experimentDirectoryEntrySchema).max(10000),
}).strict();
export type ExperimentDirectoryObservation = z.infer<typeof experimentDirectoryObservationSchema>;

const toolStatusSchema = z.enum(['available', 'unavailable', 'unknown', 'error']);
export const experimentToolObservationSchema = z.object({
  tool: z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/, 'invalid tool name'),
  status: toolStatusSchema,
  version: z.string().min(1).max(160).optional(),
  reason: z.string().min(1).max(1000).optional(),
  probeCommand: z.array(z.string().min(1).max(160).refine((arg) => !/[\x00-\x1f\x7f]/.test(arg), 'control characters in probe argument')).min(1).max(8).optional(),
}).strict().superRefine((item, ctx) => {
  if (item.status !== 'available' && (item.version !== undefined || item.probeCommand !== undefined)) {
    ctx.addIssue({ code: 'custom', path: ['version'], message: 'only an available tool carries a version or probe evidence' });
  }
});
export type ExperimentToolObservation = z.infer<typeof experimentToolObservationSchema>;

/** Current public learning/execution focus, never a submitted answer or hidden implementation. */
const observationFocusShape = {
  kind: z.enum(['learn', 'lab', 'operation']),
  title: z.string().min(1).max(160).optional(),
  objective: z.string().min(1).max(1000).optional(),
  action: z.enum(['reading', 'observing', 'checking', 'running', 'waiting', 'succeeded', 'failed']).optional(),
  courseId: idSchema.optional(),
  lessonId: idSchema.optional(),
  stepId: idSchema.optional(),
  labId: idSchema.optional(),
  activityId: idSchema.optional(),
  operationId: idSchema.optional(),
};
export const observationFocusSchema = z.discriminatedUnion('kind', [
  z.object({ ...observationFocusShape, kind: z.literal('learn') }).strict().superRefine((focus, ctx) => {
    if (!focus.courseId && !focus.lessonId && !focus.stepId) ctx.addIssue({ code: 'custom', path: ['kind'], message: 'learn focus needs a course, lesson, or step identifier' });
  }),
  z.object({ ...observationFocusShape, kind: z.literal('lab') }).strict().superRefine((focus, ctx) => {
    if (!focus.labId && !focus.activityId) ctx.addIssue({ code: 'custom', path: ['kind'], message: 'lab focus needs a lab or activity identifier' });
  }),
  z.object({ ...observationFocusShape, kind: z.literal('operation') }).strict().superRefine((focus, ctx) => {
    if (!focus.operationId) ctx.addIssue({ code: 'custom', path: ['operationId'], message: 'operation focus needs an operation identifier' });
  }),
]);
export type ObservationFocus = z.infer<typeof observationFocusSchema>;

export const experimentObservationSchema = z.object({
  schemaVersion: z.literal(1),
  observedAt: isoDateTimeSchema,
  explorationDir: linuxPathSchema.optional(),
  directory: experimentDirectoryObservationSchema.nullable().optional(),
  tools: z.array(experimentToolObservationSchema).max(64).superRefine((tools, ctx) => {
    const names = new Set<string>();
    for (const [index, item] of tools.entries()) {
      if (names.has(item.tool)) ctx.addIssue({ code: 'custom', path: [index, 'tool'], message: 'each tool has one current observation' });
      names.add(item.tool);
    }
  }).optional(),
  focus: observationFocusSchema.optional(),
  source: z.enum(['workspace', 'lesson', 'lab', 'terminal', 'probe']),
}).strict().superRefine((observation, ctx) => {
  if (observation.directory && observation.directory.dir !== observation.explorationDir) {
    ctx.addIssue({ code: 'custom', path: ['directory', 'dir'], message: 'directory must describe explorationDir' });
  }
  if (!observation.explorationDir && observation.directory?.exists) {
    ctx.addIssue({ code: 'custom', path: ['explorationDir'], message: 'an existing directory needs a current exploration path' });
  }
  if (observation.directory && !observation.directory.exists && observation.directory.entries.length > 0) {
    ctx.addIssue({ code: 'custom', path: ['directory', 'entries'], message: 'a missing directory has no visible entries' });
  }
  for (const [index, item] of (observation.tools ?? []).entries()) {
    if (item.status !== 'available' && (item.version !== undefined || item.probeCommand !== undefined)) {
      ctx.addIssue({ code: 'custom', path: ['tools', index, 'version'], message: 'only an available tool carries a version or probe evidence' });
    }
  }
});
export type ExperimentObservation = z.infer<typeof experimentObservationSchema>;

