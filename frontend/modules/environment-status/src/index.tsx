import { useCallback, useEffect, useRef, useState } from 'react';
import type { FrontendModuleManifest } from '@lms/contracts';
import type { ClientModule, ModuleComponentProps } from '@lms/frontend-runtime/react';
import { observedWslLines, wslFailureGuidance, wslFailureKind, wslRecoveryGuidance, type EnvironmentReport } from '@lms/protocol';
import { Button, Pill } from '@lms/ui-kit';
import './styles.css';
const contribution = { id: 'environment.panel', moduleId: 'frontend.environment-status', slot: 'context-panel' as const, componentKey: 'EnvironmentPanel', requiresRevealKey: 'ui.environment', order: 20 };
const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'frontend.environment-status', version: '0.1.0', title: '实验环境', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [contribution] };
const STATE_LABEL: Record<EnvironmentReport['state'], string> = { unknown: '尚未探测', ready: '已就绪', 'needs-setup': '需要准备', 'waiting-restart': '等待重启', unavailable: '当前不可用', error: '探测失败' };
/** Initial state is neutral: only the explicit button calls environment(), never mount. */
export function EnvironmentPanel({ client }: ModuleComponentProps) {
  const [report, setReport] = useState<EnvironmentReport | null>(null); const [loading, setLoading] = useState(false); const [error, setError] = useState<string | null>(null); // Earlier successful observation stays on screen during/after a failed recheck; new feedback is additive.
  const mountedRef = useRef(false);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const load = useCallback(async () => { if (!mountedRef.current || loading) return; setLoading(true); setError(null); try { const next = await client.environment(); if (!mountedRef.current) return; setReport(next); } catch (reason) { if (mountedRef.current) { if (!report) setReport(null); setError(reason instanceof Error ? reason.message : '读取实验环境失败'); } } finally { if (mountedRef.current) setLoading(false); } }, [client, loading, report]);
  const check = () => { if (!loading) void load(); };
  const distributions = Array.isArray(report?.details.distributions) ? report!.details.distributions.filter((name): name is string => typeof name === 'string') : [];
  // A provider may report 'ready' after listing registrations only. If every listed distro is the docker helper, keep the real observation but treat it as missing a usable normal distro.
  const helperOnly = report?.state === 'ready' && distributions.length > 0 && distributions.every((name) => /^docker-desktop$/i.test(name));
  const failed = report !== null && (wslFailureKind(report) !== null || helperOnly);
  const guidance = report ? (helperOnly ? wslRecoveryGuidance('no-distribution') : wslFailureGuidance(report)) : null;
  const observations = failed && report ? observedWslLines(report.details) : [];
  const tone = report?.state === 'ready' ? 'good' : report?.state === 'needs-setup' || report?.state === 'waiting-restart' ? 'warn' : report?.state === 'error' || report?.state === 'unavailable' ? 'bad' : 'neutral';
  return <section className="env-card" aria-labelledby="env-title">
    <header className="env-card__head">
      <div className="env-card__title">
        <div className="env-card__eyebrow">实验环境</div>
        <h2 id="env-title">WSL 与 Linux 环境</h2>
      </div>
      <div className="env-card__status">
        {report && <Pill tone={helperOnly ? 'warn' : tone}>{helperOnly ? '需要准备' : STATE_LABEL[report.state]}</Pill>}
        <Button variant="secondary" disabled={loading} onClick={check}>{loading ? '检测中…' : report ? '重新检测' : '检查环境'}</Button>
      </div>
    </header>
    {loading && <p className="env-card__progress" role="status">正在检查这台电脑的 WSL 与 Linux 环境，等待真实探测结果…</p>}
    {error && <p className="inline-alert env-card__error" role="alert">{error}</p>}
    {report && <div className="env-card__body" data-report-state={report.state}>
      <div className="env-card__section-head">
        <h3 className="env-card__section-title">本次观测</h3>
        <span className="env-card__provider">提供方 · {report.providerId}</span>
      </div>
      <p className="env-card__summary">{report.summary}{helperOnly ? '（只有辅助发行版，尚无可用的普通 Linux 发行版。）' : ''}</p>
      {distributions.length > 0 && <section className="env-card__section" aria-label="已注册的 WSL 发行版">
        <h4 className="env-card__section-title">已注册发行版 <span className="env-card__count">{distributions.length}</span></h4>
        <div className="env-distros">{distributions.map((name) => <span key={name} className={`env-distro ${/docker-desktop/i.test(name) ? 'is-helper' : ''}`}>{name}</span>)}</div>
      </section>}
      {failed && <section className="env-card__observed">
        <h4 className="env-card__section-title">本次真实观测</h4>
        <pre>{observations.length > 0 ? observations.join('\n') : `本次报告状态：${report.state}\n${report.summary}`}</pre>
      </section>}
      {guidance && <section className="env-card__recovery">
        <h4 className="env-card__section-title">恢复指引</h4>
        <pre>{guidance.replaceAll('回到这里点击「检查这一步」重新检查', '完成后点击上方「重新检测」')}</pre>
      </section>}
      {report.state === 'ready' && !helperOnly && <p className="env-card__hint">这些能力现在可用于课程检查与终端。</p>}
      {report.state === 'error' && <p className="env-card__hint">本次探测没有得到可靠结果。请查看上面的提示，稍后点击「重新检测」，或使用课程中的「检查这一步」重试。</p>}
    </div>}
  </section>
}
export const environmentStatusModule: ClientModule = { manifest, components: { EnvironmentPanel }, activate: () => {} };