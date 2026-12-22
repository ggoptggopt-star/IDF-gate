import { query, queryOne } from '@/lib/db';
import { CourseSchedule } from '@/types';
import { parseTimeToMinutes } from '@/lib/requestExpiry';

export const THAI_DAY_NAMES: Record<number, string> = {
  0: 'อาทิตย์',
  1: 'จันทร์',
  2: 'อังคาร',
  3: 'พุธ',
  4: 'พฤหัสบดี',
  5: 'ศุกร์',
  6: 'เสาร์',
};

const SHORT_DAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Safely compute day of week (0=Sun..6=Sat) in Asia/Bangkok timezone.
 */
export function getDayOfWeekBangkok(dateStr?: string | null): number {
  let targetDate: Date;
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    // Use midday +07:00 so timezone conversion never shifts the calendar day
    targetDate = new Date(`${dateStr.trim()}T12:00:00+07:00`);
  } else {
    targetDate = new Date();
  }

  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok',
    weekday: 'short',
  }).format(targetDate);

  return SHORT_DAY_MAP[weekday] ?? targetDate.getDay();
}

export interface StudentGroupInfo {
  class_group_id: string | null;
  group_code: string | null;
  level: string | null;
  advisor_teacher_id: string | null;
}

export async function getStudentGroupInfo(studentId: string): Promise<StudentGroupInfo> {
  const row = await queryOne<{
    class_group_id: string | null;
    group_code: string | null;
    level: string | null;
    advisor_teacher_id: string | null;
  }>(
    `SELECT u.class_group_id, cg.group_code, cg.level, cg.advisor_teacher_id
     FROM users u
     LEFT JOIN class_groups cg ON u.class_group_id = cg.id
     WHERE u.id = ?`,
    studentId
  );

  return {
    class_group_id: row?.class_group_id || null,
    group_code: row?.group_code || null,
    level: row?.level || null,
    advisor_teacher_id: row?.advisor_teacher_id || null,
  };
}

/**
 * Strictly fetch courses for a single class_group_id (never cross-leaks other groups).
 */
export async function getCoursesForClassGroup(classGroupId: string | null | undefined): Promise<CourseSchedule[]> {
  if (!classGroupId) return [];
  return await query<CourseSchedule>(
    `SELECT cs.*, u.full_name as teacher_name
     FROM courses_schedule cs
     LEFT JOIN users u ON cs.teacher_id = u.id
     WHERE cs.class_group_id = ?
     ORDER BY cs.day_of_week ASC, cs.start_time ASC`,
    classGroupId
  );
}

/**
 * Find a course that truly overlaps the requested leave window on leaveDate.
 * Strict overlap (leaveStart < courseEnd && leaveEnd > courseStart) so
 * lunch break 12:00-13:00 does NOT falsely clash with 08:00-12:00 or 13:00-17:00.
 */
export async function findOverlappingCourse(
  classGroupId: string | null | undefined,
  leaveDate?: string | null,
  startTime?: string | null,
  endTime?: string | null
): Promise<CourseSchedule | null> {
  if (!classGroupId) return null;

  const dow = getDayOfWeekBangkok(leaveDate);
  const dayCourses = await query<CourseSchedule>(
    `SELECT cs.*, u.full_name as teacher_name
     FROM courses_schedule cs
     LEFT JOIN users u ON cs.teacher_id = u.id
     WHERE cs.class_group_id = ? AND cs.day_of_week = ?
     ORDER BY cs.start_time ASC`,
    classGroupId,
    dow
  );

  if (dayCourses.length === 0) return null;

  const leaveStart = parseTimeToMinutes(startTime);
  // If student is not returning ("ไม่กลับ") or endTime omitted, check until end of school day 17:00 (1020)
  const parsedEnd = parseTimeToMinutes(endTime);
  const leaveEnd = parsedEnd !== null ? parsedEnd : 17 * 60;

  if (leaveStart === null) {
    return dayCourses[0];
  }

  for (const course of dayCourses) {
    // Skip self-study / no-teacher courses so Step 1 is auto-skipped
    if (
      !course.teacher_id ||
      /เรียนรู้ด้วยตัวเอง|เรียนรู้ด้วยตนเอง|ศึกษาด้วยตนเอง/i.test(course.course_name || '') ||
      /เรียนรู้ด้วยตัวเอง|เรียนรู้ด้วยตนเอง/i.test(course.room || '')
    ) {
      continue;
    }
    const courseStart = parseTimeToMinutes(course.start_time);
    const courseEnd = parseTimeToMinutes(course.end_time);
    if (courseStart === null || courseEnd === null) continue;

    if (leaveStart < courseEnd && leaveEnd > courseStart) {
      return course;
    }
  }

  return null;
}

export interface ApprovalRoutingResult {
  skipStep1: boolean;
  matchedCourse: CourseSchedule | null;
  skipReason: string | null;
  summaryNotice: string;
}

