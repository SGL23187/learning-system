import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FrontendModuleManifest } from '@lms/contracts';
import type { ClientModule, ModuleComponentProps } from '@lms/frontend-runtime/react';
import type { DiagnosticLogEntry, DiagnosticsResponse } from '@lms/protocol';
import { Button, Pill, Spinner } from '@lms/ui-kit';
const contribution = { id: 'logs.panel', moduleId: 'frontend.system-logs', slot: 'context-panel' as const, componentKey: 'SystemLogsPanel', requiresRevealKey: 'ui.logs', order: 30 };
const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'frontend.system-logs', version: '0.1.0', title: '系统日志', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [contribution] };
type Filter = 'all' | 'info' | 'warn' | 'error';
const LEVEL_LABEL: Record<DiagnosticLogEntry['level'], string> = { debug: '调试', info: '信息', warn: '警告', error: '错误' };
function formatTime(iso: string): string { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString('zh-CN', { hour12: false }); }
export function SystemLogsPanel({ client }: ModuleComponentProps) {
  const [data, setData] = useState<DiagnosticsResponse | null>(null); const [open, setOpen] = useState(false); const [filter, setFilter] = useState<Filter>('all'); const [loading, setLoading] = useState(false); const [error, setError] = useState<string | null>(null); const [copied, setCopied] = useState(false);
  const load = useCallback(async () => { setLoading(true); try { const next = await client.diagnostics(0, 300); setData(next); setError(null); } catch (reason) { setError(reason instanceof Error ? reason.message : '读取系统诊断失败'); } finally { setLoading(false); } }, [client]);
  useEffect(() => { void load(); const timer = open ? window.setInterval(() => { void load(); }, 2500) : undefined; return () => { if (timer !== undefined) window.clearInterval(timer); }; }, [load, open]);
  const entries = useMemo(() => (data?.entries ?? []).filter((entry) => filter === 'all' || entry.level === filter).slice().reverse(), [data, filter]);
  const copy = async () => { const text = (data?.entries ?? []).map((entry) => `${entry.timestamp} [${entry.level}] ${entry.scope}: ${entry.message}`).join('\n'); try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { setError('复制失败，可以直接展开日志后手动选择。'); } };
  return <section className="logs-card" aria-labelledby="logs-title">
    <header className="logs-card__head"><div><div className="logs-card__eyebrow">系统诊断</div><h2 id="logs-title">系统日志</h2></div><div className="logs-card__status">{loading && !data ? <Spinner label="读取诊断" /> : data?.health.ok ? <Pill tone="good">系统正常</Pill> : <Pill tone="warn">需要留意</Pill>}<Button variant="secondary" onClick={() => setOpen((value) => !value)} aria-expanded={open}>{open ? '收起日志' : '查看日志'}</Button></div></header>
    {error && <p className="inline-alert" role="alert">{error}</p>}
    {open && <div className="logs-card__body">
      <div className="logs-toolbar"><div role="group" aria-label="日志级别筛选">{([['all', '全部'], ['info', '信息'], ['warn', '警告'], ['error', '错误']] as Array<[Filter, string]>).map(([value, label]) => <button key={value} type="button" className={`logs-filter ${filter === value ? 'is-active' : ''}`} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div><div className="logs-toolbar__actions"><Button variant="ghost" onClick={() => void load()} disabled={loading}>{loading ? '刷新中…' : '刷新'}</Button><Button variant="ghost" onClick={() => void copy()}>{copied ? '已复制' : '复制诊断'}</Button></div></div>
      {data?.health.checks.length ? <ul className="health-list" aria-label="健康检查">{data.health.checks.map((check) => <li key={check.id}><span className={`health-dot ${check.ok ? 'is-good' : 'is-bad'}`} aria-hidden="true" />{check.title}：{check.summary}</li>)}</ul> : null}
      {entries.length === 0 ? <p className="logs-empty">{loading ? '正在读取日志…' : '这个筛选下暂时没有系统日志。'}</p> : <ol className="log-list" aria-live="off">{entries.map((entry) => <li key={entry.seq} className={`log-entry log-entry--${entry.level}`}><span className="log-entry__time">{formatTime(entry.timestamp)}</span><span className="log-entry__level">{LEVEL_LABEL[entry.level]}</span><span className="log-entry__scope">{entry.scope}</span><span className="log-entry__message">{entry.message}</span></li>)}</ol>}
      <p className="logs-card__note">这里只记录系统运行与排障信息；课程证据与学习报告单独保存。</p>
    </div>}
  </section>;
}
export const systemLogsModule: ClientModule = { manifest, components: { SystemLogsPanel }, activate: () => {} };
