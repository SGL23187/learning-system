import { describe, expect, it } from 'vitest';
import { coursePackManifestSchema, evidenceInputSchema, evidenceRecordSchema, frontendModuleManifestSchema, pluginManifestSchema, semverSchema, sha256Schema, surfaceSnapshotSchema } from './index.ts';

const sha = 'a'.repeat(64);
const basePlugin = { schemaVersion: 1, id: 'course.first-lesson', version: '1.0.0', kind: 'course', title: 'First lesson', engineRange: '^0.1.0' };
describe('contracts', () => {
  it('parses a plugin manifest and applies safe defaults', () => {
    const parsed = pluginManifestSchema.parse(basePlugin);
    expect(parsed.requires).toEqual([]);
    expect(parsed.config).toEqual({});
  });
  it('rejects invalid versions, digests and unknown plugin kinds', () => {
    expect(semverSchema.safeParse('v1').success).toBe(false);
    expect(sha256Schema.safeParse('xyz').success).toBe(false);
    expect(pluginManifestSchema.safeParse({ ...basePlugin, kind: 'remote' }).success).toBe(false);
  });
  it('requires ordered steps with evidence policy', () => {
    const lesson = { id: 'lesson.one', version: '1.0.0', title: 'One', steps: [{ id: 's1', title: 'Start', objective: 'Begin', guidance: 'Press start', evidencePolicy: { requiredKinds: ['observation'] }, checks: [{ id: 'c1', title: 'Check', checker: 'manual', producesKind: 'observation' }] }] };
    const parsed = coursePackManifestSchema.parse({ schemaVersion: 1, id: 'course.first', version: '1.0.0', title: 'Course', lessons: [lesson] });
    expect(parsed.lessons[0]?.steps[0]?.id).toBe('s1');
    expect(coursePackManifestSchema.safeParse({ ...parsed, lessons: [] }).success).toBe(false);
    expect(coursePackManifestSchema.safeParse({ ...parsed, lessons: [{ ...lesson, steps: [] }] }).success).toBe(false);
  });
  it('keeps evidence immutable with schema version and integrity', () => {
    const input = evidenceInputSchema.parse({ runId: 'run-1', courseId: 'course.first', lessonId: 'lesson.one', stepId: 's1', checkId: 'c1', kind: 'observation', source: 'checker', observedAt: '2026-12-16T06:00:00.000Z', summary: 'started' });
    const rec = evidenceRecordSchema.parse({ ...input, schemaVersion: 1, id: 'ev-1', integrity: { algorithm: 'sha256', digest: sha } });
    expect(rec.artifacts).toEqual([]);
    expect(evidenceRecordSchema.safeParse({ ...rec, integrity: { algorithm: 'sha1', digest: sha } }).success).toBe(false);
  });
  it('validates frontend contribution manifests and visible snapshot', () => {
    const fm = frontendModuleManifestSchema.parse({ schemaVersion: 1, id: 'frontend.command-palette', version: '0.1.0', title: 'Palette', engineRange: '^0.1.0', contributions: [{ id: 'palette.overlay', moduleId: 'frontend.command-palette', slot: 'overlay', componentKey: 'CommandPalette', requiresRevealKey: 'ui.commands' }] });
    expect(fm.contributions).toHaveLength(1);
    const snapshot = surfaceSnapshotSchema.parse({ revision: 0, grantedRevealKeys: [], contributions: [], commands: [], destinations: [], operations: [], notices: [], lesson: null });
    expect(snapshot.lessonCatalog).toEqual([]);
  });
});
