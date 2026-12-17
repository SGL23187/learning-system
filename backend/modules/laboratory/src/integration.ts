import type { CommandContext, CommandRuntime } from '@lms/commands';
import type { LaboratoryRuntime } from './index.ts';

const str = (args: Record<string, unknown>, key: string): string => { const value = args[key]; if (typeof value !== 'string' || !value.trim()) throw new Error('缺少参数：' + key); return value; };
const payloadOf = (args: Record<string, unknown>): Record<string, unknown> => args.payload && typeof args.payload === 'object' && !Array.isArray(args.payload) ? args.payload as Record<string, unknown> : {};

/** Minimal adapter for apps/host: registers lab.* commands on the existing CommandRuntime. The caller owns reveal keys (ui.lab) and SSE push via onChanged. */
export function registerLaboratoryCommands(runtime: LaboratoryRuntime, commands: CommandRuntime, onChanged: () => void): () => void {
  const run = async (ctx: CommandContext, label: string, task: () => unknown | Promise<unknown>): Promise<unknown> => { ctx.report({ completed: 0, total: 1, label }, label); try { const result = await task(); ctx.report({ completed: 1, total: 1, label: '已完成' }, label.replace('正在', '已完成')); return result; } finally { onChanged(); } };
  const disposers = [
    commands.register({ descriptor: { id: 'lab.select', title: '查看实验', description: '切换到指定实验的投影，不改变学习进度。', category: 'lab', revealKey: 'ui.lab', destructive: false }, handler: (args, ctx) => run(ctx, '正在读取实验安排', () => runtime.select(str(args, 'labId'))) }),
    commands.register({ descriptor: { id: 'lab.start', title: '开始实验', description: '创建独立尝试、准备故障夹具并进入第一个真实任务。', category: 'lab', revealKey: 'ui.lab', destructive: false }, handler: (args, ctx) => run(ctx, '正在准备实验环境', () => runtime.start(str(args, 'labId'), typeof args.learnerName === 'string' ? args.learnerName : undefined)) }),
    commands.register({ descriptor: { id: 'lab.submit', title: '提交并验证当前任务', description: '在后台评分文本作答、运行命令或在真实环境中测试代码。', category: 'lab', revealKey: 'ui.lab', destructive: false }, handler: (args, ctx) => run(ctx, '正在验证并保存证据', () => runtime.submit(str(args, 'labId'), str(args, 'activityId'), payloadOf(args))) }),
    commands.register({ descriptor: { id: 'lab.observe', title: '运行诊断观察命令', description: '在故障夹具目录执行指定的只读观察命令并记录输出。', category: 'lab', revealKey: 'ui.lab', destructive: false }, handler: (args, ctx) => run(ctx, '正在观察故障现场', () => runtime.observe(str(args, 'labId'), str(args, 'activityId'), str(args, 'commandId'))) }),
    commands.register({ descriptor: { id: 'lab.experiment', title: '运行真实探究实验', description: '在隔离的 WSL Python 进程中运行所选实验方案并记录实际测量值。', category: 'lab', revealKey: 'ui.lab', destructive: false }, handler: (args, ctx) => run(ctx, '正在采集真实测量数据', () => runtime.runExperiment(str(args, 'labId'), str(args, 'activityId'), str(args, 'optionId'))) }),
    commands.register({ descriptor: { id: 'lab.reset', title: '重置当前实验', description: '清除当前尝试进度与故障夹具，历史证据仍保留在追加日志中。', category: 'lab', revealKey: 'ui.lab', destructive: true }, handler: (args, ctx) => run(ctx, '正在重置实验', () => runtime.reset(str(args, 'labId'))) }),
    commands.register({ descriptor: { id: 'lab.export', title: '导出实验学习档案', description: '把已完成实验的报告、证据、代码与真实输出打包为可校验的 ZIP。', category: 'lab', revealKey: 'ui.lab', destructive: false }, handler: (args, ctx) => run(ctx, '正在生成实验档案', () => runtime.export(str(args, 'labId'))) }),
    commands.register({ descriptor: { id: 'teacher.review', title: '教师复核解释与报告', description: '教师阅读学生提交的解释/报告后决定通过并计分，或退回修改；确定性命令与代码分数不经过此命令。', category: 'teacher', revealKey: 'ui.teacher', destructive: false }, handler: (args, ctx) => { const verdict = str(args, 'verdict'); if (verdict !== 'approved' && verdict !== 'rejected') throw new Error('复核结论必须为 approved 或 rejected'); return run(ctx, verdict === 'approved' ? '正在记录教师复核通过' : '正在记录教师退回复核', () => runtime.review(str(args, 'labId'), str(args, 'activityId'), verdict, typeof args.comment === 'string' ? args.comment : '', typeof args.reviewer === 'string' ? args.reviewer : '本机教师')); } }),
  ]; return () => { for (const dispose of disposers) dispose(); };
}

export const LAB_REVEAL_KEYS = ['ui.lab', 'ui.teacher'] as const;
