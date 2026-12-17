import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { CodingPracticeState, CodingResult, FrontendModuleManifest } from '@lms/contracts';
import { useLearning, type ClientModule } from '@lms/frontend-runtime/react';
import { Button } from '@lms/ui-kit';
import './styles.css';

const manifest: FrontendModuleManifest = { schemaVersion: 1, id: 'frontend.coding-practice', version: '0.1.0', title: 'C编程练习', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [{ id: 'coding.practice', moduleId: 'frontend.coding-practice', slot: 'primary' as const, componentKey: 'CodingPractice', requiresRevealKey: 'ui.lab' as const, order: 20 }] };
type PracticeApi = { getCodingPractice(): Promise<CodingPracticeState | null>; saveCodingPractice(source: string): Promise<CodingPracticeState | null>; compileCodingPractice(source: string): Promise<CodingPracticeState | null> };
const icon = (children: ReactNode) => <svg className="cp__icon" viewBox="0 0 18 18" aria-hidden="true">{children}</svg>;
const codeIcon = icon(<><path d="M6.8 3.2H4.4a1.3 1.3 0 0 0-1.3 1.3v9a1.3 1.3 0 0 0 1.3 1.3h9a1.3 1.3 0 0 0 1.3-1.3V11"/><path d="M10.2 3h4.8v4.8M8.1 9.9l6.2-6.2"/></>);
const playIcon = icon(<path d="M5.4 3.4 14 9l-8.6 5.6z"/>);
export type CodingPracticeProps = { surface?: { grantedRevealKeys: string[] }; api?: PracticeApi };

/** Hints are deliberately absent until the actual compiler/program has returned a result. */
export function CodingPractice() {
  const { client, state } = useLearning();
  if (!state.surface?.grantedRevealKeys.includes('ui.lab')) return <section className="cp" aria-label="C编程练习"><header className="cp__cardhead"><span className="cp__eyebrow">C · 编程练习</span><h3>从第一课开始准备 Linux 环境</h3><p className="cp__statement">完成第一步后，在这里编辑 C 源码，使用真实编译器运行程序并对照输出。</p></header></section>;
  return <CodingPracticeView api={client as unknown as PracticeApi} />;
}

