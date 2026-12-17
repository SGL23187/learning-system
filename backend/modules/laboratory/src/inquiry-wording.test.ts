import { describe, expect, it } from 'vitest';
import { osExperimentsPack } from '@lms/course-os-experiments';
import type { InquiryActivity } from '@lms/contracts';
import { matchedContradictions } from './grading.ts';

describe('inquiry conclusion contradiction wording keeps negation with its own object', () => {
  const lab = osExperimentsPack.labs.find((candidate) => candidate.id === 'lab.inquiry-cputime')!;
  const activity = lab.activities.find((candidate) => candidate.kind === 'inquiry') as InquiryActivity;
  const option = activity.experimentOptions.find((candidate) => candidate.id === 'option.sleep')!;
  const original = "实测忙计算阶段CPU时间为105.646毫秒，挂钟时间为108.79毫秒，两者接近且CPU略小于挂钟，说明整数累加循环在处理器上持续执行，进程CPU时间随实际计算而增长，少量差异可来自调度与测量边界。sleep阶段CPU时间仅0.042毫秒，而挂钟时间359.99毫秒，挂钟远大于CPU时间，说明调用sleep后进程进入阻塞等待状态，不在处理器上持续执行，唤醒与计时开销只消耗极少的CPU。数据总体支持我的假设：忙计算时两种时间都明显增长且接近，主动休眠主要增加挂钟时间而几乎不增加CPU时间。sleep挂钟比预期的350毫秒略长，体现正常系统抖动；这是单次实验，不能外推到所有机器或负载。";
  it('accepts the original correct report that was falsely rejected online', () => { expect(original).toHaveLength(295); expect(matchedContradictions(original, option.contradictions)).toEqual([]); });
  it.each(["主动休眠主要增加挂钟时间而几乎不增加CPU时间。","等待期间实际时间照常流逝但CPU时间几乎不增加。","sleep阶段挂钟时间远大于CPU时间，而CPU几乎不增加。","忙计算时CPU时间接近挂钟时间；进入sleep等待后挂钟仍继续流逝，CPU消耗极低。","虽然休眠时进程不占用处理器，但挂钟时间并没有停止。"])('accepts correct contrastive wording: %s', (text) => { expect(matchedContradictions(text, option.contradictions)).toEqual([]); });
  it.each(["sleep阶段挂钟时间不会流逝。","等待期间实际时间没有继续前进。","休眠时挂钟不会增加。","sleep期间持续大量占用CPU。","睡眠一直消耗大量处理器。","等待时挂钟时间并未增长。"])('still rejects a real contradiction: %s', (text) => { expect(matchedContradictions(text, option.contradictions).length).toBeGreaterThan(0); });
});
