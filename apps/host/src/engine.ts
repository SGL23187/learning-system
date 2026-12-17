import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { archiveManifestSchema, commandDescriptorSchema, evidenceDigestPayload, evidenceInputSchema, evidenceRecordSchema, frontendContributionSchema, reportModelSchema, surfaceSnapshotSchema, experimentObservationSchema, type CommandInvocation, type CommandOutcome, type CommandDescriptor, type CoursePackManifest, type EvidenceRecord, type FrontendContribution, type LessonDefinition, type LessonRunStatus, type LessonRunView, type NavigationTarget, type Operation, type ReportModel, type SurfaceSnapshot, type SystemNotice } from '@lms/contracts';
import { CommandRuntime, type CommandContext } from '@lms/commands';
import { CourseRegistry } from '@lms/lessons';
import { openWorkspace, type EventInput, type WorkspaceStore } from '@lms/workspace-store';
import { createExperimentObserver } from '@lms/observation';
import type { ExperimentObservation, ObservationFocus } from '@lms/contracts';
import { firstLessonCoursePack } from '@lms/course-first-lesson';
import { LaboratoryRuntime, registerLaboratoryCommands } from '@lms/laboratory';
import { flippedClassroomPack } from '@lms/course-flipped-classroom';
import { osExperimentsPack } from '@lms/course-os-experiments';
import type { LessonEnvironment } from './lesson-environment.ts';
import { createCodingPractice } from '@lms/code-practice';
import type { CodingPracticeState } from '@lms/contracts';

export type ArchiveDownloadInfo = { filename: string; sha256: string; size: number; expiresAt: string };
export type ExportInfo = { filename: string; path: string; sha256: string; size: number; generatedAt: string; downloadUrl?: string; expiresAt?: string };
interface EngineState { runId: string | null; status: LessonRunStatus; currentStepIndex: number; granted: string[]; completed: string[]; evidence: EvidenceRecord[]; lastExport: ExportInfo | null; }
const cloneState = (s: EngineState): EngineState => structuredClone(s);
const digestBytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const iso = (): string => new Date().toISOString();
const CONTRIBUTIONS: Record<string, FrontendContribution> = {
  lesson: frontendContributionSchema.parse({ id: 'lesson.primary', moduleId: 'frontend.lesson-surface', slot: 'primary', componentKey: 'LessonPrimaryAction', requiresRevealKey: 'ui.lesson', order: 10, labelKey: '第一课' }),
  paletteOverlay: frontendContributionSchema.parse({ id: 'palette.overlay', moduleId: 'frontend.command-palette', slot: 'overlay', componentKey: 'CommandPalette', requiresRevealKey: 'ui.commands', order: 10 }),
  paletteFooter: frontendContributionSchema.parse({ id: 'palette.footer', moduleId: 'frontend.command-palette', slot: 'command-footer', componentKey: 'CommandTrigger', requiresRevealKey: 'ui.commands', order: 10 }),
  archive: frontendContributionSchema.parse({ id: 'archive.panel', moduleId: 'frontend.archive-report', slot: 'primary', componentKey: 'ArchivePanel', requiresRevealKey: 'ui.archive', order: 20 }),
  logs: frontendContributionSchema.parse({ id: 'logs.panel', moduleId: 'frontend.system-logs', slot: 'context-panel', componentKey: 'SystemLogsPanel', requiresRevealKey: 'ui.logs', order: 30 }),
  environment: frontendContributionSchema.parse({ id: 'environment.panel', moduleId: 'frontend.environment-status', slot: 'context-panel', componentKey: 'EnvironmentPanel', requiresRevealKey: 'ui.environment', order: 20 }),
  terminal: frontendContributionSchema.parse({ id: 'terminal.floating', moduleId: 'frontend.terminal', slot: 'terminal-dock', componentKey: 'FloatingTerminal', requiresRevealKey: 'ui.terminal', order: 40 }),
  codingPractice: frontendContributionSchema.parse({ id: 'coding.practice', moduleId: 'frontend.coding-practice', slot: 'primary', componentKey: 'CodingPractice', requiresRevealKey: 'ui.lab', order: 18 }),
  experimentInspector: frontendContributionSchema.parse({ id: 'experiment.inspector', moduleId: 'frontend.experiment-inspector', slot: 'primary', componentKey: 'ExperimentInspector', requiresRevealKey: 'ui.lab', order: 15 }),
  // The experiment tab is an inspector of the current learning run, not a second curriculum.
  settingsTopbar: frontendContributionSchema.parse({ id: 'settings.topbar', moduleId: 'frontend.settings', slot: 'top-navigation', componentKey: 'TopNavSettings', order: 5 }),
};

