import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { codingPracticeExpectedOutput, codingPracticeId, codingPracticeSaveRequestSchema, codingPracticeStarterSource, codingPracticeStateSchema, codingResultSchema, type CodingPracticeState, type CodingResult } from '@lms/contracts';
import { runDecodedWsl, type ObservationRunner } from '@lms/observation';
import type { WslExecOptions } from '@lms/provider-wsl/executor';

/** Same decoded runner as the read-only observer, but this is the one explicit sandbox that writes and executes learner C. */
export type PracticeExec = (args: string[], timeoutMs: number, options: { signal?: AbortSignal; stdin?: string }) => Promise<{ exitCode: number | null; stdout: string; stderr: string; errorCode?: string; durationMs?: number }>;
export type PracticeCompiler = { compile(cwd: string, executableName: string, signal: AbortSignal, source: string): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut?: boolean; durationMs?: number; version: string | null }>; run(cwd: string, executableName: string, signal: AbortSignal): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut?: boolean; durationMs?: number }>; };
const DEFAULT_TIMEOUT_MS = 12000;
const clip = (s: string, n: number) => s.length > n ? s.slice(-n) : s;
const resolved = (workspace: string) => path.resolve(workspace);
const assertWorkspace = (workspaceDir: string): string => {
  if (typeof workspaceDir !== 'string' || !workspaceDir.trim() || workspaceDir.includes(String.fromCharCode(0))) throw new Error('工作区路径无效');
  return resolved(workspaceDir);
};
const winToWsl = (folder: string): string => { const matched = /^([A-Za-z]):\\(.*)$/.exec(folder); return matched ? '/mnt/' + folder[0]!.toLowerCase() + '/' + folder.slice(3).replaceAll(String.fromCharCode(92), '/') : folder.replaceAll(String.fromCharCode(92), '/'); };
const wslWorkingDir = (folder: string): string => { const mapped = winToWsl(folder); if (!/^\/mnt\/[a-z]\/(?:[A-Za-z0-9._@+ -]+\/)*[A-Za-z0-9._@+ -]+$/.test(mapped)) throw new Error('练习文件夹路径包含不支持的字符。'); return mapped; };
const hash = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');
/** Fixed bridge operations: invoked gcc, derived executable, or distro readiness only. No shell, source in argv, PATH or env override. */
function createPracticeRunner(): ObservationRunner { const raw = runDecodedWsl; return async (program, args, options) => { if (program !== 'wsl.exe' || !Array.isArray(args)) return { exitCode: null, stdout: '', stderr: '练习执行器只允许固定 WSL 操作。', errorCode: 'EINVAL' }; return await raw(args, options.timeoutMs ?? DEFAULT_TIMEOUT_MS, { signal: options.signal, ...(options.stdin !== undefined ? { stdin: options.stdin } : {}) }); }; }
export function createPracticeCompiler(run: ObservationRunner = createPracticeRunner(), timeoutMs = DEFAULT_TIMEOUT_MS): PracticeCompiler {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) throw new Error('编译超时设置无效');
  const execute = async (program: string, args: string[], cwd: string, signal: AbortSignal, stdin?: string): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut?: boolean; durationMs?: number }> => {
    const distro = 'Ubuntu-24.04'; const argsWsl = ['--distribution', distro, '--cd', cwd, '--exec', program, ...args];
    const started = Date.now(); const response = await run('wsl.exe', argsWsl, { timeoutMs, signal, ...(stdin !== undefined ? { stdin } : {}) }); const elapsed = Math.max(0, Math.round((response as { durationMs?: number }).durationMs ?? Date.now() - started));
    if (response.errorCode === 'ETIMEDOUT' && !signal.aborted) return { exitCode: null, stdout: clip(response.stdout, 64000), stderr: clip(response.stderr, 64000), timedOut: true, durationMs: elapsed };
    return { exitCode: response.exitCode, stdout: clip(response.stdout, 64000), stderr: clip(response.stderr, 64000), durationMs: elapsed, ...(signal.aborted || response.errorCode ? { timedOut: false } : {}) };
  };
  return {
    async compile(cwd, executableName, signal, source) {
      if (!/^[a-z][a-z0-9_-]{0,30}\.exe$/.test(executableName)) throw new Error('练习可执行文件名无效');
      const compiler = await execute('/usr/bin/gcc', ['--version'], cwd, signal); const firstLine = compiler.stdout.split(/\r?\n/)[0]?.trim() ?? '';
      const version = compiler.exitCode === 0 && /^gcc \(.+[^\r\n]{1,105}$/.test(firstLine) ? firstLine : null;
      if (!version) return { exitCode: compiler.exitCode, stdout: '', stderr: compiler.stderr || '未能确认 gcc 编译器可用。', timedOut: compiler.timedOut ?? false, version: null };
      const build = await execute('/usr/bin/gcc', ['-std=c11', '-Wall', '-Wextra', '-O0', '-fdiagnostics-color=never', '-x', 'c', '-', '-o', executableName], cwd, signal, source);
      return { ...build, version };
    },
    async run(cwd, executableName, signal) {
      if (!/^[a-z][a-z0-9_-]{0,30}\.exe$/.test(executableName)) throw new Error('练习可执行文件名无效');
      return await execute(path.posix.join(cwd, executableName), [], cwd, signal);
    },
  };
}
export interface CodingPracticeRuntimeOptions { workspaceDir: string; compiler?: PracticeCompiler; timeoutMs?: number; }
export function createCodingPractice(options: CodingPracticeRuntimeOptions) {
  if (!options || typeof options !== 'object') throw new Error('编程练习配置无效');
  const root = assertWorkspace(options.workspaceDir); const compiler = options.compiler ?? createPracticeCompiler(createPracticeRunner(), options.timeoutMs); const practiceDir = path.join(root, 'coding'); const sourceFile = path.join(practiceDir, 'answer.c'); const stateFile = path.join(practiceDir, 'state.json'); const executableName = 'answer.exe';
  if (!existsSync(sourceFile) && existsSync(stateFile)) throw new Error('练习源码缺失，请保留原文件后重试。');
  // State is a single progress file under the course-owned subdir; no SQLite or lab score is modified by a compile or run.
  const persist = (state: CodingPracticeState): void => { mkdirSync(practiceDir, { recursive: true }); const tmp = stateFile + '.' + randomUUID() + '.tmp'; try { writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8'); renameSync(tmp, stateFile); } finally { if (existsSync(tmp)) rmSync(tmp, { force: true }); } };
  const initial = (): CodingPracticeState => ({ schemaVersion: 1, courseId: 'course.os-c-practice', lessonId: 'lesson.c-first', exerciseId: codingPracticeId, title: '从编译报错到正确输出', summary: '写一段最小的C程序，先让编译器明白你的意图，再让程序打印预期结果。', objective: '在编辑器中修正这行 printf 语句，使程序编译通过并打印 answer=42。', instructions: '源文件已保存为 coding/answer.c。点击“编译并运行”会用 gcc 保存最新源码并编译；编译通过后将在同一 Linux 环境中运行程序。先对照编译器提示找到问题，再修改源码、重新编译，并将真实输出与预期输出逐行比较。', language: 'c', fileName: 'answer.c', executableName, source: codingPracticeStarterSource, expectedOutput: codingPracticeExpectedOutput, result: null });
  const read = (): CodingPracticeState => { if (!existsSync(sourceFile)) return initial(); let raw: unknown; try { raw = JSON.parse(readFileSync(stateFile, 'utf8')); } catch { throw new Error('练习状态文件无法读取。'); } const saved = codingPracticeStateSchema.parse(raw); return { ...saved, source: readFileSync(sourceFile, 'utf8') }; };
  let active = false;
  return {
    state(): CodingPracticeState { return read(); },
    save(source: string): CodingPracticeState { const parsed = codingPracticeSaveRequestSchema.safeParse({ source }); if (!parsed.success) throw new Error('源码不能为空，长度不超过 12000 个字符。'); if (active) throw new Error('程序正在编译或运行，请稍候。'); const state = read(); mkdirSync(practiceDir, { recursive: true }); writeFileSync(sourceFile, parsed.data.source, 'utf8'); const next = { ...state, source: parsed.data.source, result: state.source === parsed.data.source ? state.result : null }; persist(next); return next; },
    async compileAndRun(source: string, signal: AbortSignal = new AbortController().signal): Promise<CodingPracticeState> {
      if (active) throw new Error('程序正在编译或运行，请稍候。'); if (signal.aborted) throw new Error('编译运行已取消。');
      const saved = this.save(source); const sourceHash = hash(saved.source); active = true;
      try {
        mkdirSync(practiceDir, { recursive: true }); const wslDir = wslWorkingDir(practiceDir); const candidate = 'answer-' + randomUUID().replaceAll('-', '').slice(0, 12) + '.exe';
        let outcome: CodingResult; let compilerVersion: string | null = null;
        try {
          const build = await compiler.compile(wslDir, candidate, signal, saved.source); compilerVersion = build.version; const duration = (build as { durationMs?: number }).durationMs;
          if (signal.aborted) throw new Error('编译运行已取消。');
          if (build.timedOut) outcome = { kind: 'compile', ok: false, sourceHash, exitCode: null, stdout: build.stdout, stderr: clip(build.stderr, 30000) || '编译超时。', durationMs: Math.max(0, Math.round(duration ?? 0)), observedAt: new Date().toISOString(), compiler: compilerVersion, timedOut: true };
          else if (build.exitCode !== 0) outcome = { kind: 'compile', ok: false, sourceHash, exitCode: build.exitCode, stdout: build.stdout, stderr: build.stderr || (compilerVersion ? '编译器未生成可执行程序。' : '未能确认 gcc 编译器可用。'), durationMs: Math.max(0, Math.round(duration ?? 0)), observedAt: new Date().toISOString(), compiler: compilerVersion, timedOut: false };
          else { const started = Date.now(); const run = await compiler.run(wslDir, candidate, signal); if (signal.aborted) throw new Error('编译运行已取消。');
            outcome = { kind: 'run', ok: run.exitCode === 0 && run.stdout === saved.expectedOutput && !run.timedOut, sourceHash, exitCode: run.exitCode, stdout: run.stdout, stderr: run.timedOut && !run.stderr.trim() ? '程序运行超时，未在限定时间内结束。' : run.stderr, durationMs: Math.max(0, Math.round((run as { durationMs?: number }).durationMs ?? Date.now() - started)), observedAt: new Date().toISOString(), compiler: compilerVersion, timedOut: !!run.timedOut }; }
        } catch (cause) { if (signal.aborted) throw cause; outcome = { kind: 'compile', ok: false, sourceHash, exitCode: null, stdout: '', stderr: cause instanceof Error ? cause.message : '编译运行失败。', durationMs: 0, observedAt: new Date().toISOString(), compiler: compilerVersion, timedOut: false }; }
        finally { try { rmSync(path.join(practiceDir, candidate), { force: true }); } catch { /* build artifact cleanup never hides actual compile diagnostics */ } }
        const state = { ...saved, result: codingResultSchema.parse(outcome) }; persist(state); return state;
      } finally { active = false; }
    },
  };
}