export function CodingPracticeView({ api }: { api: PracticeApi }) {
  const loadRef = useRef(api.getCodingPractice); loadRef.current = api.getCodingPractice; const [data, setData] = useState<CodingPracticeState | null>(null); const [source, setSource] = useState(''); const [phase, setPhase] = useState<'loading' | 'idle' | 'running' | 'error'>('loading'); const [notice, setNotice] = useState<string | null>(null); const [saved, setSaved] = useState(false); const busyRef = useRef(false); const dirtyRef = useRef(false); const loadedRef = useRef(false);
  useEffect(() => { let alive = true; void loadRef.current().then((next) => { if (!alive) return; if (!next) { setPhase('error'); setNotice('没有取得编程练习状态。请检查连接后重试。'); return; } dirtyRef.current = false; loadedRef.current = true; setData(next); setSource(next.source); setPhase('idle'); setNotice(null); }).catch(() => { if (alive) { setPhase('error'); setNotice('没有取得编程练习状态。请检查连接后重试。'); } }); return () => { alive = false; }; }, []);
  const reload = async () => { setPhase('loading'); setNotice(null); try { const next = await loadRef.current(); if (next) { dirtyRef.current = false; loadedRef.current = true; setData(next); setSource(next.source); setPhase('idle'); } else { setPhase('error'); setNotice('没有取得编程练习状态。请检查连接后重试。'); } } catch { setPhase('error'); setNotice('没有取得编程练习状态。请检查连接后重试。'); } };
  const persist = async () => { if (!data || !dirtyRef.current || busyRef.current) return; dirtyRef.current = false; setNotice(null); try { const next = await api.saveCodingPractice(source); if (next) { setData(next); setSaved(!dirtyRef.current); } else { setNotice('源码尚未保存；再次点击“保存源码”重试。'); if (!dirtyRef.current) dirtyRef.current = true; } } catch { setNotice('源码尚未保存；再次点击“保存源码”重试。'); if (!dirtyRef.current) dirtyRef.current = true; } };
  const compile = async () => { if (busyRef.current || !data) return; busyRef.current = true; dirtyRef.current = false; setPhase('running'); setNotice(null); setSaved(false); try { const next = await api.compileCodingPractice(source); if (next) { loadedRef.current = true; setData(next); setSource(next.source); } else { setNotice('没有取得本次运行结果。当前源码仍在编辑器中，可重试。'); } } catch { setNotice('没有取得本次运行结果。当前源码仍在编辑器中，可重试。'); } finally { busyRef.current = false; setPhase('idle'); } };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); const el = event.currentTarget; const a = el.selectionStart; const b = el.selectionEnd; setSource(source.slice(0, a) + '    ' + source.slice(b)); dirtyRef.current = true; setSaved(false); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 4; }); } };
  if (!data) return <section className="cp" aria-label="编程练习状态"><p className="cp__lead" role={phase === 'error' ? 'alert' : 'status'}>{phase === 'loading' ? '正在读取编程练习…' : notice ?? '编程练习暂时没有可用状态。'}</p>{phase === 'error' && <Button type="button" variant="secondary" className="cp__button" onClick={() => { void reload(); }}>重新读取</Button>}</section>;
  const result = data.result; const busy = phase === 'running'; const current = dirtyRef.current || source !== data.source; const compareCurrent = !!result && !current;
  return <section className="cp" aria-label="C编程练习" data-practice-phase={busy ? 'running' : result ? result.kind : 'idle'} data-practice-current={current ? 'dirty' : 'saved'}>
    <p className="cp__lead">先从题目理解要做什么，再修改源码。编译、运行和输出对照都会在同一页完成。</p>
    <section className="cp__card" aria-labelledby="cp-title">
      <header className="cp__cardhead"><span className="cp__eyebrow">C · 编程练习 01</span><h3 id="cp-title">{data.title}</h3><p className="cp__statement">{data.objective}</p></header>
      <div className="cp__editorwrap">
        <div className="cp__filebar"><span className="cp__file">{codeIcon}{data.fileName}</span><span className="cp__editstate">{busy ? '正在处理当前源码…' : saved ? '源码已保存' : current ? '当前编辑尚未运行' : '源码已保存'}</span></div>
        <label htmlFor="cp-source" style={{position:'absolute',width:'1px',height:'1px',overflow:'hidden',clipPath:'inset(50%)',whiteSpace:'nowrap'}}>C 源代码</label>
        <textarea id="cp-source" aria-label="C 源代码" value={source} readOnly={busy} onChange={(event) => { setSource(event.target.value); dirtyRef.current = true; setNotice(null); setSaved(false); }} onBlur={() => { void persist(); }} onKeyDown={onKey} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" wrap="off" dir="ltr" aria-invalid={!!(result && result.kind === 'compile' && !result.ok && !current)} aria-describedby="cp-edit-hint" />
        <div className="cp__toolbar" aria-label="源码与编译操作">
          <Button type="button" className="cp__button" variant="secondary" disabled={busy} onClick={() => { dirtyRef.current = true; void persist(); }}>{codeIcon}<span>保存源码</span></Button>
          <Button type="button" className="cp__button cp__button--primary" variant="primary" disabled={busy} aria-busy={busy} onClick={() => { void compile(); }}>{busy ? <span className="cp__spin" aria-hidden="true" /> : playIcon}<span className="cp__runlabel">{busy ? '正在编译并运行…' : '编译并运行'}</span></Button>
          <p id="cp-edit-hint" className="cp__hint">点击“编译并运行”，编译器和程序的实际输出会显示在下方。</p>
        </div>
        {notice ? <p className="cp__alert" role="alert">{notice}</p> : null}
      </div>
      <ResultPanel result={compareCurrent ? result : null} busy={busy} expected={data.expectedOutput} current={current} resultExists={!!result} />
      <Feedback result={compareCurrent ? result : null} busy={busy} current={current} resultExists={!!result} />
    </section>
    <p className="cp__footer">使用题目给出的预期输出核对程序结果；核对依据是当前已运行源码的真实输出与退出状态。</p>
  </section>;
}

