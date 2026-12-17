import { Component, createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { SlotId } from '@lms/contracts';
import type { LearningClient } from './index.ts';
import { workspaceForContribution } from './workspace.ts';
const LearningContext = createContext<LearningClient | null>(null);
export function LearningProvider({ client, children }: { client: LearningClient; children: ReactNode }) {
  useEffect(() => { void client.start(); return () => client.dispose(); }, [client]);
  return <LearningContext.Provider value={client}>{children}</LearningContext.Provider>;
}
export function useLearning(): { client: LearningClient; state: ReturnType<LearningClient['getState']> } {
  const client = useContext(LearningContext); if (!client) throw new Error('LearningProvider 缺失'); const state = useSyncExternalStore(client.subscribe, client.getState, client.getState); return useMemo(() => ({ client, state }), [client, state]);
}
class ContributionBoundary extends Component<{ contributionId: string; children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: unknown): { error: Error } { return { error: error instanceof Error ? error : new Error(String(error)) }; }
  override componentDidUpdate(previous: { contributionId: string }): void { if (previous.contributionId !== this.props.contributionId && this.state.error) this.setState({ error: null }); }
  override render(): ReactNode {
    if (this.state.error) return <div className="contribution-error" role="alert"><strong>这个功能模块遇到了问题</strong><span>{this.props.contributionId}：{this.state.error.message}</span><button type="button" className="ui-button ui-button--secondary" onClick={() => this.setState({ error: null })}>重试</button></div>;
    return this.props.children;
  }
}
export function ContributionSlot({ slot }: { slot: SlotId }) {
  const { client, state } = useLearning(); const surface = state.surface; if (!surface) return null;
  const contributions = surface.contributions.filter((c) => c.slot === slot).sort((a, b) => a.order - b.order);
  return <>{contributions.map((contribution) => { const Component = client.resolveComponent(contribution); if (!Component) return <div key={contribution.id} className="contribution-missing" role="status">功能模块 {contribution.moduleId} 尚未装载。</div>; return <div key={contribution.id} data-contribution={contribution.id}><ContributionBoundary contributionId={`${contribution.moduleId}/${contribution.componentKey}`}><Component client={client} surface={surface} contribution={contribution} /></ContributionBoundary></div>; })}</>;
}
/** Displays already-visible contributions grouped under the owning workspace tabpanel; no permissions are changed. */
export function WorkspaceContentSlot({ slot, activity }: { slot: SlotId; activity: import('./workspace').WorkspaceActivity }) {
  const { client, state } = useLearning(); const surface = state.surface; if (!surface) return null;
  const contributions = surface.contributions.filter((c) => c.slot === slot && workspaceForContribution(c) === activity).sort((a, b) => a.order - b.order);
  return <>{contributions.map((contribution) => { const Component = client.resolveComponent(contribution); if (!Component) return <div key={contribution.id} className="contribution-missing" role="status">功能模块 {contribution.moduleId} 尚未装载。</div>; return <div key={contribution.id} data-contribution={contribution.id}><ContributionBoundary contributionId={`${contribution.moduleId}/${contribution.componentKey}`}><Component client={client} surface={surface} contribution={contribution} /></ContributionBoundary></div>; })}</>;
}
export type { ClientModule, LearningClient, ModuleComponentProps } from './index.ts';
