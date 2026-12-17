import { useState } from 'react';
import type { CommandDescriptor, FrontendModuleManifest } from '@lms/contracts';
import { useLearning, type ClientModule, type ModuleComponentProps } from '@lms/frontend-runtime/react';
import { Button, Pill, Spinner } from '@lms/ui-kit';

const contribution = { id: 'lesson.primary', moduleId: 'frontend.lesson-surface', slot: 'primary' as const, componentKey: 'LessonPrimaryAction', requiresRevealKey: 'ui.lesson', order: 10, labelKey: '第一课' };
const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'frontend.lesson-surface', version: '0.1.0', title: '课程舞台', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [contribution] };

function LessonPrimaryAction({ client, surface }: ModuleComponentProps) {
  const { state } = useLearning(); const [busyId, setBusyId] = useState<string | null>(null); const lesson = surface.lesson; const activeCheck = [...(state.surface?.operations ?? [])].reverse().find((operation) => operation.commandId === 'lesson.check' && (operation.status === 'running' || operation.status === 'queued'));
  // The terminal learns only from an explicit lesson check or its own explicit connect button. No hidden probe here.
  const run = async (id: string) => { setBusyId(id); try { await client.run(id); } finally { setBusyId(null); } };
  if (!lesson || lesson.status === 'not_started') {
    const start = surface.commands.find((c) => c.id === 'lesson.start' || c.id.endsWith('.start'));
    return <section className="welcome" aria-label="开始学习">
      {start ? <Button variant="primary" className="welcome__action" disabled={!start.available || busyId !== null} onClick={() => void run(start.id)}>{busyId === start.id ? <><Spinner label="正在开始" /> 正在开始…</> : <>{start.title}<span aria-hidden="true" className="button-arrow">→</span></>}</Button> : <p className="muted">课程入口尚未就绪。</p>}
      {start && !start.available && start.unavailableReason && <p className="muted">{start.unavailableReason}</p>}
    </section>;;
  }
  const total = lesson.steps.length; const done = lesson.steps.filter((s) => s.status === 'completed').length;
  return <article tabIndex={-1} data-destination="lesson" className={`lesson-card ${lesson.status === 'completed' ? 'lesson-card--done' : ''}`} aria-labelledby="lesson-title">
    <header className="lesson-card__head"><div><Pill tone={lesson.status === 'completed' ? 'good' : 'neutral'}>{lesson.status === 'completed' ? '已完成' : '正在进行'}</Pill><span className="lesson-card__count">步骤 {Math.min(done + (lesson.status === 'completed' ? 0 : 1), total)} / {total}</span></div><div className="progress-track" aria-label={`已完成 ${done} 共 ${total} 步`}><span style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div></header>
    <h1 id="lesson-title" className="lesson-card__title">{lesson.title}</h1>
    {lesson.steps.map((step) => {
      if (step.status !== 'active' && step.status !== 'blocked' && step.status !== 'completed') return null;
      const isCurrent = step.status === 'active' || step.status === 'blocked';
      return <section key={step.id} className="step" data-step-state={step.status} data-step-id={step.id}>
        <div className="step__eyebrow">{isCurrent ? '当前步骤' : step.status === 'completed' ? '已完成步骤' : '步骤'}</div>
        <h2 className="step__title">{step.title}</h2>
        <p className="step__objective">{step.objective}</p>
        <div className="step__guidance">{step.guidance.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
        {step.checks.length > 0 && <div className={isCurrent ? 'check-list' : 'step__appended-result'} aria-label={isCurrent ? '完成检查' : '这一步的检查结果'}>{isCurrent && <h3>完成检查</h3>}{isCurrent ? <ul>{step.checks.map((c) => <li key={c.checkId} className={`check check--${c.status}`}><span className="check__icon" aria-hidden="true">{c.status === 'passed' ? '✓' : c.status === 'failed' ? '!' : '·'}</span><span>{c.summary ?? (c.status === 'passed' ? '已通过' : c.status === 'failed' ? '还需要调整' : '等待检查')}</span></li>)}</ul> : step.checks.map((c) => <p key={c.checkId} className={`check check--${c.status}`}><span className="check__icon" aria-hidden="true">✓</span><span>{c.summary ?? '已通过'}</span></p>)}</div>}
      </section>;
    })}
    {lesson.status === 'completed' && <div className="lesson-complete lesson-progress-appended"><div className="lesson-complete__seal" aria-hidden="true">✓</div><h2>这一课已经完成。</h2><p>每一步留下的证据都保存在你的学习工作区里，可以随时带走。</p></div>}
    {activeCheck && <section className="check-console" aria-label="检查过程" aria-live="polite"><header><Spinner label="正在检查" /><span>检查正在进行 · 以下内容是后端实时回传的命令与输出</span></header><pre>{activeCheck.message ?? '正在准备检查…'}</pre></section>}
    {lesson.status !== 'completed' && <LessonActions client={client} surface={surface} busyId={busyId} run={run} />}
    {lesson.status === 'completed' && <LessonActions client={client} surface={surface} busyId={busyId} run={run} includeStart={false} />}
  </article>;
}
function LessonActions({ surface, busyId, run, includeStart = true }: { client: ModuleComponentProps['client']; surface: ModuleComponentProps['surface']; busyId: string | null; run: (id: string) => Promise<void>; includeStart?: boolean }) {
  const actions = surface.commands.filter((c: CommandDescriptor) => c.category === 'lesson' && (includeStart || c.id !== 'lesson.start') && c.id !== 'lesson.start');
  if (!actions.length) return null;
  return <footer className="lesson-actions">{actions.map((c) => <Button key={c.id} variant={c.available ? 'primary' : 'secondary'} disabled={!c.available || busyId !== null} title={c.available ? c.description : c.unavailableReason} onClick={() => void run(c.id)}>{busyId === c.id ? <Spinner label="执行中" /> : null}{busyId === c.id ? '正在检查…' : c.title}</Button>)}{actions.filter((c) => !c.available && c.unavailableReason).map((c) => <p key={c.id} className="muted lesson-actions__reason">{c.unavailableReason}</p>)}</footer>;
}
export const lessonModule: ClientModule = { manifest, components: { LessonPrimaryAction }, activate: () => {} };