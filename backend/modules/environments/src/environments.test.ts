import { describe, expect, it, vi } from 'vitest';
import { EnvironmentRegistry, type EnvironmentProvider } from './index.ts';
function provider(id: string, state: 'ready' | 'needs-setup' | 'unavailable', offer = 'linux.shell'): EnvironmentProvider { return { id, title: id, offers: [{ id: offer, version: '1.0.0' }], probe: vi.fn(async () => ({ state, summary: state === 'ready' ? '可以使用' : state === 'needs-setup' ? '还需要准备' : '当前机器不可用', availableCapabilities: [{ id: offer, version: '1.0.0' }], details: {} })) }; }
const requirement = [{ id: 'linux.shell', range: '^1.0.0' }];
describe('EnvironmentRegistry', () => {
  it('requires a fresh ready report before selecting a capability', async () => {
    const registry = new EnvironmentRegistry(); registry.register(provider('one', 'ready')); expect(registry.select(requirement).satisfied).toBe(false); const reports = await registry.refresh(); expect(reports[0]?.state).toBe('ready'); expect(registry.select(requirement)).toMatchObject({ satisfied: true, selections: [{ providerId: 'one', available: true }] }); expect(registry.listProviders()[0]?.report?.state).toBe('ready');
  });
  it('explains missing capabilities and dependencies that are not ready', async () => {
    const registry = new EnvironmentRegistry(); registry.register(provider('setup', 'needs-setup')); await registry.refresh(); const notReady = registry.select(requirement); expect(notReady.satisfied).toBe(false); expect(notReady.selections[0]?.reason).toContain('还需要准备'); expect(registry.select([{ id: 'gpu.cuda', range: '>=1.0.0' }]).selections[0]?.reason).toContain('没有提供');
  });
  it('isolates probe failures, enforces versions and cleans reports on unregister', async () => {
    const registry = new EnvironmentRegistry(); registry.register(provider('good', 'ready')); registry.register({ ...provider('broken', 'ready'), probe: async () => { throw new Error('probe exploded'); } }); registry.register(provider('old', 'ready')); await registry.refresh(); expect(registry.report('broken')?.state).toBe('error'); expect(registry.report('good')?.state).toBe('ready'); expect(registry.select([{ id: 'linux.shell', range: '^2.0.0' }]).satisfied).toBe(false); const dispose = registry.register(provider('temp', 'ready')); await registry.refresh('temp'); expect(registry.report('temp')?.state).toBe('ready'); dispose(); expect(registry.report('temp')).toBeUndefined(); await expect(registry.refresh('missing')).rejects.toThrow('不存在');
  });
});
