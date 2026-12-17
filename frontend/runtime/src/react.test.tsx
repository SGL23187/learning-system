// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { frontendModuleManifestSchema, type FrontendContribution } from '@lms/contracts';
import { createMockTransport } from '@lms/protocol';
import { LearningClient, type ClientModule } from './index.ts';
import { ContributionSlot, LearningProvider } from './react.tsx';
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const contribution = (id: string, moduleId: string, componentKey: string, order = 0): FrontendContribution => ({ id, moduleId, slot: 'primary', componentKey, order });
function moduleFor(id: string, componentKey: string, component: ClientModule['components'][string], contributions: FrontendContribution[]): ClientModule { return { manifest: frontendModuleManifestSchema.parse({ schemaVersion: 1, id, version: '0.1.0', title: id, engineRange: '^0.1.0', requiresCapabilities: [], contributions }), components: { [componentKey]: component } }; }
describe('frontend runtime with React contributions', () => {
  it('mounts only revealed contributions and updates from the host projection after a command', async () => {
    const primary = contribution('test.primary', 'frontend.test', 'Start'); const transport = createMockTransport({ contributions: [primary] }); const client = new LearningClient(transport); const Start = ({ client, surface }: { client: LearningClient; surface: { revision: number } }) => <button onClick={() => void client.run('lesson.start')}>{surface.revision === 0 ? '开始第一课' : '课程已开始'}</button>; const startModule = moduleFor('frontend.test', 'Start', Start as never, [primary]); const overlay = { ...contribution('late.overlay', 'frontend.late', 'Late'), slot: 'overlay' as const, requiresRevealKey: 'ui.commands' }; client.registerModule(startModule); expect(() => client.registerModule(startModule)).toThrow('重复注册'); expect(() => client.registerModule(moduleFor('frontend.bad', 'Missing', () => null, []))).not.toThrow();
    render(<LearningProvider client={client}><ContributionSlot slot="primary" /><ContributionSlot slot="overlay" /></LearningProvider>); const button = await screen.findByRole('button', { name: '开始第一课' }); expect(screen.queryByText('课程已开始')).toBeNull(); fireEvent.click(button); await waitFor(() => expect(screen.getByRole('button', { name: '课程已开始' })).toBeTruthy()); expect(client.getState().surface?.grantedRevealKeys).toContain('ui.commands'); expect(client.getState().phase).toBe('ready');
  });
  it('isolates a throwing contribution while healthy sibling contributions remain usable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined); const bad = contribution('bad.primary', 'frontend.bad', 'Explode', 0); const good = contribution('good.primary', 'frontend.good', 'Healthy', 1); const transport = createMockTransport({ contributions: [bad, good] }); const client = new LearningClient(transport); client.registerModule(moduleFor('frontend.bad', 'Explode', (() => { throw new Error('render exploded'); }) as never, [bad])); client.registerModule(moduleFor('frontend.good', 'Healthy', (() => <p>健康模块仍可用</p>) as never, [good]));
    render(<LearningProvider client={client}><ContributionSlot slot="primary" /></LearningProvider>); const alert = await screen.findByRole('alert'); expect(alert.textContent).toContain('这个功能模块遇到了问题'); expect(alert.textContent).toContain('render exploded'); expect(screen.getByText('健康模块仍可用')).toBeTruthy(); expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
  });
});
