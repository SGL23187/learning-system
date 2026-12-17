import { useState, type FormEvent } from 'react';
import type { LabActivityView } from '@lms/contracts';
import type { LearningClient } from '@lms/frontend-runtime';
import { Button, Spinner } from '@lms/ui-kit';

interface FormProps { client: LearningClient; labId: string; activity: LabActivityView; pending: boolean; }
const submitLabel = (pending: boolean, idle: string, working: string) => pending ? <><Spinner label={working} /> {working}</> : idle;
function Guide({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return <div className="labw-guide"><h4>作答要点</h4><ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul></div>;
}

function TextAnswerForm({ client, labId, activity, pending }: FormProps) {
  const [text, setText] = useState(''); const inputId = `labw-text-${activity.id}`;
  const submit = (event: FormEvent) => { event.preventDefault(); void client.run('lab.submit', { labId, activityId: activity.id, payload: { text } }); };
  return <form className="labw-form" onSubmit={submit}>
    <label htmlFor={inputId} className="labw-prompt">{activity.prompt}</label>
    <textarea id={inputId} className="labw-textarea" rows={activity.kind === 'submission' ? 6 : 5} value={text} placeholder={activity.placeholder ?? '写下你的回答…'} onChange={(event) => setText(event.target.value)} disabled={pending} aria-describedby={`${inputId}-hint`} />
    <div id={`${inputId}-hint`} className="labw-meta"><span>至少 {activity.minLength ?? 20} 个有效字符</span><span>已输入 {text.replace(/\s+/g, '').length} 字</span></div>
    <Guide items={activity.guide} />
    <div className="labw-actions"><Button type="submit" variant="primary" disabled={pending}>{submitLabel(pending, activity.kind === 'submission' ? '提交并保存证据' : '提交解释并检查', '正在验证并保存证据')}</Button></div>
  </form>;
}

function DiagnosticForm({ client, labId, activity, pending }: FormProps) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const submit = (event: FormEvent) => { event.preventDefault(); void client.run('lab.submit', { labId, activityId: activity.id, payload: { answers } }); };
  return <form className="labw-form" onSubmit={submit}>
    {activity.prompt && <p className="labw-prompt">{activity.prompt}</p>}
    {activity.questions.map((question, index) => { const id = `labw-question-${activity.id}-${question.id}`; return <fieldset key={question.id} className="labw-question"><legend><span>{index + 1}. {question.prompt}</span><span className="labw-points">{question.points} 分</span></legend><label htmlFor={id} className="labw-sr-only">第 {index + 1} 题答案</label><input id={id} className="labw-input" type="text" value={answers[question.id] ?? ''} onChange={(event) => setAnswers((previous) => ({ ...previous, [question.id]: event.target.value }))} disabled={pending} autoComplete="off" autoCapitalize="off" placeholder="填写简短答案" /></fieldset>; })}
    <div className="labw-actions"><Button type="submit" variant="primary" disabled={pending}>{submitLabel(pending, '提交诊断并评分', '正在评分并决定路线')}</Button></div>
  </form>;
}

function CommandForm({ client, labId, activity, pending }: FormProps) {
  const submit = (event: FormEvent) => { event.preventDefault(); void client.run('lab.submit', { labId, activityId: activity.id, payload: {} }); };
  return <form className="labw-form" onSubmit={submit}><p className="labw-meta">提交后在学习工作区对应的 Linux 环境中执行，并返回真实退出码与输出。</p><div className="labw-actions"><Button type="submit" variant="primary" disabled={pending}>{submitLabel(pending, '运行真实命令并检查输出', '正在真实环境中运行并保存输出')}</Button></div></form>;
}

function CodeForm({ client, labId, activity, pending }: FormProps) {
  const [code, setCode] = useState(activity.starterCode ?? ''); const inputId = `labw-code-${activity.id}`;
  const submit = (event: FormEvent) => { event.preventDefault(); void client.run('lab.submit', { labId, activityId: activity.id, payload: { code } }); };
  return <form className="labw-form" onSubmit={submit}>
    <label htmlFor={inputId} className="labw-prompt">{activity.prompt}</label><Guide items={activity.guide} />
    <textarea id={inputId} className="labw-code" rows={Math.max(13, Math.min(26, code.split(/\r?\n/).length + 2))} value={code} onChange={(event) => setCode(event.target.value)} disabled={pending} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" />
    <div className="labw-actions"><Button type="submit" variant="primary" disabled={pending}>{submitLabel(pending, '运行行为测试', '正在真实 Python 环境中测试')}</Button></div>
  </form>;
}

function DiagnosisForm({ client, labId, activity, pending }: FormProps) {
  const [rootCause, setRootCause] = useState(''); const [code, setCode] = useState(activity.starterCode ?? ''); const causeId = `labw-cause-${activity.id}`; const codeId = `labw-repair-${activity.id}`;
  const submit = (event: FormEvent) => { event.preventDefault(); void client.run('lab.submit', { labId, activityId: activity.id, payload: { rootCause, code } }); };
  return <div className="labw-diagnosis">
    <section className="labw-observe" aria-label="故障观察命令"><h4>先观察故障现场</h4><div className="labw-observe-list">{activity.observeCommands.map((command) => <div key={command.id} className="labw-observe-item"><div><strong>{command.label}</strong>{command.description && <p>{command.description}</p>}</div><Button type="button" variant="secondary" disabled={pending} onClick={() => void client.run('lab.observe', { labId, activityId: activity.id, commandId: command.id })}>运行观察</Button></div>)}</div></section>
    <form className="labw-form" onSubmit={submit}>
      <label htmlFor={causeId} className="labw-prompt">根因解释：你观察到了什么，为什么会发生？</label><textarea id={causeId} className="labw-textarea" rows={3} value={rootCause} placeholder="引用实际观察到的状态或输出，并说明缺失了什么操作…" onChange={(event) => setRootCause(event.target.value)} disabled={pending} />
      <Guide items={activity.guide} />
      <label htmlFor={codeId} className="labw-prompt">修复代码（完整文件）</label><textarea id={codeId} className="labw-code" rows={Math.max(16, Math.min(30, code.split(/\r?\n/).length + 2))} value={code} onChange={(event) => setCode(event.target.value)} disabled={pending} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" />
      <div className="labw-actions"><Button type="submit" variant="primary" disabled={pending}>{submitLabel(pending, '验证根因与修复', '正在真实进程中验证修复')}</Button></div>
    </form>
  </div>;
}

