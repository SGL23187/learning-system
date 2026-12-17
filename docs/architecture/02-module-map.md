# 模块与数据所有权

## 依赖方向

```text
apps/desktop ──启动──▶ apps/host ──装配──▶ backend/modules/* / packages/kernel
apps/web ──▶ frontend/runtime + frontend/modules/* + ui-kit
apps/web ──本机协议──▶ apps/host（只经 @lms/protocol，不导入后台源码）
所有模块 ──▶ @lms/contracts（纯类型、Zod 模式、错误码）
```

课程项目不依赖 SGL 或任何门户。学生端默认只监听本机回环地址。

## 已落地的包

| 路径 | 包 | 职责 | 主要所有者 |
|---|---|---|---|
| `packages/contracts` | `@lms/contracts` | 插件清单、能力、课程步骤、命令结果、证据、报告、存档、显现快照与前端贡献模式 | 共享契约 |
| `packages/protocol` | `@lms/protocol` | 本机线协议、HTTP 客户端、确定性模拟宿主 | 传输 |
| `packages/kernel` | `@lms/kernel` | Cordis 插件宿主封装、版本与能力校验、真实 Fiber 装载卸载、故障隔离 | 内核 |
| `backend/modules/workspace-store` | `@lms/workspace-store` | SQLite WAL 追加日志、修订、可重建键值投影、SHA-256 内容寻址产物 | 持久化 |
| `backend/modules/diagnostics` | `@lms/diagnostics` | 有界内存系统日志、增量/级别/作用域查询、可取消健康探针与异常隔离 | 诊断 |
| `backend/modules/lessons` | `@lms/lessons` | 课程包注册、重复校验、课次装载与声明隔离；进度仍归学习引擎 | 课程目录 |
| `backend/modules/commands` | `@lms/commands` | 通用命令注册、参数模式、可用性守卫、调用幂等、长任务进度/取消与操作订阅 | 命令运行时 |
| `backend/modules/environments` | `@lms/environments` | 环境提供者注册、探测报告、能力版本选择、缺失原因与失败隔离 | 能力目录 |
| `backend/providers/test-environment` | `@lms/test-environment` | 可切换 ready/needs-setup/waiting-restart 的确定性测试提供者 | 测试适配 |
| `backend/providers/wsl` | `@lms/provider-wsl` | 只读 WSL 探测；一次性参数化命令执行、取消/超时；作用域内文件桥；可回放终端会话管理（当前管道流，未接原生 PTY/宿主）；准备计划/同意门控/重启等待协调（未接提权执行与界面） | WSL 适配 |
| `apps/host` | `@lms/host` | 第一课学习引擎、命令处理、证据与报告、存档压缩、回环 HTTP/SSE 服务 | 后台组合 |
| `courses/first-lesson` | `@lms/course-first-lesson` | 第一课起步课程包、指导、步骤、检查器引用、解锁节奏 | 课程内容 |
| `frontend/runtime` | `@lms/frontend-runtime` | 客户端连接、只读服务端投影、贡献注册、命令调用、React Provider 与插槽 | 前端内核 |
| `frontend/ui-kit` | `@lms/ui-kit` | 设计令牌、浅深色、按钮/加载/状态原语、动效减弱与可访问性 | 设计系统 |
| `frontend/modules/shell` | `@lms/frontend-shell` | 外壳、启动/连接错误、通知、主舞台与槽位 | 前端功能 |
| `frontend/modules/lesson-surface` | `@lms/frontend-lesson-surface` | 开始入口、步骤、指导、检查状态与领域命令按钮 | 前端功能 |
| `frontend/modules/command-palette` | `@lms/frontend-command-palette` | Ctrl+P 快速跳转、Ctrl+Shift+P 命令面板、触屏底部面板与命令按钮 | 前端功能 |
| `frontend/modules/archive-report` | `@lms/frontend-archive-report` | 显现后的存档导出卡片与结果反馈 | 前端功能 |
| `frontend/modules/system-logs` | `@lms/frontend-system-logs` | 按 `ui.logs` 显现的日志卡片、级别筛选、刷新、健康状态与复制诊断 | 前端功能 |
| `frontend/modules/environment-status` | `@lms/frontend-environment-status` | 按 `ui.environment` 显现的 WSL 环境卡片：状态、发行版列表、只读探测与重新检测 | 前端功能 |
| `apps/web` | `@lms/web` | 前端组合入口与 esbuild 构建、键盘路由、布局样式 | 前端应用 |
| `apps/desktop` | `@lms/desktop` | Electron 薄壳、预加载桥、原生快捷键、以独立进程启动宿主、打包脚本 | 桌面承载 |

## 数据所有权与不变量

- 工作区目录由 `WorkspaceStore` 拥有；其他模块不得直接打开 SQLite。
- 学习状态由追加事件重放：`lesson.started`、`reveal.granted`、`evidence.recorded`、`step.completed`、`lesson.completed`、`archive.exported`。
- 投影失败或重启时可从事件日志重建；产物以内容摘要寻址、先临时文件再原子改名。
- `LearningEngine` 由 Cordis 以 `system.learning-core` 插件装载，提供 `lms.learning` 服务。
- 前端只持有服务端 `SurfaceSnapshot` 只读投影；`pendingCommandIds`、面板开合等临时状态留在客户端。
- 完成判定、证据接受、显现键授予都在宿主；按钮、快捷键和手机触屏只调用同一命令。

## 渐进显现

贡献可见条件为：模块已注册、所需能力存在、显现键已授予、当前上下文可用。故障与重连入口绕过显现键。首次快照只有 `ui.lesson`，故只出现「开始第一课」；开始后授予 `ui.commands`，完成并接受证据后授予 `ui.archive`。

## 下一批模块边界

- `@lms/environments`、可控测试提供者和 WSL 只读探测已实现；课程只依赖能力名。WSL 只读探测、一次性执行与文件桥已实现并真实验证；准备操作与交互终端仍待实现。
- 终端、环境状态、系统日志是独立前端贡献模块，等待对应显现键与后台接口。
- `@lms/commands` 已接入课程引擎并经 SSE 转发 `operation` 事件；`@lms/lessons` 已用于装载主课程包。`diagnostics` 已实现宿主日志/健康接口与显现式日志面板；多课程并发学习会话仍需继续。
- SGL 门户（解析、证书、路由、会话、控制面板）属于另一仓库/另一套发布，不在此依赖图内。
