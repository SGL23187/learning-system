import type { CapabilityOffer } from '@lms/contracts';
import type { EnvironmentProvider, EnvironmentReport, EnvironmentState } from '@lms/environments';
const DEFAULT_OFFERS: CapabilityOffer[] = [{ id: 'linux.shell', version: '1.0.0' }, { id: 'workspace.files', version: '1.0.0' }, { id: 'linux.terminal', version: '1.0.0' }];
/** Deterministic provider for tests, frontend fixtures and environments without WSL. It never executes host commands. */
export class TestEnvironmentProvider implements EnvironmentProvider {
  readonly id: string; readonly title: string; readonly offers: CapabilityOffer[]; private state: EnvironmentState; private summary: string; private details: Record<string, unknown>; public probeCount = 0;
  constructor(options: { id?: string; state?: EnvironmentState; offers?: CapabilityOffer[]; summary?: string; details?: Record<string, unknown> } = {}) { this.id = options.id ?? 'test.environment'; this.title = options.id ?? '可控测试环境'; this.offers = (options.offers ?? DEFAULT_OFFERS).map((offer) => ({ ...offer })); this.state = options.state ?? 'ready'; this.summary = options.summary ?? this.defaultSummary(); this.details = options.details ?? {}; }
  setState(state: EnvironmentState, summary?: string): void { this.state = state; this.summary = summary ?? this.defaultSummary(); }
  private defaultSummary(): string { return this.state === 'ready' ? '测试环境已就绪' : this.state === 'waiting-restart' ? '等待重启后继续' : this.state === 'needs-setup' ? '还需要准备环境' : '测试环境当前不可用'; }
  async probe(): Promise<Omit<EnvironmentReport, 'providerId' | 'title' | 'observedAt' | 'offers'>> { this.probeCount += 1; return { state: this.state, summary: this.summary, availableCapabilities: this.offers.map((offer) => ({ ...offer })), details: { ...this.details, simulated: true } }; }
}
