import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { CourseSchedule } from '@/types';

const THAI_DAY_NAMES: Record<number, string> = {
  0: 'อาทิตย์',
  1: 'จันทร์',
  2: 'อังคาร',
  3: 'พุธ',
  4: 'พฤหัสบดี',
  5: 'ศุกร์',
  6: 'เสาร์',
};

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get('student_id') || 'user-stu-akkaracha';

    const student = queryOne<{ class_group_id?: string | null }>(
      `SELECT class_group_id FROM users WHERE id = ?`,
      studentId
    );
    const classGroupId = student?.class_group_id || 'grp-hvc2';

    // Current day of week in Asia/Bangkok (0=Sun..6=Sat)
    const now = new Date();
    const bkkWeekday = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Bangkok',
      weekday: 'short',
    }).format(now);
    const dayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const todayDow = dayMap[bkkWeekday] ?? now.getDay();

    const allCourses = query<CourseSchedule>(
      `SELECT cs.*, u.full_name as teacher_name
       FROM courses_schedule cs
       LEFT JOIN users u ON cs.teacher_id = u.id
       WHERE cs.class_group_id = ?
       ORDER BY cs.day_of_week ASC, cs.start_time ASC`,
      classGroupId
    );

    const todayCourses = allCourses.filter((c) => c.day_of_week === todayDow);

    // Find next upcoming course if no class today
    const nextCourse =
      allCourses.find((c) => c.day_of_week > todayDow) || allCourses[0] || null;

    return NextResponse.json({
      success: true,
      day_of_week: todayDow,
      day_name: THAI_DAY_NAMES[todayDow] || '',
      todayCourses,
      nextCourse,
      allCourses,
    });
  } catch (error: any) {
    if (error?.digest === 'NEXT_PRERENDER_INTERRUPTED') {
      throw error;
    }
    console.error('API /api/schedule error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
