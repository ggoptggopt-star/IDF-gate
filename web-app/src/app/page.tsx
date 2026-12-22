'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { LeaveRequest, CourseSchedule } from '@/types';
import ApproverDashboard from '@/components/ApproverDashboard';
import UserAvatar from '@/components/UserAvatar';
import {
  ScanFace,
  ShieldCheck,
  BarChart3,
  BookOpen,
  XCircle,
  CheckCircle2,
  Clock,
  ArrowRight,
  MapPin,
  Check,
  Layers,
} from 'lucide-react';

export default function HomePage() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [todayCourses, setTodayCourses] = useState<CourseSchedule[]>([]);
  const [nextCourse, setNextCourse] = useState<CourseSchedule | null>(null);
  const [todayDayName, setTodayDayName] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'student' | 'approver'>('student');

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [user, isLoading, router]);

  const isApprover = user && ['subject_teacher', 'advisor', 'dept_head', 'discipline', 'deputy_director', 'admin'].includes(user.role);

  // Current Bangkok date & minutes (computed in useEffect to satisfy Next.js prerender & tick every 60s)
  const [todayBkk, setTodayBkk] = useState('');
  const [nowBkkMinutes, setNowBkkMinutes] = useState(0);

  useEffect(() => {
    const syncBangkokClock = () => {
      const nowObj = new Date();
      setTodayBkk(
        new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Bangkok',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(nowObj)
      );
      const bkkTimeParts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Bangkok',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
        .format(nowObj)
        .split(':');
      setNowBkkMinutes(
        parseInt(bkkTimeParts[0] || '0', 10) * 60 + parseInt(bkkTimeParts[1] || '0', 10)
      );
    };
    syncBangkokClock();
    const timer = setInterval(syncBangkokClock, 60000);
    return () => clearInterval(timer);
  }, []);

  const parseHHMM = (t?: string | null): number | null => {
    if (!t) return null;
    const m = String(t).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  };

  const formatMins = (mins: number) => {
    const w = ((mins % 1440) + 1440) % 1440;
    return `${String(Math.floor(w / 60)).padStart(2, '0')}:${String(w % 60).padStart(2, '0')}`;
  };

  // Active pass:
  // - completed_exit (still outside, not yet returned): always show (with 30-min grace/overdue warning if late)
  // - approved: only show if leave_date >= todayBkk AND (if today & has HH:MM end time, not past allowed_end_time)
  const activePass = requests.find((r) => {
    if (r.overall_status === 'completed_exit' && r.trip_stage !== 'completed') {
      return true;
    }
    if (r.overall_status === 'approved') {
      if (r.leave_date && r.leave_date < todayBkk) return false;
      if (r.leave_date === todayBkk) {
        const endMin = parseHHMM(r.allowed_end_time);
        if (endMin !== null && nowBkkMinutes > endMin) return false;
      }
      return true;
    }
    return false;
  });

  // Compute late-return grace info for activePass when student is currently outside
  const activePassReturnInfo = (() => {
    if (!activePass || activePass.overall_status !== 'completed_exit' || activePass.is_return_required === 0) {
      return null;
    }
    const endMin = parseHHMM(activePass.allowed_end_time);
    if (endMin === null) return null;
    const graceEndMin = endMin + 30;
    const isPastDate = Boolean(activePass.leave_date && activePass.leave_date < todayBkk);
    const isPastReturn = isPastDate || (activePass.leave_date === todayBkk && nowBkkMinutes > endMin);
    const isPastGrace = isPastDate || (activePass.leave_date === todayBkk && nowBkkMinutes > graceEndMin);
    if (!isPastReturn) return null;
    const remainingGrace = Math.max(0, graceEndMin - nowBkkMinutes);
    return {
      isPastGrace,
      remainingGrace,
      graceDeadline: formatMins(graceEndMin),
    };
  })();

  // Summary counts & latest request
  const approvedCount = requests.filter((r) =>
    ['approved', 'completed_exit', 'returned'].includes(r.overall_status)
  ).length;
  const pendingCount = requests.filter((r) => r.overall_status === 'pending').length;
  const cancelledCount = requests.filter((r) =>
    ['cancelled', 'rejected', 'expired'].includes(r.overall_status)
  ).length;
  const latestReq = requests[0] || null;

  const formatCleanName = (name?: string | null, fallback = 'คุณครู') => {
    if (!name) return fallback;
    let clean = name.replace(/\s*\(.*?\)\s*/g, '').replace(/\s*วก\.องครักษ์\s*/g, '').trim();
    clean = clean.replace(/^(ครู|อาจารย์|นาย|นางสาว|นาง)\s*/, '').trim();
    return clean.startsWith('คุณ') ? clean : `คุณ${clean}`;
  };

  const getStepRoleTitle = (step: number) => {
    switch (step) {
      case 1: return 'ครูผู้สอนประจำวิชา';
      case 2: return 'ครูที่ปรึกษา';
      case 3: return 'หัวหน้าแผนกวิชา';
      case 4: return 'เจ้าหน้าที่งานปกครอง';
      case 5: return 'รองผู้อำนวยการ';
      default: return 'เจ้าหน้าที่';
    }
  };

  const getCurrentApproverName = (req: LeaveRequest) => {
    switch (req.current_step) {
      case 1: return formatCleanName(req.step1_approver_name, 'คุณอรรถเมธ ตะโกนา');
      case 2: return formatCleanName(req.step2_approver_name, 'คุณธนพิสิษฐ์ ทาพา');
      case 3: return formatCleanName(req.step3_approver_name, 'คุณพัฒนา กลมพันธ์');
      case 4: return formatCleanName(req.step4_approver_name, 'คุณเจ้าหน้าที่งานปกครอง');
      case 5: return formatCleanName(req.step5_approver_name, 'คุณชัยยศ มีสวัสดิ์');
      default: return 'คุณครู';
    }
  };

  useEffect(() => {
    async function loadDashboardData() {
      try {
        const studentId = user?.id || 'user-stu-akkaracha';
        const [reqRes, schRes] = await Promise.all([
          fetch(`/api/requests?student_id=${studentId}`),
          fetch(`/api/schedule?student_id=${studentId}`),
        ]);
        const reqData = await reqRes.json();
        if (reqData.success && reqData.requests) {
          setRequests(reqData.requests);
        }
        const schData = await schRes.json();
        if (schData.success) {
          setTodayCourses(schData.todayCourses || []);
          setNextCourse(schData.nextCourse || null);
          setTodayDayName(schData.day_name || '');
        }
      } catch (err) {
        console.error('Failed to load dashboard data:', err);
      } finally {
        setLoading(false);
      }
    }

    loadDashboardData();

    // Auto-switch view to approver if logged in as teacher/staff
    if (isApprover) {
      setViewMode('approver');
    } else {
      setViewMode('student');
    }
  }, [user]);

  const getInitials = (name?: string) => {
    if (!name) return 'นศ';
    const parts = name.split(' ');
    if (parts.length >= 2) {
      return parts[0].charAt(0) + parts[1].charAt(0);
    }
    return name.slice(0, 2);
  };

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-4 md:space-y-6 w-full mx-auto">
      {/* Header Profile Section */}
      <div className="flex items-center justify-between pt-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-0.5">
            <span className="w-2 h-2 rounded-full bg-[#10B981]"></span>
            <span>วิทยาลัยการอาชีพองครักษ์</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            {user?.full_name || 'นายอัครชา เปมะวิภาต'}
          </h2>
          <p className="text-xs text-slate-500">
            รหัส {user?.username || '6731901001'} • {user?.group_code || 'ปวส.2/1'}{' '}
            {user?.department_name || 'เทคโนโลยีธุรกิจดิจิทัล'}
          </p>
        </div>

        {/* Profile Circle with User Avatar (Anonymous default) */}
        <Link href="/profile" className="relative group">
          <div className="w-13 h-13 rounded-full bg-slate-200 border-2 border-[#0066CC] overflow-hidden flex items-center justify-center shadow-sm transition-transform group-hover:scale-105">
            <UserAvatar
              src={user?.avatar_url}
              alt={user?.full_name || 'โปรไฟล์'}
              className="w-full h-full"
            />
          </div>
          <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#10B981] text-white flex items-center justify-center border-2 border-white">
            <Check className="w-2.5 h-2.5 stroke-[3]" />
          </div>
        </Link>
      </div>

      {/* Approver Mode Toggle Bar for Staff */}
      {isApprover && (
        <div className="bg-slate-200/80 p-1 rounded-2xl grid grid-cols-2 text-xs font-bold">
          <button
            onClick={() => setViewMode('approver')}
            className={`py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              viewMode === 'approver'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>คิวงานอนุมัติ 5 ขั้นตอน</span>
          </button>
          <button
            onClick={() => setViewMode('student')}
            className={`py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              viewMode === 'student'
                ? 'bg-white text-[#0066CC] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>มุมมองนักศึกษา</span>
          </button>
        </div>
      )}

      {/* Render Approver Dashboard if in Approver mode */}
      {isApprover && viewMode === 'approver' ? (
        <ApproverDashboard />
      ) : (
        /* Render Student Home Dashboard */
        <>
          {/* Top Pass Card & Compact Gate 1 Status Bar */}
          <div className="space-y-3">
            {/* ACTIVE PASS Card (Screen 2 Hero Card) */}
            {activePass ? (
              <div className="bg-gradient-to-br from-[#0066CC] via-[#0055B3] to-[#0A4791] rounded-3xl p-5 text-white shadow-lg shadow-blue-900/15 relative overflow-hidden flex flex-col justify-between">
                <div className="absolute -right-8 -bottom-8 w-40 h-40 bg-white/5 rounded-full blur-xl pointer-events-none"></div>

                <div>
                  <div className="flex items-center justify-between mb-3 text-xs">
                    <div className="inline-flex items-center gap-1.5 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-white font-medium border border-white/20">
                      <span className={`w-2 h-2 rounded-full animate-pulse ${activePassReturnInfo?.isPastGrace ? 'bg-rose-400' : activePassReturnInfo ? 'bg-amber-300' : 'bg-cyan-300'}`}></span>
                      <span>
                        {activePass.leave_date && activePass.leave_date > todayBkk
                          ? `อนุมัติล่วงหน้า (${activePass.leave_date})`
                          : 'ใบอนุญาตมีผลใช้งาน (ACTIVE PASS)'}
                      </span>
                    </div>
                    <span className="font-mono text-white/90 text-[11px] font-semibold">{activePass.request_code}</span>
                  </div>

                  <h3 className="text-lg font-bold tracking-tight mb-1">
                    อนุญาตออกนอกวิทยาลัยชั่วคราว
                  </h3>
                  <p className="text-xs text-blue-100 leading-relaxed mb-3">
                    วันที่ {activePass.leave_date || todayBkk} • เหตุผล: {activePass.reason} • เวลา {activePass.allowed_start_time} - {activePass.allowed_end_time === 'ไม่กลับ' ? 'ไม่กลับ' : `${activePass.allowed_end_time} น.`}
                    {activePass.destination_name && (
                      <span className="block text-cyan-200 text-[11px] mt-0.5">
                        📍 ปลายทาง: {activePass.destination_name}
                      </span>
                    )}
                  </p>

                  {activePassReturnInfo && (
                    <div
                      className={`mb-3 px-3 py-2 rounded-2xl text-xs font-semibold border ${
                        activePassReturnInfo.isPastGrace
                          ? 'bg-rose-500/25 border-rose-300/60 text-rose-100'
                          : 'bg-amber-400/25 border-amber-200/60 text-amber-100'
                      }`}
                    >
                      {activePassReturnInfo.isPastGrace
                        ? `🚨 เกินเวลากลับและระยะผ่อนผัน 30 นาทีแล้ว (กำหนดไม่เกิน ${activePassReturnInfo.graceDeadline} น.) กรุณารีบกลับเข้าวิทยาลัยทันที`
                        : `⚠️ เลยเวลากลับแล้ว! ผ่อนผันมาช้าได้อีก ${activePassReturnInfo.remainingGrace} นาที (ภายใน ${activePassReturnInfo.graceDeadline} น.)`}
                    </div>
                  )}
                </div>

                <div className="border-t border-white/15 pt-3 flex items-center justify-between">
                  <div>
                    <p className="text-[11px] text-blue-200">
                      อนุมัติโดย: {formatCleanName(activePass.step2_approver_name, 'คุณอรรถเมธ ตะโกนา')} & {formatCleanName(activePass.step5_approver_name, 'คุณชัยยศ มีสวัสดิ์')}
                    </p>
                    <p className="text-xs font-semibold text-emerald-300 flex items-center gap-1 mt-0.5">
                      <span>สถานะ:</span>
                      <span>
                        {activePass.overall_status === 'completed_exit'
                          ? activePassReturnInfo
                            ? 'เลยเวลากลับ (รอสแกนกลับเข้าวิทยาลัย)'
                            : 'กำลังเดินทาง (Rider Mode)'
                          : activePass.leave_date && activePass.leave_date > todayBkk
                          ? `รอถึงวันที่ ${activePass.leave_date}`
                          : 'พร้อมสแกนใบหน้าเปิดไม้กั้น'}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href={`/trip/${activePass.id}`}
                      className="bg-emerald-500 hover:bg-emerald-400 text-slate-900 px-3 py-2 rounded-2xl text-xs font-bold flex items-center gap-1.5 shadow-sm active:scale-95 transition-all"
                    >
                      <span>หน้าเดินทางสด</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-4 md:p-5 border border-slate-200/80 shadow-sm text-center flex flex-col items-center justify-center">
                <div className="w-10 h-10 bg-blue-50 text-[#0066CC] rounded-full flex items-center justify-center mx-auto mb-2">
                  <Clock className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-slate-800 text-sm">ยังไม่มีบัตรผ่านที่ได้รับอนุมัติในเวลานี้</h3>
                <p className="text-xs text-slate-500 mt-1 mb-3">สามารถยื่นขออนุญาตออกนอกวิทยาลัยผ่านแชท AI ได้เลย</p>
                <Link
                  href="/chat"
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0066CC] hover:bg-[#0055AA] text-white text-xs font-semibold rounded-xl transition-colors"
                >
                  <span>ยื่นคำร้องผ่านแชท AI</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
          </div>

          {/* Personal Overview & Today's Schedule (3 Cards) */}
          <div>
            <div className="flex items-center justify-between mb-2 px-1">
              <h3 className="text-xs font-bold text-slate-800 tracking-tight">
                ภาพรวมและข้อมูลสำคัญวันนี้
              </h3>
              <Link href="/chat" className="text-[11px] text-[#0066CC] font-semibold hover:underline">
                เปิดแชท AI →
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
              {/* Card 1: Semester Request Summary */}
              <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm flex flex-col justify-between min-h-[112px]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#0066CC] flex items-center justify-center">
                      <BarChart3 className="w-4 h-4" />
                    </div>
                    <p className="text-xs font-bold text-slate-800">สรุปคำร้องภาคเรียนนี้</p>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500">
                    ทั้งหมด {requests.length}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 mt-3">
                  <div className="bg-emerald-50 border border-emerald-100 rounded-xl px-2 py-1.5 text-center">
                    <p className="text-sm font-extrabold text-emerald-700 leading-none">{approvedCount}</p>
                    <p className="text-[10px] text-emerald-600 mt-0.5 font-medium">อนุมัติแล้ว</p>
                  </div>
                  <div className="bg-amber-50 border border-amber-100 rounded-xl px-2 py-1.5 text-center">
                    <p className="text-sm font-extrabold text-amber-700 leading-none">{pendingCount}</p>
                    <p className="text-[10px] text-amber-600 mt-0.5 font-medium">รออนุมัติ</p>
                  </div>
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-2 py-1.5 text-center">
                    <p className="text-sm font-extrabold text-slate-600 leading-none">{cancelledCount}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5 font-medium">ยกเลิก/ไม่ผ่าน</p>
                  </div>
                </div>
              </div>

              {/* Card 2: Latest Request Status */}
              <Link
                href="/chat"
                className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm hover:border-blue-200 hover:shadow-md transition-all flex flex-col justify-between min-h-[112px] group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                        latestReq?.overall_status === 'approved'
                          ? 'bg-emerald-50 text-emerald-600'
                          : latestReq?.overall_status === 'cancelled' || latestReq?.overall_status === 'rejected'
                          ? 'bg-slate-100 text-slate-500'
                          : 'bg-amber-50 text-amber-600'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                    </div>
                    <p className="text-xs font-bold text-slate-800">สถานะคำร้องล่าสุด</p>
                  </div>
                  {latestReq && (
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${
                        latestReq.overall_status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : latestReq.overall_status === 'pending'
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : latestReq.overall_status === 'cancelled' || latestReq.overall_status === 'expired'
                          ? 'bg-slate-100 text-slate-600 border-slate-200'
                          : latestReq.overall_status === 'rejected'
                          ? 'bg-rose-50 text-rose-600 border-rose-200'
                          : 'bg-blue-50 text-blue-700 border-blue-200'
                      }`}
                    >
                      {latestReq.overall_status === 'pending'
                        ? `ขั้นที่ ${latestReq.current_step}/5`
                        : latestReq.overall_status === 'approved'
                        ? 'อนุมัติแล้ว ✓'
                        : latestReq.overall_status === 'cancelled'
                        ? 'ยกเลิกแล้ว'
                        : latestReq.overall_status === 'expired'
                        ? 'หมดอายุแล้ว'
                        : latestReq.overall_status === 'rejected'
                        ? 'ไม่อนุมัติ'
                        : 'เสร็จสิ้น'}
                    </span>
                  )}
                </div>

                {latestReq ? (
                  <div className="mt-2.5 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 truncate">
                        {latestReq.overall_status === 'pending'
                          ? `รอ${getStepRoleTitle(latestReq.current_step)}`
                          : latestReq.destination_name || latestReq.reason}
                      </p>
                      <p className="text-[10px] text-slate-500 truncate mt-0.5">
                        {latestReq.overall_status === 'pending'
                          ? `${getCurrentApproverName(latestReq)} • ${latestReq.request_code}`
                          : `${latestReq.request_code} • ${latestReq.allowed_start_time} - ${latestReq.allowed_end_time} น.`}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0066CC] group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                ) : (
                  <div className="mt-2.5 flex items-center justify-between">
                    <p className="text-[11px] text-slate-400">ยังไม่มีคำร้อง • แตะเพื่อยื่นผ่านแชท AI</p>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0066CC] shrink-0" />
                  </div>
                )}
              </Link>

              {/* Card 3: Today's Class Schedule */}
              <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm flex flex-col justify-between min-h-[112px]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <p className="text-xs font-bold text-slate-800">คาบเรียนวันนี้</p>
                  </div>
                  <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-100 text-[10px] font-bold rounded-full">
                    {todayDayName ? `วัน${todayDayName}` : 'ตารางเรียน'}{user?.group_code ? ` • ${user.group_code}` : ''}
                  </span>
                </div>

                {todayCourses.length > 0 ? (
                  <div className="mt-2.5">
                    <p className="text-xs font-bold text-slate-800 truncate" title={todayCourses[0].course_name}>
                      {todayCourses[0].course_name}
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                      {todayCourses[0].start_time} - {todayCourses[0].end_time} น. • ผู้สอน: {formatCleanName(todayCourses[0].teacher_name)}
                    </p>
                  </div>
                ) : (
                  <div className="mt-2.5">
                    <p className="text-xs font-bold text-slate-700">ไม่มีคาบเรียนตามตารางวันนี้</p>
                    {nextCourse ? (
                      <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                        คาบถัดไป: {nextCourse.course_name} ({nextCourse.start_time}-{nextCourse.end_time} น.)
                      </p>
                    ) : (
                      <p className="text-[10px] text-slate-400 mt-0.5">สามารถตรวจสอบตารางเรียนกับน้องเกต AI ได้</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* History Section */}
          <div>
            <div className="flex items-center justify-between mb-2 px-1">
              <h3 className="text-xs font-bold text-slate-800 tracking-tight">
                ประวัติการขออนุญาตและผ่านไม้กั้น
              </h3>
              <span className="text-[11px] text-slate-400">ภาคเรียนที่ 2/2569</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {requests.map((r) => {
                const isApproved = r.overall_status === 'approved';
                const isCompleted = r.overall_status === 'completed_exit' || r.overall_status === 'returned';
                const isRejected = r.overall_status === 'rejected';
                const isCancelled = r.overall_status === 'cancelled';
                const isExpired = r.overall_status === 'expired';

                return (
                  <Link
                    key={r.id}
                    href={`/requests/${r.id}`}
                    className="bg-white rounded-2xl p-3.5 border border-slate-100 hover:border-blue-300 hover:shadow-md shadow-sm flex items-center justify-between gap-2 transition-all group cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isApproved
                            ? 'bg-blue-600 text-white'
                            : isCompleted || isCancelled || isExpired
                            ? 'bg-slate-100 text-slate-500'
                            : isRejected
                            ? 'bg-rose-50 text-rose-500'
                            : 'bg-amber-50 text-amber-600'
                        }`}
                      >
                        {isCompleted ? (
                          <CheckCircle2 className="w-5 h-5" />
                        ) : isCancelled ? (
                          <XCircle className="w-5 h-5" />
                        ) : isExpired ? (
                          <Clock className="w-5 h-5" />
                        ) : (
                          <ScanFace className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h5 className="text-xs font-bold text-slate-800 group-hover:text-[#0066CC] leading-tight truncate transition-colors">
                          {r.reason}
                        </h5>
                        <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                          {r.request_code} • {r.leave_date} ({r.allowed_start_time} - {r.allowed_end_time === 'ไม่กลับ' ? 'ไม่กลับ' : `${r.allowed_end_time} น.`})
                        </p>
                        {r.destination_name && (
                          <p className="text-[10px] text-slate-500 flex items-center gap-0.5 mt-0.5 truncate">
                            <MapPin className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                            <span className="truncate">{r.destination_name}</span>
                            {r.checkin_verified ? (
                              <span className="text-emerald-600 font-semibold shrink-0">(เช็คอินแล้ว ✓)</span>
                            ) : null}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isApproved && (
                        <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold rounded-full">
                          อนุมัติแล้ว
                        </span>
                      )}
                      {isCompleted && (
                        <span className="px-2.5 py-1 bg-slate-100 text-slate-600 text-[11px] font-medium rounded-full">
                          สำเร็จ
                        </span>
                      )}
                      {isRejected && (
                        <span className="px-2.5 py-1 bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-bold rounded-full">
                          ไม่อนุมัติ
                        </span>
                      )}
                      {isCancelled && (
                        <span className="px-2.5 py-1 bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-bold rounded-full">
                          ยกเลิกแล้ว
                        </span>
                      )}
                      {isExpired && (
                        <span className="px-2.5 py-1 bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-bold rounded-full">
                          หมดอายุแล้ว
                        </span>
                      )}
                      {r.overall_status === 'pending' && (
                        <span className="px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold rounded-full">
                          ขั้นที่ {r.current_step}/5
                        </span>
                      )}
                      <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#0066CC] group-hover:translate-x-0.5 transition-all" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