/** Host-authoritative learning state. Every transition is appended to the workspace journal before projections change. */
export class LearningEngine {
  private state: EngineState = { runId: null, status: 'not_started', currentStepIndex: 0, granted: ['ui.lesson'], completed: [], evidence: [], lastExport: null };
  private readonly store: WorkspaceStore; private readonly listeners = new Set<() => void>(); private readonly commandsRuntime = new CommandRuntime(); private readonly courseRegistry = new CourseRegistry();
  public readonly course: CoursePackManifest; public readonly lesson: LessonDefinition; public readonly labRuntime!: LaboratoryRuntime; private disposeLabCommands?: () => void;
  private practice: ReturnType<typeof createCodingPractice> | undefined;
  private observation?: ExperimentObservation;
  private readonly observationListeners = new Set<(observation: ExperimentObservation) => void>();
  private readonly archiveDownloads = new Map<string, { filename: string; sha256: string; size: number; expiresAt: number }>();
  public static readonly ARCHIVE_DOWNLOAD_TTL_MS = 10 * 60 * 1000;
  private readonly browserChrome: boolean;
  constructor(readonly workspaceDir: string, installedCourses: CoursePackManifest[] = [firstLessonCoursePack], private readonly environment?: LessonEnvironment, options: { browserChrome?: boolean } = {}) { this.browserChrome = options.browserChrome ?? true;
    const primary = installedCourses[0]; if (!primary) throw new Error('没有已安装的课程包'); for (const pack of installedCourses) this.courseRegistry.register(pack);
    this.course = this.courseRegistry.getCourse(primary.id)!; this.lesson = this.courseRegistry.getLesson(primary.id, primary.lessons[0]!.id);
    this.store = openWorkspace(workspaceDir);
    try { this.replay(); this.labRuntime = new LaboratoryRuntime({ store: this.store, workspaceDir, courses: [flippedClassroomPack, osExperimentsPack] }); this.setObservationSource((workspaceDir) => { const observer = createExperimentObserver({ workspaceDir, exploration: existsSync(path.join(workspaceDir, 'labs-runtime')) ? 'labs-runtime' : undefined }); return (options) => observer.observe(options); }); this.registerCommands(); this.disposeLabCommands = registerLaboratoryCommands(this.labRuntime, this.commandsRuntime, () => this.changed()); } catch (error) { this.store.close(); throw error; }
  }
  private observationSourceFactory?: (workspaceDir: string) => (options: { focus?: ObservationFocus; signal?: AbortSignal }) => Promise<ExperimentObservation>;
  /** A read-only probe is created lazily by the explicit observe request; no probe runs on startup. */
  inspectCurrentExperiment(options: { focus?: ObservationFocus; signal?: AbortSignal }): Promise<ExperimentObservation> { if (!this.observationSourceFactory) throw new Error('实验观察器尚未接入。'); const inspect = this.observationSourceFactory(this.workspaceDir); return inspect(options); }
  setObservationSource(factory: (workspaceDir: string) => (options: { focus?: ObservationFocus; signal?: AbortSignal }) => Promise<ExperimentObservation>): void { this.observationSourceFactory = factory; }
  onChange(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  onOperation(listener: (operation: Operation) => void): () => void { return this.commandsRuntime.onOperation(listener); }
  onObservation(listener: (observation: ExperimentObservation) => void): () => void { this.observationListeners.add(listener); return () => { this.observationListeners.delete(listener); }; }
  /** Public, strictly parsed, read-only observation; does not grant reveals, unlock features or write progress. */
  setExperimentObservation(observation: ExperimentObservation | undefined): void { const next = observation ? experimentObservationSchema.parse(observation) : undefined; this.observation = next; if (next) for (const listener of this.observationListeners) { try { listener(next); } catch { /* an observer cannot fail a real command */ } } this.changed(); }
  getExperimentObservation(): ExperimentObservation | undefined { return this.observation; }
  private changed(): void { for (const listener of this.listeners) listener(); }
  private replay(): void {
    this.state = { runId: null, status: 'not_started', currentStepIndex: 0, granted: ['ui.lesson'], completed: [], evidence: [], lastExport: null };
    let after = 0; const pageSize = 500;
    for (;;) { const batch = this.store.readEvents(after, pageSize); if (batch.length === 0) break; for (const event of batch) { const parsed = parseStoredEvent(event.type, event.payload); if (parsed) this.apply(this.state, parsed); } after = batch[batch.length - 1]!.seq; }
    this.state.granted = [...new Set(this.state.granted)];
    // Upgrade existing in-progress/completed runs when a release adds capabilities to the already-entered step.
    if (this.state.status !== 'not_started') { const entered = this.state.status === 'completed' ? this.lesson.steps : this.lesson.steps.slice(0, Math.max(0, this.state.currentStepIndex + 1)); for (const step of entered) for (const key of step.unlockOnEnter) if (!this.state.granted.includes(key)) this.state.granted.push(key); for (const key of ['ui.lab', 'ui.teacher']) if (!this.state.granted.includes(key)) this.state.granted.push(key); }
  }
  private apply(state: EngineState, event: EventInput): void {
    if (event.type === 'lesson.started') { state.runId = String(event.payload.runId); state.status = 'in_progress'; state.currentStepIndex = 0; }
    else if (event.type === 'reveal.granted') { for (const key of event.payload.keys as string[]) if (!state.granted.includes(key)) state.granted.push(key); }
    else if (event.type === 'evidence.recorded') {
      const record = evidenceRecordSchema.parse(event.payload.record); const { id: _ignoredId, integrity, ...unsigned } = record;
      const expected = createHash('sha256').update(evidenceDigestPayload(unsigned)).digest('hex');
      if (integrity.algorithm !== 'sha256' || integrity.digest !== expected) throw new Error(`证据完整性校验失败: ${record.id}`);
      state.evidence.push(record);
    }
    else if (event.type === 'step.completed') { state.completed.push(String(event.payload.stepId)); state.currentStepIndex += 1; }
    else if (event.type === 'lesson.completed') { state.status = 'completed'; }
    else if (event.type === 'archive.exported') { state.lastExport = event.payload.export as ExportInfo; }
  }
  private commit(events: EventInput[]): void { const draft = cloneState(this.state); for (const event of events) this.apply(draft, event); this.store.appendEvents(events); this.state = draft; this.changed(); }
  private reveal(keys: string[]): EventInput[] { const fresh = keys.filter((key) => !this.state.granted.includes(key)); return fresh.length ? [{ type: 'reveal.granted', payload: { keys: fresh } }] : []; }

  private registerCommands(): void {
    this.commandsRuntime.register({ descriptor: { id: 'lesson.start', title: '开始第一课', description: '准备学习工作区，进入第一课。', category: 'lesson', revealKey: 'ui.lesson', destructive: false }, guard: () => ({ available: this.state.status === 'not_started', reason: '第一课已经开始' }), handler: () => this.startLesson() });
    this.commandsRuntime.register({ descriptor: { id: 'lesson.check', title: '检查这一步', description: '运行当前步骤的检查并保存证据。', category: 'lesson', revealKey: 'ui.lesson', destructive: false }, guard: () => ({ available: this.state.status === 'in_progress', reason: '当前没有待检查的步骤' }), handler: (_args, ctx) => this.runChecks(ctx) });
    this.commandsRuntime.register({ descriptor: { id: 'archive.export', title: '导出学习存档', description: '把报告、证据和产物打包成可独立保存的文件。', category: 'archive', revealKey: 'ui.archive', destructive: false }, guard: () => ({ available: this.state.status === 'completed', reason: '完成第一课之后即可导出。' }), handler: () => this.exportArchive() });
  }
  async invoke(invocation: CommandInvocation): Promise<CommandOutcome> { return this.commandsRuntime.execute(invocation); }

  private startLesson(): { runId: string } {
    if (this.state.status !== 'not_started') throw new Error('第一课已经开始');
    const runId = 'run-' + randomUUID(); const step = this.lesson.steps[0]!;
    const events: EventInput[] = [{ type: 'lesson.started', payload: { runId, courseId: this.course.id, lessonId: this.lesson.id, at: iso() } }, ...this.reveal([...this.lesson.initialUnlock, ...step.unlockOnEnter, 'ui.lab', 'ui.teacher'])];
    this.commit(events); return { runId };
  }
  private async runChecks(ctx: CommandContext): Promise<{ passed: boolean; evidenceIds: string[]; lessonCompleted: boolean; environment?: { state: string; summary: string } | null }> { const transcript: string[] = []; const emit = (line: string) => { transcript.push(line); ctx.report({ completed: 0, total: 1, label: '正在检查' }, transcript.join('\n')); };
    if (this.state.status !== 'in_progress' || !this.state.runId) throw new Error('当前没有进行中的课次');
    const step = this.lesson.steps[this.state.currentStepIndex]; if (!step) throw new Error('没有待检查的步骤'); const results: EvidenceRecord[] = [];
    for (const check of step.checks) {
      const at = iso(); let summary: string; let data: Record<string, unknown>; let artifacts: EvidenceRecord['artifacts']; emit(`# 检查器 ${check.id} · ${check.title}`);
      if (check.checker === 'starter.workspace') {
        emit('$ workspace.probe → 写入临时产物并回读 SHA-256'); const probe = JSON.stringify({ purpose: 'starter.workspace.probe', runId: this.state.runId, checkId: check.id, at }); const artifact = this.store.putArtifact(probe, { contentType: 'application/json', filename: 'workspace-probe.json' }); const readBack = this.store.readArtifact(artifact.sha256); if (readBack.length !== artifact.size || digestBytes(readBack) !== artifact.sha256) throw new Error('工作区写入后回读校验失败'); emit(`  ✓ 已回读 ${artifact.size} 字节，摘要 ${artifact.sha256.slice(0, 16)}…`); summary = `学习工作区已实际写入并回读产物，通过「${check.title}」。`; data = { checker: check.checker, passed: true, priorRevision: this.store.getRevision(), artifactBytes: artifact.size, readBackDigest: artifact.sha256 }; artifacts = [artifact];
      } else { if (!this.environment) throw new Error(`当前宿主尚未提供检查器 ${check.checker}`); const observation = await this.environment.observe(check.checker, check.params, emit); summary = observation.summary; data = { checker: check.checker, ...observation.data }; artifacts = observation.artifact ? [this.store.putArtifact(observation.artifact.bytes, { contentType: observation.artifact.contentType, filename: observation.artifact.filename })] : []; }
      const input = evidenceInputSchema.parse({ runId: this.state.runId, courseId: this.course.id, lessonId: this.lesson.id, stepId: step.id, checkId: check.id, kind: check.producesKind, source: 'checker', observedAt: at, summary, data, artifacts }); const payload = { ...input, schemaVersion: 1 as const }; const digest = createHash('sha256').update(evidenceDigestPayload(payload)).digest('hex'); results.push(evidenceRecordSchema.parse({ ...payload, id: 'ev-' + randomUUID(), integrity: { algorithm: 'sha256', digest } }));
    }
    const acceptedKinds = new Set(results.map((record) => record.kind)); if (!step.evidencePolicy.requiredKinds.every((kind) => acceptedKinds.has(kind)) || results.length < step.evidencePolicy.minCount) throw new Error('证据还没有满足步骤的完成策略');
    const events: EventInput[] = results.map((record) => ({ type: 'evidence.recorded', payload: { record } })); const at = iso(); events.push({ type: 'step.completed', payload: { stepId: step.id, evidenceIds: results.map((record) => record.id), at } }, ...this.reveal(step.unlockOnComplete)); let lessonCompleted = false; if (this.state.currentStepIndex + 1 >= this.lesson.steps.length) { lessonCompleted = true; events.push({ type: 'lesson.completed', payload: { runId: this.state.runId, at } }); } else { const next = this.lesson.steps[this.state.currentStepIndex + 1]!; events.push(...this.reveal(next.unlockOnEnter)); } this.commit(events); const environment = this.environment?.lastWslReport?.() ?? null; const checked = { passed: true, evidenceIds: results.map((record) => record.id), lessonCompleted, ...(environment ? { environment } : {}) }; ctx.report({ completed: 1, total: 1, label: '检查完成' }, transcript.concat('✓ 检查通过，正在保存证据…').join('\n'), checked); return checked;
  }

  /** One short-lived random download capability for the newest lesson archive. No auth token in the URL. */
  issueArchiveDownload(): { filename: string; sha256: string; size: number; downloadUrl: string; expiresAt: string } {
    const info = this.state.lastExport; if (!info || this.state.status !== 'completed' || !this.state.runId) throw new Error('完成第一课后再导出存档');
    const now = Date.now(); for (const [key, ticket] of this.archiveDownloads) {
      if (ticket.expiresAt <= now || ticket.sha256 !== info.sha256 || ticket.filename !== info.filename || ticket.size !== info.size) this.archiveDownloads.delete(key);
    }
    // Reuse the unexpired URL for this exact archive, so status refreshes do not multiply capabilities.
    for (const [key, ticket] of this.archiveDownloads) return { filename: ticket.filename, sha256: ticket.sha256, size: ticket.size, downloadUrl: '/api/archive-exports/' + key, expiresAt: new Date(ticket.expiresAt).toISOString() };
    const token = randomBytes(32).toString('hex'); const expiresAt = now + LearningEngine.ARCHIVE_DOWNLOAD_TTL_MS;
    this.archiveDownloads.set(token, { filename: info.filename, sha256: info.sha256, size: info.size, expiresAt });
    return { filename: info.filename, sha256: info.sha256, size: info.size, downloadUrl: '/api/archive-exports/' + token, expiresAt: new Date(expiresAt).toISOString() };
  }
  /** Resolve only an unexpired capability for the current export. Read the real file and verify it before serving. */
  resolveArchiveDownload(token: string): { filename: string; sha256: string; size: number; bytes: Buffer } | null {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const ticket = this.archiveDownloads.get(token); if (!ticket) return null;
    if (ticket.expiresAt <= Date.now()) { this.archiveDownloads.delete(token); return null; }
    const info = this.state.lastExport; const exportsDir = path.resolve(this.workspaceDir, 'exports');
    const candidate = info ? path.resolve(info.path) : ''; const validName = /^learning-archive-[A-Za-z0-9._-]+\.zip$/.test(ticket.filename) && !ticket.filename.includes('..') && path.basename(candidate) === ticket.filename;
    if (!info || !validName || path.dirname(candidate) !== exportsDir || ticket.filename !== info.filename || ticket.sha256 !== info.sha256 || ticket.size !== info.size) { this.archiveDownloads.delete(token); return null; }
    try { const st = statSync(candidate); if (!st.isFile() || st.size !== ticket.size) { this.archiveDownloads.delete(token); return null; } const bytes = readFileSync(candidate); if (bytes.length !== ticket.size || digestBytes(bytes) !== ticket.sha256) { this.archiveDownloads.delete(token); return null; } return { filename: ticket.filename, sha256: ticket.sha256, size: ticket.size, bytes }; }
    catch { this.archiveDownloads.delete(token); return null; }
  }

  private exportArchive(): ExportInfo {
    if (this.state.status !== 'completed' || !this.state.runId) throw new Error('完成第一课后再导出存档');
    for (const [key, ticket] of this.archiveDownloads) if (ticket.expiresAt <= Date.now()) this.archiveDownloads.delete(key);
    const generatedAt = iso(); const records = this.state.evidence;
    const report: ReportModel = reportModelSchema.parse({ schemaVersion: 1, title: `${this.lesson.title} · 学习报告`, generatedAt, course: { id: this.course.id, version: this.course.version }, lesson: { id: this.lesson.id, version: this.lesson.version, title: this.lesson.title }, status: 'completed', sections: [{ id: 'overview', title: '学习概述', markdown: [`# ${this.lesson.title}`, '', this.lesson.summary, '', `完成时间：${generatedAt}`, '', '本报告由学习工作区保存的证据自动生成。'].join('\n'), evidenceIds: [] }, ...this.state.completed.map((stepId, index) => { const step = this.lesson.steps.find((candidate) => candidate.id === stepId)!; const references = records.filter((record) => record.stepId === stepId); return { id: `step-${index + 1}`, title: `${index + 1}. ${step.title}`, markdown: [`## ${step.title}`, '', `**目标**：${step.objective}`, '', '### 完成情况', '', ...references.map((record) => `- ${record.summary}（证据 ${record.id}）`), '', '### 学生指导', '', step.guidance].join('\n'), evidenceIds: references.map((record) => record.id) }; })], evidenceIds: records.map((record) => record.id), artifactDigests: [] });
    const evidenceBytes = strToU8(JSON.stringify({ schemaVersion: 1, records }, null, 2)); const reportBytes = strToU8(reportToMarkdown(report));
    const entries = [{ path: 'report.md', kind: 'report' as const, sha256: digestBytes(reportBytes), size: reportBytes.length }, { path: 'evidence.json', kind: 'evidence' as const, sha256: digestBytes(evidenceBytes), size: evidenceBytes.length }];
    const manifest = archiveManifestSchema.parse({ schemaVersion: 1, formatVersion: '1.0.0', generatedAt, engineVersion: '0.1.0', course: report.course, lesson: report.lesson, entries, reportPath: 'report.md', evidencePath: 'evidence.json' });
    const manifestBytes = strToU8(JSON.stringify(manifest, null, 2)); const archive = zipSync({ 'manifest.json': manifestBytes, 'report.md': reportBytes, 'evidence.json': evidenceBytes }, { level: 6 });
    const exportsDir = path.join(this.store.dir, 'exports'); mkdirSync(exportsDir, { recursive: true }); const filename = `learning-archive-${generatedAt.replace(/[:.]/g, '-')}.zip`; let filePath = path.join(exportsDir, filename); for (let n = 2; existsSync(filePath); n++) filePath = path.join(exportsDir, filename.replace(/\.zip$/, `-${n}.zip`));
    try { writeFileSync(filePath, archive, { flag: 'wx' }); } catch (error) { throw new Error('写入存档文件失败: ' + (error instanceof Error ? error.message : String(error))); }
    const info: ExportInfo = { filename: path.basename(filePath), path: filePath, sha256: digestBytes(archive), size: archive.length, generatedAt }; this.commit([{ type: 'archive.exported', payload: { export: info } }]); return { ...info, ...this.issueArchiveDownload() };
  }

  private commands(): CommandDescriptor[] {
    const granted = new Set(this.state.granted); const domain = this.commandsRuntime.list().filter((command) => command.available && command.revealKey && granted.has(command.revealKey)).map((command) => command.id === 'archive.export' && this.state.lastExport ? { ...command, title: '重新导出学习存档' } : command); const local: CommandDescriptor[] = [];
    if (granted.has('ui.commands')) { local.push(commandDescriptorSchema.parse({ id: 'navigation.quick-open', title: '快速跳转到…', description: '在当前显现的课程位置之间移动。', category: 'navigation', execution: 'local', revealKey: 'ui.commands', available: true }), commandDescriptorSchema.parse({ id: 'palette.open', title: '打开命令面板', description: '搜索并执行当前可以做的事情。', category: 'navigation', execution: 'local', revealKey: 'ui.commands', available: true })); }
    return [...domain, ...local];
  }
  private lessonView(): LessonRunView | null {
    if (this.state.status === 'not_started' || !this.state.runId) return null;
    const steps = this.lesson.steps.map((step, index) => { const done = this.state.completed.includes(step.id); const active = this.state.status === 'in_progress' && index === this.state.currentStepIndex; return { id: step.id, title: step.title, objective: step.objective, guidance: step.guidance, status: done ? 'completed' as const : active ? 'active' as const : 'locked' as const, checks: step.checks.map((check) => { const evidence = [...this.state.evidence].reverse().find((record) => record.stepId === step.id && record.checkId === check.id && record.kind === check.producesKind); return evidence ? { checkId: check.id, status: 'passed' as const, evidenceId: evidence.id, summary: `已通过 · 保存了证据 ${evidence.id.slice(0, 11)}…` } : { checkId: check.id, status: 'not_run' as const }; }), allowedCommands: active ? step.allowedCommands : [] }; });
    const current = steps[this.state.currentStepIndex]; return { runId: this.state.runId, courseId: this.course.id, lessonId: this.lesson.id, title: this.lesson.title, status: this.state.status, ...(current ? { currentStepId: current.id } : {}), steps, revision: this.store.getRevision() };
  }
  snapshot(): SurfaceSnapshot {
    const revision = this.store.getRevision(); const granted = new Set(this.state.granted); const contributions: FrontendContribution[] = [];
    if (granted.has('ui.lab')) contributions.push(CONTRIBUTIONS.codingPractice!);
    if (granted.has('ui.lesson')) contributions.push(CONTRIBUTIONS.lesson!); if (granted.has('ui.commands')) contributions.push(CONTRIBUTIONS.paletteOverlay!, CONTRIBUTIONS.paletteFooter!); if (granted.has('ui.archive')) contributions.push(CONTRIBUTIONS.archive!); if (granted.has('ui.logs')) contributions.push(CONTRIBUTIONS.logs!); if (granted.has('ui.environment')) contributions.push(CONTRIBUTIONS.environment!); if (granted.has('ui.terminal')) contributions.push(CONTRIBUTIONS.terminal!); if (granted.has('ui.lab')) contributions.push(CONTRIBUTIONS.experimentInspector!); if (this.browserChrome) contributions.unshift(CONTRIBUTIONS.settingsTopbar!); contributions.sort((a, b) => a.order - b.order);
    const destinations: NavigationTarget[] = []; if (granted.has('ui.lesson')) { const current = this.lessonView()?.steps.find((step) => step.status === 'active'); destinations.push({ id: 'lesson.one.current', title: this.lesson.title, kind: current ? 'step' : 'lesson', subtitle: current ? `当前步骤 · ${current.title}` : this.state.status === 'completed' ? '已完成 · 查看学习记录' : '尚未开始', revealKey: 'ui.lesson' }); } if (this.state.lastExport && granted.has('ui.archive')) destinations.push({ id: 'artifact.latest-archive', title: this.state.lastExport.filename, kind: 'artifact', subtitle: '最近导出的学习存档', revealKey: 'ui.archive' });
    const notices: SystemNotice[] = []; if (this.state.lastExport) notices.push({ id: 'notice.last-export', severity: 'info', title: '学习存档已生成', message: `${this.state.lastExport.filename}\nSHA-256 ${this.state.lastExport.sha256}`, alwaysVisible: false });
    const labProjection = this.labRuntime.projection();
    return surfaceSnapshotSchema.parse({ ...(this.observation ? { observation: this.observation } : {}), labCatalog: labProjection.labCatalog, lab: labProjection.lab, teacher: labProjection.teacher, revision, grantedRevealKeys: [...this.state.granted], contributions, commands: this.commands(), destinations, operations: this.commandsRuntime.listOperations(), notices, lesson: this.lessonView(), lessonCatalog: [{ courseId: this.course.id, lessonId: this.lesson.id, title: this.lesson.title, summary: this.lesson.summary, status: this.state.status }] });
  }
  /** Course-owned beginner C exercise: real compile/run operates only on coding/ in this workspace, never scholarship scores. */
  codingPracticeState(): CodingPracticeState { this.practice ??= createCodingPractice({ workspaceDir: this.workspaceDir }); return this.practice.state(); }
  saveCodingPractice(source: string): CodingPracticeState { this.practice ??= createCodingPractice({ workspaceDir: this.workspaceDir }); return this.practice.save(source); }
  async compileCodingPractice(source: string): Promise<CodingPracticeState> { this.practice ??= createCodingPractice({ workspaceDir: this.workspaceDir }); const state = await this.practice.compileAndRun(source); this.changed(); return state; }
  close(): void { this.disposeLabCommands?.(); this.disposeLabCommands = undefined; this.listeners.clear(); this.store.close(); }
}

function parseStoredEvent(type: string, payload: Record<string, unknown>): EventInput | null { if (['lesson.started', 'reveal.granted', 'evidence.recorded', 'step.completed', 'lesson.completed', 'archive.exported'].includes(type)) return { type, payload }; return null; }
export function reportToMarkdown(report: ReportModel): string { const lines: string[] = [`# ${report.title}`, '', `- 课程：${report.course.id}（${report.course.version}）`, `- 课次：${report.lesson.title}（${report.lesson.version}）`, `- 生成时间：${report.generatedAt}`, '']; for (const section of report.sections) lines.push(section.markdown, ''); return lines.join('\n'); }
