'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { LeaveRequest, GateExitLog } from '@/types';
import {
  ChevronLeft,
  Calendar,
  Clock,
  MapPin,
  BookOpen,
  XCircle,
  Navigation,
  ExternalLink,
  Image as ImageIcon,
  ShieldCheck,
  AlertTriangle,
  X,
  Loader2,
} from 'lucide-react';

function formatCleanName(name?: string | null, fallback = 'คุณครู'): string {
  if (!name) return fallback;
  let clean = name.replace(/\s*\(.*?\)\s*/g, '').replace(/\s*วก\.องครักษ์\s*/g, '').trim();
  clean = clean.replace(/^(ครู|อาจารย์|นาย|นางสาว|นาง)\s*/, '').trim();
  return clean.startsWith('คุณ') ? clean : `คุณ${clean}`;
}

function getCategoryLabel(category?: string | null): string {
  switch (category) {
    case 'medical':
      return 'พบแพทย์ / ป่วย';
    case 'department':
      return 'งานแผนก / วิทยาลัย';
    case 'parent_pickup':
      return 'ผู้ปกครองมารับ';
    default:
      return 'ธุระส่วนตัว';
  }
}

function getStatusBadge(status: string, currentStep: number) {
  switch (status) {
    case 'approved':
      return {
        label: 'อนุมัติแล้ว ✓',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'completed_exit':
      return {
        label: 'กำลังเดินทาง',
        cls: 'bg-blue-50 text-blue-700 border-blue-200',
      };
    case 'returned':
      return {
        label: 'กลับแล้ว ✓',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'rejected':
      return {
        label: 'ไม่อนุมัติ',
        cls: 'bg-rose-50 text-rose-700 border-rose-200',
      };
    case 'cancelled':
      return {
        label: 'ยกเลิกแล้ว',
        cls: 'bg-slate-100 text-slate-600 border-slate-200',
      };
    case 'expired':
      return {
        label: 'หมดอายุแล้ว',
        cls: 'bg-slate-100 text-slate-500 border-slate-200',
      };
    default:
      return {
        label: `ขั้นที่ ${currentStep}/5`,
        cls: 'bg-amber-50 text-amber-700 border-amber-200',
      };
  }
}

function RequestDetailContent() {
  const params = useParams();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const requestId = String(params?.id || '');

  const [request, setRequest] = useState<LeaveRequest | null>(null);
  const [gateLogs, setGateLogs] = useState<GateExitLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  const loadDetail = async () => {
    if (!requestId) return;
    try {
      const res = await fetch(`/api/requests/${requestId}`);
      const data = await res.json();
      if (data.success && data.request) {
        setRequest(data.request);
        setGateLogs(data.gateLogs || []);
        setError(null);
      } else {
        setError(data.error || 'ไม่พบข้อมูลคำร้อง');
      }
    } catch (err) {
      console.error('Failed to load request detail:', err);
      setError('ไม่สามารถโหลดข้อมูลคำร้องได้');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [requestId]);

  const handleCancelRequest = async () => {
    if (!request || !user) return;
    setIsCancelling(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_id: user.id }),
      });
      const data = await res.json();
      if (data.success && data.request) {
        setRequest(data.request);
        setShowCancelConfirm(false);
      } else {
        alert(data.error || 'ไม่สามารถยกเลิกคำร้องได้');
      }
    } catch {
      alert('เกิดข้อผิดพลาดในการยกเลิกคำร้อง');
    } finally {
      setIsCancelling(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-[100dvh] bg-[#F4F7FA] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-2 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-[#0066CC]" />
          <p className="text-xs font-medium">กำลังโหลดรายละเอียดคำร้อง...</p>
        </div>
      </div>
    );
  }

  if (error || !request) {
    return (
      <div className="min-h-[100dvh] bg-[#F4F7FA] p-4 max-w-md mx-auto">
        <button
          type="button"
          onClick={() => router.push('/')}
          className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-[#0066CC] mb-4 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>กลับหน้าแรก</span>
        </button>
        <div className="bg-white rounded-2xl p-6 border border-slate-200 text-center space-y-2.5 shadow-sm">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
          <p className="text-xs font-bold text-slate-800">{error || 'ไม่พบข้อมูลใบคำร้อง'}</p>
          <Link
            href="/"
            className="inline-flex items-center gap-1 px-4 py-1.5 bg-[#0066CC] text-white text-xs font-bold rounded-xl"
          >
            กลับหน้าแรก
          </Link>
        </div>
      </div>
    );
  }

  const badge = getStatusBadge(request.overall_status, request.current_step);
  const canCancel =
    user?.id === request.student_id &&
    request.overall_status === 'pending' &&
    (request.current_step === 1 || (request.current_step === 2 && !request.step1_teacher_id));

  const canOpenTrip =
    request.overall_status === 'approved' || request.overall_status === 'completed_exit';

  const isStep1AutoSkipped = !request.step1_teacher_id && request.step1_status === 'approved';

  const steps = [
    {
      step: 1,
      shortTitle: 'ครูวิชา',
      roleTitle: 'ครูผู้สอนประจำวิชา',
      name: isStep1AutoSkipped
        ? 'ไม่มีครูสอน'
        : formatCleanName(request.step1_approver_name, 'คุณครูประจำวิชา'),
      status: request.step1_status,
      remark: request.step1_remark,
      autoSkipped: isStep1AutoSkipped,
    },
    {
      step: 2,
      shortTitle: 'ที่ปรึกษา',
      roleTitle: 'ครูที่ปรึกษา',
      name: formatCleanName(request.step2_approver_name, 'คุณครูที่ปรึกษา'),
      status: request.step2_status,
      remark: request.step2_remark,
      autoSkipped: false,
    },
    {
      step: 3,
      shortTitle: 'หน.แผนก',
      roleTitle: 'หัวหน้าแผนกวิชา',
      name: formatCleanName(request.step3_approver_name, 'คุณพัฒนา กลมพันธ์'),
      status: request.step3_status,
      remark: request.step3_remark,
      autoSkipped: false,
    },
    {
      step: 4,
      shortTitle: 'ปกครอง',
      roleTitle: 'เจ้าหน้าที่งานปกครอง',
      name: formatCleanName(request.step4_approver_name, 'คุณเจ้าหน้าที่งานปกครอง'),
      status: request.step4_status,
      remark: request.step4_remark,
      autoSkipped: false,
    },
    {
      step: 5,
      shortTitle: 'รอง ผอ.',
      roleTitle: 'รองผู้อำนวยการ',
      name: formatCleanName(request.step5_approver_name, 'คุณชัยยศ มีสวัสดิ์'),
      status: request.step5_status,
      remark: request.step5_remark,
      autoSkipped: false,
    },
  ];

  const activeStepObj = steps.find((s) => s.step === request.current_step);
  const latestRemark =
    steps
      .slice()
      .reverse()
      .find((s) => s.remark)?.remark || null;

  const evidencePhotos = [
    { label: '1. แนบคำร้อง', url: request.attachment_path },
    { label: '2. ถึงจุดหมาย', url: request.dest_checkin_photo_path },
    { label: '3. กลับวิทยาลัย', url: request.return_checkin_photo_path },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#F4F7FA] flex flex-col">
      {/* Compact Sticky Header */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-lg mx-auto px-3 py-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => router.push('/')}
            className="inline-flex items-center gap-0.5 text-slate-700 hover:text-[#0066CC] font-bold text-xs px-1.5 py-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>ย้อนกลับ</span>
          </button>

          <div className="text-center leading-tight">
            <p className="text-xs font-extrabold text-slate-900">รายละเอียดคำร้อง</p>
            <p className="text-[10px] font-mono text-slate-500">{request.request_code}</p>
          </div>

          <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${badge.cls}`}>
            {badge.label}
          </span>
        </div>
      </div>

      {/* Single-Screen Mobile-First Body */}
      <div className="flex-1 w-full max-w-lg mx-auto px-3 py-2.5 flex flex-col justify-between gap-2.5">
        <div className="space-y-2.5">
          {/* Card 1: Compact Leave Summary */}
          <div className="bg-white rounded-2xl p-3 border border-slate-200/80 shadow-xs space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#0066CC] text-[10px] font-bold">
                    {getCategoryLabel(request.category)}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {request.group_code || '-'} • {request.student_code}
                  </span>
                </div>
                <h1 className="text-sm font-extrabold text-slate-900 leading-tight mt-1 truncate">
                  {request.reason}
                </h1>
                <p className="text-[11px] text-slate-500 truncate">
                  {request.student_name}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <div className="bg-slate-50 rounded-xl px-2.5 py-1.5 border border-slate-100 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                <div className="min-w-0">
                  <p className="text-[9px] text-slate-400 leading-none">วันที่ขอ</p>
                  <p className="font-bold text-slate-800 truncate mt-0.5">{request.leave_date}</p>
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl px-2.5 py-1.5 border border-slate-100 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                <div className="min-w-0">
                  <p className="text-[9px] text-slate-400 leading-none">เวลาออก–กลับ</p>
                  <p className="font-bold text-slate-800 truncate mt-0.5">
                    {request.allowed_start_time}–
                    {request.allowed_end_time === 'ไม่กลับ' ? 'ไม่กลับ' : `${request.allowed_end_time} น.`}
                  </p>
                </div>
              </div>

              <div className="col-span-2 bg-slate-50 rounded-xl px-2.5 py-1.5 border border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <p className="font-bold text-slate-800 truncate">
                    {request.destination_name || 'นอกสถานศึกษา'}
                  </p>
                </div>
                {request.destination_lat && request.destination_lng && (
                  <a
                    href={`https://www.google.com/maps?q=${request.destination_lat},${request.destination_lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#0066CC] hover:underline shrink-0"
                  >
                    <span>แผนที่</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <div className="col-span-2 bg-slate-50 rounded-xl px-2.5 py-1.5 border border-slate-100 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <p className="text-[11px] font-semibold text-slate-700 truncate">
                  {request.course_name
                    ? `วิชา: ${request.course_name}`
                    : isStep1AutoSkipped
                    ? 'ไม่มีคาบเรียนที่มีครูผู้สอน (พักเที่ยง/คาบว่าง/เรียนรู้ด้วยตนเอง)'
                    : 'ไม่ระบุรายวิชา'}
                </p>
              </div>
            </div>
          </div>

          {/* Card 2: Compact 5-Step Horizontal Pipeline */}
          <div className="bg-white rounded-2xl p-3 border border-slate-200/80 shadow-xs space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-extrabold text-slate-900 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0066CC]" />
                <span>สายพานอนุมัติ 5 ขั้นตอน</span>
              </h2>
              <span className="text-[9px] text-slate-400">{request.created_at}</span>
            </div>

            <div className="grid grid-cols-5 gap-1 text-center">
              {steps.map((s) => {
                const isApproved = s.status === 'approved' && !s.autoSkipped;
                const isRejected = s.status === 'rejected';
                const isCurrent =
                  request.overall_status === 'pending' && request.current_step === s.step;

                return (
                  <div
                    key={s.step}
                    className={`rounded-xl p-1.5 border flex flex-col items-center ${
                      s.autoSkipped
                        ? 'bg-sky-50 border-sky-200'
                        : isApproved
                        ? 'bg-emerald-50 border-emerald-200'
                        : isRejected
                        ? 'bg-rose-50 border-rose-200'
                        : isCurrent
                        ? 'bg-amber-50 border-amber-300 ring-1 ring-amber-300'
                        : 'bg-slate-50 border-slate-100'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                        s.autoSkipped
                          ? 'bg-sky-500 text-white'
                          : isApproved
                          ? 'bg-emerald-500 text-white'
                          : isRejected
                          ? 'bg-rose-500 text-white'
                          : isCurrent
                          ? 'bg-amber-400 text-amber-950'
                          : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {s.autoSkipped ? '⏭' : isApproved ? '✓' : isRejected ? '✕' : s.step}
                    </div>
                    <p className="text-[9px] font-bold text-slate-800 mt-1 leading-none truncate w-full">
                      {s.shortTitle}
                    </p>
                    <p
                      className="text-[8px] text-slate-500 mt-0.5 truncate w-full leading-tight"
                      title={s.name}
                    >
                      {s.name.replace(/^คุณ/, '')}
                    </p>
                    <span
                      className={`text-[8px] font-bold mt-0.5 leading-none ${
                        s.autoSkipped
                          ? 'text-sky-700'
                          : isApproved
                          ? 'text-emerald-700'
                          : isRejected
                          ? 'text-rose-700'
                          : isCurrent
                          ? 'text-amber-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {s.autoSkipped
                        ? 'ข้ามขั้น 1'
                        : isApproved
                        ? 'ผ่านแล้ว'
                        : isRejected
                        ? 'ไม่ผ่าน'
                        : isCurrent
                        ? 'รอตรวจ'
                        : 'รอคิว'}
                    </span>
                  </div>
                );
              })}
            </div>

            {request.overall_status === 'pending' && activeStepObj && (
              <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl px-2.5 py-1.5 text-[10px] text-amber-900 font-semibold flex items-center justify-between gap-2">
                <span className="truncate">
                  ⏳ กำลังรอ {activeStepObj.name} ({activeStepObj.roleTitle})
                </span>
              </div>
            )}

            {latestRemark && (
              <p className="text-[10px] text-slate-600 bg-slate-50 rounded-xl px-2.5 py-1.5 border border-slate-100 leading-snug">
                <span className="font-bold text-slate-700">หมายเหตุ:</span> {latestRemark}
              </p>
            )}
          </div>

          {/* Card 3: Compact 3-Point Evidence Strip */}
          <div className="bg-white rounded-2xl p-3 border border-slate-200/80 shadow-xs space-y-2">
            <h2 className="text-[11px] font-extrabold text-slate-900 flex items-center gap-1">
              <ImageIcon className="w-3.5 h-3.5 text-[#0066CC]" />
              <span>หลักฐานภาพ 3 จุด (แตะเพื่อขยาย)</span>
            </h2>

            <div className="grid grid-cols-3 gap-2">
              {evidencePhotos.map((item) => (
                <div
                  key={item.label}
                  className="bg-slate-50 rounded-xl p-1.5 border border-slate-100 flex flex-col items-center text-center"
                >
                  <p className="text-[9px] font-bold text-slate-600 mb-1 truncate w-full">
                    {item.label}
                  </p>
                  {item.url ? (
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(item.url!)}
                      className="w-full h-14 rounded-lg overflow-hidden border border-slate-200 hover:opacity-90 transition-opacity cursor-pointer bg-white"
                    >
                      <img
                        src={item.url}
                        alt={item.label}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <div className="w-full h-14 rounded-lg border border-dashed border-slate-200 flex items-center justify-center text-[9px] text-slate-400">
                      ไม่มีรูป
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Compact Gate Logs (only if exists) */}
          {gateLogs.length > 0 && (
            <div className="bg-white rounded-2xl px-3 py-2 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
              <span className="font-bold text-slate-700">ประวัติผ่านไม้กั้น:</span>
              <div className="flex flex-wrap gap-1.5">
                {gateLogs.map((log) => (
                  <span
                    key={log.id}
                    className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold"
                  >
                    {log.direction === 'exit' ? '🚪 ออก' : '🏫 กลับ'} {log.gate_opened_at?.slice(11, 16)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Compact Action Bar */}
        <div className="pt-1 pb-2 space-y-2">
          {showCancelConfirm ? (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-rose-900">
                ยืนยันยกเลิก {request.request_code}?
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={handleCancelRequest}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  {isCancelling ? 'กำลังยกเลิก...' : 'ยืนยัน'}
                </button>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => setShowCancelConfirm(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  ไม่
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {canOpenTrip && (
                <Link
                  href={`/trip/${request.id}`}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all"
                >
                  <Navigation className="w-4 h-4" />
                  <span>เปิดหน้าเดินทางสด</span>
                </Link>
              )}

              {canCancel && (
                <button
                  type="button"
                  onClick={() => setShowCancelConfirm(true)}
                  className="flex-1 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                  <span>ยกเลิกคำขอนี้</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Image Preview Modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={previewUrl}
            alt="ภาพหลักฐานขยาย"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}

export default function RequestDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] bg-[#F4F7FA] flex items-center justify-center p-4">
          <div className="flex flex-col items-center gap-2 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-[#0066CC]" />
            <p className="text-xs font-medium">กำลังโหลดรายละเอียดคำร้อง...</p>
          </div>
        </div>
      }
    >
      <RequestDetailContent />
    </Suspense>
  );
}
