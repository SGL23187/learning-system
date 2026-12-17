import { useState } from 'react';
import type { TeacherActivity, TeacherOverview, TeacherSubmission } from '@lms/contracts';
import type { LearningClient } from '@lms/frontend-runtime';
import { Button, Pill, Spinner } from '@lms/ui-kit';
import { LAB_ACTIVITY_KIND_LABELS, LAB_ACTIVITY_STATUS_LABELS, LAB_KIND_LABELS, LAB_ROUTE_LABELS, LAB_STATUS_LABELS } from './labels.ts';
import { useLabDownloadGesture } from './download.ts';

const toneForLab = (status: TeacherOverview['labs'][number]['status']): 'good' | 'warn' | 'neutral' => status === 'completed' ? 'good' : status === 'in_progress' ? 'warn' : 'neutral';

function OriginalSubmission({ activity, historical = false }: { activity: TeacherActivity; historical?: boolean }) {
  const submission: TeacherSubmission | undefined = activity.originalSubmission;
  if (submission && submission.parts.length > 0) {
    return (
      <div className="labw-review-submission" role="group" aria-label={historical ? '已人工复核的原始提交' : '待复核原始提交'} data-review-original data-submission-source={submission.source}>
        {submission.parts.map((part, index) => (
          <div key={`${part.kind}-${index}`} role="group" className="labw-review-part" data-submission-kind={part.kind} aria-label={`${part.label}区域`}>
            <h4>{part.label}{activity.kind === 'code' && part.kind === 'source-code' ? '（请与自动预检记录、返回值一起审阅）' : ''}</h4>
            <pre tabIndex={0} aria-label={part.label}>{part.text}</pre>
          </div>
        ))}
      </div>
    );
  }
  // Older frontends/tests may only have submittedCode; keep it readable without inventing missing original text.
  return activity.status === 'review_pending' && activity.submittedCode ? (
    <div className="labw-review-submission" role="group" aria-label="待复核原始提交">
      <div role="group" className="labw-review-part" data-submission-kind="source-code" aria-label="提交代码原文区域"><h4>提交代码原文（请与自动预检记录、返回值一起审阅）</h4><pre tabIndex={0} aria-label="教师查看提交代码">{activity.submittedCode}</pre></div>
    </div>
  ) : null;
}
function TeacherReviewRecord({ activity }: { activity: TeacherActivity }) {
  const hasRecord = Boolean(activity.reviewComment || activity.reviewedBy);
  if (!hasRecord && activity.reviewStatus !== 'approved' && activity.reviewStatus !== 'rejected') return null;
  const verdict = activity.reviewStatus === 'approved' ? '复核通过' : activity.reviewStatus === 'rejected' ? '退回修改' : '已人工复核';
  return (
    <div className="labw-review-record" role="group" aria-label="教师复核记录">
      <h4>教师复核记录</h4>
      <dl>
        <div><dt>复核结论</dt><dd>{verdict}</dd></div>
        <div><dt>复核人</dt><dd>{activity.reviewedBy ?? '未记录'}</dd></div>
      </dl>
      <div className="labw-review-record__comment"><span>复核评语</span><p>{activity.reviewComment ?? '未填写评语'}</p></div>
    </div>
  );
}

function ReviewControls({ client, labId, activity, pending }: { client: LearningClient; labId: string; activity: TeacherActivity; pending: boolean }) {
  const [comment, setComment] = useState('');
  const inputId = `labw-review-${labId}-${activity.id}`;
  const decide = (verdict: 'approved' | 'rejected') => { void client.run('teacher.review', { labId, activityId: activity.id, verdict, comment, reviewer: '本机教师' }); };
  return (
    <div className="labw-review" role="group" aria-label={`复核 ${activity.title}`}>
      <label htmlFor={inputId}>复核评语（通过可选；退回时请写明需要修改之处）</label>
      <input id={inputId} className="labw-input" type="text" value={comment} maxLength={800} onChange={(event) => setComment(event.target.value)} placeholder="根据上面保存的原始作答给出评语" disabled={pending} />
      <div className="labw-review__actions">
        <Button type="button" variant="primary" disabled={pending} onClick={() => decide('approved')}>{pending ? <><Spinner label="正在记录复核" /> 正在保存…</> : '复核通过并计分'}</Button>
        <Button type="button" variant="danger" disabled={pending} onClick={() => decide('rejected')}>退回修改</Button>
      </div>
      <p className="labw-muted">通过前该任务不计分，进度暂停在此任务；确定性命令与代码由可信自动评分单独计分。</p>
    </div>
  );
}

