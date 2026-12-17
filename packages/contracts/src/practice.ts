import { z } from 'zod';
import { isoDateTimeSchema } from './common.ts';

/** A small C exercise is deliberately local to the course-owned practice directory. */
export const codingPracticeId = 'c.first-compile' as const;
export const codingPracticeExpectedOutput = 'answer=42\n';
export const codingPracticeStarterSource = [
  '#include <stdio.h>',
  '',
  'int main(void)',
  '{',
  '    int answer = 21 * 2;',
  '    printf("answer=%d\\n", answer)',
  '    return 0;',
  '}',
  '',
].join('\n');
const sourceSchema = z.string().min(1).max(12000).refine((s) => !s.includes(String.fromCharCode(0)), '源码不能包含 NUL 字节');
export const codingResultSchema = z.strictObject({
  kind: z.enum(['compile', 'run']), ok: z.boolean(), sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  exitCode: z.number().int().nullable(), stdout: z.string().max(64000), stderr: z.string().max(64000),
  durationMs: z.number().int().nonnegative(), observedAt: isoDateTimeSchema, compiler: z.string().min(1).max(140).nullable(),
  timedOut: z.boolean().default(false),
});
export type CodingResult = z.infer<typeof codingResultSchema>;
export const codingPracticeStateSchema = z.strictObject({
  schemaVersion: z.literal(1), courseId: z.literal('course.os-c-practice'), lessonId: z.literal('lesson.c-first'), exerciseId: z.literal(codingPracticeId),
  title: z.string().max(120), summary: z.string().max(600), objective: z.string().max(600), instructions: z.string().max(900),
  language: z.literal('c'), fileName: z.literal('answer.c'), executableName: z.literal('answer.exe'), source: sourceSchema,
  expectedOutput: z.string().max(4000), result: codingResultSchema.nullable(),
});
export type CodingPracticeState = z.infer<typeof codingPracticeStateSchema>;
export const codingPracticeSaveRequestSchema = z.strictObject({ source: sourceSchema });
export const codingPracticeRunRequestSchema = z.strictObject({ source: sourceSchema });
