/** WSL failure wording shared by the host check result and the explicitly operated environment panel. */
export type WslFailureKind = 'missing-wsl' | 'wsl-not-ready' | 'no-distribution' | 'no-usable-distribution';
const DISTRO_ONLY_STEPS = [
  '1. 打开 PowerShell 或终端（若提示权限不足，请以管理员身份重试）。',
  '2. 运行：wsl --install -d Ubuntu-24.04 --no-launch',
  '3. 初始化发行版：打开开始菜单中的 Ubuntu 24.04，按提示设置用户名和密码，看到 Linux 命令提示符后完成首次初始化。',
  '4. 回到这里点击「检查这一步」重新检查。',
];
/** Install teaching is chosen only from a failed real observation, and never included after a successful check. */
export function wslRecoveryGuidance(kind: WslFailureKind): string {
  if (kind === 'missing-wsl') return [
    '安装教学 · 这台电脑缺少 WSL：',
    '1. 在开始菜单搜索「PowerShell」或「终端」，右键选择「以管理员身份运行」。',
    '2. 在管理员窗口运行：wsl --install --no-distribution',
    '3. 按屏幕提示重启 Windows（如果提示重启）。',
    '4. 重启后，在 PowerShell 或终端运行：wsl --install -d Ubuntu-24.04 --no-launch',
    '5. 初始化发行版：打开开始菜单中的 Ubuntu 24.04，按提示设置用户名和密码，看到 Linux 命令提示符后完成首次初始化。',
    '6. 回到这里点击「检查这一步」重新检查。',
  ].join('\n');
  if (kind === 'wsl-not-ready') return [
    '安装教学 · WSL 组件还需启用或更新：',
    '1. 在开始菜单搜索「PowerShell」或「终端」，右键选择「以管理员身份运行」。',
    '2. 在管理员窗口运行：wsl --install --no-distribution',
    '3. 按屏幕提示重启 Windows（如果提示重启）。',
    '4. 重启后，在 PowerShell 或终端运行：wsl --install -d Ubuntu-24.04 --no-launch',
    '5. 初始化发行版：打开开始菜单中的 Ubuntu 24.04，按提示设置用户名和密码，看到 Linux 命令提示符后完成首次初始化。',
    '6. 回到这里点击「检查这一步」重新检查。',
  ].join('\n');
  if (kind === 'no-usable-distribution') return [
    '安装教学 · WSL 已安装，接下来只为 Linux 实验室准备一个可用的发行版：',
    ...DISTRO_ONLY_STEPS,
    '如果上面显示某个已注册发行版损坏或找不到虚拟磁盘，先修复它；也可以只处理这个损坏的发行版，再安装或初始化一个可用发行版（如 Ubuntu-24.04）。',
  ].join('\n');
  return [
    '安装教学 · WSL 已安装，仅缺少 Linux 发行版：',
    ...DISTRO_ONLY_STEPS,
  ].join('\n');
}
export function wslFailureKind(report: { state: string; details?: Record<string, unknown> }): WslFailureKind | null {
  if (report.state !== 'unavailable' && report.state !== 'needs-setup') return null;
  const details = report.details ?? {}; const reason = typeof details.reason === 'string' ? details.reason : ''; const stage = typeof details.stage === 'string' ? details.stage : '';
  if (report.state === 'unavailable' || reason === 'command-not-found') return 'missing-wsl';
  if (stage === 'status') return 'wsl-not-ready';
  if (reason === 'no-distribution' || details.listConfirmedAbsent === true) return 'no-distribution';
  if (Array.isArray(details.distributions) && details.distributions.length === 0) return 'no-distribution';
  if (stage === 'list' && details.exitCode === 0) return 'no-distribution';
  return 'wsl-not-ready';
}
/** Only failed observations produce a tutorial. Ready / unknown / retryable timeout results return null. */
export function wslFailureGuidance(report: { state: string; details?: Record<string, unknown> }): string | null {
  const kind = wslFailureKind(report); return kind ? wslRecoveryGuidance(kind) : null;
}
/** Real stage / command / exit status / stdout / stderr from the observation, with no stack or synthetic text. */
export function observedWslLines(details: Record<string, unknown>): string[] {
  const lines: string[] = [];
  const stage = typeof details.stage === 'string' ? details.stage : '';
  const stageLabel: Record<string, string> = { status: '检查 WSL 状态', list: '读取已安装的发行版列表', launch: '尝试启动发行版' };
  if (stage) lines.push(`阶段：${stageLabel[stage] ?? stage}`);
  if (typeof details.command === 'string' && details.command) lines.push(`$ ${details.command}`);
  if (typeof details.stdout === 'string' && details.stdout.trim()) lines.push(`标准输出（stdout）：\n${details.stdout.trim()}`);
  if (typeof details.stderr === 'string' && details.stderr.trim()) lines.push(`标准错误（stderr）：\n${details.stderr.trim()}`);
  if (typeof details.errorCode === 'string' && details.errorCode) lines.push(`错误代码：${details.errorCode}`);
  if ('exitCode' in details && details.exitCode !== undefined) lines.push(`退出码：${details.exitCode === null ? '无（命令未启动）' : String(details.exitCode)}`);
  return lines;
}
