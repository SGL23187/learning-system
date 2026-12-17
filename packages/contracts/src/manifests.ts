import { z } from 'zod';
import { capabilityIdSchema, idSchema, jsonObjectSchema, semverRangeSchema, semverSchema } from './common.ts';

export const capabilityRequirementSchema = z.object({ id: capabilityIdSchema, range: semverRangeSchema });
export type CapabilityRequirement = z.infer<typeof capabilityRequirementSchema>;
export const capabilityOfferSchema = z.object({ id: capabilityIdSchema, version: semverSchema });
export type CapabilityOffer = z.infer<typeof capabilityOfferSchema>;
export const pluginKindSchema = z.enum(['system', 'provider', 'course', 'frontend']);
export type PluginKind = z.infer<typeof pluginKindSchema>;

/** Versioned declaration loaded by the host. Optional capabilities use separate `optionalRequires`. */
export const pluginManifestSchema = z.object({
  schemaVersion: z.literal(1),
  id: idSchema,
  version: semverSchema,
  kind: pluginKindSchema,
  title: z.string().min(1).max(120),
  description: z.string().max(1000).default(''),
  engineRange: semverRangeSchema,
  requires: z.array(capabilityRequirementSchema).default([]),
  optionalRequires: z.array(capabilityRequirementSchema).default([]),
  provides: z.array(capabilityOfferSchema).default([]),
  entry: z.string().min(1).optional(),
  config: jsonObjectSchema.default({}),
});
export type PluginManifest = z.infer<typeof pluginManifestSchema>;

export const pluginStateSchema = z.enum(['registered', 'loaded', 'disabled', 'incompatible', 'missing-dependency', 'failed', 'disposed']);
export type PluginState = z.infer<typeof pluginStateSchema>;
export const pluginStatusSchema = z.object({ id: idSchema, version: z.string().optional(), state: pluginStateSchema, reason: z.string().optional(), missing: z.array(z.string()).default([]) });
export type PluginStatus = z.infer<typeof pluginStatusSchema>;
