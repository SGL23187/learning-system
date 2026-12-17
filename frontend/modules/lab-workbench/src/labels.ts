import type { LabActivityKind, LabActivityStatus, LabKind, LabPhase, LabRoute, LabStatus } from '@lms/contracts';

export const LAB_KIND_LABELS: Record<LabKind, string> = { guided: '观察验证', flipped: '翻转课堂', implementation: '设计实现', diagnosis: '故障诊断', inquiry: '开放探究' };
export const LAB_STATUS_LABELS: Record<LabStatus, string> = { not_started: '未开始', in_progress: '进行中', completed: '已完成' };
export const LAB_ROUTE_LABELS: Record<LabRoute, string> = { foundation: '补救脚手架', extension: '进阶挑战' };
export const LAB_PHASE_LABELS: Record<LabPhase, string> = { guide: '准备与先验检查', pre: '课前自主学习', class: '课堂任务', post: '课后报告', practice: '实验与提交' };
export const LAB_ACTIVITY_KIND_LABELS: Record<LabActivityKind, string> = { 'concept-check': '解释性作答', diagnostic: '诊断', submission: '提交', command: '真实命令', code: '编码实现', diagnosis: '故障诊断', inquiry: '开放探究' };
export const LAB_ACTIVITY_STATUS_LABELS: Record<LabActivityStatus, string> = { locked: '等待前序任务', available: '当前任务', review_pending: '待教师复核', completed: '已完成', skipped: '本路线不适用' };
export const LAB_PHASES_ORDER: LabPhase[] = ['guide', 'pre', 'class', 'practice', 'post'];
