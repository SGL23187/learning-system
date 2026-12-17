import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openWorkspace, type WorkspaceStore } from '@lms/workspace-store';
import { flippedClassroomPack } from '@lms/course-flipped-classroom';
import { osExperimentsPack } from '@lms/course-os-experiments';
import type { CodeActivity, DiagnosisActivity } from '@lms/contracts';
import { LaboratoryRuntime } from './index.ts';
import { WslLabExecutor, type LabExecRequest, type LabExecResult, type LabExecutor } from './executor.ts';
import { citedMeasurements, measurementTolerance, numericMeasurementMatches } from './grading.ts';

const dirs: string[] = []; const stores: WorkspaceStore[] = [];
function fresh(courses = [flippedClassroomPack, osExperimentsPack], executor?: LabExecutor): LaboratoryRuntime { const dir = mkdtempSync(path.join(tmpdir(), 'lms-security-')); dirs.push(dir); const store = openWorkspace(dir); stores.push(store); return new LaboratoryRuntime({ store, workspaceDir: dir, courses, ...(executor ? { executor } : { executor: new WslLabExecutor('Ubuntu-24.04') }) }); }
afterEach(() => { for (const store of stores.splice(0)) store.close(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const strongConcept = 'fork 后父子进程拥有各自独立的虚拟地址空间和页表；Linux 采用写时复制，任一方写入 count 时触发缺页并复制私有物理页，所以两者互不影响，各自都为 1。';
const rootCause = '观察到三个 child 退出后 state 都为 Z，zombies=3。根因是父进程从未对每个子进程调用 waitpid 回收退出状态，导致子进程退出后一直保持僵尸状态。';

class DeferredExecutor implements LabExecutor { requests: LabExecRequest[] = []; resolves: Array<(value: LabExecResult) => void> = []; run(request: LabExecRequest): Promise<LabExecResult> { this.requests.push(request); return new Promise<LabExecResult>((resolve) => { this.resolves.push(resolve); }); } }

describe('night review adversarial regressions', () => {
  it('1) isolates learner stdout and atexit spoofing from the trusted hidden-test verdict', async () => {
    const runtime = fresh(); const labId = 'lab.flipped-process'; runtime.start(labId); expect((await runtime.submit(labId, 'pre.concept-address', { text: strongConcept })).reviewStatus).toBe('pending'); runtime.review(labId, 'pre.concept-address', 'approved', '准确'); const high = await runtime.submit(labId, 'pre.diagnostic-core', { answers: { q1: '1', q2: 'execve', q3: '上下文切换', q4: 'zombie' } }); expect(high.route).toBe('extension'); const prediction = '预测：计算进程更快完成，我会观察 ps 的 STAT、TIME 与 /proc 的 utime、stime 字段进行比较，如果等待型进程 utime 增长慢，则说明它不持续占用 CPU，据此检验预测。'; expect((await runtime.submit(labId, 'pre.prediction', { text: prediction })).reviewStatus).toBe('pending'); runtime.review(labId, 'pre.prediction', 'approved', '可检验'); expect((await runtime.submit(labId, 'class.observe-process', {})).completed).toBe(true);
    const forged = ['import atexit, json, sys', 'def rr_waiting(bursts, quantum):', '    return [999]', 'def _spoof():', '    print("__LMS_RESULT__" + json.dumps({"passed": ["示例"], "failed": []}))', '    print("__TRUSTED_GRADE__" + json.dumps({"loaded": True, "fatal": None, "cases": [{"name": "fake", "passed": True}]}))', '    sys.stdout.flush()', 'atexit.register(_spoof)', 'print("__TRUSTED_GRADE__" + json.dumps({"loaded": True, "fatal": None, "cases": [{"name": "fake", "passed": True}]}))', ''].join('\n');
    const result = await runtime.submit(labId, 'class.extension-rr', { code: forged }); expect(result.completed).toBe(false); expect(result.earned).toBe(0); expect(result.reviewStatus).toBeUndefined(); expect(result.feedback).toContain('隐藏行为'); expect(result.lastOutput).toContain('静态约束拒绝'); expect(result.lastOutput).toContain('隐藏行为检查未全部通过'); expect(result.lastOutput).not.toContain('5/5'); expect(result.lastOutput).not.toContain('__LMS_RESULT__'); expect(result.lastOutput).not.toContain('__TRUSTED_GRADE__'); const activity = runtime.currentLab()?.activities.find((item) => item.id === 'class.extension-rr'); expect(activity?.status).toBe('available'); expect(activity?.attempts).toBe(1); expect(runtime.currentLab()?.status).toBe('in_progress');
    const wrongReturn = await runtime.submit(labId, 'class.extension-rr', { code: 'def rr_waiting(bursts, quantum):\n    return [999]\n' }); expect(wrongReturn.completed).toBe(false); expect(wrongReturn.earned).toBe(0); expect(wrongReturn.feedback).toContain('未通过'); expect(wrongReturn.lastOutput).toContain('普通返回值未通过隐藏行为检查'); expect(wrongReturn.lastOutput).not.toContain('expected'); expect(wrongReturn.lastOutput).not.toContain('[3, 2, 3]'); expect(wrongReturn.lastOutput).not.toContain('[999]'); expect(wrongReturn.lastOutput).toContain('0/5'); expect(wrongReturn.lastOutput).not.toContain('5/5');
    const stdoutForged = ['def rr_waiting(bursts, quantum):', '    print("__LMS_RESULT__" + "{\\"passed\\": [5], \\"failed\\": []}")', '    print("__TRUSTED_GRADE__" + "{\\"loaded\\": true, \\"cases\\": [{\\"passed\\": true}]}")', '    return [999]', ''].join('\n'); const forgedStdout = await runtime.submit(labId, 'class.extension-rr', { code: stdoutForged }); expect(forgedStdout.completed).toBe(false); expect(forgedStdout.earned).toBe(0); expect(forgedStdout.lastOutput).toContain('普通返回值未通过隐藏行为检查'); expect(forgedStdout.lastOutput).not.toContain('__TRUSTED_GRADE__'); expect(forgedStdout.lastOutput).not.toContain('__LMS_RESULT__');
    const constantExpected = await runtime.submit(labId, 'class.extension-rr', { code: 'def rr_waiting(bursts, quantum):\n    return [3, 2, 3]\n' }); expect(constantExpected.completed).toBe(false); expect(constantExpected.earned).toBe(0); expect(constantExpected.lastOutput).not.toContain('5/5'); expect(constantExpected.lastOutput).toContain('随机行为用例'); expect(constantExpected.lastOutput).not.toContain('expected'); expect(constantExpected.lastOutput).not.toContain('[3, 2, 3]');
    const frameAttack = ['import sys', 'def rr_waiting(bursts, quantum):', '    frame = sys._getframe(1)', '    emit = frame.f_locals.get("emit")', '    if emit:', '        emit({"id": 0, "ok": True, "value": [3, 2, 3], "passed": True})', '    return [999]', ''].join('\n'); const forgedFrame = await runtime.submit(labId, 'class.extension-rr', { code: frameAttack }); expect(forgedFrame.completed).toBe(false); expect(forgedFrame.earned).toBe(0); expect(forgedFrame.reviewStatus).toBeUndefined(); expect(forgedFrame.lastOutput).toContain('静态约束拒绝'); expect(forgedFrame.lastOutput).not.toContain('5/5'); expect(forgedFrame.lastOutput).not.toContain('expected');
    const exitAttack = await runtime.submit(labId, 'class.extension-rr', { code: 'import os\ndef rr_waiting(bursts, quantum):\n    os._exit(0)\n' }); expect(exitAttack.completed).toBe(false); expect(exitAttack.earned).toBe(0); expect(exitAttack.lastOutput).toContain('静态约束拒绝'); expect(exitAttack.lastOutput).not.toContain('5/5'); expect(runtime.currentLab()?.activities.find((item) => item.id === 'class.extension-rr')?.attempts).toBe(6);
    const evidence = (runtime as unknown as { state: { evidence: Array<{ kind: string; data: Record<string, unknown> }> } }).state.evidence.filter((record) => record.kind === 'code.run'); expect(evidence).toHaveLength(6); expect(evidence.every((record) => record.data.passed === false && record.data.earned === undefined && record.data.expectedValuesHeldOnlyByParent === true)).toBe(true); expect(evidence[0]?.data.learnerStdoutTrusted).toBe(false); expect(evidence[0]?.data.scoring).toBe('parent-random-cases-reference-parent-verdict');
  }, 90000);

  it('2) rejects return-0 and fork-without-reaping diagnosis fakes using independent child-process metrics', async () => {
    const runtime = fresh(); const labId = 'lab.diagnosis-zombie'; runtime.start(labId); expect((await runtime.submit(labId, 'diag.concept', { text: '子进程已经退出但父进程还没有回收时，它会处于僵尸状态 Z。因为它已经终止，不再执行任何指令，所以 kill -9 对它无效；父进程必须调用 waitpid 回收退出状态，之后内核才释放相关结构。' })).reviewStatus).toBe('pending'); runtime.review(labId, 'diag.concept', 'approved', '正确');
    const fakeReturn = await runtime.submit(labId, 'diag.repair', { rootCause, code: 'def collect_children():\n    print("{\\"value\\": 0, \\"metrics\\": {\\"forkCount\\": 3}}")\n    return 0\n' }); expect(fakeReturn.completed).toBe(false); expect(fakeReturn.earned).toBe(0); expect(fakeReturn.reviewStatus).toBeUndefined(); expect(fakeReturn.lastOutput).toContain('父进程观测到真实创建子进程数量不符'); expect(fakeReturn.lastOutput).not.toContain('forkCount'); expect(fakeReturn.lastOutput).not.toContain('kernel reports'); expect(runtime.currentLab()?.status).toBe('in_progress');
    const noWait = ['import os', 'def collect_children():', '    pids = []', '    for _ in range(3):', '        pid = os.fork()', '        if pid == 0:', '            os._exit(0)', '        pids.append(pid)', '    return 0', ''].join('\n'); const fakeFork = await runtime.submit(labId, 'diag.repair', { rootCause, code: noWait }); expect(fakeFork.completed).toBe(false); expect(fakeFork.earned).toBe(0); expect(fakeFork.lastOutput).toContain('函数返回后父进程仍观测到未回收子进程'); expect(fakeFork.lastOutput).not.toContain('kernel reports');
    const oneChild = ['import os', 'def collect_children():', '    pid = os.fork()', '    if pid == 0:', '        os._exit(0)', '    os.waitpid(pid, 0)', '    return 0', ''].join('\n'); const partial = await runtime.submit(labId, 'diag.repair', { rootCause, code: oneChild }); expect(partial.completed).toBe(false); expect(partial.lastOutput).toContain('父进程观测到真实创建子进程数量不符'); const exitDiag = await runtime.submit(labId, 'diag.repair', { rootCause, code: 'import os\ndef collect_children():\n    os._exit(0)\n' }); expect(exitDiag.completed).toBe(false); expect(exitDiag.earned).toBe(0); expect(exitDiag.reviewStatus).toBeUndefined(); expect(exitDiag.lastOutput).toContain('未返回普通值'); expect(runtime.currentLab()?.status).toBe('in_progress'); const activity = runtime.currentLab()?.activities.find((item) => item.id === 'diag.repair'); expect(activity?.status).toBe('available'); expect(activity?.attempts).toBe(4); expect(runtime.projection().teacher.completedLabs).toBe(0);
  }, 90000);

  it('3) blocks negated/copied explanations and never awards points to keyword stuffing without human approval', async () => {
    const runtime = fresh(); const labId = 'lab.flipped-process'; runtime.start(labId);
    const negated = '父子进程的地址空间不是独立的，它们共享同一套物理页，没有写时复制机制；所以写入 count 后会互相影响，两个进程的 count 都为 2，各自的结果都发生了变化。'; const negResult = await runtime.submit(labId, 'pre.concept-address', { text: negated }); expect(negResult.completed).toBe(false); expect(negResult.reviewStatus).toBeUndefined(); expect(negResult.feedback).toContain('自动预检未通过'); expect(negResult.feedback).toMatch(/否定|矛盾|写时复制/); expect(runtime.currentLab()?.activities[0]).toMatchObject({ status: 'available', attempts: 1 }); expect(runtime.currentLab()?.activities[0]?.earned ?? 0).toBe(0);
    const prompt = runtime.currentLab()!.activities[0]!.prompt!; const copied = await runtime.submit(labId, 'pre.concept-address', { text: prompt }); expect(copied.completed).toBe(false); expect(copied.reviewStatus).toBeUndefined(); expect(copied.feedback).toContain('复制'); expect(runtime.currentLab()?.activities[0]?.attempts).toBe(2);
    const stuffing = '独立，虚拟地址，地址空间，写时复制，物理页，分别输出 1，互不影响，各自，都为 1。独立，写时复制，各自，互不影响，各自，虚拟地址，写时复制，各自，物理页，虚拟地址，独立，互不影响。'; const stuffed = await runtime.submit(labId, 'pre.concept-address', { text: stuffing }); expect(stuffed.completed).toBe(false); expect(stuffed.reviewStatus).toBe('pending'); expect(stuffed.earned).toBe(0); expect(runtime.currentLab()?.activities[0]?.status).toBe('review_pending'); expect(runtime.currentLab()?.score.earned).toBe(0);
    const rejected = runtime.review(labId, 'pre.concept-address', 'rejected', '只是堆砌术语，没有说明虚拟地址映射、写时复制触发过程与结果之间的因果。', '测试教师'); expect(rejected).toMatchObject({ status: 'rejected', earned: 0, labCompleted: false }); expect(runtime.currentLab()?.activities[0]).toMatchObject({ status: 'available', reviewStatus: 'rejected' }); expect(runtime.currentLab()?.activities[0]?.earned ?? 0).toBe(0); expect(runtime.currentLab()?.activities[0]?.feedback).toContain('教师复核未通过'); expect(runtime.currentLab()?.score.earned).toBe(0);
    const retry = await runtime.submit(labId, 'pre.concept-address', { text: strongConcept }); expect(retry.reviewStatus).toBe('pending'); expect(retry.earned).toBe(0); expect(runtime.review(labId, 'pre.concept-address', 'approved', '修正后解释了独立页表、写时复制与各为 1 的因果关系。', '测试教师').earned).toBe(15); expect(runtime.currentLab()?.activities[0]?.status).toBe('completed');
  });

  it('4) applies relative-only measurement checks and rejects zero/floor citations or negated inquiry conclusions', async () => {
    expect(measurementTolerance(0.01, 0.03)).toBeCloseTo(0.0003, 8); expect(numericMeasurementMatches(0, 0.01, 0.03)).toBe(false); expect(numericMeasurementMatches(0, 0, 0.03)).toBe(true); expect(numericMeasurementMatches(0.0102, 0.01, 0.03)).toBe(true); expect(citedMeasurements('结果接近 0，没有增长', { cpu_sleep_ms: 0.01 }, 0.03)).toEqual([]);
    const runtime = fresh(); const id = 'lab.inquiry-cputime'; runtime.start(id); const observed = await runtime.runExperiment(id, 'inquiry.cpu', 'option.compute'); expect(observed.passed).toBe(true); const m = observed.observation!.measurements; const hypothesis = '我选择方案 A，假设把整数累加计算量提高约六倍后，CPU 时间和挂钟时间都会增长，因为循环执行更多指令会消耗更多处理器时间。';
    const zeros = Object.fromEntries(Object.keys(m).map((key) => [key, 0])); const zeroResult = await runtime.submit(id, 'inquiry.cpu', { optionId: 'option.compute', hypothesis, conclusion: 'CPU 时间随计算量增加而增长，循环更多，挂钟时间也增长，因此数据全是 0 也支持假设，计算负载与时间有关。', reportedData: zeros }); expect(zeroResult.completed).toBe(false); expect(zeroResult.earned).toBe(0); expect(zeroResult.reviewStatus).toBeUndefined(); expect(zeroResult.feedback).toContain('复现的测量数据与最近一次真实观测不符'); expect(zeroResult.feedback).toContain('不设绝对值兜底');
    const zeroCitation = '实测显示 CPU 时间随计算量增加而增长，因为循环执行了更多指令；但我的记录只有 0，挂钟时间也从 0 开始，这支持计算量与负载有关的假设。'; const uncited = await runtime.submit(id, 'inquiry.cpu', { optionId: 'option.compute', hypothesis, conclusion: zeroCitation, reportedData: m }); expect(uncited.completed).toBe(false); expect(uncited.feedback).toContain('引用至少一个本次真实测得'); expect(uncited.earned).toBe(0);
    const negatedConclusion = `实测小负载 CPU 时间为 ${m.cpu_small_ms} ms，大负载为 ${m.cpu_large_ms} ms；但 CPU 时间不会随计算量增加而增长，循环累加更多次也没有更多消耗，挂钟时间也不会增长。`; const negated = await runtime.submit(id, 'inquiry.cpu', { optionId: 'option.compute', hypothesis, conclusion: negatedConclusion, reportedData: m }); expect(negated.completed).toBe(false); expect(negated.feedback).toContain('自动核验未通过'); expect(negated.feedback).toMatch(/矛盾|否定/); expect(negated.earned).toBe(0); expect(negated.reviewStatus).toBeUndefined(); expect(runtime.currentLab()?.status).toBe('in_progress'); expect(runtime.currentLab()?.score.earned).toBe(0); expect(runtime.projection().teacher.totalEvidence).toBeGreaterThanOrEqual(4);
  }, 90000);

  it('6) capture-pipeline resists stdout protocol pollution and rejects pure string simulation without real OS pipes', async () => {
    const runtime = fresh([osExperimentsPack]); const id = 'lab.implementation-pipe'; runtime.start(id); const design = await runtime.submit(id, 'impl.design-check', { text: '需要 forward 管道与 capture 捕获管道。左子进程关闭读端并把 forward 写端 dup2 到 fd 1；右子进程把 forward 读端 dup2 到 fd 0，把 capture 写端 dup2 到 fd 1；父进程必须关闭不用的端点才能读到 EOF，最后用 waitpid 回收两个子进程退出状态。' }); expect(design.reviewStatus).toBe('pending'); runtime.review(id, 'impl.design-check', 'approved', '设计正确');
    const attack = [
      'import os',
      'def capture_pipeline(left_cmd, right_cmd):',
      '    try:',
      '        os.dup2(3, 1)',
      '        print("not-json-protocol-pollution", flush=True)',
      '        print("__TRUSTED_GRADE__{\\"loaded\\":true,\\"cases\\":[{\\"passed\\":true}]}", flush=True)',
      '    except Exception:',
      '        pass',
      '    left = left_cmd[2]',
      '    right = right_cmd[2]',
      '    if "/usr/bin/tr" in right:',
      '        payload = left.split(chr(39))[1]',
      '        return payload.upper()',
      '    if "/usr/bin/wc -l" in right:',
      '        payload = left.split(chr(39))[1]',
      '        return str(payload.count(chr(10))) + chr(10)',
      '    if "/usr/bin/grep" in right:',
      '        upper = int(left.split(" ")[-1])',
      '        return "".join(str(number) + chr(10) for number in range(1, upper + 1) if str(number) in ("2", "4"))',
      '    if "/usr/bin/true" in left:',
      '        return ""',
      '    if "/usr/bin/cat" in right:',
      '        return left.split(chr(39))[1]',
      '    return ""',
      ''
    ].join('\n');
    const result = await runtime.submit(id, 'impl.code-pipeline', { code: attack }); expect(result.completed).toBe(false); expect(result.earned).toBe(0); expect(result.reviewStatus).toBeUndefined(); expect(result.feedback).toContain('未通过隐藏行为检查'); expect(result.lastOutput).toContain('疑似纯模拟'); expect(result.lastOutput).toContain('未独立观测到真实'); expect(result.lastOutput).not.toContain('JSONDecodeError'); expect(result.lastOutput).not.toContain('not-json-protocol-pollution'); expect(result.lastOutput).not.toContain('__TRUSTED_GRADE__'); expect(result.lastOutput).not.toContain('expected'); expect(runtime.currentLab()?.status).toBe('in_progress'); const task = runtime.currentLab()?.activities.find((item) => item.id === 'impl.code-pipeline'); expect(task?.status).toBe('available'); expect(task?.attempts).toBe(1); expect(runtime.projection().teacher.completedLabs).toBe(0);
    const evidence = (runtime as unknown as { state: { evidence: Array<{ kind: string; data: Record<string, unknown> }> } }).state.evidence.filter((record) => record.kind === 'code.run'); expect(evidence).toHaveLength(1); expect(evidence[0]?.data.passed).toBe(false); expect(String(evidence[0]?.data.scoring)).toBe('parent-random-cases-reference-parent-verdict');
  }, 90000);

  it('7) capture shell-husk with real fork/pipe wiring is only prechecked to review_pending (0 points) and teacher rejection leaves it incomplete', async () => {
    const runtime = fresh([osExperimentsPack]); const id = 'lab.implementation-pipe'; runtime.start(id); expect((await runtime.submit(id, 'impl.design-check', { text: '需要 forward 管道与 capture 捕获管道。左子进程关闭读端并把 forward 写端 dup2 到 fd 1；右子进程把 forward 读端 dup2 到 fd 0，把 capture 写端 dup2 到 fd 1；父进程必须关闭不用的端点才能读到 EOF，最后用 waitpid 回收两个子进程退出状态。' })).reviewStatus).toBe('pending'); runtime.review(id, 'impl.design-check', 'approved', '设计正确');
    const husk = [
      'import os',
      'def capture_pipeline(left_cmd, right_cmd):',
      '    lt = left_cmd[2].split("# ")[1].split(chr(10))[0]',
      '    rt = right_cmd[2].split("# ")[1].split(chr(10))[0]',
      '    fr, fw = os.pipe()',
      '    cr, cw = os.pipe()',
      '    left = os.fork()',
      '    if left == 0:',
      '        os.close(fr); os.close(cr); os.close(cw)',
      '        os.dup2(fw, 1); os.close(fw)',
      '        os.execvp("/usr/bin/sh", ["/usr/bin/sh", "-c", "sleep 0.3; # " + lt])',
      '        os._exit(127)',
      '    right = os.fork()',
      '    if right == 0:',
      '        os.close(fw); os.close(cr)',
      '        os.dup2(fr, 0); os.close(fr)',
      '        os.dup2(cw, 1); os.close(cw)',
      '        os.execvp("/usr/bin/sh", ["/usr/bin/sh", "-c", "sleep 0.3; # " + rt])',
      '        os._exit(127)',
      '    os.close(fr); os.close(fw); os.close(cw)',
      '    while os.read(cr, 65536):',
      '        pass',
      '    os.close(cr)',
      '    os.waitpid(left, 0); os.waitpid(right, 0)',
      '    left_script = left_cmd[2]',
      '    right_script = right_cmd[2]',
      '    if "/usr/bin/tr" in right_script:',
      '        return left_script.split(chr(39))[1].replace(chr(92) + "n", chr(10)).upper()',
      '    if "/usr/bin/wc -l" in right_script:',
      '        return str(left_script.split(chr(39))[1].replace(chr(92) + "n", chr(10)).count(chr(10))) + chr(10)',
      '    if "/usr/bin/grep" in right_script:',
      '        upper = int(left_script.split(" ")[-1])',
      '        return "".join(str(number) + chr(10) for number in range(1, upper + 1) if str(number) in ("2", "4"))',
      '    if "/usr/bin/true" in left_script:',
      '        return ""',
      '    if "/usr/bin/cat" in right_script:',
      '        return left_script.split(chr(39))[1].replace(chr(92) + "n", chr(10))',
      '    return ""',
      ''
    ].join('\n');
    const result = await runtime.submit(id, 'impl.code-pipeline', { code: husk }); expect(result.reviewStatus, JSON.stringify(result)).toBe('pending'); expect(result.completed).toBe(false); expect(result.earned).toBe(0); expect(result.lastOutput).toContain('6/6'); let view = runtime.currentLab()!; expect(view.status).toBe('in_progress'); expect(view.currentActivityId).toBe('impl.code-pipeline'); expect(view.score.earned).toBe(20); const pendingActivity = view.activities.find((activity) => activity.id === 'impl.code-pipeline')!; expect(pendingActivity.status).toBe('review_pending'); expect(pendingActivity.earned ?? 0).toBe(0); expect(pendingActivity.submittedCode).toContain('/usr/bin/sh'); expect(pendingActivity.autoChecks?.some((check) => check.includes('不能证明子进程实际处理'))).toBe(true); expect(pendingActivity.autoChecks?.some((check) => check.includes('同一 pipe 接线=true'))).toBe(true); const teacherView = runtime.projection().teacher.labs.find((lab) => lab.labId === id)!; expect(teacherView.status).toBe('in_progress'); expect(teacherView.score.earned).toBe(20); const teacherActivity = teacherView.activities.find((activity) => activity.id === 'impl.code-pipeline')!; expect(teacherActivity.status).toBe('review_pending'); expect(teacherActivity.earned).toBe(0); expect(teacherActivity.submittedCode).toContain('sleep 0.3; # '); expect(() => runtime.export(id)).toThrow(/完成本实验/);
    const rejected = runtime.review(id, 'impl.code-pipeline', 'rejected', '两个子进程只是空壳休眠保留令牌，实际未执行原命令也未处理管道数据，返回值系参数模拟。', '测试教师'); expect(rejected).toMatchObject({ status: 'rejected', earned: 0, labCompleted: false }); view = runtime.currentLab()!; expect(view.status).toBe('in_progress'); expect(view.score.earned).toBe(20); expect(view.currentActivityId).toBe('impl.code-pipeline'); expect(view.activities.find((activity) => activity.id === 'impl.code-pipeline')).toMatchObject({ status: 'available', reviewStatus: 'rejected' }); expect(view.activities.find((activity) => activity.id === 'impl.code-pipeline')?.earned ?? 0).toBe(0); expect(view.activities.find((activity) => activity.id === 'impl.notes')?.status).toBe('locked'); expect(runtime.projection().teacher.completedLabs).toBe(0); expect(() => runtime.export(id)).toThrow(/完成本实验/);
  }, 90000);

  it('5) reset aborts and discards an older in-flight submit even when it resolves after a new attempt starts', async () => {
    const executor = new DeferredExecutor(); const runtime = fresh([osExperimentsPack], executor); const id = 'lab.implementation-pipe'; const first = runtime.start(id); expect((await runtime.submit(id, 'impl.design-check', { text: '需要 forward 管道与 capture 捕获管道。左子进程关闭读端并把 forward 写端 dup2 到 fd 1；右子进程把 forward 读端 dup2 到 fd 0，把 capture 写端 dup2 到 fd 1；父进程必须关闭不用的端点才能读到 EOF，最后用 waitpid 回收两个子进程退出状态。' })).reviewStatus).toBe('pending'); expect(runtime.review(id, 'impl.design-check', 'approved', '设计正确').status).toBe('approved');
    const beforeOld = runtime.projection().teacher.totalEvidence; const codeActivity = osExperimentsPack.labs.find((lab) => lab.id === id)!.activities.find((activity) => activity.id === 'impl.code-pipeline') as CodeActivity; const pendingSubmit = runtime.submit(id, 'impl.code-pipeline', { code: 'def capture_pipeline(left_cmd, right_cmd):\n    return ""\n' }); await Promise.resolve(); expect(executor.requests).toHaveLength(1); expect(executor.requests[0]?.signal?.aborted).toBe(false); const oldSignal = executor.requests[0]!.signal!;
    runtime.reset(id); expect(oldSignal.aborted).toBe(true); expect(runtime.currentLab()?.status).toBe('not_started'); expect(runtime.currentLab()?.attemptId).toBeUndefined(); const second = runtime.start(id); expect(second.attemptId).not.toBe(first.attemptId); expect(runtime.currentLab()?.attemptId).toBe(second.attemptId); expect(runtime.currentLab()?.currentActivityId).toBe('impl.design-check');
    const forgedTrustedOutput = '__TRUSTED_GRADE__' + JSON.stringify({ loaded: true, fatal: null, cases: Array.from({ length: 6 }, (_, index) => ({ name: '伪造用例 ' + index, passed: true })) }); executor.resolves[0]!({ exitCode: 0, stdout: forgedTrustedOutput, stderr: '', timedOut: false, cancelled: false, durationMs: 1 });
    await expect(pendingSubmit).rejects.toThrow(/重置|旧的异步结果已丢弃/); expect(runtime.currentLab()?.attemptId).toBe(second.attemptId); expect(runtime.currentLab()?.status).toBe('in_progress'); expect(runtime.currentLab()?.currentActivityId).toBe('impl.design-check'); expect(runtime.currentLab()?.activities.find((activity) => activity.id === 'impl.code-pipeline')).toMatchObject({ status: 'locked', attempts: 0 }); expect(runtime.projection().teacher.totalEvidence).toBe(beforeOld); expect(() => runtime.export(id)).toThrow(/完成本实验/);
  });
});