function TeacherExportControls({ client, lab, pending }: { client: LearningClient; lab: TeacherOverview['labs'][number]; pending: boolean }) {
  const downloadGesture = useLabDownloadGesture();
  if (lab.status !== 'completed') return null;
  const receipt = lab.lastExport;
  const exportNow = () => { void client.run('lab.export', { labId: lab.labId }); };
  return (
    <section className="labw-teacher-export" aria-label="学习档案导出">
      <div>
        <h4>学习档案</h4>
        {receipt ? (
          <div role="status" className="labw-export">
            <strong>最近导出：{receipt.filename}</strong>
            <span>{receipt.size} 字节 · SHA-256 <code>{receipt.sha256}</code></span>
            {receipt.downloadUrl ? <span>教师可下载与回执相同字节的 ZIP；若链接过期请重新导出。</span> : <span>重新导出可为当前浏览器签发新的短时下载链接。</span>}
          </div>
        ) : (
          <p className="labw-muted">该实验已完成，可导出包含报告、证据与原始产物的 ZIP。</p>
        )}
      </div>
      <div className="labw-teacher-export__actions">
        {receipt?.downloadUrl ? <button type="button" className="labw-download-link" onClick={() => downloadGesture.onClick(receipt.downloadUrl!)} onTouchEnd={(event) => downloadGesture.onTouchEnd(event, receipt.downloadUrl!)}>下载学习档案 ZIP</button> : null}
        <Button type="button" variant={receipt ? 'secondary' : 'primary'} disabled={pending} onClick={exportNow}>{pending ? <><Spinner label="正在导出学习档案" /> 正在处理…</> : receipt ? '重新导出学习档案' : '导出学习档案'}</Button>
      </div>
    </section>
  );
}

export function TeacherView({ teacher, client, pending }: { teacher: TeacherOverview; client: LearningClient; pending: boolean }) {
  return (
    <section className="labw-teacher" aria-label="教师视图">
      <header className="labw-teacher__head">
        <div><span className="labw-eyebrow">教师视图</span><h2>{teacher.learnerName} 的学习进度与报告</h2></div>
        <div className="labw-teacher__stats" aria-label="总体进度"><span><strong>{teacher.completedLabs}</strong> 门已完成</span><span><strong>{teacher.inProgressLabs}</strong> 门进行中</span><span><strong>{teacher.totalEvidence}</strong> 条证据</span></div>
      </header>
      {teacher.recommendations.length > 0 && <section className="labw-recommend"><h3>教学跟进建议</h3><ul>{teacher.recommendations.map((line, index) => <li key={index}>{line}</li>)}</ul></section>}
      <div className="labw-teacher__labs">
        {teacher.labs.map((lab) => (
          <article key={lab.labId} className="labw-teacher-lab">
            <header className="labw-teacher-lab__head"><div><span className="labw-kind">{LAB_KIND_LABELS[lab.kind]}</span><h3>{lab.title}</h3></div><Pill tone={toneForLab(lab.status)}>{LAB_STATUS_LABELS[lab.status]}</Pill></header>
            <div className="labw-teacher-lab__meta"><span>得分 {lab.score.earned} / {lab.score.possible}（{lab.score.percent}%）</span>{lab.route && <span>路线：{LAB_ROUTE_LABELS[lab.route]}</span>}{lab.diagnosticScore !== undefined && <span>诊断 {lab.diagnosticScore} / 100</span>}{lab.attemptId && <code>{lab.attemptId}</code>}</div>
            <div className="labw-progress" role="progressbar" aria-label={`${lab.title} 完成度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={lab.score.percent}><span style={{ width: `${Math.max(0, Math.min(100, lab.score.percent))}%` }} /></div>
            <ol className="labw-teacher-activities">
              {lab.activities.filter((activity) => activity.status !== 'skipped').map((activity) => (
                <li key={activity.id} className={`labw-teacher-activity labw-teacher-activity--${activity.status}`} data-review-activity={activity.id}>
                  <div className="labw-teacher-activity__head"><div><strong>{activity.title}</strong><span className="labw-muted"> {LAB_ACTIVITY_KIND_LABELS[activity.kind]} · {LAB_ACTIVITY_STATUS_LABELS[activity.status]}</span></div><span className="labw-points">{activity.earned} / {activity.points} 分 · 尝试 {activity.attempts} 次</span></div>
                  {activity.responseSummary ? (
                    <div className="labw-response"><span className="labw-response__label">学员作答 / 报告原文摘要</span><p>{activity.responseSummary}</p>{activity.evidenceId && <code>{activity.evidenceId}</code>}</div>
                  ) : activity.status === 'completed' ? <p className="labw-muted">已通过真实运行检查，详见证据 {activity.evidenceId ?? '—'}。</p> : (
                    <p className="labw-muted">{activity.status === 'review_pending' ? '已提交复核，等待教师阅读。' : activity.status === 'locked' ? '尚未解锁或尚未提交。' : activity.attempts > 0 ? '有未通过的尝试，尚无最终通过记录。' : '尚无提交。'}</p>
                  )}
                  {activity.autoChecks && activity.autoChecks.length > 0 && <ul className="labw-auto-checks" aria-label="自动检查记录">{activity.autoChecks.map((check, index) => <li key={index}>{check}</li>)}</ul>}
                  {activity.status === 'review_pending' && <OriginalSubmission activity={activity} />}
                  {activity.status !== 'review_pending' && (activity.originalSubmission || activity.reviewStatus === 'approved' || activity.reviewStatus === 'rejected') && <section className="labw-review-history" aria-label="人工复核后的提交与依据">
                    {activity.originalSubmission && <OriginalSubmission activity={activity} historical />}
                    <TeacherReviewRecord activity={activity} />
                  </section>}
                  {activity.status === 'review_pending' && <ReviewControls client={client} labId={lab.labId} activity={activity} pending={pending} />}
                </li>
              ))}
            </ol>
            <TeacherExportControls client={client} lab={lab} pending={pending} />
            {lab.activities.some((activity) => activity.status === 'skipped') && <p className="labw-muted labw-route-note">另一条自适应路线已跳过，不计入本路线评分。</p>}
          </article>
        ))}
      </div>
    </section>
  );
}
