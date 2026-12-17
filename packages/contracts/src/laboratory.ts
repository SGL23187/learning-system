import { z } from 'zod';
import { idSchema, isoDateTimeSchema, sha256Schema } from './common.ts';

/** Public, read-only projections for the night-shift laboratory runtime. Private grading rubrics and tests stay on the host. The teacher projection carries verbatim learner submissions for review only. */
export const labKindSchema = z.enum(['guided', 'flipped', 'implementation', 'diagnosis', 'inquiry']);
export type LabKind = z.infer<typeof labKindSchema>;
export const labPhaseSchema = z.enum(['guide', 'pre', 'class', 'post', 'practice']);
export type LabPhase = z.infer<typeof labPhaseSchema>;
export const labStatusSchema = z.enum(['not_started', 'in_progress', 'completed']);
export type LabStatus = z.infer<typeof labStatusSchema>;
export const labRouteSchema = z.enum(['foundation', 'extension']);
export type LabRoute = z.infer<typeof labRouteSchema>;
export const labActivityStatusSchema = z.enum(['locked', 'available', 'review_pending', 'completed', 'skipped']);
export type LabActivityStatus = z.infer<typeof labActivityStatusSchema>;
export const labActivityKindSchema = z.enum(['concept-check', 'diagnostic', 'submission', 'command', 'code', 'diagnosis', 'inquiry']);
export type LabActivityKind = z.infer<typeof labActivityKindSchema>;
export const labReadingSchema = z.object({ id: idSchema, title: z.string(), body: z.string() });
export type LabReading = z.infer<typeof labReadingSchema>;
export const labQuestionViewSchema = z.object({ id: idSchema, prompt: z.string(), points: z.number().positive() });
export type LabQuestionView = z.infer<typeof labQuestionViewSchema>;
export const labObserveCommandViewSchema = z.object({ id: idSchema, label: z.string(), description: z.string().default('') });
export type LabObserveCommandView = z.infer<typeof labObserveCommandViewSchema>;
export const labMeasurementFieldSchema = z.object({ key: z.string().min(1).max(80), label: z.string(), unit: z.string().default('') });
export type LabMeasurementField = z.infer<typeof labMeasurementFieldSchema>;
export const labExperimentOptionViewSchema = z.object({ id: idSchema, title: z.string(), description: z.string(), measurements: z.array(labMeasurementFieldSchema).default([]) });
export type LabExperimentOptionView = z.infer<typeof labExperimentOptionViewSchema>;
export const labObservationViewSchema = z.object({ optionId: idSchema.optional(), optionTitle: z.string().optional(), measurements: z.record(z.string(), z.number()).default({}), stdout: z.string(), observedAt: isoDateTimeSchema });
export type LabObservationView = z.infer<typeof labObservationViewSchema>;
export const labActivityViewSchema = z.object({
  id: idSchema, phase: labPhaseSchema, title: z.string(), objective: z.string(), instructions: z.string(), kind: labActivityKindSchema,
  status: labActivityStatusSchema, points: z.number().nonnegative(), earned: z.number().nonnegative().optional(), attempts: z.number().int().nonnegative().default(0),
  feedback: z.string().optional(), evidenceId: z.string().optional(), responseSummary: z.string().optional(), route: labRouteSchema.optional(),
  prompt: z.string().optional(), placeholder: z.string().optional(), minLength: z.number().int().positive().optional(), guide: z.array(z.string()).default([]),
  questions: z.array(labQuestionViewSchema).default([]), starterCode: z.string().optional(), language: z.string().optional(),
  observeCommands: z.array(labObserveCommandViewSchema).default([]), experimentOptions: z.array(labExperimentOptionViewSchema).default([]), hypothesisPrompt: z.string().optional(), conclusionPrompt: z.string().optional(),
  latestObservation: labObservationViewSchema.nullable().optional(), lastOutput: z.string().optional(),
  reviewStatus: z.enum(['pending', 'approved', 'rejected']).optional(), reviewComment: z.string().optional(), reviewedBy: z.string().optional(), autoChecks: z.array(z.string()).optional(), submittedCode: z.string().optional(),
});
export type LabActivityView = z.infer<typeof labActivityViewSchema>;
export const labScoreSchema = z.object({ earned: z.number().nonnegative(), possible: z.number().nonnegative(), percent: z.number().min(0).max(100) });
export type LabScore = z.infer<typeof labScoreSchema>;
export const labExportReceiptSchema = z.object({ filename: z.string(), sha256: sha256Schema, size: z.number().int().nonnegative(), generatedAt: isoDateTimeSchema, downloadUrl: z.string().regex(/^\/api\/lab-exports\/[a-f0-9]{64}$/).optional() });
export type LabExportReceipt = z.infer<typeof labExportReceiptSchema>;
export const labRunViewSchema = z.object({
  labId: idSchema, version: z.string(), title: z.string(), summary: z.string(), kind: labKindSchema, estimatedMinutes: z.number().int().positive().default(30), outcomes: z.array(z.string()).default([]), priorKnowledge: z.array(z.string()).default([]), readings: z.array(labReadingSchema).default([]),
  status: labStatusSchema, attemptId: z.string().optional(), route: labRouteSchema.optional(), diagnosticScore: z.number().min(0).max(100).optional(), stateLabel: z.string().optional(),
  activities: z.array(labActivityViewSchema), currentActivityId: idSchema.optional(), score: labScoreSchema, revision: z.number().int().nonnegative(),
  learnerName: z.string().default('本机学习者'), lastExport: labExportReceiptSchema.optional(),
});
export type LabRunView = z.infer<typeof labRunViewSchema>;
export const labCatalogItemSchema = z.object({ labId: idSchema, title: z.string(), summary: z.string(), kind: labKindSchema, status: labStatusSchema, route: labRouteSchema.optional(), percent: z.number().min(0).max(100) });
export type LabCatalogItem = z.infer<typeof labCatalogItemSchema>;
/** Full, unredacted learner submission, attached only to the teacher projection for human review and later audit of the reviewed evidence. Never include model answers, expected values or private grader material. */
export const teacherSubmissionPartKindSchema = z.enum(['source-code', 'explanation', 'report', 'root-cause', 'hypothesis', 'conclusion', 'answer', 'response', 'measurement-data']);
export type TeacherSubmissionPartKind = z.infer<typeof teacherSubmissionPartKindSchema>;
export const teacherSubmissionSchema = z.object({ activityKind: labActivityKindSchema, parts: z.array(z.object({ kind: teacherSubmissionPartKindSchema, label: z.string().min(1), text: z.string() })).min(1), sourceEvidenceId: idSchema, source: z.enum(['progress', 'evidence']) });
export type TeacherSubmission = z.infer<typeof teacherSubmissionSchema>;
export const teacherActivitySchema = z.object({ id: idSchema, title: z.string(), kind: labActivityKindSchema, status: labActivityStatusSchema, points: z.number().nonnegative(), earned: z.number().nonnegative(), attempts: z.number().int().nonnegative(), responseSummary: z.string().optional(), evidenceId: z.string().optional(), reviewStatus: z.enum(['pending', 'approved', 'rejected']).optional(), reviewComment: z.string().optional(), reviewedBy: z.string().optional(), autoChecks: z.array(z.string()).optional(), submittedCode: z.string().optional(), originalSubmission: teacherSubmissionSchema.optional() });
export type TeacherActivity = z.infer<typeof teacherActivitySchema>;
export const teacherLabSchema = z.object({ labId: idSchema, title: z.string(), kind: labKindSchema, status: labStatusSchema, route: labRouteSchema.optional(), diagnosticScore: z.number().min(0).max(100).optional(), score: labScoreSchema, attemptId: z.string().optional(), lastExport: labExportReceiptSchema.optional(), activities: z.array(teacherActivitySchema) });
export type TeacherLab = z.infer<typeof teacherLabSchema>;
export const teacherOverviewSchema = z.object({ generatedAt: isoDateTimeSchema, learnerName: z.string(), completedLabs: z.number().int().nonnegative(), inProgressLabs: z.number().int().nonnegative(), totalEvidence: z.number().int().nonnegative(), labs: z.array(teacherLabSchema), recommendations: z.array(z.string()) });
export type TeacherOverview = z.infer<typeof teacherOverviewSchema>;

