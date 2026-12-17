import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { codingPracticeExpectedOutput, codingPracticeStarterSource, codingPracticeStateSchema } from '@lms/contracts';
import { createCodingPractice, type PracticeCompiler } from './index.ts';

const fixedSource = codingPracticeStarterSource.replace('printf("answer=%d\\n", answer)', 'printf("answer=%d\\n", answer);');
function fakeCompiler(overrides: Partial<PracticeCompiler> = {}): PracticeCompiler {
  return { compile: vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '', version: 'gcc (test fixture) 13.3.0', durationMs: 20 })), run: vi.fn(async () => ({ exitCode: 0, stdout: codingPracticeExpectedOutput, stderr: '', durationMs: 5 })), ...overrides };
}
const dir = () => mkdtempSync(path.join(tmpdir(), 'lms-coding-unit-'));
afterEach(() => vi.restoreAllMocks());
describe('course C practice state and checking', () => {
  it('starts with a real syntax defect and no precomputed result or hint', () => {
    const dirname = dir(); const runtime = createCodingPractice({ workspaceDir: dirname, compiler: fakeCompiler() });
    const s = runtime.state();
    expect(s.source).toBe(codingPracticeStarterSource);
    expect(s.source).toContain('printf("answer=%d\\n", answer)\n    return 0;');
    expect(codingPracticeStarterSource).not.toBe(fixedSource);
    expect(s.expectedOutput).toBe('answer=42\n'); expect(s.result).toBeNull(); expect(s.exerciseId).toBe('c.first-compile');
    expect(existsSync(path.join(dirname, 'coding/answer.exe'))).toBe(false);
  });
  it('persists a saved source and clears a result only for changed code; opening again restores it', async () => {
    const dirname = dir(); const compiler = fakeCompiler(); const runtime = createCodingPractice({ workspaceDir: dirname, compiler });
    await runtime.compileAndRun(fixedSource); expect(runtime.state().result?.ok).toBe(true);
    expect(readFileSync(path.join(dirname, 'coding/answer.c'), 'utf8')).toBe(fixedSource);
    runtime.save(fixedSource + '\n'); expect(runtime.state().source).toBe(fixedSource + '\n'); expect(runtime.state().result).toBeNull();
    const reopened = createCodingPractice({ workspaceDir: dirname, compiler }); expect(reopened.state().source).toBe(fixedSource + '\n'); expect(reopened.state().result).toBeNull();
    expect(codingPracticeStateSchema.parse(reopened.state()).courseId).toBe('course.os-c-practice');
  });
  it('does not run a program if compilation nonzero; persists real stderr, exit code and source hash', async () => {
    const compiler = fakeCompiler({ compile: vi.fn(async () => ({ exitCode: 1, stdout: '', stderr: 'gcc: expected ;', version: 'gcc (fixture) 13.3.0', durationMs: 12 })) });
    const runtime = createCodingPractice({ workspaceDir: dir(), compiler }); const state = await runtime.compileAndRun(codingPracticeStarterSource);
    expect(compiler.run).not.toHaveBeenCalled(); expect(state.result).toMatchObject({ kind: 'compile', ok: false, exitCode: 1, stderr: 'gcc: expected ;', compiler: 'gcc (fixture) 13.3.0', durationMs: 12 }); expect(state.result?.sourceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(runtime.state().result?.sourceHash).toBe(state.result?.sourceHash);
  });
  it.each([[0, 'answer=42\n', true], [0, 'answer=41\n', false], [0, 'answer=42\r\n', false], [0, 'answer=42\nextra', false], [1, 'answer=42\n', false], [null, 'answer=42\n', false]])('checks exact expected stdout and successful exit: %s / %j', async (exitCode, stdout, expected) => {
    const runtime = createCodingPractice({ workspaceDir: dir(), compiler: fakeCompiler({ run: vi.fn(async () => ({ exitCode, stdout, stderr: '', durationMs: 3 })) }) });
    const state = await runtime.compileAndRun(fixedSource); expect(state.result?.kind).toBe('run'); expect(state.result?.ok).toBe(expected);
  });
  it('reports run timeout as a result, not success and never compiles again in run', async () => {
    const runtime = createCodingPractice({ workspaceDir: dir(), compiler: fakeCompiler({ run: vi.fn(async () => ({ exitCode: null, stdout: '', stderr: '', timedOut: true, durationMs: 12000 })) }) }); const state = await runtime.compileAndRun(fixedSource);
    expect(state.result).toMatchObject({ kind: 'run', ok: false, exitCode: null, timedOut: true }); expect(state.result?.stderr).toBeTruthy();
  });
  it('rejects a missing compiler or runner exception without claiming that the learner code failed to compile', async () => {
    const compiler = fakeCompiler({ compile: vi.fn(async () => ({ exitCode: 1, stdout: '', stderr: 'not found', version: null })) }); const runtime = createCodingPractice({ workspaceDir: dir(), compiler }); const state = await runtime.compileAndRun(fixedSource);
    expect(state.result).toMatchObject({ kind: 'compile', ok: false, compiler: null }); expect(compiler.run).not.toHaveBeenCalled();
    const bad = createCodingPractice({ workspaceDir: dir(), compiler: fakeCompiler({ run: vi.fn(async () => { throw new Error('runner down'); }) }) }); const s = await bad.compileAndRun(fixedSource); expect(s.result?.ok).toBe(false); expect(s.result?.stderr).toContain('runner down');
  });
  it('refuses empty/oversized/NUL sources and still reports a busyshowing rejected concurrent compile without state corruption', async () => {
    let release!: (v: { exitCode: number|null; stdout: string; stderr: string; version: string|null; durationMs?: number })=>void; const gate = new Promise<{ exitCode: number|null; stdout: string; stderr: string; version: string|null; durationMs?: number }>((r)=>{release=r});
    const compiler = fakeCompiler({ compile: vi.fn(async () => await gate) }); const runtime = createCodingPractice({ workspaceDir: dir(), compiler });
    for (const source of ['', 'x'.repeat(12001), 'int main(){}\u0000']) expect(()=>runtime.save(source)).toThrow();
    const first = runtime.compileAndRun(fixedSource); await expect(runtime.compileAndRun(fixedSource)).rejects.toThrow('正在编译或运行'); expect(()=>runtime.save('x')).toThrow('正在编译或运行'); release({ exitCode: 0, stdout: '', stderr: '', version: 'gcc fixture', durationMs: 20 }); await first;
    expect(await runtime.compileAndRun(fixedSource)).toBeDefined();
  });
  it('records a synchronous runner rejection as an error result and survives a later successful compile', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('WSL failed to launch')).mockResolvedValueOnce({ exitCode: 0, stdout: 'answer=42\n', stderr: '', durationMs: 7 });
    const runtime = createCodingPractice({ workspaceDir: dir(), compiler: fakeCompiler({ run }) });
    const bad = await runtime.compileAndRun(fixedSource); expect(bad.result?.ok).toBe(false); expect(bad.result?.stderr).toContain('WSL failed');
    const good = await runtime.compileAndRun(fixedSource); expect(good.result?.ok).toBe(true);
  });
  it('does not overwrite real existing evidence when state is present but source is missing', () => {
    const wd = dir(); mkdirSync(path.join(wd,'coding')); writeFileSync(path.join(wd,'coding/state.json'),'{}','utf8'); expect(()=>createCodingPractice({workspaceDir:wd, compiler:fakeCompiler()})).toThrow('练习源码缺失');
  });
});