function ResultPanel({ result, busy, expected, current, resultExists }: { result: CodingResult | null; busy: boolean; expected: string; current: boolean; resultExists: boolean }) {
  if (busy) return <section className="cp__result" aria-label="编译运行结果"><header className="cp__reshead"><h4>编译运行结果</h4><span className="cp__exit" role="status">正在处理当前源码…</span></header><div className="cp__io"><p className="cp__line">实际操作</p><pre>正在保存源码并调用 gcc 编译。只有编译成功后才会运行程序。</pre></div></section>;
  if (!result) return <section className="cp__result" aria-label="编译运行结果"><header className="cp__reshead"><h4>编译运行结果</h4></header><div className="cp__io"><p className="cp__line">等待第一次运行</p><pre>点击编辑器下方的“编译并运行”，这里将显示真实的编译器或程序输出。</pre></div></section>;
  const compile = result.kind === 'compile'; const outMismatch = result.stdout !== expected;
  return <section className="cp__result" aria-label="编译运行结果" data-result-kind={result.kind} data-result-ok={String(result.ok)}>
    <header className="cp__reshead"><h4>{compile ? '编译结果' : '程序运行结果'}</h4><span className={result.ok ? 'cp__exit cp__exit--ok' : 'cp__exit'}>{result.exitCode === null ? '未正常启动' : compile ? '未生成可执行文件 · 退出码 ' + result.exitCode : '程序退出码 ' + result.exitCode}</span></header>
    <div className="cp__io">
      {compile ? <><p className="cp__line">编译器诊断（gcc · stderr）</p><pre aria-label="编译器诊断">{result.stderr || result.stdout || '编译器没有返回诊断文本。'}</pre></> : <>
        <p className="cp__line">实际标准输出（stdout）</p><pre aria-label="程序标准输出">{result.stdout || '（无标准输出）'}</pre>
        {result.stderr && <><p className="cp__line">标准错误（stderr）</p><pre aria-label="程序标准错误">{result.stderr}</pre></>}
      </>}
    </div>
    {result.compiler ? <div className="cp__compiler">编译器：{result.compiler} · 观察时间：{new Date(result.observedAt).toLocaleTimeString('zh-CN', { hour12: false })}</div> : null}
    {!compile ? <section className="cp__compare" aria-label="输出比对">
      <h4>{current ? '请重新运行以核对当前源码' : outMismatch ? '实际输出与预期不一致' : '输出比对'}</h4>
      <div className="cp__checkrow"><b>预期输出</b><code>{expected}</code></div>
      {!current && <><div className="cp__checkrow"><b>实际输出</b><code>{result.stdout || '（无标准输出）'}</code></div>
      <div className="cp__checkrow"><b>逐字比较</b><span className={outMismatch ? 'cp__check cp__check--bad' : 'cp__check'}>{outMismatch ? '不一致：检查输出文本、数值和换行。' : '一致：实际标准输出与预期输出逐字相同。'}</span></div>
      <div className="cp__checkrow"><b>退出状态</b><span className={result.exitCode === 0 ? 'cp__check' : 'cp__check cp__check--bad'}>{result.exitCode === 0 ? '退出码为 0。' : result.exitCode === null ? '未取得退出码。' : '程序以非零退出码结束；即使文本一致也需继续检查。'}</span></div></>}
    </section> : result.ok ? null : <p className="cp__notice cp__notice--bad">编译未通过，还没有运行程序。请根据编译器给出的文件位置和诊断信息修改源码，再重新编译。</p>}
  </section>;
}

function Feedback({ result, busy, current, resultExists }: { result: CodingResult | null; busy: boolean; current: boolean; resultExists: boolean }) {
  // No synthetic answer or diagnosis is rendered before a real run.
  if (busy) return null;
  if (!result) return resultExists && current ? <section className="cp__guide" aria-label="下一步"><h4>修改之后，重新编译并运行</h4><p>编辑器中是更新后的源码。下面的提示只对应上一次运行；点击“编译并运行”后再核对新的输出。</p></section> : null;
  if (result.kind === 'compile') return <section className="cp__guide" aria-label="编译器提示怎么读"><h4>为什么编译失败？</h4>{result.timedOut ? <p>本次编译超时，没有生成可运行的程序。可以检查编译器的等待情况后重试。</p> : <>
    {result.stderr.includes('expected ‘;’ before ‘return’') && <><p><strong>先看提示指向的位置。</strong> gcc 在 <code>main</code> 的 <code>return</code> 前预期遇到分号，说明前一条语句没有以 <code>;</code> 结束。</p><p>在 C 语言中，语句末尾的 <code>;</code> 是语法的一部分，编译器靠它判断表达式语句在哪里结束。回到编辑器，检查 <code>printf(...)</code> 这一行的末尾。</p></>}
    <p><strong>怎样修改：</strong> 根据第一条错误检查对应行的标点，补上缺失的 <code>;</code> 后点击“编译并运行”。如果还有其他诊断，再按新结果继续修正。</p>
    <p>修改后的代码将重新编译；只有编译成功，才会运行生成的可执行文件。</p>
  </>}</section>;
  if (!result.ok && result.stdout === '' && result.exitCode !== 0) return <section className="cp__guide" aria-label="下一步"><h4>程序尚未产生可核对的输出</h4><p>先查看标准错误并确认程序的退出码。修正后重新运行，再比对实际输出与预期输出。</p></section>;
  if (result.ok) return <section className="cp__guide" aria-label="下一步"><h4>把输出、代码与题目对上</h4><p><strong>再次核对：</strong> 预期与实际的文本、数字和末尾换行一致，退出码为 <code>0</code>。此时编译运行成功。</p><p>回到源码，试着用自己的话解释：<code>21 * 2</code> 如何得到 <code>42</code>，<code>%d</code> 怎样把这个整数值放进格式串，而 <code>
</code> 表示换行。还可以尝试改变算式或格式串，重新编译运行，对照输出发生了什么变化。</p></section>;
  return <section className="cp__guide" aria-label="下一步"><h4>对照输出，找出还需要修改的地方</h4><p>程序已经运行并返回退出码，但实际输出与预期还不完全一致。逐行检查数字、文字和换行，然后修改源码，重新编译运行并再次比对。</p></section>;
}
export const codingPracticeModule: ClientModule = { manifest, components: { CodingPractice }, activate: () => {} };
export default CodingPractice;
