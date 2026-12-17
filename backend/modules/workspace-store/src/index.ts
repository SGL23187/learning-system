import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ArtifactRef, JsonValue } from '@lms/contracts';
import { artifactRefSchema, sha256Schema } from '@lms/contracts';

export interface EventInput { type: string; payload: Record<string, unknown>; }
export interface StoredEvent { seq: number; revision: number; type: string; payload: Record<string, unknown>; createdAt: string; }
export interface AppendResult { events: StoredEvent[]; revision: number; }
const now = () => new Date().toISOString();

export class WorkspaceStore {
  private readonly db: DatabaseSync; private readonly artifactsDir: string; private closed = false;
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true }); this.artifactsDir = path.join(dir, 'artifacts'); mkdirSync(this.artifactsDir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, 'workspace.sqlite')); this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');
    this.db.exec('CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL UNIQUE, type TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS projections (key TEXT PRIMARY KEY, value TEXT NOT NULL, revision INTEGER NOT NULL);');
    const version = this.db.prepare('SELECT value FROM schema_meta WHERE key = ?').get('schema_version') as { value?: string } | undefined;
    if (!version) { this.db.exec('BEGIN IMMEDIATE'); try { this.db.prepare('INSERT INTO schema_meta(key,value) VALUES (?,?)').run('schema_version', '1'); this.db.exec('COMMIT'); } catch (error) { this.db.exec('ROLLBACK'); throw error; } } else if (version.value !== '1') throw new Error(`不支持的工作区模式版本: ${version.value}`);
  }
  private assertOpen(): void { if (this.closed) throw new Error('工作区已关闭'); }
  appendEvents(inputs: EventInput[]): AppendResult {
    this.assertOpen(); if (inputs.length === 0) return { events: [], revision: this.getRevision() };
    for (const input of inputs) { if (!input.type || typeof input.type !== 'string') throw new Error('事件类型必须是非空字符串'); JSON.stringify(input.payload); }
    this.db.exec('BEGIN IMMEDIATE'); const inserted: StoredEvent[] = [];
    try { let revision = this.getRevision(); const insert = this.db.prepare('INSERT INTO events(revision,type,payload,created_at) VALUES (?,?,?,?)'); const at = now(); for (const input of inputs) { revision += 1; const result = insert.run(revision, input.type, JSON.stringify(input.payload), at); inserted.push({ seq: Number(result.lastInsertRowid), revision, type: input.type, payload: input.payload, createdAt: at }); } this.db.exec('COMMIT'); return { events: inserted, revision }; } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  readEvents(afterSeq = 0, limit = 10000): StoredEvent[] { this.assertOpen(); const rows = this.db.prepare('SELECT seq,revision,type,payload,created_at FROM events WHERE seq > ? ORDER BY seq ASC LIMIT ?').all(afterSeq, limit) as Array<{ seq: number; revision: number; type: string; payload: string; created_at: string }>; return rows.map((row) => ({ seq: row.seq, revision: row.revision, type: row.type, payload: JSON.parse(row.payload) as Record<string, unknown>, createdAt: row.created_at })); }
  getRevision(): number { this.assertOpen(); const row = this.db.prepare('SELECT COALESCE(MAX(revision),0) AS revision FROM events').get() as { revision: number }; return row.revision; }
  getProjection<T>(key: string, fallback: T): T { this.assertOpen(); const row = this.db.prepare('SELECT value FROM projections WHERE key = ?').get(key) as { value?: string } | undefined; return row?.value !== undefined ? JSON.parse(row.value) as T : fallback; }
  setProjection(key: string, value: unknown): void { this.assertOpen(); this.db.prepare('INSERT INTO projections(key,value,revision) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, revision=excluded.revision').run(key, JSON.stringify(value), this.getRevision()); }
  clearProjections(): void { this.assertOpen(); this.db.exec('DELETE FROM projections'); }
  putArtifact(bytes: Uint8Array | string, options: { contentType: string; filename?: string }): ArtifactRef {
    this.assertOpen(); const data = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : Buffer.from(bytes); const sha256 = createHash('sha256').update(data).digest('hex'); const ref = artifactRefSchema.parse({ sha256, size: data.length, contentType: options.contentType, ...(options.filename ? { filename: path.basename(options.filename) } : {}) });
    const target = this.artifactPath(sha256); if (!existsSync(target)) { const tmp = path.join(this.artifactsDir, `.tmp-${randomUUID()}`); try { writeFileSync(tmp, data, { flag: 'wx' }); renameSync(tmp, target); } catch (error) { rmSync(tmp, { force: true }); if (!existsSync(target)) throw error; } } return ref;
  }
  artifactPath(sha256: string): string { if (!sha256Schema.safeParse(sha256).success) throw new Error('非法产物摘要'); return path.join(this.artifactsDir, sha256); }
  readArtifact(sha256: string): Uint8Array { this.assertOpen(); return readFileSync(this.artifactPath(sha256)); }
  hasArtifact(sha256: string): boolean { const p = this.artifactPath(sha256); return existsSync(p) && statSync(p).isFile(); }
  close(): void { if (this.closed) return; this.closed = true; this.db.close(); }
}
export function openWorkspace(dir: string): WorkspaceStore { return new WorkspaceStore(dir); }
export type { ArtifactRef, JsonValue };