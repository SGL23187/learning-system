import { describe, expect, it } from 'vitest';
import { DiagnosticsLog, DiagnosticsService } from './index.ts';
describe('DiagnosticsLog', () => {
  it('bounds capacity, preserves sequence and serves incremental queries', () => {
    const log = new DiagnosticsLog(3); expect(log.info('host', 'one').seq).toBe(1); log.warn('engine', 'two'); log.error('engine', 'three'); log.debug('host', 'four'); expect(log.query()).toHaveLength(3); expect(log.query().map((entry) => entry.seq)).toEqual([2, 3, 4]); expect(log.query({ afterSeq: 3 }).map((entry) => entry.message)).toEqual(['four']); expect(log.query({ minLevel: 'warn' }).map((entry) => entry.level)).toEqual(['warn', 'error']); expect(log.query({ scope: 'engine' })[0]?.message).toBe('two'); const child = log.child('provider'); child.info('ready'); expect(log.query({ scope: 'provider' })[0]?.message).toBe('ready'); expect(() => new DiagnosticsLog(0)).toThrow();
  });
});
describe('DiagnosticsService', () => {
  it('aggregates probes, catches failures and removes disposed probes', async () => {
    const service = new DiagnosticsService(); const off = service.registerProbe({ id: 'engine', title: '学习核心', run: () => ({ ok: true, summary: '可响应', details: { revision: 2 } }) }); service.registerProbe({ id: 'broken', title: '故障探针', run: async () => { throw new Error('probe failed'); } }); const report = await service.health(); expect(report.ok).toBe(false); expect(report.checks.find((check) => check.id === 'engine')).toMatchObject({ ok: true, summary: '可响应', details: { revision: 2 } }); expect(report.checks.find((check) => check.id === 'broken')).toMatchObject({ ok: false, summary: 'probe failed' }); expect(service.log.query({ minLevel: 'error' })[0]?.message).toContain('broken'); expect(() => service.registerProbe({ id: 'engine', title: 'dup', run: () => ({ ok: true, summary: '' }) })).toThrow('重复'); off(); expect((await service.health()).ok).toBe(false);
  });
});
