import { coursePackManifestSchema, type CoursePackManifest, type LessonDefinition } from '@lms/contracts';
/** First real lesson: replace the old VMware/openEuler ISO preparation with a guided WSL Linux workspace. */
export const firstLesson: LessonDefinition = {
  id: 'lesson.one', version: '0.2.0', title: '第一课 · 在 WSL 中准备 Linux 环境',
  summary: '过去第一课要在图形界面里安装虚拟机、导入镜像并配置网络；现在先让 Windows 提供 WSL，再在 Linux 里执行一条自己的命令。',
  requires: [], initialUnlock: ['ui.lesson'],
  steps: [{
    id: 'step.wsl-ready', title: '让 WSL 成为你的 Linux 实验室',
    objective: '确认这台 Windows 已经有可用的 WSL 组件和一个 Linux 发行版。',
    guidance: '虚拟机软件需要单独安装、导入磁盘镜像并配置虚拟网络。WSL 则把 Linux 环境直接接到 Windows 上：它仍然是一套真实的 Linux 用户态与系统调用环境，但由 Windows 统一提供虚拟化与内核支持，启动和管理都更轻量。\n\n点击下方「检查这一步」，查看这台电脑的准备结果。',
    requires: [], allowedCommands: ['lesson.check'],
    checks: [{ id: 'check.wsl', title: 'WSL 组件与 Linux 发行版已经就绪', checker: 'wsl.ready', params: {}, producesKind: 'environment.observation', description: '只读探测并保存环境报告；选择 openEuler 优先，否则选择第一个可用的普通发行版。' }],
    evidencePolicy: { requiredKinds: ['environment.observation'], minCount: 1 },
    unlockOnEnter: ['ui.commands', 'ui.environment', 'ui.terminal'], unlockOnComplete: [], recoveryHint: '未安装或尚未重启时，按指导完成 Windows 的准备，然后重新检查；学习记录保持原样。'
  }, {
    id: 'step.first-command', title: '在 Linux 里运行第一条命令',
    objective: '把一条只读命令送进这台电脑可用的 Linux 发行版，并读懂它返回的系统信息。',
    guidance: '点击「检查这一步」，学习系统会自动使用这台电脑已就绪的 Linux 发行版，在其用户态中运行一段只读问候命令，读出内核版本、系统名称与当前用户，再把真实输出保存成命令证据。\n\n观察输出：`uname` 报告的是 Linux 内核，`/etc/os-release` 描述的是发行版用户态。这也是 WSL 与完整独立虚拟机的一处重要区别——机器共享底层内核，但发行版的用户态仍然独立运行。',
    requires: [], unlockOnEnter: [], allowedCommands: ['lesson.check'],
    checks: [{ id: 'check.first-command', title: 'Linux 命令返回了可核对的实际输出', checker: 'wsl.first-command', params: {}, producesKind: 'command.output', description: '在选中的 WSL 发行版中执行只读问候命令，将标准输出和退出码附入证据。' }],
    evidencePolicy: { requiredKinds: ['command.output'], minCount: 1 },
    unlockOnComplete: ['ui.archive', 'ui.logs'], recoveryHint: '如果命令超时或发行版尚未初始化，先按发行版提示完成首次启动，再回到这里重试。'
  }],
};
export const firstLessonCoursePack: CoursePackManifest = coursePackManifestSchema.parse({ schemaVersion: 1, id: 'course.first-lesson', version: '0.2.0', title: '高级学习系统 · 第一课', description: '第一课以 WSL 替代传统虚拟机安装准备，只包含这一课；后续课程各自作为课程包加入。', requires: [], lessons: [firstLesson] });
