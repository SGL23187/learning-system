import { z } from 'zod';
import { domainErrorSchema, idSchema, isoDateTimeSchema, jsonObjectSchema, revealKeySchema } from './common.ts';

export const commandCategorySchema = z.enum(['lesson', 'lab', 'teacher', 'environment', 'archive', 'system', 'navigation']);
export type CommandCategory = z.infer<typeof commandCategorySchema>;
export const commandExecutionSchema = z.enum(['remote', 'local']);
export type CommandExecution = z.infer<typeof commandExecutionSchema>;
export const commandDescriptorSchema = z.object({
  id: idSchema,
  title: z.string().min(1).max(120),
  description: z.string().max(500).default(''),
  category: commandCategorySchema,
  execution: commandExecutionSchema,
  revealKey: revealKeySchema.optional(),
  available: z.boolean().default(true),
  unavailableReason: z.string().max(500).optional(),
  destructive: z.boolean().default(false),
  argsSchema: jsonObjectSchema.optional(),
});
export type CommandDescriptor = z.infer<typeof commandDescriptorSchema>;

export const commandInvocationSchema = z.object({ invocationId: z.string().min(8).max(128), commandId: idSchema, args: jsonObjectSchema.default({}) });
export type CommandInvocation = z.infer<typeof commandInvocationSchema>;
export const operationStatusSchema = z.enum(['queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled']);
export type OperationStatus = z.infer<typeof operationStatusSchema>;
export const operationProgressSchema = z.object({ completed: z.number().nonnegative(), total: z.number().positive().optional(), label: z.string().max(200).optional() });
export type OperationProgress = z.infer<typeof operationProgressSchema>;
export const operationSchema = z.object({
  id: idSchema,
  commandId: idSchema,
  invocationId: z.string(),
  title: z.string(),
  status: operationStatusSchema,
  progress: operationProgressSchema.optional(),
  message: z.string().max(32000).optional(),
  error: domainErrorSchema.optional(),
  result: z.unknown().optional(),
  startedAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  finishedAt: isoDateTimeSchema.optional(),
});
export type Operation = z.infer<typeof operationSchema>;
export const commandOutcomeSchema = z.object({
  invocationId: z.string(),
  commandId: idSchema,
  status: z.enum(['succeeded', 'accepted', 'failed']),
  operationId: idSchema.optional(),
  result: z.unknown().optional(),
  error: domainErrorSchema.optional(),
});
export type CommandOutcome = z.infer<typeof commandOutcomeSchema>;
