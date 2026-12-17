import { describe, expect, it } from 'vitest';
import { firstLessonCoursePack } from '@lms/course-first-lesson';
import { CourseRegistry } from './index.ts';
describe('CourseRegistry', () => {
  it('loads installed packs, clones declarations and unregisters by owner', () => {
    const registry = new CourseRegistry(); const dispose = registry.register(firstLessonCoursePack); expect(registry.listCourses()).toEqual([{ id: 'course.first-lesson', version: '0.2.0', title: '高级学习系统 · 第一课', lessonCount: 1 }]); const lesson = registry.getLesson('course.first-lesson', 'lesson.one'); expect(lesson.steps[0]?.id).toBe('step.wsl-ready'); lesson.title = 'mutated'; expect(registry.getLesson('course.first-lesson', 'lesson.one').title).toContain('第一课'); const first = registry.listLessons(); expect(first).toHaveLength(1); expect(first[0]?.courseId).toBe('course.first-lesson'); dispose(); expect(registry.listCourses()).toEqual([]);
  });
  it('rejects duplicate packs, duplicate lessons and invalid declarations', () => {
    const registry = new CourseRegistry(); registry.register(firstLessonCoursePack); expect(() => registry.register(firstLessonCoursePack)).toThrow('重复注册'); const duplicate = structuredClone(firstLessonCoursePack); duplicate.id = 'course.duplicate'; duplicate.lessons.push(structuredClone(duplicate.lessons[0]!)); expect(() => registry.register(duplicate)).toThrow('课次重复'); expect(() => registry.register({ ...structuredClone(firstLessonCoursePack), id: 'course.empty', lessons: [] })).toThrow(); expect(() => registry.getLesson('course.first-lesson', 'missing')).toThrow('尚未装载'); expect(registry.getCourse('missing')).toBeUndefined();
  });
});
