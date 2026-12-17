import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, TouchEvent as ReactTouchEvent } from 'react';
import { createPortal } from 'react-dom';
import type { ClientModule, ModuleComponentProps } from '@lms/frontend-runtime/react';
import { getTerminalPreferences, setTerminalPreferences, closeTerminalSettings, type TerminalPreferences } from '@lms/frontend-terminal';
import { Button, Pill } from '@lms/ui-kit';
/** The same persisted preferences the terminal reads. No private host data or credentials live here. */
type TerminalSettings = TerminalPreferences;
function load(): TerminalSettings { return getTerminalPreferences(); }
// Writes go through setTerminalPreferences, owned by the terminal so its size and persistence match the menu.
function loadReading(): { textOnly: boolean; compact: boolean } { try { const value = JSON.parse(localStorage.getItem('lms.view.reading') ?? 'null'); return { textOnly: value?.textOnly === true, compact: value?.compact === true }; } catch { return { textOnly: false, compact: false }; } }
function closeSettings() { if (window.location.hash === '#settings') history.replaceState(null, '', window.location.pathname + window.location.search); window.dispatchEvent(new CustomEvent('lms:settings-close')); }
function ToggleRow({ label, note, pressed, onChange }: { label: string; note: string; pressed: boolean; onChange: () => void }) {
  return <div className="lms-setting-row"><div><strong>{label}</strong><p>{note}</p></div><button type="button" role="switch" aria-checked={pressed} className={`lms-switch ${pressed ? 'is-on' : ''}`} aria-label={label} onClick={onChange}><span /></button></div>;
}
export function SettingsPanel({ client, surface }: ModuleComponentProps) {
  const [open, setOpen] = useState(() => window.location.hash === '#settings'); const [workspace, setWorkspace] = useState<string>(() => 'learn'); const [look, setLook] = useState<TerminalSettings>(load); const [textOnly, setTextOnly] = useState(() => loadReading().textOnly); const [compact, setCompact] = useState(() => loadReading().compact);
  const [showShortcuts, setShowShortcuts] = useState(false); const [resetStatus, setResetStatus] = useState('');
  const [archiveReceipt, setArchiveReceipt] = useState<{ filename: string; sha256: string; size: number; downloadUrl: string } | null>(null); const launchedAt = useRef(new Map<string, number>()); const dialogRef = useRef<HTMLDivElement>(null); const closeRef = useRef<HTMLButtonElement>(null);
  const terminalShown = Boolean(surface.contributions.some((item) => item.slot === 'terminal-dock'));
  const started = ['in_progress', 'completed'].includes(surface.lesson?.status ?? surface.lessonCatalog[0]?.status ?? 'not_started');
  useEffect(() => { setLook(load()); }, [open]);
  useEffect(() => { const sync = () => setWorkspace(document.querySelector('.web-shell')?.getAttribute('data-workspace-active') ?? 'learn'); sync(); const watcher = new MutationObserver(sync); const frame = document.querySelector('.web-shell'); if (frame) watcher.observe(frame, { attributes: true, attributeFilter: ['data-workspace-active'] }); return () => watcher.disconnect(); }, []);
  useEffect(() => {
    const openSettings = () => setOpen(true);
    const fromHash = () => { if (window.location.hash === '#settings') setOpen(true); };
    const closed = () => setOpen(false);
    window.addEventListener('lms:open-settings', openSettings); window.addEventListener('lms:settings-close', closed); window.addEventListener('hashchange', fromHash);
    return () => { window.removeEventListener('lms:open-settings', openSettings); window.removeEventListener('lms:settings-close', closed); window.removeEventListener('hashchange', fromHash); };
  }, []);
  useEffect(() => { document.documentElement.dataset.lmsTextOnly = textOnly ? 'true' : 'false'; document.documentElement.dataset.lmsCompact = compact ? 'true' : 'false'; try { localStorage.setItem('lms.view.reading', JSON.stringify({ textOnly, compact })); } catch { /* optional browser storage */ } }, [textOnly, compact]);
  useEffect(() => {
    if (!open) return; const previous = document.activeElement as HTMLElement | null;
    // Modal keyboard scope: Escape closes here, but only while the settings dialog is actually open.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); closeSettings(); return; }
      if (event.key !== 'Tab') return;
      // aria-modal: Tab and Shift+Tab cycle through the dialog's visible, enabled controls only.
      const dialog = dialogRef.current; if (!dialog) return;
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]')).filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true' && el.tabIndex >= 0 && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden');
      if (controls.length === 0) { event.preventDefault(); dialog.focus(); return; }
      const current = document.activeElement as HTMLElement | null; const position = current ? controls.indexOf(current) : -1;
      const next = event.shiftKey ? (position <= 0 ? controls[controls.length - 1]! : controls[position - 1]!) : (position < 0 || position === controls.length - 1 ? controls[0]! : controls[position + 1]!);
      event.preventDefault(); next.focus();
    };
    document.addEventListener('keydown', onKey, true);
    const frame = requestAnimationFrame(() => closeRef.current?.focus());
    return () => { cancelAnimationFrame(frame); document.removeEventListener('keydown', onKey, true); previous?.focus?.(); };
  }, [open]);
  const update = (patch: Partial<TerminalSettings>) => { setTerminalPreferences(patch); setLook(getTerminalPreferences()); };
  const toggleTerminal = () => window.dispatchEvent(new CustomEvent('lms:terminal-shortcut'));
  const clearWorkspaceView = () => { const message = '只清除此浏览器的显示偏好与临时界面状态，不删除课程进度、证据、存档或服务器会话。'; if (!window.confirm(message)) { setResetStatus('已保留当前显示偏好。'); return; } try { localStorage.removeItem('lms.terminal.preferences'); localStorage.removeItem('lms.view.reading'); sessionStorage.removeItem('lms.view.dismissed'); } catch { /* reset can only be partial if storage is unavailable */ } closeTerminalSettings(); setTextOnly(false); setCompact(false); setLook(load()); setResetStatus('已清除此浏览器的显示偏好；学习记录保留。'); };
  // Launch a top-level attachment navigation for a real, server-issued capability. This is safe
  // after async generation and in a real touch handler, unlike a programmatic anchor .click().
  const launchArchive = (url: string | undefined): boolean => {
    if (!url || !/^\/api\/archive-exports\/[a-f0-9]{64}$/.test(url)) return false;
    // Deduplicate the same capability for a short double-click/touch interval; a newly exported archive has a fresh URL and starts at once.
    const now = Date.now(); if (now - (launchedAt.current.get(url) ?? 0) < 1200) return false; launchedAt.current.set(url, now);
    window.location.assign(url); return true;
  };
  const exportArchive = () => {
    const command = surface.commands.find((item) => item.id === 'archive.export');
    if (!command?.available) { setResetStatus(command?.unavailableReason ?? '完成当前课程后可导出学习存档。'); return; }
    if (client.getState().pendingCommandIds.includes('archive.export')) return;
    setArchiveReceipt(null); setResetStatus('正在生成学习存档…');
    void client.run('archive.export').then((ok) => {
      if (!ok) { setResetStatus(client.getState().lastCommandError ?? '生成学习存档失败，请查看系统状态后重试。'); return; }
      const value = client.getState().lastCommandResult as Partial<{ filename: string; sha256: string; size: number; downloadUrl: string }> | null;
      if (value && typeof value.filename === 'string' && typeof value.sha256 === 'string' && typeof value.size === 'number' && typeof value.downloadUrl === 'string' && /^\/api\/archive-exports\/[a-f0-9]{64}$/.test(value.downloadUrl)) {
        setArchiveReceipt({ filename: value.filename, sha256: value.sha256, size: value.size, downloadUrl: value.downloadUrl });
        const launched = launchArchive(value.downloadUrl);
        setResetStatus(`学习存档已生成：${value.filename}（${value.size} 字节）${launched ? '，已开始下载。' : '，请点击下方下载按钮获取文件。'}`);
      } else {
        const latest = client.getState().surface?.notices.find((n) => n.id === 'notice.last-export');
        setResetStatus(latest?.message ?? '学习存档已生成，可在存档区重新导出下载。');
      }
    }).catch(() => setResetStatus('暂时没能生成学习存档，请稍后重试。'));
  };
  const downloadArchive = (event?: ReactMouseEvent<HTMLButtonElement> | ReactTouchEvent<HTMLButtonElement>) => {
    event?.preventDefault(); if (!archiveReceipt) return;
    if (!launchArchive(archiveReceipt.downloadUrl)) {
      // A second click while the first download is still being launched is already handled; after the dedupe window, retry is allowed.
      const now = Date.now(); if (now - (launchedAt.current.get(archiveReceipt.downloadUrl) ?? 0) >= 1200) setResetStatus('暂时没能开始下载，请点击下载按钮重试。');
    }
  };
  return <>
    <div className="lms-chrome" aria-hidden={open ? true : undefined} {...(open ? ({ inert: '' } as unknown as { inert?: boolean }) : {})}>
    <nav className="lms-topnav" aria-label="主要导航">
      {!started ? <span className="lms-nav-item lms-nav-item--brand" aria-current="page"><span aria-hidden="true" className="lms-brand-glyph">OS</span><span className="lms-brand-copy"><strong>开始学习</strong><small>高级学习系统</small></span></span> : <>
        <button type="button" className={`lms-nav-item ${workspace === 'learn' ? 'is-current' : ''}`} aria-pressed={workspace === 'learn'} onClick={() => { closeSettings(); window.dispatchEvent(new CustomEvent('lms:navigate', { detail: { id: 'lesson.one.current' } })); }}><span aria-hidden="true" className="lms-nav-glyph">▤</span>学习</button>
        {surface.contributions.some((item) => item.moduleId === 'frontend.lab-workbench') && <button type="button" className={`lms-nav-item ${workspace === 'lab' ? 'is-current' : ''}`} aria-pressed={workspace === 'lab'} onClick={() => { closeSettings(); window.dispatchEvent(new CustomEvent('lms:navigate', { detail: { id: 'lab.workbench' } })); }}><span aria-hidden="true" className="lms-nav-glyph">◈</span>实验</button>}
        <button type="button" className={`lms-nav-item ${workspace === 'environment' ? 'is-current' : ''}`} aria-pressed={workspace === 'environment'} onClick={() => { closeSettings(); window.dispatchEvent(new CustomEvent('lms:navigate', { detail: { id: 'environment.console' } })); }}><span aria-hidden="true" className="lms-nav-glyph">⬡</span>环境</button>
      </>}
      <button type="button" className="lms-nav-item lms-nav-item--settings" aria-label="打开设置" aria-haspopup="dialog" onClick={() => setOpen(true)}><span aria-hidden="true">⚙</span>设置</button>
    </nav>
    </div>
    {open && createPortal(<div className="lms-settings-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeSettings(); }}>
      <div ref={dialogRef} className="lms-settings" role="dialog" aria-modal="true" aria-labelledby="lms-settings-title" aria-describedby="lms-settings-desc" tabIndex={-1}><span id="lms-settings-desc" className="ui-visually-hidden">终端显示、字号、快捷键、阅读显示与学习数据设置。按 Esc 关闭。</span>
        <header className="lms-settings__head"><div><span className="labw-eyebrow">偏好与帮助</span><h2 id="lms-settings-title">设置</h2></div><button ref={closeRef} type="button" className="lms-settings__close" aria-label="关闭设置" onClick={closeSettings}>×</button></header>
        <div className="lms-settings__body">
          <section className="lms-settings__section" aria-labelledby="settings-terminal"><h3 id="settings-terminal">终端</h3>
            {!terminalShown && <p className="lms-setting-note">开始第一课后显示终端。</p>}
            <div className="lms-setting-row"><div><strong>显示终端</strong><p>Ctrl + `（Mac ⌘ + `）可随时展开或收起终端，输入命令时也有效。</p></div><button type="button" className="ui-button ui-button--secondary lms-small-button" disabled={!terminalShown} onClick={toggleTerminal}>{terminalShown ? '收起 / 展开' : '暂未开始'}</button></div>
            <div className="lms-setting-row"><label htmlFor="lms-terminal-size"><strong>终端字号</strong><output htmlFor="lms-terminal-size">{look.fontSize} px</output></label><input id="lms-terminal-size" type="range" min="11" max="20" step="1" value={look.fontSize} disabled={!terminalShown} onChange={(event) => update({ fontSize: Number(event.target.value) })} /></div>
            <label className="lms-setting-field" htmlFor="lms-terminal-height"><span>终端高度</span><select id="lms-terminal-height" value={look.height} disabled={!terminalShown} onChange={(event) => update({ height: event.target.value as TerminalSettings['height'] })}><option value="compact">紧凑</option><option value="standard">标准</option><option value="tall">加高（满高）</option></select></label>
            <p className="lms-setting-note">字号和高度保存在此浏览器，刷新后保留。</p>
          </section>
          <section className="lms-settings__section" aria-labelledby="settings-display"><h3 id="settings-display">阅读与界面</h3>
            <div className="lms-setting-row"><div><strong>减少视觉效果</strong><p>弱化背景、阴影和动画，让正文更清晰。</p></div><button type="button" role="switch" aria-checked={textOnly} className={`lms-switch ${textOnly ? 'is-on' : ''}`} aria-label="减少视觉效果" onClick={() => setTextOnly(!textOnly)}><span /></button></div>
            <div className="lms-setting-row"><div><strong>紧凑间距</strong><p>缩小页面间距，在一屏内看到更多内容。</p></div><button type="button" role="switch" aria-checked={compact} className={`lms-switch ${compact ? 'is-on' : ''}`} aria-label="紧凑间距" onClick={() => setCompact(!compact)}><span /></button></div>
          </section>
          <section className="lms-settings__section" aria-labelledby="settings-shortcuts"><h3 id="settings-shortcuts">键盘快捷键</h3>
            <button type="button" className="lms-settings__disclosure" aria-expanded={showShortcuts} onClick={() => setShowShortcuts(!showShortcuts)}>查看快捷键 <span aria-hidden="true">⌨</span></button>
            {showShortcuts && <dl className="lms-shortcuts"><div><dt><kbd>Ctrl</kbd> + <kbd>`</kbd></dt><dd>展开 / 收起终端</dd></div><div><dt><kbd>Esc</kbd></dt><dd>输入命令时收起终端；关闭当前菜单</dd></div><div><dt><kbd>Ctrl</kbd> + <kbd>P</kbd></dt><dd>快速跳转到课程里的位置</dd></div><div><dt><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd></dt><dd>命令面板</dd></div><div><dt><kbd>↑</kbd> / <kbd>↓</kbd></dt><dd>在工作区活动间移动</dd></div></dl>}
          </section>
          <section className="lms-settings__section" aria-labelledby="settings-data"><h3 id="settings-data">学习数据与帮助</h3>
            <div className="lms-settings__actions"><Button type="button" variant="secondary" onClick={exportArchive}>导出学习存档</Button><Button type="button" variant="ghost" onClick={() => void client.diagnostics().then((data) => { setResetStatus(`系统状态：${data.health.ok ? '正常' : '需要检查'}，显示 ${data.entries.length} 条最近日志用于排障。`); }).catch(() => setResetStatus('暂时没能读取系统状态，请稍后重试。'))}>检查系统状态</Button><Button type="button" variant="ghost" onClick={clearWorkspaceView}>清除显示偏好</Button></div>
            <p className="lms-setting-note">学习进度、证据和存档由学习宿主保存。</p>
            {archiveReceipt && <div className="lms-archive-receipt"><Button type="button" variant="primary" onClick={downloadArchive} onTouchEnd={downloadArchive}>下载学习存档 ZIP</Button><span>若未保存，可点击下载；重新导出会生成新文件。</span></div>}
            {resetStatus && <p className="lms-setting-feedback" role="status">{resetStatus}</p>}
          </section>
        </div>
        <footer className="lms-settings__foot"><span>设置会立即生效</span><Button type="button" variant="primary" onClick={closeSettings}>完成</Button></footer>
      </div></div>, document.body)}
  </>;
}
export const settingsTopbarContribution = { id: 'settings.topbar', moduleId: 'frontend.settings', slot: 'top-navigation' as const, componentKey: 'TopNavSettings', order: 5 };
const manifest = { schemaVersion: 1 as const, id: 'frontend.settings', version: '1.0.0', title: '基本菜单与设置', engineRange: '^0.1.0', requiresCapabilities: [], contributions: [settingsTopbarContribution] };
/** The top navigation is always present in the browser shell; it needs no course reveal key. */
export const settingsModule: ClientModule = { manifest, components: { TopNavSettings: SettingsPanel }, activate(client) {
  const offSettings = client.registerLocalCommand('settings.open', () => { window.dispatchEvent(new CustomEvent('lms:open-settings')); });
  return () => { offSettings(); };
} };
export default settingsModule;
