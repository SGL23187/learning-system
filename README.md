# 高级学习系统 · Operating Systems Learning

[![GitHub](https://img.shields.io/badge/GitHub-SGL23187%2Flearning-system-18344c?logo=github)](https://github.com/SGL23187/learning-system)

面向操作系统课程的交互学习工作区：**学习的过程本身就是在做实验**。它把 Linux 终端、逐步引导的课程、真实编译运行的 C 编程练习、实验状态观察与学习证据放在同一处。项目首先服务于 Windows 上的 WSL 用户态环境；先带学习者把环境准备好，再逐步进入进程、文件、系统调用和 CPU 时间等主题。

> **项目源码已经上传到这个公开仓库。** 你可以直接访问 [github.com/SGL23187/learning-system](https://github.com/SGL23187/learning-system)，需要时克隆到本地：
>
> ```bash
> git clone https://github.com/SGL23187/learning-system.git
> cd learning-system
> ```

本仓库的默认分支为 `main`。公开的是源代码、构建脚本、测试和课程内容，不分发本地学习数据或含个人配置的构建产物。

## 学习如何发生：从一次编译失败到成功运行

课程不只要求学习者提交一个最终答案。以 **C 编程练习 01** 为例：学习者在单独的活动栏入口中修改一小段 C 代码，点击「编译并运行」，查看真实 gcc 或程序输出，对照预期结果，再理解代码为什么有效。

初始源码已经实现整数乘法，但在 `printf` 语句后缺少分号。学习者在自己的电脑上按以下闭环完成练习：

1. 阅读题目和编辑器里的源码，点击「编译并运行」。
2. gcc 在真实 WSL Linux 环境中编译失败，界面显示退出码、实际诊断和缺失分号的位置；此时不会运行程序。学习者据此认识 C 语句结束符，以及编译器怎样依据语法定位错误。
3. 按提示回到编辑器补上 `;`，再次点击「编译并运行」。编译通过后运行真实产物，显示 stdout、stderr、退出码。
4. 将实际输出与题目给出的预期输出逐字比较，核对退出码是否为 `0`；成功后再解释乘法、`%d` 格式化和 `\n` 换行。

### 实拍：第一次运行的编译错误

![编辑器显示缺少分号的源码，下方是真实 gcc 编译错误](docs/screenshots/compile-error.png)

此处源码的第 6 行以 `printf("answer=%d\\n", answer)` 结束，没有分号。gcc 的退出码为 `1`，诊断指出在 `return` 前预期遇到 `;`：

```text
<stdin>: In function ‘main’:
<stdin>:6:34: error: expected ‘;’ before ‘return’
```

这些提示由编译器的实际输出呈现。原始 stderr 还含 WSL 的 localhost 代理警告，它是环境诊断，不是这个 C 程序的错误。

### 实拍：补上分号后编译并运行成功

![补上分号后，真实程序输出 answer=42，界面显示输出与预期逐字一致及退出码 0](docs/screenshots/success-output.png)

修改只发生在 `printf` 语句的末尾。C 的语句由分号结束，编译器据此把一条语句与下一条语句分开。再次编译成功后实际运行生成的程序，退出码 `0`，标准输出为 `answer=42` 加换行，与题目给出的预期相同。界面在此之后解释算式与格式串的作用，供学习者继续理解和改试。

这两张图片来自本仓库实际运行后的工作区，不是效果示意图。配套的 [源码](docs/c-demo/answer.c)、[实际运行摘要](docs/c-demo/run-evidence.json) 与 [截图采集脚本](docs/proof/capture.ts) 可在仓库里查看 [演示工作区](docs/c-demo/) 和 [截图与完整原始交互记录](docs/proof/interaction-record.json)。运行时截图保存在本地，仓库不依赖教师个人机器或其固定数据路径。

## 课程体验的组成

| 页面 / 模块 | 作用 |
| --- | --- |
| 学习 | 先完成第一课的准备步骤。课程按当前进度显现所需资源；失败时才给出与本次实际结果对应的教学。 |
| 终端 | 在 WSL 环境准备后连接，执行普通 Linux 命令；展开/收起及显示设置可调。 |
| 练习 | 当前为独立的 C 编程练习。源码保存到课程工作区的 `coding/`，调用 WSL 中真实的 gcc；编译失败、成功运行和正确输出是不同状态。提示只在运行后出现。 |
| 实验 | 当前学习过程的只读观察板，显示步骤焦点、实际工作目录、工具版本/可用性与运行中操作的真实消息。工具「可用」不等于已经连接了调试目标。 |
| 环境 | 既有 WSL 的核查、环境报告与诊断日志，保留最近成功结果。 |
| 设置 / 命令面板 | 设置提供终端高度等可持久保存的显示选项；常用操作可由界面或键盘触发。 |
| 证据归档 | 已完成的实验与记录可以导出，保留真实输出、说明或源码；这是学习过程的材料，不是只有汇总分数。 |

第一课从检查这台 Windows 是否有可用的 WSL 组件与发行版开始，成功后在 Ubuntu 等真实用户态中运行首条命令，读出内核、发行版和当前用户。已有环境准备好之后，编程练习仍会进一步验证编译器是否存在，并实际传递源码、编译、运行；没有把编译器调用结果硬编码成示例。

## 运行方式

### 从公开仓库使用源码

要求 Windows 10/11、WSL 与可供使用的 Linux 发行版（开发机使用 Ubuntu-24.04 和 gcc 13.3；其他发行版名称尚未作为编译演示的自动选择目标实测）、Node.js 22+（CI 使用 Node 24）、pnpm 11（仓库声明 11.7.0）与 Git。

```bash
git clone https://github.com/SGL23187/learning-system.git
cd learning-system
pnpm install
pnpm build
pnpm start
```

`pnpm start` 启动 Electron 桌面壳；首次只显示「开始第一课」，开始后可在活动栏选择练习。Linux 环境也可运行宿主和测试；目前真实 C 编译运行以 Windows 宿主调用 WSL 为主要交付路径，其他组合的运行情况见下方边界。

如果本机已有发布压缩包，可解压后直接运行 `LearningSystem.exe`；**Git 仓库以可复现的源码为主**，生成物与学习数据不随提交发布。项目不含需要预置的账户或数据库，首次运行会在自己的用户环境建立状态。

### 开发与检查

```bash
pnpm typecheck
pnpm exec vitest run backend/modules/practice/src/practice.test.ts
pnpm test
pnpm build
pnpm exec tsx docs/proof/capture.ts docs/proof/reproduced
```

演示命令用当前构建、全新临时工作区和独立浏览器存档实际交互；需要本机有 Chrome 或 Edge 及能编译 C 的 WSL。仓库目录结构、前后端边界与扩展指南见 [架构模块图](docs/architecture/02-module-map.md)。

## 项目结构与当前范围

- `apps/`：Electron 壳、组合宿主和浏览器前端入口。
- `packages/`：契约、线协议、内核与工具基础；TypeScript、React、Node.js、SQLite 与 WSL。
- `backend/`：工作区、课程、命令、实验室、观察和 C 编程练习。编译练习只写其课程工作区中的 `coding/` 文件，不使用 shell 拼装源码，也不更改其它实验分数。
- `courses/`、`frontend/`：课程包与功能贡献；未知扩展默认不越权显现。
- `docs/`：架构、C 演示源码/输出和两张实拍图。

当前边界：项目仍在持续完善；没有在这份公开仓库中附带 Windows 安装包，已存在的 C 编译路径聚焦 Linux/WSL 与 gcc。论文或学习报告中的实践范围以仓库内留存的实际运行记录为准，不把功能名当作全部环境与长期稳定性的保证。自动测试覆盖了初始缺分号、编译失败不运行、退出码与逐字输出比对、持久化和超时等情况；提交的演示图对应的是一次实际运行的 WSL gcc 编译与执行。
