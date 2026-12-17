import { describe, expect, it } from 'vitest';
import { createMockTransport, hostEventSchema, rpcResponseSchema, wslFailureGuidance } from './index.ts';
describe('protocol mock transport', () => {
  it('starts with only the lesson entry and no advanced contributions', async () => {
    const host = createMockTransport(); const surface = await host.surface();
    expect(surface.revision).toBe(0);
    expect(surface.commands.map((c) => c.id)).toEqual(['lesson.start']);
    expect(surface.contributions.map((c) => c.componentKey)).toEqual(['PrimaryStage', 'LessonPrimaryAction']);
    expect(surface.destinations).toEqual([]);
  });
  it('reveals more only after starting and emits a valid snapshot', async () => {
    const host = createMockTransport(); const events: unknown[] = []; const off = host.subscribe((e) => events.push(e));
    const response = rpcResponseSchema.parse(await host.invoke({ invocationId: 'inv-12345678', commandId: 'lesson.start' }));
    expect(response.ok).toBe(true);
    const surface = await host.surface();
    expect(surface.revision).toBe(1);
    expect(surface.grantedRevealKeys).toContain('ui.commands');
    expect(surface.lesson?.status).toBe('in_progress');
    expect(surface.commands.find((c) => c.id === 'lesson.check')?.available).toBe(false);
    await Promise.resolve(); expect(events.length).toBe(2); expect(events.every((e) => hostEventSchema.safeParse(e).success)).toBe(true); expect((events[1] as { surface: { revision: number } }).surface.revision).toBe(1);
    off();
  });
  it('keeps failed WSL recovery guidance to installation steps and checking again', () => {
    for (const kind of ['missing-wsl', 'wsl-not-ready', 'no-distribution', 'no-usable-distribution'] as const) {
      const guidance = wslFailureGuidance({ state: kind === 'missing-wsl' ? 'unavailable' : 'needs-setup', details: { reason: kind === 'missing-wsl' ? 'command-not-found' : kind === 'wsl-not-ready' ? 'status-failed' : kind === 'no-distribution' ? 'no-distribution' : 'launch-failed', stage: kind === 'wsl-not-ready' ? 'status' : 'list' } }) ?? '';
      expect(guidance).toContain('重新检查');
      for (const reassurance of ['无需', '不用', '不必', '不需要', '不用担心', '无须', '重做', '重复']) expect(guidance).not.toContain(reassurance);
    }
    expect(wslFailureGuidance({ state: 'ready' })).toBeNull();
  });
  it('rejects unknown commands without mutating state', async () => {
    const host = createMockTransport(); const r = await host.invoke({ invocationId: 'inv-12345678', commandId: 'nope' });
    expect(r.ok).toBe(false); expect((await host.surface()).revision).toBe(0);
  });
});