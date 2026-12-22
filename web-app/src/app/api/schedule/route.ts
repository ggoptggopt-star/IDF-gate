import { NextRequest, NextResponse } from 'next/server';
import {
  THAI_DAY_NAMES,
  getDayOfWeekBangkok,
  getStudentGroupInfo,
  getCoursesForClassGroup,
} from '@/lib/scheduleHelper';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get('student_id') || '';

    const groupInfo = studentId
      ? await getStudentGroupInfo(studentId)
      : { class_group_id: null, group_code: null, level: null, advisor_teacher_id: null };

    const todayDow = getDayOfWeekBangkok();
    const allCourses = await getCoursesForClassGroup(groupInfo.class_group_id);
    const todayCourses = allCourses.filter((c) => c.day_of_week === todayDow);

    // Find next upcoming course if no class today
    const nextCourse =
      allCourses.find((c) => c.day_of_week > todayDow) || allCourses[0] || null;

    return NextResponse.json({
      success: true,
      class_group_id: groupInfo.class_group_id,
      group_code: groupInfo.group_code,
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
