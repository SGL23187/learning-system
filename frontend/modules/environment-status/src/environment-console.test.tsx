// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EnvironmentReport } from '@lms/protocol';
import type { ModuleComponentProps } from '@lms/frontend-runtime/react';
import { EnvironmentPanel } from './index.tsx';
afterEach(cleanup);
const report: EnvironmentReport = { providerId: 'wsl', title: 'WSL', state: 'ready', summary: '实测摘要', observedAt: '2026-12-17T02:45:00.000Z', offers: [], availableCapabilities: [], details: { distributions: ['Ubuntu-24.04'] } };
function mount(result: EnvironmentReport = report, onEnvironment?: (next: EnvironmentReport) => Promise<EnvironmentReport>) {
  const environment = vi.fn(() => onEnvironment ? onEnvironment(result) : Promise.resolve(result));
  const view = render(<EnvironmentPanel {...({ client: { environment } } as ModuleComponentProps)} />);
  return { view, environment, root: screen.getByRole('region', { name: 'WSL 与 Linux 环境' }) };
}
describe('environment console presentation', () => {
  it('starts with one action and no placeholder report cards', () => {
    const { environment, root } = mount();
    expect(screen.getAllByRole('button').map(node => node.textContent)).toEqual(['检查环境']);
    expect(root.querySelector('.env-card__body')).toBeNull();
    expect(root.querySelector('.ui-pill')).toBeNull();
    expect(environment).not.toHaveBeenCalled();
  });
  it('shows only the report capabilities and its registered distributions', async () => {
    const { environment, root } = mount();
    fireEvent.click(screen.getByRole('button', { name: '检查环境' }));
    await waitFor(() => expect(environment).toHaveBeenCalledTimes(1));
    const distros = await screen.findByRole('region', { name: '已注册的 WSL 发行版' });
    expect(distros.querySelector('.env-card__count')?.textContent).toBe('1');
    expect(Array.from(distros.querySelectorAll('.env-distro')).map(n => n.textContent)).toEqual(['Ubuntu-24.04']);
    expect(within(root).queryByText('本次真实观测')).toBeNull();
    expect(within(root).queryByText('恢复指引')).toBeNull();
  });
  it('keeps a visible observation while a subsequent check is pending', async () => {
    let resolve!: (r: EnvironmentReport) => void;
    const next = new Promise<EnvironmentReport>(r => { resolve = r; });
    let count = 0;
    const { root } = mount(undefined, async value => count++ === 0 ? value : next);
    fireEvent.click(screen.getByRole('button', { name: '检查环境' }));
    await screen.findByText('实测摘要');
    const oldBody = root.querySelector('.env-card__body')!;
    fireEvent.click(screen.getByRole('button', { name: '重新检测' }));
    expect(screen.getByRole('button', { name: '检测中…' })).toHaveProperty('disabled', true);
    expect(root.querySelector('.env-card__body')).toBe(oldBody);
    resolve({ ...report, summary: '更新摘要', state: 'ready', details: { distributions: ['实测发行版'] } });
    await screen.findByText('更新摘要');
    expect(within(root).getByText('实测发行版')).toBeTruthy();
    expect(within(root).queryByText('实测摘要')).toBeNull();
  });
});
