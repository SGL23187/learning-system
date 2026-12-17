import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { FrontendModuleManifest, LabActivityView, LabCatalogItem, LabRunView, SurfaceSnapshot } from '@lms/contracts';
import { useLearning, type ClientModule, type ModuleComponentProps } from '@lms/frontend-runtime/react';
import type { LearningClient } from '@lms/frontend-runtime';
import { Button, Pill, Spinner } from '@lms/ui-kit';
import { ActivityForm } from './ActivityForm.tsx';
import { LAB_ACTIVITY_KIND_LABELS, LAB_ACTIVITY_STATUS_LABELS, LAB_KIND_LABELS, LAB_PHASE_LABELS, LAB_ROUTE_LABELS, LAB_STATUS_LABELS } from './labels.ts';
import { TeacherView } from './TeacherView.tsx';
import { launchLabDownload, useLabDownloadGesture } from './download.ts';
import './styles.css';

const contribution = { id: 'lab.workbench', moduleId: 'frontend.lab-workbench', slot: 'primary' as const, componentKey: 'LabWorkbench', requiresRevealKey: 'ui.lab', order: 15, labelKey: '实验工作台' };
const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'frontend.lab-workbench', version: '0.1.0', title: '实验工作台', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [contribution] };

const PENDING_LABELS: Record<string, string> = { 'lab.select': '正在读取实验安排…', 'lab.start': '正在准备实验环境与故障夹具…', 'lab.submit': '正在验证作答并保存证据…', 'lab.observe': '正在运行诊断观察命令…', 'lab.experiment': '正在真实运行实验并采集测量数据…', 'lab.reset': '正在重置当前实验…', 'lab.export': '正在打包报告、证据与产物…', 'teacher.review': '正在记录教师复核决定…' };
const statusTone = (status: LabCatalogItem['status']): 'good' | 'warn' | 'neutral' => status === 'completed' ? 'good' : status === 'in_progress' ? 'warn' : 'neutral';

const exportIdentity = (receipt: LabRunView['lastExport']): string => receipt ? receipt.sha256 + ':' + receipt.generatedAt + ':' + (receipt.downloadUrl ?? '') : '';
function OutputBlock({ title, text }: { title: string; text: string }) {
  return <div className="labw-output"><h4>{title}</h4><pre tabIndex={0} aria-label={title}>{text}</pre></div>;
}

