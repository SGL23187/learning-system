import { coursePackManifestSchema, lessonDefinitionSchema, type CoursePackManifest, type LessonDefinition } from '@lms/contracts';
export interface RegisteredLesson { courseId: string; courseVersion: string; lesson: LessonDefinition; }
/** Owns installed course packs and validates identity before any lesson can be selected. It stores declarations only, never progress. */
export class CourseRegistry {
  private readonly courses = new Map<string, CoursePackManifest>();
  register(input: CoursePackManifest): () => void { const pack = coursePackManifestSchema.parse(input); if (this.courses.has(pack.id)) throw new Error(`课程包重复注册: ${pack.id}`); const lessonIds = new Set<string>(); for (const lesson of pack.lessons) { if (lessonIds.has(lesson.id)) throw new Error(`课程 ${pack.id} 内课次重复: ${lesson.id}`); lessonIds.add(lesson.id); } this.courses.set(pack.id, structuredClone(pack)); return () => { if (this.courses.get(pack.id)?.version === pack.version) this.courses.delete(pack.id); }; }
  listCourses(): Array<{ id: string; version: string; title: string; lessonCount: number }> { return [...this.courses.values()].map((course) => ({ id: course.id, version: course.version, title: course.title, lessonCount: course.lessons.length })); }
  getCourse(id: string): CoursePackManifest | undefined { const course = this.courses.get(id); return course ? structuredClone(course) : undefined; }
  listLessons(): RegisteredLesson[] { return [...this.courses.values()].flatMap((course) => course.lessons.map((lesson) => ({ courseId: course.id, courseVersion: course.version, lesson: structuredClone(lesson) }))); }
  getLesson(courseId: string, lessonId: string): LessonDefinition { const lesson = this.courses.get(courseId)?.lessons.find((candidate) => candidate.id === lessonId); if (!lesson) throw new Error(`课次尚未装载: ${courseId}/${lessonId}`); return lessonDefinitionSchema.parse(lesson); }
}
