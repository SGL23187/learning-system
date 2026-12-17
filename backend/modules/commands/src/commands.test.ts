import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CommandRuntime } from './index.ts';
const base = { description: '', category: 'system' as const, destructive: false };
describe('CommandRuntime', () => {
  it('validates args, maps failures and caches successful retries by invocation id', async () => {
    const runtime = new CommandRuntime(); const handler = vi.fn((args: Record<string, unknown>) => ({ doubled: Number(args.n) * 2 })); runtime.register({ descriptor: { ...base, id: 'math.double', title: '翻倍' }, inputSchema: z.object({ n: z.number() }), handler });
    expect((await runtime.execute({ invocationId: 'inv-bad-0001', commandId: 'math.double', args: { n: 'x' } })).status).toBe('failed');
    const ok = await runtime.execute({ invocationId: 'inv-ok-00001', commandId: 'math.double', args: { n: 7 } }); expect(ok.status).toBe('succeeded'); expect(ok.result).toEqual({ doubled: 14 }); expect((await runtime.execute({ invocationId: 'inv-ok-00001', commandId: 'math.double', args: { n: 7 } })).result).toEqual({ doubled: 14 }); expect(handler).toHaveBeenCalledTimes(1);
    expect((await runtime.execute({ invocationId: 'inv-ok-00001', commandId: 'math.double', args: { n: 8 } })).error?.code).toBe('INVALID_INPUT');
    runtime.register({ descriptor: { ...base, id: 'boom', title: '爆炸' }, handler() { throw new Error('bad'); } }); const failed = await runtime.execute({ invocationId: 'inv-boom-0001', commandId: 'boom', args: {} }); expect(failed.status).toBe('failed'); expect(failed.error?.message).toBe('bad');
  });
  it('applies availability guards to list and execution', async () => {
    const runtime = new CommandRuntime(); runtime.register({ descriptor: { ...base, id: 'blocked', title: '等待' }, guard: () => ({ available: false, reason: '尚未准备' }), handler: () => 'never' }); expect(runtime.list()[0]).toMatchObject({ available: false, unavailableReason: '尚未准备' }); const result = await runtime.execute({ invocationId: 'inv-block-001', commandId: 'blocked', args: {} }); expect(result.status).toBe('failed'); expect(result.error?.code).toBe('NOT_AVAILABLE');
  });
  it('runs long tasks in background with progress, completion and cancellation', async () => {
    const runtime = new CommandRuntime(); let release: (() => void) | undefined; const events: string[] = []; runtime.onOperation((op) => events.push(op.status)); runtime.register({ descriptor: { ...base, id: 'long.task', title: '准备环境' }, longRunning: true, handler: async (_args, ctx) => { ctx.report({ completed: 1, total: 3, label: '第一步' }); await new Promise<void>((resolve, reject) => { release = resolve; ctx.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); }); return { done: true }; } });
    const accepted = await runtime.execute({ invocationId: 'inv-long-0001', commandId: 'long.task', args: {} }); expect(accepted.status).toBe('accepted'); const id = accepted.operationId!; expect(runtime.getOperation(id)?.status).toBe('running'); await new Promise((r) => setTimeout(r, 0)); expect(runtime.getOperation(id)?.progress?.label).toBe('第一步'); release?.(); await new Promise((r) => setTimeout(r, 5)); expect(runtime.getOperation(id)?.status).toBe('succeeded'); expect(runtime.getOperation(id)?.result).toEqual({ done: true }); expect(events).toEqual(expect.arrayContaining(['running', 'succeeded']));
    const second = await runtime.execute({ invocationId: 'inv-long-0002', commandId: 'long.task', args: {} }); await new Promise((r) => setTimeout(r, 0)); expect(runtime.cancel(second.operationId!)).toBe(true); expect(runtime.getOperation(second.operationId!)?.status).toBe('cancelled'); expect(runtime.cancel('missing')).toBe(false);
  });
});