function InquiryForm({ client, labId, activity, pending }: FormProps) {
  const [hypothesis, setHypothesis] = useState(''); const [conclusion, setConclusion] = useState(''); const [reported, setReported] = useState<Record<string, string>>({});
  const observation = activity.latestObservation ?? null; const selected = activity.experimentOptions.find((option) => option.id === observation?.optionId); const fields = selected?.measurements ?? [];
  const submit = (event: FormEvent) => { event.preventDefault(); const reportedData = Object.fromEntries(fields.map((field) => { const raw = reported[field.key] ?? ''; const numeric = Number(raw); return [field.key, raw.trim() !== '' && Number.isFinite(numeric) ? numeric : raw]; })); void client.run('lab.submit', { labId, activityId: activity.id, payload: { optionId: observation?.optionId, hypothesis, reportedData, conclusion } }); };
  const hypothesisId = `labw-hypothesis-${activity.id}`; const conclusionId = `labw-conclusion-${activity.id}`;
  return <div className="labw-inquiry">
    {activity.prompt && <p className="labw-prompt">{activity.prompt}</p>}
    <label htmlFor={hypothesisId} className="labw-prompt">{activity.hypothesisPrompt}</label>
    <textarea id={hypothesisId} className="labw-textarea" rows={3} value={hypothesis} onChange={(event) => setHypothesis(event.target.value)} disabled={pending} placeholder="写出预期变化、方向及理由…" />
    <section className="labw-experiments" aria-label="选择实验方案"><h4>选择一条路径并真实运行</h4><div className="labw-options">{activity.experimentOptions.map((option) => { const active = observation?.optionId === option.id; return <article key={option.id} className={`labw-option ${active ? 'is-observed' : ''}`}><div className="labw-option__head"><h5>{option.title}</h5>{active && <span className="labw-tag labw-tag--good">已取得实测数据</span>}</div><p>{option.description}</p><p className="labw-measure-keys">会测量：{option.measurements.map((field) => `${field.label}（${field.unit || '数值'}）`).join('、')}</p><Button type="button" variant={active ? 'secondary' : 'primary'} disabled={pending} onClick={() => void client.run('lab.experiment', { labId, activityId: activity.id, optionId: option.id })}>{pending ? '正在运行…' : active ? '重新运行此方案' : '运行此方案'}</Button></article>; })}</div></section>
    {observation && selected && <section className="labw-measurements" aria-label="本次真实测量数据"><h4>本次真实测量 · {observation.optionTitle}</h4><dl>{fields.map((field) => <div key={field.key}><dt>{field.label}</dt><dd>{observation.measurements[field.key]} {field.unit}</dd></div>)}</dl><p className="labw-meta">请对照原始输出，把测得的数值填入下方复现数据栏。</p><div className="labw-output"><h4>真实实验原始输出</h4><pre tabIndex={0} aria-label="真实实验原始输出">{observation.stdout}</pre></div></section>}
    <form className="labw-form" onSubmit={submit}>
      {observation && selected ? <div className="labw-reported"><h4>复现数据</h4><div className="labw-reported-grid">{fields.map((field) => { const inputId = `labw-measure-${activity.id}-${field.key}`; return <div key={field.key}><label htmlFor={inputId}>{field.label} <span>{field.unit}</span></label><input id={inputId} className="labw-input" type="number" inputMode="decimal" step="any" value={reported[field.key] ?? ''} onChange={(event) => setReported((previous) => ({ ...previous, [field.key]: event.target.value }))} disabled={pending} placeholder="填入实测数值" /></div>; })}</div></div> : <p className="labw-meta labw-meta--wait">先运行一种方案，取得真实测量值后可填写复现数据与结论。</p>}
      <label htmlFor={conclusionId} className="labw-prompt">{activity.conclusionPrompt}</label>
      <textarea id={conclusionId} className="labw-textarea" rows={5} value={conclusion} onChange={(event) => setConclusion(event.target.value)} disabled={pending} placeholder="引用至少一个实际测得的数值，并解释数据说明了什么…" />
      <div className="labw-actions"><Button type="submit" variant="primary" disabled={pending || !observation}>{submitLabel(pending, '提交假设、数据与结论', '正在核对数据与结论')}</Button></div>
    </form>
  </div>;
}

export function ActivityForm(props: FormProps) {
  switch (props.activity.kind) {
    case 'concept-check': case 'submission': return <TextAnswerForm {...props} />;
    case 'diagnostic': return <DiagnosticForm {...props} />;
    case 'command': return <CommandForm {...props} />;
    case 'code': return <CodeForm {...props} />;
    case 'diagnosis': return <DiagnosisForm {...props} />;
    case 'inquiry': return <InquiryForm {...props} />;
    default: return null;
  }
}
