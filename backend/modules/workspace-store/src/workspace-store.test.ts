import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openWorkspace } from './index.ts';
const dirs: string[] = [];
function tempDir(): string { const d = mkdtempSync(path.join(tmpdir(), 'lms-ws-')); dirs.push(d); return d; }
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
describe('WorkspaceStore', () => {
  it('persists ordered events across close and reopen', () => {
    const dir = tempDir(); const store = openWorkspace(dir); const result = store.appendEvents([{ type: 'lesson.started', payload: { marker: 1 } }, { type: 'lesson.step', payload: { marker: 2 } }]);
    expect(result.events.map((e) => e.seq)).toEqual([1, 2]); expect(result.revision).toBe(2); store.close();
    const reopened = openWorkspace(dir); expect(reopened.getRevision()).toBe(2); expect(reopened.readEvents(1).map((e) => e.payload.marker)).toEqual([2]); reopened.close();
  });
  it('keeps projections recoverable from the log', () => {
    const dir = tempDir(); const store = openWorkspace(dir); store.appendEvents([{ type: 'a', payload: { value: 5 } }]); store.setProjection('count', { value: 5 }); store.clearProjections(); expect(store.getProjection('count', { value: 0 })).toEqual({ value: 0 });
    const rebuilt = store.readEvents().reduce((n, e) => n + Number(e.payload.value ?? 0), 0); store.setProjection('count', { value: rebuilt }); store.close(); const reopened = openWorkspace(dir); expect(reopened.getProjection('count', { value: 0 })).toEqual({ value: 5 }); reopened.close();
  });
  it('writes content addressed artifacts idempotently and rejects traversal', () => {
    const dir = tempDir(); const store = openWorkspace(dir); const a = store.putArtifact('hello', { contentType: 'text/plain', filename: '../note.txt' }); const b = store.putArtifact('hello', { contentType: 'text/plain' });
    expect(a.sha256).toBe(b.sha256); expect(a.filename).toBe('note.txt'); expect(Buffer.from(store.readArtifact(a.sha256)).toString()).toBe('hello'); expect(store.hasArtifact(a.sha256)).toBe(true); try { expect(() => store.readArtifact('../escape')).toThrow(); } finally { store.close(); }
  });
  it('rolls back an invalid batch without partial events', () => {
    const dir = tempDir(); const store = openWorkspace(dir); store.appendEvents([{ type: 'ok', payload: { n: 1 } }]); expect(() => store.appendEvents([{ type: 'ok', payload: { n: 2 } }, { type: '', payload: {} }])).toThrow(); expect(store.getRevision()).toBe(1); store.close();
  });
});