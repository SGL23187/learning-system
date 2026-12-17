import { afterEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { startLearningHost, type RunningLearningHost } from './server.ts';
import type { LessonEnvironment } from './lesson-environment.ts';
class FakeLessonEnvironment implements LessonEnvironment { async observe(checker: string) { if (checker === 'wsl.ready') return { summary: '模拟 WSL 已就绪', data: { selectedDistribution: 'openEuler-test' }, artifact: { bytes: new TextEncoder().encode('{"state":"ready"}'), contentType: 'application/json', filename: 'wsl-environment.json' } }; if (checker === 'wsl.first-command') return { summary: '模拟 Linux 命令成功', data: { exitCode: 0, stdout: 'WSL_READY' }, artifact: { bytes: new TextEncoder().encode('WSL_READY\n'), contentType: 'text/plain', filename: 'first-command-output.txt' } }; throw new Error('unknown checker'); } }
import { archiveManifestSchema, reportModelSchema, type SurfaceSnapshot } from '@lms/contracts';
import { openWorkspace, type EventInput } from '@lms/workspace-store';
import { coursePackManifestSchema } from '@lms/contracts';
import { WslTerminalManager } from '@lms/provider-wsl/terminal';
class EchoTerminalProcess extends EventEmitter { stdout = new EventEmitter(); stderr = new EventEmitter(); stdin = { write: (data: string) => { setTimeout(() => { this.stdout.emit('data', Buffer.from(data.includes('REPLAY_TERMINAL_OK') ? 'REPLAY_TERMINAL_OK\r\n' : data)); }, 8); return true; }, end: () => undefined }; kill(): boolean { return true; } }
const dirs: string[] = []; const hosts: RunningLearningHost[] = [];
function workspace(): string { const d = mkdtempSync(path.join(tmpdir(), 'lms-host-')); dirs.push(d); return d; }
afterEach(async () => { for (const h of hosts.splice(0)) await h.close(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
async function surface(h: RunningLearningHost): Promise<SurfaceSnapshot> { const r = await fetch(h.url + '/api/surface', { headers: { 'x-lms-token': h.token } }); expect(r.status).toBe(200); return (await r.json() as { surface: SurfaceSnapshot }).surface; }
async function invoke(h: RunningLearningHost, commandId: string, invocationId: string) { const r = await fetch(h.url + '/api/invoke', { method: 'POST', headers: { 'x-lms-token': h.token, 'content-type': 'application/json' }, body: JSON.stringify({ invocation: { invocationId, commandId, args: {} } }) }); expect(r.status).toBe(200); return await r.json() as { ok: boolean; outcome: { status: string; result?: Record<string, unknown>; error?: { message: string } } }; }
describe('learning host vertical slice', () => {
  it('starts with only the first lesson entry and authenticates local API', async () => {
    const h = await startLearningHost({ workspaceDir: workspace(), port: 0, lessonEnvironment: new FakeLessonEnvironment() }); hosts.push(h);
    const boot = await (await fetch(h.url + '/api/bootstrap')).json() as { protocolVersion: number; token: string }; expect(boot.protocolVersion).toBe(1); expect(boot.token).toHaveLength(48);
    expect((await fetch(h.url + '/api/surface')).status).toBe(401); expect((await fetch(h.url + '/api/diagnostics')).status).toBe(401); expect((await fetch(h.url + '/api/environments')).status).toBe(401);
    const s = await surface(h); expect(s.revision).toBe(0); expect(s.lesson).toBeNull(); expect(s.grantedRevealKeys).toEqual(['ui.lesson']); expect(s.commands.map((c) => c.id)).toEqual(['lesson.start']); // The top navigation/settings are always-present chrome; the only primary lesson action is still ONE start button.
    expect(s.contributions.map((c) => c.componentKey)).toEqual(['TopNavSettings', 'LessonPrimaryAction']); expect(s.contributions.find((c) => c.componentKey === 'TopNavSettings')?.slot).toBe('top-navigation');
    expect(s.contributions.find((c) => c.componentKey === 'TopNavSettings')?.requiresRevealKey).toBeUndefined();
    const html = await (await fetch(h.url + '/')).text(); expect(html).toContain('高级学习系统'); expect((await fetch(h.url + '/../package.json')).status).toBe(404);
  });
  it('reveals commands on start, records evidence, exports a verified archive and resumes after restart', async () => {
    const dir = workspace(); const h = await startLearningHost({ workspaceDir: dir, port: 0, lessonEnvironment: new FakeLessonEnvironment() }); hosts.push(h);
    const started = await invoke(h, 'lesson.start', 'inv-start-0001'); expect(started.ok).toBe(true); expect(started.outcome.status).toBe('succeeded'); expect(started.outcome.operationId).toMatch(/^op-/);
    const afterStart = await surface(h); const envRes = await fetch(h.url + '/api/environments', { headers: { 'x-lms-token': h.token } }); expect(envRes.status).toBe(200); const envBody = await envRes.json() as { report: { providerId: string; state: string; title: string } }; expect(envBody.report.providerId).toBe('wsl'); expect(['ready','needs-setup','unavailable','error']).toContain(envBody.report.state); expect(afterStart.operations.find((operation) => operation.commandId === 'lesson.start')?.status).toBe('succeeded'); expect(afterStart.lesson?.status).toBe('in_progress'); expect(afterStart.grantedRevealKeys).toContain('ui.commands'); expect(afterStart.grantedRevealKeys).toContain('ui.environment'); expect(afterStart.contributions.some((c) => c.componentKey === 'EnvironmentPanel')).toBe(true); expect(afterStart.commands.map((c) => c.id)).toEqual(expect.arrayContaining(['lesson.check', 'palette.open', 'navigation.quick-open'])); expect(afterStart.contributions.map((c) => c.componentKey)).toEqual(expect.arrayContaining(['LessonPrimaryAction', 'CommandPalette', 'CommandTrigger'])); expect(afterStart.commands.some((c) => c.id === 'archive.export')).toBe(false);
    const rev = afterStart.revision; const duplicate = await invoke(h, 'lesson.start', 'inv-start-0001'); expect(duplicate.outcome.status).toBe('succeeded'); expect((await surface(h)).revision).toBe(rev);
    const checked = await invoke(h, 'lesson.check', 'inv-check-0001'); expect(checked.outcome.status).toBe('succeeded'); expect(checked.outcome.result?.lessonCompleted).toBe(false); const midway = await surface(h); expect(midway.lesson?.status).toBe('in_progress'); expect(midway.lesson?.steps[1]?.status).toBe('active'); expect(midway.lesson?.steps[0]?.checks[0]?.evidenceId).toMatch(/^ev-/); expect(midway.commands.some((c) => c.id === 'archive.export')).toBe(false);
    const checkedAgain = await invoke(h, 'lesson.check', 'inv-check-0002'); expect(checkedAgain.outcome.status).toBe('succeeded'); expect(checkedAgain.outcome.result?.lessonCompleted).toBe(true);
    const done = await surface(h); expect(done.lesson?.status).toBe('completed'); expect(done.lesson?.steps[0]?.checks[0]?.status).toBe('passed'); expect(done.lesson?.steps[0]?.checks[0]?.evidenceId).toMatch(/^ev-/); expect(done.lesson?.steps[1]?.checks[0]?.status).toBe('passed'); expect(done.grantedRevealKeys).toContain('ui.archive'); expect(done.grantedRevealKeys).toContain('ui.logs'); expect(done.contributions.some((c) => c.componentKey === 'ArchivePanel')).toBe(true); expect(done.contributions.some((c) => c.componentKey === 'SystemLogsPanel')).toBe(true); expect(done.commands.find((c) => c.id === 'archive.export')?.available).toBe(true);
    const exported = await invoke(h, 'archive.export', 'inv-export-0001'); expect(exported.outcome.status).toBe('succeeded'); const info = exported.outcome.result as { path: string; filename: string; sha256: string; size: number }; expect(existsSync(info.path)).toBe(true); const bytes = readFileSync(info.path); expect(createHash('sha256').update(bytes).digest('hex')).toBe(info.sha256); expect(bytes.length).toBe(info.size);
    const archive = unzipSync(new Uint8Array(bytes)); const manifest = archiveManifestSchema.parse(JSON.parse(strFromU8(archive['manifest.json']!))); expect(manifest.reportPath).toBe('report.md'); for (const entry of manifest.entries) { const b = archive[entry.path]!; expect(createHash('sha256').update(b).digest('hex')).toBe(entry.sha256); } const reportText = strFromU8(archive['report.md']!); expect(reportText).toContain('第一课'); expect(reportText).toContain('学习报告'); const evidence = JSON.parse(strFromU8(archive['evidence.json']!)) as { records: Array<{ artifacts: unknown[] }> }; expect(evidence.records).toHaveLength(2); expect(evidence.records.every((record) => record.artifacts.length > 0)).toBe(true); expect(() => reportModelSchema.parse({})).toThrow();
    const diagRes = await fetch(h.url + '/api/diagnostics?afterSeq=0&limit=100', { headers: { 'x-lms-token': h.token } }); expect(diagRes.status).toBe(200); const diag = await diagRes.json() as { entries: Array<{ level: string; scope: string; message: string }>; health: { ok: boolean; checks: Array<{ id: string; ok: boolean }> } }; expect(diag.health.ok).toBe(true); expect(diag.health.checks.find((check) => check.id === 'learning-core')?.ok).toBe(true); expect(diag.entries.some((entry) => entry.scope === 'command' && entry.message.includes('archive.export succeeded'))).toBe(true);
    const downloadUrl = String(exported.outcome.result?.downloadUrl ?? ''); expect(downloadUrl).toMatch(/^\/api\/archive-exports\/[a-f0-9]{64}$/); expect(downloadUrl).not.toContain(h.token); expect(exported.outcome.result?.expiresAt).toBeTruthy();
    const archiveResponse = await fetch(h.url + downloadUrl); expect(archiveResponse.status).toBe(200); expect(archiveResponse.headers.get('content-type')).toBe('application/zip'); expect(archiveResponse.headers.get('content-disposition')).toBe(`attachment; filename="${info.filename}"`); expect(archiveResponse.headers.get('cache-control')).toContain('no-store'); expect(archiveResponse.headers.get('x-lms-content-sha256')).toBe(info.sha256); const downloaded = Buffer.from(await archiveResponse.arrayBuffer()); expect(downloaded.length).toBe(info.size); expect(createHash('sha256').update(downloaded).digest('hex')).toBe(info.sha256); expect(downloaded.equals(bytes)).toBe(true);
    for (const bad of ['/api/archive-exports/' + '0'.repeat(64), '/api/archive-exports/' + downloadUrl.split('/').pop() + '/extra', '/api/archive-exports/..%2Fexports%2F' + info.filename, '/api/archive-exports/' + encodeURIComponent('../../package.json'), '/api/exports/' + info.filename]) { const rejected = await fetch(h.url + bad, { redirect: 'manual' }); expect(rejected.status, bad).not.toBe(200); expect([400,401,403,404]).toContain(rejected.status); }
    const secondExport = await invoke(h, 'archive.export', 'inv-export-0002'); expect(secondExport.outcome.status).toBe('succeeded'); const nextUrl = String(secondExport.outcome.result?.downloadUrl ?? ''); expect(nextUrl).toMatch(/^\/api\/archive-exports\/[a-f0-9]{64}$/); expect(nextUrl).not.toBe(downloadUrl); expect(secondExport.outcome.result?.filename).not.toBe(info.filename); expect((await fetch(h.url + downloadUrl)).status).toBe(404); const nextResponse = await fetch(h.url + nextUrl); expect(nextResponse.status).toBe(200); const nextBytes = Buffer.from(await nextResponse.arrayBuffer()); expect(createHash('sha256').update(nextBytes).digest('hex')).toBe(secondExport.outcome.result?.sha256); expect((await fetch(h.url + nextUrl, { method: 'POST' })).status).toBe(405);
    const finalSurface = await surface(h); expect(finalSurface.notices.some((n) => n.id === 'notice.last-export')).toBe(true); expect(finalSurface.commands.find((c) => c.id === 'archive.export')?.title).toContain('重新');
    const beforeClose = finalSurface.revision; await h.close(); hosts.splice(hosts.indexOf(h), 1);
    const reopened = await startLearningHost({ workspaceDir: dir, port: 0, lessonEnvironment: new FakeLessonEnvironment() }); hosts.push(reopened); const restored = await surface(reopened); expect(restored.revision).toBe(beforeClose); expect(restored.lesson?.status).toBe('completed'); expect(restored.grantedRevealKeys).toContain('ui.archive'); expect(restored.notices.some((n) => n.id === 'notice.last-export')).toBe(true);
  });
  it('streams ordered snapshots over authenticated SSE and rejects tampered evidence on replay', async () => {
    const dir = workspace(); const h = await startLearningHost({ workspaceDir: dir, port: 0, lessonEnvironment: new FakeLessonEnvironment() }); hosts.push(h);
    const denied = await fetch(`${h.url}/api/events?token=wrong-token`); expect(denied.status).toBe(401);
    const controller = new AbortController(); const stream = await fetch(`${h.url}/api/events?token=${h.token}`, { signal: controller.signal }); expect(stream.status).toBe(200); expect(stream.headers.get('content-type')).toContain('text/event-stream');
    const reader = stream.body!.getReader(); const decoder = new TextDecoder(); let buffer = '';
    const nextSnapshot = async (predicate: (surface: SurfaceSnapshot) => boolean): Promise<SurfaceSnapshot> => { for (;;) { let boundary = buffer.indexOf('\n\n'); while (boundary < 0) { const { value, done } = await reader.read(); if (done) throw new Error('SSE 提前关闭'); buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n'); boundary = buffer.indexOf('\n\n'); } const block = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2); const data = block.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n'); if (!data) continue; const event = JSON.parse(data) as { type: string; surface?: SurfaceSnapshot }; if (event.type === 'snapshot' && event.surface && predicate(event.surface)) return event.surface; } };
    const initial = await nextSnapshot((snap) => snap.revision === 0); expect(initial.lesson).toBeNull(); expect(initial.commands.map((c) => c.id)).toEqual(['lesson.start']);
    await invoke(h, 'lesson.start', 'inv-stream-start'); const updated = await nextSnapshot((snap) => snap.revision > 0); expect(updated.lesson?.status).toBe('in_progress'); expect(updated.grantedRevealKeys).toContain('ui.commands');
    await invoke(h, 'lesson.check', 'inv-stream-check'); const midwayStream = await nextSnapshot((snap) => snap.lesson?.steps[0]?.status === 'completed'); expect(midwayStream.lesson?.status).toBe('in_progress'); await invoke(h, 'lesson.check', 'inv-stream-check-2'); const checked = await nextSnapshot((snap) => snap.lesson?.status === 'completed'); expect(checked.grantedRevealKeys).toContain('ui.archive');
    controller.abort(); await reader.cancel().catch(() => {}); await h.close(); hosts.splice(hosts.indexOf(h), 1);
    const db = new DatabaseSync(path.join(dir, 'workspace.sqlite')); const row = db.prepare("SELECT seq, payload FROM events WHERE type = 'evidence.recorded' LIMIT 1").get() as { seq: number; payload: string }; const payload = JSON.parse(row.payload) as { record: { integrity: { digest: string } } }; payload.record.integrity.digest = payload.record.integrity.digest.replace(/^./, payload.record.integrity.digest.startsWith('a') ? 'b' : 'a'); db.prepare('UPDATE events SET payload = ? WHERE seq = ?').run(JSON.stringify(payload), row.seq); db.close();
    await expect(startLearningHost({ workspaceDir: dir, port: 0, lessonEnvironment: new FakeLessonEnvironment() })).rejects.toThrow(/完整性校验失败/);
  });
  it('backfills entered-step reveal keys for an old journal without ui.terminal and keeps a connectable FloatingTerminal', async () => {
    const dir = workspace();
    // Old release journal: the lesson started and step 1 finished, but reveal.granted omitted ui.terminal.
    const old = openWorkspace(dir);
    old.appendEvents([
      { type: 'lesson.started', payload: { runId: 'run-old', courseId: 'course.first-lesson', lessonId: 'lesson.one', at: new Date().toISOString() } },
      { type: 'reveal.granted', payload: { keys: ['ui.lesson', 'ui.commands', 'ui.environment', 'ui.lab', 'ui.teacher'] } },
      { type: 'step.completed', payload: { stepId: 'step.wsl-ready', evidenceIds: ['ev-old'], at: new Date().toISOString() } },
    ]);
    const revisionBefore = old.getRevision();
    old.close();
    const spawned: Array<{ command: string; args: string[] }> = [];
    const terminals = new WslTerminalManager({ maxSessions: 3, spawner: (command, args) => { spawned.push({ command, args }); return new EchoTerminalProcess() as never; } });
    const h = await startLearningHost({ workspaceDir: dir, port: 0, lessonEnvironment: new FakeLessonEnvironment(), terminalManager: terminals, resolveTerminalDistribution: async () => 'fixture-linux' });
    hosts.push(h);
    const restored = await surface(h);
    expect(restored.revision).toBe(revisionBefore);
    expect(restored.lesson?.status).toBe('in_progress');
    expect(restored.lesson?.currentStepId).toBe('step.first-command');
    expect(restored.grantedRevealKeys).toEqual(expect.arrayContaining(['ui.lesson', 'ui.commands', 'ui.environment', 'ui.terminal', 'ui.lab', 'ui.teacher']));
    expect(restored.contributions.filter((c) => c.requiresRevealKey === 'ui.terminal').map((c) => c.componentKey)).toEqual(['FloatingTerminal']);
    // The revealed terminal contribution is backed by a real host terminal API: open, list, input and replay output.
    const headers = { 'x-lms-token': h.token, 'content-type': 'application/json' };
    const created = await fetch(h.url + '/api/terminals', { method: 'POST', headers, body: '{}' });
    expect(created.status).toBe(201);
    const session = (await created.json() as { session: { id: string; state: string; distribution: string } }).session;
    expect(session.state).toBe('running');
    expect(session.distribution).toBe('fixture-linux');
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.command).toBe('wsl.exe');
    const listedRes = await fetch(h.url + '/api/terminals', { headers: { 'x-lms-token': h.token } });
    expect(listedRes.status).toBe(200);
    const listed = await listedRes.json() as { sessions: Array<{ id: string; state: string }> };
    expect(listed.sessions.some((s) => s.id === session.id && s.state === 'running')).toBe(true);
    const input = await fetch(h.url + '/api/terminals/' + encodeURIComponent(session.id) + '/input', { method: 'POST', headers, body: JSON.stringify({ data: 'echo REPLAY_TERMINAL_OK\n' }) });
    expect(input.status).toBe(200);
    expect((await input.json() as { accepted: boolean }).accepted).toBe(true);
    let outputText = '';
    for (let attempt = 0; attempt < 40 && !outputText.includes('REPLAY_TERMINAL_OK'); attempt += 1) {
      const out = await (await fetch(h.url + '/api/terminals/' + encodeURIComponent(session.id) + '/output?afterSeq=0', { headers: { 'x-lms-token': h.token } })).json() as { chunks: Array<{ data: string }> };
      outputText = out.chunks.map((chunk) => chunk.data).join('');
      if (!outputText.includes('REPLAY_TERMINAL_OK')) await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(outputText).toContain('REPLAY_TERMINAL_OK');
    // Backfill is in-memory only; a second restart still recovers ui.terminal without appending grant events.
    await h.close(); hosts.splice(hosts.indexOf(h), 1);
    const reopened = await startLearningHost({ workspaceDir: dir, port: 0, lessonEnvironment: new FakeLessonEnvironment() });
    hosts.push(reopened);
    const again = await surface(reopened);
    expect(again.revision).toBe(revisionBefore);
    expect(again.grantedRevealKeys).toContain('ui.terminal');
    expect(again.contributions.some((c) => c.componentKey === 'FloatingTerminal')).toBe(true);
  });
  it('does not grant ui.terminal or terminal contributions on a not_started workspace', async () => {
    const h = await startLearningHost({ workspaceDir: workspace(), port: 0, lessonEnvironment: new FakeLessonEnvironment() });
    hosts.push(h);
    const fresh = await surface(h);
    expect(fresh.lesson).toBeNull();
    expect(fresh.grantedRevealKeys).toEqual(['ui.lesson']);
    expect(fresh.contributions.some((c) => c.componentKey === 'FloatingTerminal')).toBe(false);
  });
  it('replay backfill uses the union of steps already entered for in_progress and all steps for completed', async () => {
    const lesson = {
      id: 'lesson.one', version: '0.2.0', title: '夹具课程', summary: '', requires: [], initialUnlock: ['ui.lesson'],
      steps: [
        { id: 'step.wsl-ready', title: '第一步', objective: '夹具', guidance: '夹具', requires: [], allowedCommands: [], checks: [], evidencePolicy: { requiredKinds: ['x'], minCount: 1 }, unlockOnEnter: ['ui.commands', 'ui.environment', 'ui.terminal'], unlockOnComplete: [] },
        { id: 'step.first-command', title: '第二步', objective: '夹具', guidance: '夹具', requires: [], allowedCommands: [], checks: [], evidencePolicy: { requiredKinds: ['y'], minCount: 1 }, unlockOnEnter: ['ui.extra.second'], unlockOnComplete: [] },
        { id: 'step.third', title: '第三步', objective: '夹具', guidance: '夹具', requires: [], allowedCommands: [], checks: [], evidencePolicy: { requiredKinds: ['z'], minCount: 1 }, unlockOnEnter: ['ui.extra.third'], unlockOnComplete: [] },
      ],
    };
    const pack = coursePackManifestSchema.parse({ schemaVersion: 1, id: 'course.first-lesson', version: '0.2.0', title: '夹具', description: '', requires: [], lessons: [lesson] });
    const seed = (events: EventInput[]) => { const d = workspace(); const store = openWorkspace(d); store.appendEvents(events); store.close(); return d; };
    const { LearningEngine } = await import('./engine.ts');
    const at = new Date().toISOString();
    const started: EventInput = { type: 'lesson.started', payload: { runId: 'run-a', courseId: pack.id, lessonId: lesson.id, at } };
    // Entered step 1 only: step 1's declarations are backfilled, locked step 2 stays hidden.
    const onlyFirst = new LearningEngine(seed([started]), [pack]); const firstSnap = onlyFirst.snapshot(); onlyFirst.close();
    expect(firstSnap.lesson?.currentStepId).toBe('step.wsl-ready');
    expect(firstSnap.grantedRevealKeys).toEqual(expect.arrayContaining(['ui.lesson', 'ui.commands', 'ui.environment', 'ui.terminal', 'ui.lab', 'ui.teacher']));
    expect(firstSnap.grantedRevealKeys).not.toContain('ui.extra.second');
    // Entered step 2 already: union includes step 1's ui.terminal and step 2's own unlockOnEnter.
    const second = new LearningEngine(seed([started, { type: 'step.completed', payload: { stepId: 'step.wsl-ready', evidenceIds: [], at } }]), [pack]); const secondSnap = second.snapshot(); second.close();
    expect(secondSnap.lesson?.currentStepId).toBe('step.first-command');
    expect(secondSnap.grantedRevealKeys).toEqual(expect.arrayContaining(['ui.terminal', 'ui.commands', 'ui.environment', 'ui.extra.second']));
    expect(secondSnap.grantedRevealKeys).not.toContain('ui.extra.third');
    // Completed: every step's unlockOnEnter is backfilled.
    const completed = new LearningEngine(seed([started, { type: 'step.completed', payload: { stepId: 'step.wsl-ready', evidenceIds: [], at } }, { type: 'step.completed', payload: { stepId: 'step.first-command', evidenceIds: [], at } }, { type: 'step.completed', payload: { stepId: 'step.third', evidenceIds: [], at } }, { type: 'lesson.completed', payload: { runId: 'run-a', at } }]), [pack]); const doneSnap = completed.snapshot(); completed.close();
    expect(doneSnap.lesson?.status).toBe('completed');
    expect(doneSnap.grantedRevealKeys).toEqual(expect.arrayContaining(['ui.terminal', 'ui.extra.second', 'ui.extra.third']));
    // Not started: no step unlockOnEnter and no lab/teacher backfill.
    const notStarted = new LearningEngine(workspace(), [pack]); const empty = notStarted.snapshot(); notStarted.close();
    expect(empty.lesson).toBeNull();
    expect(empty.grantedRevealKeys).toEqual(['ui.lesson']);
  });
});

