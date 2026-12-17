import { describe, expect, it } from 'vitest';
import { experimentDirectoryObservationSchema, experimentObservationSchema, experimentToolObservationSchema, observationFocusSchema, surfaceSnapshotSchema } from './index.ts';

const at = '2026-12-17T12:00:00.000Z';
const errorStatuses = ['unavailable', 'unknown', 'error'] as const;
const dir = '/home/learner/experiments/os-lab';
const available = { tool: 'gdb', status: 'available', version: 'GNU gdb 15.0', probeCommand: ['gdb', '--version'] } as const;
const baseSnapshot = { revision: 0, grantedRevealKeys: [], contributions: [], commands: [], destinations: [], operations: [], notices: [], lesson: null };

describe('experiment observation', () => {
  it('keeps data ordered, optional and non-destructive', () => {
    const entries = [{ name: 'z.c', kind: 'file', sizeBytes: 0 }, { name: 'src', kind: 'directory' }, { name: 'a.c', kind: 'file', sizeBytes: 12 }, { name: 'link', kind: 'symlink' }, { name: 'fifo', kind: 'other' }];
    const directory = experimentDirectoryObservationSchema.parse({ dir, exists: true, entries });
    expect(directory.entries).toEqual(entries);
    expect(experimentDirectoryObservationSchema.parse({ dir, entries: [] })).toEqual({ dir, exists: false, entries: [] });
    expect(experimentDirectoryObservationSchema.safeParse({ dir, exists: 'unknown' }).success).toBe(false);
    const observation = experimentObservationSchema.parse({ schemaVersion: 1, observedAt: at, explorationDir: dir, directory, tools: [available], focus: { kind: 'operation', operationId: 'check-1', action: 'checking' }, source: 'probe' });
    expect(observation.directory?.entries).toEqual(entries);
    expect(experimentObservationSchema.safeParse({ ...observation, source: 'terminal' }).success).toBe(true);
  });

  it('represents missing or unknown directories explicitly and permits no fabricated entries', () => {
    const missing = { dir, exists: false, entries: [] };
    expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: at, explorationDir: dir, directory: missing, tools: [], source: 'workspace' }).success).toBe(true);
    expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: at, tools: [], source: 'workspace' }).success).toBe(true);
    expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: at, directory: null, tools: [], source: 'workspace' }).success).toBe(true);
    // directory needs an owning exploration path, and carries no auto-inferred exists state.
    expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: at, explorationDir: dir, directory: { dir, exists: false, entries: [{ name: 'out', kind: 'file' }] }, tools: [], source: 'lab' }).success).toBe(false);
    expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: at, directory: { dir, exists: true, entries: [] }, tools: [], source: 'lab' }).success).toBe(false);
    expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: at, explorationDir: dir, directory: { ...missing, dir: '/home/learner' }, tools: [], source: 'lab' }).success).toBe(false);
  });

  it('accepts only normalized absolute Linux paths and safe single entry names', () => {
    for (const path of ['/home/learner/', '/home//learner', '/home/./learner', '/home/x/../learner', '/home/learner/..', 'C:\\Users\\learner', 'relative/dir', '~', '/home/learner\n', '/home/learner\0']) {
      expect(experimentDirectoryObservationSchema.safeParse({ dir: path, entries: [] }).success, JSON.stringify(path)).toBe(false);
      expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: at, explorationDir: path, tools: [], source: 'workspace' }).success, JSON.stringify(path)).toBe(false);
    }
    for (const name of ['', '.', '..', 'a/b', '/etc/passwd', 'c:\\x', 'x\\y', 'c:\\x', 'a\0b', 'x'.repeat(256)]) {
      expect(experimentDirectoryObservationSchema.safeParse({ dir, exists: true, entries: [{ name, kind: 'file' }] }).success, JSON.stringify(name)).toBe(false);
    }
    for (const sizeBytes of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Number.POSITIVE_INFINITY]) {
      expect(experimentDirectoryObservationSchema.safeParse({ dir, exists: true, entries: [{ name: 'out', kind: 'file', sizeBytes }] }).success).toBe(false);
    }
    expect(experimentDirectoryObservationSchema.safeParse({ dir, exists: true, entries: [{ name: 'out', kind: 'device' }] }).success).toBe(false);
  });

  it('distinguishes tools without inferring attachment or fabricating versions', () => {
    for (const status of errorStatuses) {
      expect(experimentToolObservationSchema.safeParse({ tool: 'adb', status }).success).toBe(true);
      expect(experimentToolObservationSchema.safeParse({ tool: 'adb', status, version: 'adb version 1.0.41' }).success, status).toBe(false);
    }
    for (const tool of ['', 'GDB', '../adb', 'adb --version', 'adb;whoami', 'adb\n']) {
      expect(experimentToolObservationSchema.safeParse({ tool, status: 'unknown' }).success).toBe(false);
    }
    expect(experimentToolObservationSchema.safeParse({ tool: 'adb', status: 'available', probeCommand: ['adb', '--version\nreboot'] }).success).toBe(false);
    expect(experimentToolObservationSchema.safeParse({ ...available, status: 'error' }).success).toBe(false);
    expect(experimentToolObservationSchema.safeParse({ ...available, tool: 'adb', connected: true }).success).toBe(false);
    expect(experimentToolObservationSchema.safeParse({ ...available, tool: 'adb', script: 'run' }).success).toBe(false);
    const observation = { schemaVersion: 1, observedAt: at, tools: [available], source: 'probe' };
    expect(experimentObservationSchema.safeParse({ ...observation, tools: [available, { tool: 'gdb', status: 'unavailable' }] }).success).toBe(false);
    expect(experimentObservationSchema.safeParse({ ...observation, tools: [{ ...available, version: undefined }, { tool: 'adb', status: 'unknown' }, { tool: 'strace', status: 'error', reason: 'permission denied' }] }).success).toBe(true);
  });

  it('accepts only a public focus identifier and public action summary, with no arbitrary payload', () => {
    const fields = { title: 'Read file status', objective: 'Observe a descriptor', action: 'observing' };
    expect(observationFocusSchema.safeParse({ ...fields, kind: 'learn', courseId: 'course.first', lessonId: 'lesson.one', stepId: 'step.one' }).success).toBe(true);
    expect(observationFocusSchema.safeParse({ ...fields, kind: 'lab', labId: 'guided.fs', activityId: 'a1' }).success).toBe(true);
    expect(observationFocusSchema.safeParse({ ...fields, kind: 'operation', operationId: 'op-1' }).success).toBe(true);
    expect(observationFocusSchema.safeParse({ ...fields, kind: 'learn' }).success).toBe(false);
    expect(observationFocusSchema.safeParse({ ...fields, kind: 'lab' }).success).toBe(false);
    expect(observationFocusSchema.safeParse({ ...fields, kind: 'operation' }).success).toBe(false);
    for (const extra of [{ submittedCode: 'int main() {}' }, { modelAnswer: 'hidden' }, { script: 'run' }, { rubric: [] }, { answer: 'x' }, { sourceCode: '' }, { output: 'full transcript' }]) {
      expect(observationFocusSchema.safeParse({ ...fields, kind: 'lab', labId: 'guided.fs', ...extra }).success).toBe(false);
      expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: at, tools: [], source: 'lab', focus: { kind: 'lab', labId: 'guided.fs', ...extra } }).success).toBe(false);
    }
    expect(observationFocusSchema.safeParse({ ...fields, kind: 'operation', operationId: 'op-1', action: 'invented' }).success).toBe(false);
    expect(experimentObservationSchema.safeParse({ schemaVersion: 1, observedAt: 'yesterday', tools: [], source: 'workspace' }).success).toBe(false);
    expect(experimentObservationSchema.safeParse({ schemaVersion: 2, observedAt: at, tools: [], source: 'workspace' }).success).toBe(false);
  });

  it('adds an optional snapshot projection without changing grants, scoring, or old snapshots', () => {
    const oldSnapshot = { ...baseSnapshot, lessonCatalog: [], labCatalog: [], lab: null, teacher: null };
    expect(surfaceSnapshotSchema.parse(oldSnapshot)).toEqual(oldSnapshot);
    const observation = { schemaVersion: 1, observedAt: at, explorationDir: dir, directory: { dir, exists: true, entries: [{ name: 'out', kind: 'file' }] }, tools: [available], source: 'terminal' };
    expect(surfaceSnapshotSchema.parse({ ...oldSnapshot, observation })).toEqual({ ...oldSnapshot, observation });
    expect(experimentObservationSchema.safeParse({ ...observation, grantedRevealKeys: ['ui.secret'], score: { percent: 100 } }).success).toBe(false);
    expect(surfaceSnapshotSchema.safeParse({ ...oldSnapshot, observation: { ...observation, toolOutput: 'private' } }).success).toBe(false);
    expect(surfaceSnapshotSchema.safeParse({ ...oldSnapshot, observation: null }).success).toBe(false);
  });
});