/** Authoring definitions: trusted course packs declare these; only sanitized views are sent to the browser. */
export const rubricGroupSchema = z.object({ label: z.string().min(1).max(200), any: z.array(z.string().min(1)).min(1) });
export type RubricGroup = z.infer<typeof rubricGroupSchema>;
const activityBase = { id: idSchema, phase: labPhaseSchema, title: z.string().min(1).max(200), objective: z.string().min(1).max(1000), instructions: z.string().min(1), points: z.number().positive(), route: labRouteSchema.optional() };
export const contradictionSchema = z.object({ pattern: z.string().min(1), reason: z.string().min(1) });
export type Contradiction = z.infer<typeof contradictionSchema>;
export const conceptCheckActivitySchema = z.object({ ...activityBase, kind: z.literal('concept-check'), prompt: z.string().min(1), placeholder: z.string().default('写下你的解释…'), minLength: z.number().int().positive().default(30), guide: z.array(z.string()).default([]), rubric: z.array(rubricGroupSchema).min(1), contradictions: z.array(contradictionSchema).default([]), modelAnswer: z.string().min(1), evidenceKind: z.string().regex(/^[a-z][a-z0-9._-]*$/).default('concept.explanation') });
export type ConceptCheckActivity = z.infer<typeof conceptCheckActivitySchema>;
export const diagnosticQuestionSchema = z.object({ id: idSchema, prompt: z.string().min(1), points: z.number().positive(), accepted: z.array(z.string().min(1)).min(1), normalize: z.enum(['text', 'number']).default('text'), misconception: z.string().optional(), explanation: z.string().default('') });
export const diagnosticActivitySchema = z.object({ ...activityBase, kind: z.literal('diagnostic'), prompt: z.string().default('完成课前诊断，每道题都需要给出答案。'), questions: z.array(diagnosticQuestionSchema).min(1), evidenceKind: z.string().regex(/^[a-z][a-z0-9._-]*$/).default('diagnostic.result') });
export type DiagnosticActivity = z.infer<typeof diagnosticActivitySchema>;
export const measuredFieldCheckSchema = z.object({ field: z.string().regex(/^[a-z][a-z0-9_]*$/), label: z.string().min(1), expectedNumber: z.number().finite() });
export type MeasuredFieldCheck = z.infer<typeof measuredFieldCheckSchema>;
export const submissionActivitySchema = z.object({ ...activityBase, kind: z.literal('submission'), prompt: z.string().min(1), placeholder: z.string().default('写下你的回答…'), minLength: z.number().int().positive().default(40), guide: z.array(z.string()).default([]), requiredGroups: z.array(rubricGroupSchema).default([]), contradictions: z.array(contradictionSchema).default([]), measuredFields: z.array(measuredFieldCheckSchema).default([]), modelNote: z.string().optional(), evidenceKind: z.string().regex(/^[a-z][a-z0-9._-]*$/).default('learner.submission') });
export type SubmissionActivity = z.infer<typeof submissionActivitySchema>;
export const commandActivitySchema = z.object({ ...activityBase, kind: z.literal('command'), runtime: z.enum(['wsl-shell', 'wsl-python']).default('wsl-shell'), script: z.string().min(1), expectedContains: z.array(z.string().min(1)).min(1), expectedAbsent: z.array(z.string().min(1)).default([]), timeoutMs: z.number().int().positive().max(60000).default(15000), evidenceKind: z.string().regex(/^[a-z][a-z0-9._-]*$/).default('command.output'), successMessage: z.string().default('命令已在真实环境中运行，输出与预期一致。') });
export type CommandActivity = z.infer<typeof commandActivitySchema>;
export const pythonCaseSchema = z.object({ name: z.string().min(1), args: z.array(z.unknown()).default([]), expected: z.unknown() });
export type PythonCase = z.infer<typeof pythonCaseSchema>;
const pythonIdentifierSchema = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
export const codeActivitySchema = z.object({ ...activityBase, kind: z.literal('code'), language: z.string().default('python'), starterCode: z.string().min(1), prompt: z.string().min(1), guide: z.array(z.string()).default([]), entryFunction: pythonIdentifierSchema, sandboxPolicy: z.enum(['pure', 'os']).default('os'), graderId: idSchema, publicExamples: z.array(pythonCaseSchema).default([]), timeoutMs: z.number().int().positive().max(30000).default(8000), evidenceKind: z.string().regex(/^[a-z][a-z0-9._-]*$/).default('code.run') });
export type CodeActivity = z.infer<typeof codeActivitySchema>;
export const observeCommandSchema = z.object({ id: idSchema, label: z.string().min(1), description: z.string().default(''), runtime: z.enum(['wsl-shell', 'wsl-python']).default('wsl-python'), script: z.string().min(1), timeoutMs: z.number().int().positive().max(30000).default(10000) });
export const fixtureFileSchema = z.object({ path: z.string().regex(/^(?!.*\.\.)[A-Za-z0-9._/-]+$/), content: z.string() });
export const childProcessCheckSchema = z.object({ functionName: pythonIdentifierSchema, expectedChildren: z.number().int().positive() });
export const diagnosisActivitySchema = z.object({ ...activityBase, kind: z.literal('diagnosis'), prompt: z.string().min(1), starterCode: z.string().min(1), repairFilename: z.string().default('collector.py'), fixture: z.array(fixtureFileSchema).default([]), observeCommands: z.array(observeCommandSchema).min(1), rootCauseRubric: z.array(rubricGroupSchema).min(1), contradictions: z.array(contradictionSchema).default([]), minExplanation: z.number().int().positive().default(20), guide: z.array(z.string()).default([]), repairFunction: pythonIdentifierSchema, graderId: idSchema, publicExamples: z.array(pythonCaseSchema).default([]), verifyChildren: childProcessCheckSchema.optional(), timeoutMs: z.number().int().positive().max(30000).default(8000), evidenceKind: z.string().regex(/^[a-z][a-z0-9._-]*$/).default('diagnosis.repair') });
export type DiagnosisActivity = z.infer<typeof diagnosisActivitySchema>;
export const experimentOptionSchema = z.object({ id: idSchema, title: z.string().min(1), description: z.string().min(1), runtime: z.enum(['wsl-python']).default('wsl-python'), script: z.string().min(1), timeoutMs: z.number().int().positive().max(60000).default(15000), measurements: z.array(z.object({ key: z.string().min(1), label: z.string(), unit: z.string().default('') })).min(1), conclusionRubric: z.array(rubricGroupSchema).min(1), contradictions: z.array(contradictionSchema).default([]), requiredCitationKeys: z.array(z.string()).default([]), conclusionHint: z.string().default('') });
export const inquiryActivitySchema = z.object({ ...activityBase, kind: z.literal('inquiry'), prompt: z.string().min(1), hypothesisPrompt: z.string().default('写下你的假设：你认为改变实验条件会带来什么变化？为什么？'), hypothesisMinLength: z.number().int().positive().default(15), experimentOptions: z.array(experimentOptionSchema).min(2), conclusionPrompt: z.string().default('根据实际观测数据写出结论，引用测得的数值并解释原因。'), conclusionMinLength: z.number().int().positive().default(50), toleranceRatio: z.number().positive().max(1).default(0.03), evidenceKind: z.string().regex(/^[a-z][a-z0-9._-]*$/).default('inquiry.report'), observationKind: z.string().regex(/^[a-z][a-z0-9._-]*$/).default('inquiry.observation') });
export type InquiryActivity = z.infer<typeof inquiryActivitySchema>;
export const labActivityDefinitionSchema = z.discriminatedUnion('kind', [conceptCheckActivitySchema, diagnosticActivitySchema, submissionActivitySchema, commandActivitySchema, codeActivitySchema, diagnosisActivitySchema, inquiryActivitySchema]);
export type LabActivityDefinition = z.infer<typeof labActivityDefinitionSchema>;
export const labDefinitionSchema = z.object({ id: idSchema, version: z.string().regex(/^\d+\.\d+\.\d+$/), title: z.string().min(1).max(160), summary: z.string().min(1), kind: labKindSchema, estimatedMinutes: z.number().int().positive().min(5).default(30), outcomes: z.array(z.string()).min(1), priorKnowledge: z.array(z.string()).default([]), readings: z.array(labReadingSchema).default([]), diagnosticThreshold: z.number().min(0).max(100).default(80), activities: z.array(labActivityDefinitionSchema).min(1) });
export type LabDefinition = z.infer<typeof labDefinitionSchema>;
export const labCoursePackSchema = z.object({ schemaVersion: z.literal(1), id: idSchema, version: z.string().regex(/^\d+\.\d+\.\d+$/), title: z.string().min(1), description: z.string(), labs: z.array(labDefinitionSchema).min(1) });
export type LabCoursePack = z.infer<typeof labCoursePackSchema>;