/**
 * Determine whether a leave request routes to Step 1 (Subject Teacher) or auto-skips to Step 2 (Advisor):
 * - 12:00-13:00 lunch break (returns by 13:00) -> auto-skip Step 1 directly to Advisor
 * - Returns into a teacher-led class (e.g., 12:00-14:00 or "ไม่กลับ" when afternoon has a teacher) -> Step 1 Subject Teacher first
 * - Self-study or free period (no teacher-led class overlapping) -> auto-skip Step 1 directly to Advisor
 */
export async function resolveApprovalRouting(
  classGroupId: string | null | undefined,
  leaveDate?: string | null,
  startTime?: string | null,
  endTime?: string | null
): Promise<ApprovalRoutingResult> {
  const leaveStart = parseTimeToMinutes(startTime);
  const parsedEnd = parseTimeToMinutes(endTime);
  const isLunchBreakOnly =
    leaveStart !== null &&
    parsedEnd !== null &&
    leaveStart >= 12 * 60 &&
    parsedEnd <= 13 * 60;

  if (isLunchBreakOnly) {
    return {
      skipStep1: true,
      matchedCourse: null,
      skipReason: 'ช่วงพักกลางวัน (12:00-13:00 น.) ข้ามขั้นที่ 1 ส่งตรงครูที่ปรึกษา',
      summaryNotice: '🍱 ช่วงพักกลางวัน (12:00 - 13:00 น.) ไม่มีคาบเรียนชน ระบบจะข้ามขั้นที่ 1 และส่งตรงให้ครูที่ปรึกษาพิจารณาเลยครับ',
    };
  }

  const matchedCourse = await findOverlappingCourse(classGroupId, leaveDate, startTime, endTime);
  if (matchedCourse && matchedCourse.teacher_id) {
    const teacherClean = matchedCourse.teacher_name
      ? matchedCourse.teacher_name.replace(/\s*\(.*?\)\s*/g, '').trim()
      : 'ครูผู้สอนประจำวิชา';
    return {
      skipStep1: false,
      matchedCourse,
      skipReason: null,
      summaryNotice: `📚 ช่วงเวลาดังกล่าวทับซ้อนกับวิชา "${matchedCourse.course_name}" (${matchedCourse.start_time}-${matchedCourse.end_time} น.) ระบบจะส่งให้ ${teacherClean} พิจารณาในขั้นที่ 1 ก่อน แล้วจึงส่งต่อครูที่ปรึกษาครับ`,
    };
  }

  return {
    skipStep1: true,
    matchedCourse: null,
    skipReason: 'คาบเรียนรู้ด้วยตนเอง/คาบว่าง ไม่มีครูผู้สอน (ข้ามขั้นที่ 1 อัตโนมัติ)',
    summaryNotice: '📖 ช่วงเวลาดังกล่าวเป็นคาบเรียนรู้ด้วยตนเอง/คาบว่าง (ไม่มีครูประจำวิชาสอน) ระบบจะข้ามขั้นที่ 1 และส่งตรงให้ครูที่ปรึกษาพิจารณาเลยครับ',
  };
}

export function formatScheduleBulletList(
  groupCode: string | null | undefined,
  courses: CourseSchedule[]
): string {
  const header = `ตารางเรียนจริงกลุ่ม ${groupCode || 'ไม่ระบุกลุ่มเรียน'} (ภาคเรียนที่ 2/2569 สาขาเทคโนโลยีธุรกิจดิจิทัล):`;
  if (!courses || courses.length === 0) {
    return `${header}\n  * ยังไม่มีข้อมูลรายวิชาในระบบสำหรับกลุ่มเรียนนี้`;
  }

  const lines = courses.map((c) => {
    const dayName = THAI_DAY_NAMES[c.day_of_week] || `วันที่ ${c.day_of_week}`;
    const isSelfStudy =
      /เรียนรู้ด้วยตัวเอง|เรียนรู้ด้วยตนเอง|ศึกษาด้วยตนเอง/i.test(c.course_name || '') ||
      /เรียนรู้ด้วยตัวเอง|เรียนรู้ด้วยตนเอง/i.test(c.room || '');
    if (isSelfStudy) {
      return `  * วัน${dayName} ${c.start_time} - ${c.end_time} น.: ${c.course_name} (เรียนรู้ด้วยตนเอง/ไม่มีอาจารย์ผู้สอน — หากขอออกช่วงนี้จะข้ามขั้นที่ 1 ส่งตรงครูที่ปรึกษา)`;
    }
    const teacherClean = c.teacher_name
      ? c.teacher_name.replace(/\s*\(.*?\)\s*/g, '').trim()
      : 'ครูผู้สอนประจำวิชา';
    return `  * วัน${dayName} ${c.start_time} - ${c.end_time} น.: ${c.course_name} (${teacherClean}) [${c.room || 'ห้องปฏิบัติการ'}]`;
  });

  return `${header}\n${lines.join('\n')}`;
}
