import { z } from 'zod';
import { idSchema, revealKeySchema, semverRangeSchema, semverSchema } from './common.ts';
import { commandDescriptorSchema, operationSchema } from './commands.ts';
import { lessonRunViewSchema } from './lessons.ts';
import { labCatalogItemSchema, labRunViewSchema, teacherOverviewSchema } from './laboratory.ts';
import { experimentObservationSchema } from './observation.ts';

export const BUILTIN_SLOTS = ['top-navigation', 'primary', 'context-panel', 'overlay', 'command-footer', 'terminal-dock'] as const;
export const slotIdSchema = z.enum(BUILTIN_SLOTS);
export type SlotId = z.infer<typeof slotIdSchema>;
export const frontendContributionSchema = z.object({
  id: idSchema, moduleId: idSchema, slot: slotIdSchema, componentKey: z.string().min(1).max(120),
  requiresRevealKey: revealKeySchema.optional(), order: z.number().int().default(0), labelKey: z.string().max(160).optional(), description: z.string().max(500).optional(),
});
export type FrontendContribution = z.infer<typeof frontendContributionSchema>;
export const frontendModuleManifestSchema = z.object({
  schemaVersion: z.literal(1), id: idSchema, version: semverSchema, title: z.string().min(1).max(120), engineRange: semverRangeSchema,
  requiresCapabilities: z.array(z.string()).default([]), contributions: z.array(frontendContributionSchema),
});
export type FrontendModuleManifest = z.infer<typeof frontendModuleManifestSchema>;

export const navigationTargetSchema = z.object({ id: idSchema, title: z.string(), kind: z.enum(['lesson', 'step', 'artifact', 'panel']), subtitle: z.string().optional(), revealKey: revealKeySchema.optional() });
export type NavigationTarget = z.infer<typeof navigationTargetSchema>;
export const systemNoticeSchema = z.object({ id: idSchema, severity: z.enum(['info', 'warning', 'error']), title: z.string(), message: z.string().max(2000), recoveryCommandId: idSchema.optional(), alwaysVisible: z.boolean().default(false) });
export type SystemNotice = z.infer<typeof systemNoticeSchema>;
/** The host sends only visible contributions; it also sends all revealed commands with availability reasons. */
export const surfaceSnapshotSchema = z.object({
  revision: z.number().int().nonnegative(), grantedRevealKeys: z.array(revealKeySchema), contributions: z.array(frontendContributionSchema),
  commands: z.array(commandDescriptorSchema), destinations: z.array(navigationTargetSchema), operations: z.array(operationSchema), notices: z.array(systemNoticeSchema),
  lesson: lessonRunViewSchema.nullable(), lessonCatalog: z.array(z.object({ courseId: idSchema, lessonId: idSchema, title: z.string(), summary: z.string(), status: z.enum(['not_started', 'in_progress', 'completed']) })).default([]),
  labCatalog: z.array(labCatalogItemSchema).optional(), lab: labRunViewSchema.nullable().optional(), teacher: teacherOverviewSchema.nullable().optional(),
  observation: experimentObservationSchema.optional(),
});
export type SurfaceSnapshot = z.infer<typeof surfaceSnapshotSchema>;