function ActivityCard({ client, labId, activity, pending }: { client: LearningClient; labId: string; activity: LabActivityView; pending: boolean }) {
  const headingId = `labw-activity-${labId}-${activity.id}`; const statusToneClass = activity.status === 'completed' ? 'good' : activity.status === 'available' || activity.status === 'review_pending' ? 'warn' : 'neutral';
  return <article className={`labw-activity labw-activity--${activity.status}`} aria-labelledby={headingId} data-activity={activity.id} data-activity-status={activity.status}>
    <header className="labw-activity__head"><div className="labw-tags"><span className="labw-tag">{LAB_PHASE_LABELS[activity.phase]}</span><span className="labw-tag">{LAB_ACTIVITY_KIND_LABELS[activity.kind]}</span><Pill tone={statusToneClass}>{LAB_ACTIVITY_STATUS_LABELS[activity.status]}</Pill>{activity.route && <span className="labw-tag labw-tag--route">{LAB_ROUTE_LABELS[activity.route]}</span>}</div><div className="labw-activity__score"><strong>{activity.earned ?? 0} / {activity.points}</strong> 分{activity.attempts > 0 && <span> · 已尝试 {activity.attempts} 次</span>}</div></header>
    <h3 id={headingId} className="labw-activity__title">{activity.title}</h3>
    <p className="labw-activity__objective">{activity.objective}</p>
    {activity.status === 'available' && <>
      <p className="labw-activity__instructions">{activity.instructions}</p>
      <ActivityForm client={client} labId={labId} activity={activity} pending={pending} />
      {activity.feedback && <div className="labw-feedback" role="status" aria-live="polite"><strong>上一次检查结果</strong><p>{activity.feedback}</p></div>}
      {activity.lastOutput && activity.kind !== 'inquiry' && <OutputBlock title={activity.kind === 'command' ? '真实命令输出' : activity.kind === 'diagnosis' ? '最近一次观察 / 测试输出' : '最近一次真实运行输出'} text={activity.lastOutput} />}
    </>}
    {activity.status === 'review_pending' && <>
      {activity.responseSummary && <div className="labw-summary"><h4>已提交、等待教师复核的内容</h4><p>{activity.responseSummary}</p></div>}
      {activity.feedback && <div className="labw-feedback" role="status" aria-live="polite"><strong>自动预检与复核状态</strong><p>{activity.feedback}</p></div>}
      {activity.autoChecks && activity.autoChecks.length > 0 && <ul className="labw-auto-checks" aria-label="已通过的自动检查">{activity.autoChecks.map((check, index) => <li key={index}>{check}</li>)}</ul>}
      {activity.lastOutput && <OutputBlock title="已保存的真实运行输出" text={activity.lastOutput} />}
      <p className="labw-pending-note">该任务尚未计分。请切换到「教师视图」阅读原文并复核；通过后计分并推进，退回后可修改重交。</p>
    </>}
    {activity.status === 'completed' && <>
      {activity.responseSummary && <div className="labw-summary"><h4>已保存的作答摘要</h4><p>{activity.responseSummary}</p></div>}
      {activity.feedback && <div className="labw-feedback labw-feedback--passed" role="status"><strong>检查反馈</strong><p>{activity.feedback}</p></div>}
      {activity.autoChecks && activity.autoChecks.length > 0 && <ul className="labw-auto-checks" aria-label="自动检查记录">{activity.autoChecks.map((check, index) => <li key={index}>{check}</li>)}</ul>}
      {activity.latestObservation && <div className="labw-observation-done"><h4>实测数据 · {activity.latestObservation.optionTitle}</h4><dl>{Object.entries(activity.latestObservation.measurements).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></div>}
      {activity.lastOutput && <OutputBlock title="已保存的真实输出" text={activity.lastOutput} />}
      {activity.evidenceId && <p className="labw-evidence">证据编号 <code>{activity.evidenceId}</code></p>}
    </>}
    {activity.status === 'locked' && <p className="labw-muted">完成前序任务后解锁此任务。</p>}
  </article>;
}

function StartForm({ client, labId, pending }: { client: LearningClient; labId: string; pending: boolean }) {
  const [learnerName, setLearnerName] = useState(''); const inputId = `labw-learner-${labId}`;
  const start = (event: FormEvent) => { event.preventDefault(); void client.run('lab.start', { labId, ...(learnerName.trim() ? { learnerName: learnerName.trim() } : {}) }); };
  return <form className="labw-start" onSubmit={start}><div className="labw-field"><label htmlFor={inputId}>学习者姓名（可选）</label><input id={inputId} className="labw-input" type="text" value={learnerName} maxLength={60} onChange={(event) => setLearnerName(event.target.value)} placeholder="本机学习者" disabled={pending} autoComplete="name" /></div><Button type="submit" variant="primary" disabled={pending}>{pending ? <><Spinner label="正在开始实验" /> 正在准备实验环境…</> : '开始本实验'}</Button></form>;
}

function StudentLabView({ client, lab, pending }: { client: LearningClient; lab: LabRunView; pending: boolean }) {
  const visibleActivities = lab.activities.filter((activity) => activity.status !== 'skipped'); const readingTitle = lab.kind === 'flipped' ? '课前微课' : '实验阅读材料';
  const [pendingDownload, setPendingDownload] = useState<{ baseline: string } | null>(null); const triggeredDownload = useRef(''); const downloadGesture = useLabDownloadGesture();
  useEffect(() => { if (!pendingDownload) return; const receipt = lab.lastExport; if (!receipt?.downloadUrl) return; const identity = exportIdentity(receipt); if (identity === pendingDownload.baseline || triggeredDownload.current === identity) return; triggeredDownload.current = identity; launchLabDownload(receipt.downloadUrl); setPendingDownload(null); }, [pendingDownload, lab.lastExport]);
  const exportNow = async () => { const baseline = exportIdentity(lab.lastExport); setPendingDownload({ baseline }); const ok = await client.run('lab.export', { labId: lab.labId }); if (!ok) setPendingDownload(null); };
  return <article className="labw-lab" aria-labelledby={`labw-title-${lab.labId}`} data-lab={lab.labId} data-lab-status={lab.status}>
    <header className="labw-lab__head"><div className="labw-tags"><span className="labw-kind">{LAB_KIND_LABELS[lab.kind]}</span><Pill tone={statusTone(lab.status)}>{LAB_STATUS_LABELS[lab.status]}</Pill>{lab.route && <span className="labw-tag labw-tag--route">{LAB_ROUTE_LABELS[lab.route]}</span>}</div><h2 id={`labw-title-${lab.labId}`} className="labw-lab__title">{lab.title}</h2><p className="labw-lab__summary">{lab.summary}</p>
      <div className="labw-lab__status"><div className="labw-score"><span>学习得分</span><strong>{lab.score.earned} / {lab.score.possible}</strong><em>{lab.score.percent}%</em></div><div className="labw-progress" role="progressbar" aria-label="实验完成度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={lab.score.percent}><span style={{ width: `${Math.max(0, Math.min(100, lab.score.percent))}%` }} /></div></div>
      {(lab.diagnosticScore !== undefined || lab.stateLabel || lab.learnerName) && <div className="labw-state">{lab.diagnosticScore !== undefined && <span>课前诊断 <strong>{lab.diagnosticScore} / 100</strong></span>}{lab.stateLabel && <span>{lab.stateLabel}</span>}<span>学习者：{lab.learnerName}</span></div>}
    </header>
    <section className="labw-overview" aria-label="实验目标与材料"><h3>学习目标</h3><ul>{lab.outcomes.map((outcome, index) => <li key={index}>{outcome}</li>)}</ul>{lab.priorKnowledge.length > 0 && <div className="labw-prior"><h3>课前知识</h3><ul>{lab.priorKnowledge.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}</section>
    {lab.readings.length > 0 && <section className="labw-readings" aria-label={readingTitle}><h3>{readingTitle}</h3>{lab.readings.map((reading) => <article key={reading.id} className="labw-reading"><h4>{reading.title}</h4>{reading.body.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</article>)}</section>}
    {lab.status === 'not_started' ? <section className="labw-start-wrap" aria-label="开始实验"><h3>准备开始</h3><p>开始后会创建独立尝试并记录每一步的证据；诊断路线与任务进度由学习宿主保存。</p><StartForm client={client} labId={lab.labId} pending={pending} /></section> : <>
      {lab.status === 'completed' && <section className="labw-complete" aria-label="实验完成"><div><h3>实验已完成，成绩 {lab.score.earned} / {lab.score.possible}（{lab.score.percent}%）</h3><p>报告、作答、代码、真实输出和证据已保存，可以导出学习档案。</p></div><div className="labw-complete__actions">{lab.lastExport?.downloadUrl && <button type="button" className="labw-download-link" onClick={() => downloadGesture.onClick(lab.lastExport!.downloadUrl!)} onTouchEnd={(event) => downloadGesture.onTouchEnd(event, lab.lastExport!.downloadUrl!)}>下载学习档案 ZIP</button>}<Button type="button" variant="primary" disabled={pending || pendingDownload !== null} onClick={() => void exportNow()}>{pendingDownload ? <><Spinner label="正在导出学习档案" /> {pending ? '正在生成档案…' : '正在准备浏览器下载…'}</> : lab.lastExport ? '重新导出学习档案' : '导出学习档案'}</Button></div></section>}
      {lab.lastExport && <div className="labw-export" role="status"><strong>最近导出：{lab.lastExport.filename}</strong><span>{lab.lastExport.size} 字节 · SHA-256 <code>{lab.lastExport.sha256}</code></span>{lab.lastExport.downloadUrl && <span>下载已启动；如未保存，可点击「下载学习档案 ZIP」直接重试，或「重新导出学习档案」获取新的短时链接。</span>}</div>}
      <div className="labw-tools"><span className="labw-muted">当前任务会随进度推进；每次尝试都会留下证据。</span><Button type="button" variant="danger" disabled={pending} onClick={() => void client.run('lab.reset', { labId: lab.labId })}>{pending ? '正在处理…' : '重置实验并重建环境'}</Button></div>
      <section className="labw-activities" aria-label="实验任务">{visibleActivities.map((activity) => <ActivityCard key={activity.id} client={client} labId={lab.labId} activity={activity} pending={pending} />)}</section>
    </>}
  </article>;
}

function Catalog({ items, currentLabId, pending, onOpen }: { items: LabCatalogItem[]; currentLabId?: string; pending: boolean; onOpen: (item: LabCatalogItem) => void }) {
  return <nav className="labw-catalog" aria-label="实验目录">{items.map((item) => { const current = item.labId === currentLabId; return <article key={item.labId} className={`labw-catalog-card ${current ? 'is-current' : ''}`} aria-current={current ? 'true' : undefined}>
    <div className="labw-catalog-card__head"><span className="labw-kind">{LAB_KIND_LABELS[item.kind]}</span><Pill tone={statusTone(item.status)}>{LAB_STATUS_LABELS[item.status]}</Pill>{item.route && <span className="labw-tag labw-tag--route">{LAB_ROUTE_LABELS[item.route]}</span>}</div>
    <h3>{item.title}</h3><p>{item.summary}</p>
    <div className="labw-catalog-card__foot"><div className="labw-mini-progress" aria-label={`${item.title} 完成度 ${item.percent}%`}><span style={{ width: `${Math.max(0, Math.min(100, item.percent))}%` }} /></div><span>{item.percent}%</span><Button type="button" variant={item.status === 'not_started' && !current ? 'primary' : 'secondary'} disabled={pending || current} onClick={() => onOpen(item)}>{pending ? '处理中…' : current ? '当前实验' : item.status === 'not_started' ? '开始实验' : '打开实验'}</Button></div>
  </article>; })}</nav>;
}

export function LabWorkbench({ client, surface }: ModuleComponentProps) {
  const { state } = useLearning(); const [mode, setMode] = useState<'student' | 'teacher'>('student'); const catalog = surface.labCatalog ?? []; const teacher = surface.teacher ?? null; const canTeach = Boolean(teacher && surface.grantedRevealKeys.includes('ui.teacher'));
  const pendingIds = state.pendingCommandIds.filter((id) => id.startsWith('lab.') || id.startsWith('teacher.')); const pending = pendingIds.length > 0; const runningLabOp = [...(state.surface?.operations ?? surface.operations)].reverse().find((operation) => (operation.commandId.startsWith('lab.') || operation.commandId.startsWith('teacher.')) && (operation.status === 'running' || operation.status === 'queued')); const progressText = runningLabOp?.message ?? (pendingIds[0] ? PENDING_LABELS[pendingIds[0]] ?? '正在等待学习宿主返回…' : '');
  const openCatalog = (item: LabCatalogItem) => { if (item.labId === surface.lab?.labId) return; void client.run(item.status === 'not_started' ? 'lab.start' : 'lab.select', { labId: item.labId }); };
  const hasCatalog = mode === 'teacher' ? canTeach : catalog.length > 0;
  return <section className="labw-root" aria-label="高级学习系统实验工作台">
    <header className="labw-bar"><div><span className="labw-eyebrow">实验工作台</span><h2>实验、证据与报告</h2></div>{canTeach && <div className="labw-switch" role="group" aria-label="切换实验视图"><button type="button" className={`labw-switch__btn ${mode === 'student' ? 'is-active' : ''}`} aria-pressed={mode === 'student'} onClick={() => setMode('student')}>学生实验</button><button type="button" className={`labw-switch__btn ${mode === 'teacher' ? 'is-active' : ''}`} aria-pressed={mode === 'teacher'} onClick={() => setMode('teacher')}>教师视图</button></div>}</header>
    <div className={`labw-shell${hasCatalog ? ' labw-shell--with-explorer' : ''}`}>
      {hasCatalog && <aside className="labw-explorer" aria-label="实验资源管理器">
        <div className="labw-explorer__head"><span className="labw-explorer__mark" aria-hidden="true">▸</span><h3>实验资源管理器</h3><span className="labw-explorer__count">{mode === 'teacher' ? `实验记录 ${teacher!.labs.length}` : `实验目录 ${catalog.length}`}</span></div>
        {mode === 'teacher' && canTeach && teacher
          ? <nav className="labw-teacher-index" aria-label="教师实验索引">{teacher.labs.map((lab) => <article key={lab.labId} className="labw-teacher-index__item">
              <div className="labw-tags"><span className="labw-kind">{LAB_KIND_LABELS[lab.kind]}</span><Pill tone={statusTone(lab.status)}>{LAB_STATUS_LABELS[lab.status]}</Pill></div>
              <h4>{lab.title}</h4><p>得分 {lab.score.earned} / {lab.score.possible} · {lab.score.percent}%</p>
            </article>)}</nav>
          : <Catalog items={catalog} currentLabId={surface.lab?.labId} pending={pending} onOpen={openCatalog} />}
      </aside>}
      <div className="labw-editor" role="region" aria-label="实验工作区">
        {mode === 'teacher' && canTeach && teacher ? <TeacherView teacher={teacher} client={client} pending={pending} /> : <>
          {!hasCatalog && <p className="labw-muted">实验目录尚未载入，请等待学习宿主返回。</p>}
          {pending && <div className="labw-progress-banner" role="status" aria-live="polite"><Spinner label="实验命令执行中" /><span>{progressText}</span></div>}
          {state.lastCommandError && <div className="labw-error" role="alert">{state.lastCommandError}</div>}
          {surface.lab ? <StudentLabView key={surface.lab.attemptId ?? `idle-${surface.lab.labId}`} client={client} lab={surface.lab} pending={pending} /> : <section className="labw-empty"><h3>选择一门实验</h3><p>从实验资源管理器开始或打开实验。开始后，任务、真实运行输出、证据与学习报告会显示在这里。</p></section>}
        </>}
      </div>
    </div>
  </section>;
}

export const labWorkbenchModule: ClientModule = { manifest, components: { LabWorkbench }, activate: () => {} };
export { LabWorkbench as default };
