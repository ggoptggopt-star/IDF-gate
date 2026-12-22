'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Send,
  Paperclip,
  CheckCircle2,
  ExternalLink,
  ScanFace,
  Image as ImageIcon,
  X,
  Clock,
  UserCheck,
  XCircle,
  RotateCcw,
  Zap,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { compressImageFile } from '@/lib/imageCompressor';
import { LeaveRequest } from '@/types';
import ChatMapPicker from '@/components/ChatMapPicker';
import { playNotificationSound, sendSystemNotification } from '@/lib/notifications';

export interface ChatSlots {
  leave_date?: string | null;
  leave_date_text?: string | null;
  destination_name?: string | null;
  destination_lat?: number | null;
  destination_lng?: number | null;
  category?: 'medical' | 'personal' | 'department' | 'parent_pickup' | null;
  reason?: string | null;
  allowed_start_time?: string | null;
  allowed_end_time?: string | null;
  attachment_path?: string | null;
  attachment_prompted?: boolean;
}

export interface ChatOption {
  label: string;
  actionValue: string;
  variant?: 'default' | 'primary' | 'success' | 'danger' | 'home';
}

interface ChatMessage {
  id: string;
  sender: 'student' | 'bot' | 'system' | 'teacher';
  text?: string;
  time: string;
  timestamp?: number;
  dateStr?: string;
  poweredBy?: string;
  attachmentUrl?: string | null;
  requestCard?: LeaveRequest;
  options?: ChatOption[];
  checkinCard?: {
    destination: string;
    distance_m: number;
    verified: boolean;
    time: string;
    maps_url: string;
  };
}

// Preset In-Chat Capsule Option Sets
const TEACHER_MENU_OPTIONS: ChatOption[] = [
  { label: '📋 ตรวจสอบคิวรออนุมัติ', actionValue: 'act_teacher_queue', variant: 'primary' },
  { label: '🚶 ติดตามนักเรียนที่อยู่นอกวิทยาลัย', actionValue: 'act_teacher_tracking', variant: 'default' },
  { label: '📊 สรุปรายงานคำร้องวันนี้', actionValue: 'act_teacher_summary', variant: 'default' },
  { label: '🛡️ สายพานการอนุมัติ 5 ขั้นตอน', actionValue: 'act_teacher_rules', variant: 'default' },
];

const MAIN_MENU_OPTIONS: ChatOption[] = [
  { label: '🚪 ขออนุญาตออกนอกวิทยาลัย', actionValue: 'act_leave', variant: 'primary' },
  { label: '📋 ติดตามสถานะคำร้องของฉัน', actionValue: 'act_status', variant: 'default' },
  { label: '❓ คำถามที่พบบ่อย (FAQ)', actionValue: 'act_faq', variant: 'default' },
];

const CATEGORY_OPTIONS: ChatOption[] = [
  { label: '🏥 พบแพทย์ / ป่วย', actionValue: 'cat_medical', variant: 'default' },
  { label: '🧳 ธุระส่วนตัว', actionValue: 'cat_personal', variant: 'default' },
  { label: '📁 ธุระแผนกวิชา', actionValue: 'cat_department', variant: 'default' },
  { label: '🚗 ผู้ปกครองมารับ', actionValue: 'cat_parent_pickup', variant: 'default' },
  { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
];

const DESTINATION_OPTIONS: ChatOption[] = [
  { label: '📍 เลือกบนแผนที่ GPS', actionValue: 'dest_map', variant: 'primary' },
  { label: '🏥 รพ.องครักษ์', actionValue: 'dest_hospital', variant: 'default' },
  { label: '🛍️ ตลาดองครักษ์', actionValue: 'dest_market', variant: 'default' },
  { label: '🏠 คลอง 15', actionValue: 'dest_klong15', variant: 'default' },
  { label: '🏠 คลอง 16', actionValue: 'dest_klong16', variant: 'default' },
  { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
];

const TIME_OPTIONS: ChatOption[] = [
  { label: '⏰ 12:00 - ไม่กลับ', actionValue: 'time_noon_noreturn', variant: 'default' },
  { label: '⏰ 12:00 - 13:00 น.', actionValue: 'time_lunch', variant: 'default' },
  { label: '⏰ 13:00 - 16:30 น.', actionValue: 'time_afternoon', variant: 'default' },
  { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
];

const ATTACHMENT_OPTIONS: ChatOption[] = [
  { label: '📎 อัปโหลดรูปใบนัด / แชท', actionValue: 'attach_upload', variant: 'primary' },
  { label: '⏩ ไม่มีเอกสารแนบ (ข้าม)', actionValue: 'attach_skip', variant: 'default' },
  { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
];

const CONFIRM_OPTIONS: ChatOption[] = [
  { label: '✓ ยืนยันยื่นคำร้อง', actionValue: 'confirm_send', variant: 'success' },
  { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
];

const FAQ_OPTIONS: ChatOption[] = [
  { label: '🔒 วิธีสแกนใบหน้าเปิดไม้กั้น', actionValue: 'faq_scan', variant: 'default' },
  { label: '📚 ดูตารางเรียนของห้องฉัน', actionValue: 'faq_schedule', variant: 'default' },
  { label: '🛡️ กฎการอนุมัติ 5 ขั้นตอน', actionValue: 'faq_rules', variant: 'default' },
  { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
];

function getMessengerDivider(curr: ChatMessage, prev?: ChatMessage): { show: boolean; label: string } {
  const currTs = curr.timestamp || Date.now();
  const currD = new Date(currTs);
  const now = new Date();

  const thaiMonths = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
  ];

  const formatFullDateTime = (d: Date) => {
    const isToday = d.toDateString() === now.toDateString();
    const yesterday = new Date(now.getTime() - 86400000);
    const isYesterday = d.toDateString() === yesterday.toDateString();
    const timeStr = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false }) + ' น.';

    if (isToday) return `วันนี้ เวลา ${timeStr}`;
    if (isYesterday) return `เมื่อวานนี้ เวลา ${timeStr}`;
    return `${d.getDate()} ${thaiMonths[d.getMonth()]} ${d.getFullYear() + 543} เวลา ${timeStr}`;
  };

  const formatTimeOnly = (d: Date) => {
    return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false }) + ' น.';
  };

  if (!prev) {
    return { show: true, label: formatFullDateTime(currD) };
  }

  const prevTs = prev.timestamp || currTs;
  const prevD = new Date(prevTs);

  if (currD.toDateString() !== prevD.toDateString() || (curr.dateStr && prev.dateStr && curr.dateStr !== prev.dateStr)) {
    return { show: true, label: formatFullDateTime(currD) };
  }

  if (Math.abs(currTs - prevTs) > 15 * 60 * 1000) {
    return { show: true, label: formatTimeOnly(currD) };
  }

  return { show: false, label: '' };
}

function ChatContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [user, isLoading, router]);

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [latestRequest, setLatestRequest] = useState<LeaveRequest | null>(null);
  const [activeRequestDates, setActiveRequestDates] = useState<string[]>([]);
  const [pendingRequests, setPendingRequests] = useState<LeaveRequest[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentSlots, setCurrentSlots] = useState<ChatSlots>({});
  const [missingSlots, setMissingSlots] = useState<string[]>([]);
  const [askAttachmentNow, setAskAttachmentNow] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [selectedAttachmentUrl, setSelectedAttachmentUrl] = useState<string | null>(null);
  const [previewModalUrl, setPreviewModalUrl] = useState<string | null>(null);
  const [geminiApiKey, setGeminiApiKey] = useState<string>('');
  const [showMapPicker, setShowMapPicker] = useState<boolean>(false);
  const [chatMode, setChatMode] = useState<'menu' | 'leave' | 'faq'>('menu');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevPendingIdsRef = useRef<Set<string>>(new Set());

  const getApproverStep = (role?: string): number => {
    switch (role) {
      case 'subject_teacher': return 1;
      case 'advisor': return 2;
      case 'dept_head':
      case 'department_head': return 3;
      case 'discipline': return 4;
      case 'deputy_director': return 5;
      default: return 0;
    }
  };

  const getRoleTitle = (role?: string) => {
    switch (role) {
      case 'subject_teacher': return 'ครูผู้สอน';
      case 'advisor': return 'ครูที่ปรึกษา';
      case 'dept_head':
      case 'department_head': return 'หัวหน้าแผนกวิชา';
      case 'discipline': return 'งานปกครอง';
      case 'deputy_director': return 'รองผู้อำนวยการ';
      case 'admin': return 'ผู้ดูแลระบบ';
      case 'guard': return 'รปภ. ประตู 1';
      default: return 'นักศึกษา';
    }
  };

  // Helper: Sanitize any role step parentheticals like (ครูผู้สอน (ขั้นที่ 1)) across all roles
  const sanitizeMessageText = (txt?: string): string => {
    if (!txt) return '';
    return txt
      .replace(/\s*ท่าน\s*\([^)]*?(?:ครู|ผู้สอน|ที่ปรึกษา|หัวหน้า|ปกครอง|ผู้อำนวยการ|ขั้นที่)[^)]*?\)/g, ' คุณ')
      .replace(/ท่าน\s*\(ครูผู้สอน\s*\(ขั้นที่\s*\d+\)\)/g, 'คุณ')
      .replace(/\s*\([^)]*?(?:ครูผู้สอน|ครูที่ปรึกษา|หัวหน้าแผนกวิชา|งานปกครอง|รองผู้อำนวยการ)\s*\(ขั้นที่\s*\d+\)\)/g, '')
      .replace(/\s*\(ครูผู้สอน\s*\(ขั้นที่\s*\d+\)\)/g, '')
      .replace(/\s*\(ครูที่ปรึกษา\s*\(ขั้นที่\s*\d+\)\)/g, '')
      .replace(/\s*\(หัวหน้าแผนกวิชา\s*\(ขั้นที่\s*\d+\)\)/g, '')
      .replace(/\s*\(งานปกครอง\s*\(ขั้นที่\s*\d+\)\)/g, '')
      .replace(/\s*\(รองผู้อำนวยการ\s*\(ขั้นที่\s*\d+\)\)/g, '')
      .replace(/\s*\(ขั้นที่\s*\d+\)/g, '')
      .replace(/\s*ท่าน\s*\(/g, ' คุณ(');
  };

  const getRoleTitleForStep = (step: number) => {
    switch (step) {
      case 1: return 'ครูผู้สอนประจำวิชา';
      case 2: return 'ครูที่ปรึกษา';
      case 3: return 'หัวหน้าแผนกวิชา';
      case 4: return 'เจ้าหน้าที่งานปกครอง';
      case 5: return 'รองผู้อำนวยการฝ่ายพัฒนากิจการฯ';
      default: return 'รอดำเนินการ';
    }
  };

  const userStep = getApproverStep(user?.role);
  const isApprover = userStep > 0 || user?.role === 'admin';
  const isGuard = user?.role === 'guard';
  const [testPassBusy, setTestPassBusy] = useState<'create' | 'delete' | null>(null);
  const hasActiveTestPass = Boolean(
    latestRequest &&
      latestRequest.id?.startsWith('req-test-') &&
      ['approved', 'completed_exit'].includes(latestRequest.overall_status) &&
      latestRequest.trip_stage !== 'completed'
  );

  const handleCreateTestPass = async () => {
    if (testPassBusy) return;
    const studentId = user?.id || 'user-stu-akkaracha';
    setTestPassBusy('create');
    try {
      const res = await fetch('/api/requests/test-pass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ student_id: studentId }),
      });
      const data = await res.json();
      const nowTime = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
      const todayStr = new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
      if (data.success && data.request) {
        setLatestRequest(data.request);
        setMessages((prev) => [
          ...prev,
          {
            id: `bot-test-pass-${Date.now()}`,
            sender: 'bot',
            text: `⚡ สร้างคำร้องทดสอบสำเร็จ (${data.request.request_code})!\n• อนุมัติครบ 5 ขั้นตอนทันที\n• ช่วงเวลา: 00:00 - 23:59 น. (สแกนหน้าเปิดไม้กั้นที่ประตูได้ตลอด 24 ชม.)\n• เมื่อสแกนผ่านประตู หน้า GPS จะเด้งอัตโนมัติครับ`,
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
            requestCard: data.request,
          },
        ]);
      } else {
        alert(data.error || 'ไม่สามารถสร้างคำร้องทดสอบได้');
      }
    } catch {
      alert('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อสร้างคำร้องทดสอบได้');
    } finally {
      setTestPassBusy(null);
    }
  };

  const handleDeleteTestPass = async () => {
    if (testPassBusy) return;
    const studentId = user?.id || 'user-stu-akkaracha';
    setTestPassBusy('delete');
    try {
      const res = await fetch(`/api/requests/test-pass?student_id=${encodeURIComponent(studentId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      const nowTime = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
      const todayStr = new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
      if (data.success) {
        if (latestRequest?.id?.startsWith('req-test-')) {
          setLatestRequest(null);
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `bot-test-del-${Date.now()}`,
            sender: 'bot',
            text:
              data.deletedCount > 0
                ? `🗑️ ลบคำร้องทดสอบออกเรียบร้อยแล้ว (${data.deletedCount} รายการ) — คำร้องจริงของคุณไม่ได้รับผลกระทบครับ`
                : 'ไม่มีคำร้องทดสอบค้างอยู่ในระบบครับ',
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
          },
        ]);
      } else {
        alert(data.error || 'ไม่สามารถลบคำร้องทดสอบได้');
      }
    } catch {
      alert('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อลบคำร้องทดสอบได้');
    } finally {
      setTestPassBusy(null);
    }
  };

  // Strict person-level ownership check for current approval step
  const isAssignedToCurrentStep = (req?: LeaveRequest | null): boolean => {
    if (!req || req.overall_status !== 'pending') return false;
    if (user?.role === 'admin') return true;
    const uid = user?.id;
    if (!uid) return false;
    switch (req.current_step) {
      case 1: return req.step1_teacher_id === uid;
      case 2: return req.step2_advisor_id === uid;
      case 3: return req.step3_dept_head_id === uid;
      case 4: return req.step4_discipline_id === uid;
      case 5: return req.step5_deputy_id === uid;
      default: return false;
    }
  };

  // Helper: Format user display name with "คุณ" according to user preferences
  const getUserDisplayName = (targetUser?: any): string => {
    if (!targetUser) return 'คุณ';
    const fullName = typeof targetUser === 'string' ? targetUser : targetUser?.full_name;
    if (!fullName) return 'คุณ';
    let name = String(fullName).trim();
    name = name.replace(/\s*\(.*?\)\s*/g, '').trim();
    name = name.replace(/\s*วก\.องครักษ์\s*/g, '').trim();
    name = name.replace(/^(นาย|นางสาว|นาง|ครู|อาจารย์)\s*/, '').trim();
    return name.startsWith('คุณ') ? name : `คุณ${name}`;
  };

  // Smart User Scrolling State
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isUserNearBottomRef = useRef(true);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);
  const prevMessagesCountRef = useRef(messages.length);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const threshold = 120;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
    isUserNearBottomRef.current = nearBottom;
    setShowScrollBottomBtn(!nearBottom);
  };

  const scrollToBottom = (force = false, behavior: ScrollBehavior = 'smooth') => {
    if (force || isUserNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior });
      isUserNearBottomRef.current = true;
      setShowScrollBottomBtn(false);
    }
  };

  useEffect(() => {
    if (messages.length > prevMessagesCountRef.current) {
      if (isUserNearBottomRef.current) {
        scrollToBottom(false);
      }
    }
    prevMessagesCountRef.current = messages.length;
  }, [messages.length]);

  // Load API key from localStorage
  useEffect(() => {
    const savedKey = localStorage.getItem('sgp_gemini_api_key');
    if (savedKey) setGeminiApiKey(savedKey);
  }, []);

  // Helper: Identify teacher-specific messages
  const isTeacherMsg = (m: ChatMessage): boolean => {
    if (!m) return false;
    // Messages containing request cards or student request codes are NOT teacher messages
    if (m.requestCard || (m.text && /#GP-\d{4}-\d+/i.test(m.text))) return false;
    if (m.sender === 'teacher') return true;
    const idStr = String(m.id || '');
    if (
      idStr.startsWith('teacher-') ||
      idStr.startsWith('bot-teacher-') ||
      idStr.startsWith('bot-queue-') ||
      idStr.startsWith('bot-track-') ||
      idStr.startsWith('bot-summary-') ||
      idStr.startsWith('action-confirm-') ||
      idStr.startsWith('incoming-alert-')
    ) {
      return true;
    }
    if (m.options && m.options.some((o) => o.actionValue && o.actionValue.startsWith('act_teacher_'))) {
      return true;
    }
    const txt = m.text || '';
    if (
      txt.includes('เมนูหลักอาจารย์') ||
      txt.includes('กลับสู่เมนูหลักอาจารย์') ||
      txt.includes('รอดำเนินการในขั้นของท่าน') ||
      txt.includes('การพิจารณาในขั้นของท่าน') ||
      txt.includes('ผู้ช่วยประจำสายพานการพิจารณาคำร้อง') ||
      txt.includes('ตรวจสอบคิวรออนุมัติ') ||
      txt.includes('ติดตามนักเรียนที่อยู่นอกวิทยาลัย') ||
      txt.includes('สรุปรายงานคำร้องวันนี้') ||
      txt.includes('คิวรออนุมัติ')
    ) {
      return true;
    }
    return false;
  };

  // Helper: Identify student leave-request-specific messages
  const isStudentLeaveMsg = (m: ChatMessage): boolean => {
    if (!m) return false;
    const txt = m.text || '';
    if (
      txt.includes('ผมคือน้องเกต AI ผู้ช่วยระบบขออนุญาตออกนอกวิทยาลัย') ||
      txt.includes('ขออนุญาตออกนอกวิทยาลัย') ||
      txt.includes('กรุณาเลือกหมวดหมู่') ||
      txt.includes('หมวดหมู่: ') ||
      txt.includes('ระบุพิกัดสถานที่ปลายทาง') ||
      txt.includes('เลือกบนแผนที่ GPS') ||
      txt.includes('ช่วงเวลาเดินทางในแผนที่') ||
      txt.includes('ยินดีให้บริการครับ\nแตะเลือกเมนูด้านล่าง') ||
      txt.includes('น้องเกต AI')
    ) {
      return true;
    }
    if (
      m.options &&
      m.options.some(
        (o) =>
          o.actionValue === 'act_leave' ||
          o.actionValue.startsWith('cat_') ||
          o.actionValue.startsWith('dest_') ||
          o.actionValue.startsWith('time_') ||
          o.actionValue.startsWith('attach_') ||
          o.actionValue === 'confirm_send'
      )
    ) {
      return true;
    }
    return false;
  };

  // Filter out any legacy mock messages, hardcoded dummy requests, or cross-role leaks
  const cleanLegacyMsgs = (list: ChatMessage[]): ChatMessage[] => {
    return list.filter((m) => {
      if (!m || !m.id) return false;
      const idStr = String(m.id);
      if (idStr.startsWith('req-card-')) return false;
      if (idStr.startsWith('msg-approver-')) return false;
      if (idStr.startsWith('msg-guard-')) return false;
      if (idStr === 'msg-1' || idStr === 'msg-2' || idStr === 'msg-checkin') return false;
      if (idStr === 'welcome-greet' || idStr === 'welcome-options' || idStr === 'welcome-greet-fallback') return false;
      if (idStr.startsWith('welcome-greet-') || idStr.startsWith('welcome-options-')) return false;

      // Filter out teacher messages from student view
      if (!isApprover && !isGuard) {
        if (isTeacherMsg(m)) return false;
      }

      // Filter out student leave messages from teacher view
      if (isApprover) {
        if (isStudentLeaveMsg(m)) return false;
      }

      return true;
    }).map((m) => {
      if (m && typeof m.text === 'string') {
        return { ...m, text: sanitizeMessageText(m.text) };
      }
      return m;
    });
  };

  // Helper to ensure only 1 greeting per day exists in history
  const deduplicateDailyGreetings = (list: ChatMessage[], todayStr: string): ChatMessage[] => {
    const seenGreetingDates = new Set<string>();
    const result: ChatMessage[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (typeof m.id === 'string' && m.id.startsWith('greet-')) {
        const dKey = m.dateStr || todayStr;
        if (seenGreetingDates.has(dKey)) {
          continue;
        }
        seenGreetingDates.add(dKey);
      }
      result.unshift(m);
    }
    return result;
  };

  const currentUserId = user?.id || (isApprover ? 'user-teacher-demo' : isGuard ? 'user-guard-demo' : 'user-stu-akkaracha');
  const messagesUserIdRef = useRef<string>(currentUserId);

  // When switching user/role: immediately isolate state so messages don't cross-contaminate
  useEffect(() => {
    if (messagesUserIdRef.current !== currentUserId) {
      messagesUserIdRef.current = currentUserId;
      setMessages([]);
      setCurrentSlots({});
      setMissingSlots([]);
      setShowMapPicker(false);
      setChatMode('menu');
    }
  }, [currentUserId]);

  // One-time client-side purge of chat history & slots in browser's localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (localStorage.getItem('sgp_chat_full_reset_v21') !== 'true') {
        Object.keys(localStorage).forEach((key) => {
          if (
            key.startsWith('sgp_chat_history_') ||
            key.startsWith('sgp_chat_slots_') ||
            key.startsWith('sgp_last_greet_date_')
          ) {
            localStorage.removeItem(key);
          }
        });
        localStorage.setItem('sgp_chat_full_reset_v21', 'true');
      }
      if (localStorage.getItem('sgp_chat_clean_v20') !== 'true') {
        Object.keys(localStorage).forEach((key) => {
          if (key.startsWith('sgp_chat_history_')) {
            try {
              const raw = localStorage.getItem(key);
              if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                  const isKeyForTeacher =
                    key.includes('teacher') ||
                    key.includes('approver') ||
                    key.includes('user-t-') ||
                    key.includes('user-head-') ||
                    key.includes('user-discipline-') ||
                    key.includes('user-deputy-');
                  const cleaned = parsed
                    .filter((m: ChatMessage) => {
                      if (isKeyForTeacher) {
                        return !isStudentLeaveMsg(m);
                      } else {
                        return !isTeacherMsg(m);
                      }
                    })
                    .map((m: ChatMessage) => {
                      if (m && typeof m.text === 'string') {
                        return { ...m, text: sanitizeMessageText(m.text) };
                      }
                      return m;
                    });
                  localStorage.setItem(key, JSON.stringify(cleaned));
                }
              }
            } catch {}
          }
          if (key.startsWith('sgp_last_greet_date_user-head-')) {
            localStorage.removeItem(key);
          }
        });
        localStorage.setItem('sgp_chat_clean_v20', 'true');
      }
    } catch {}
  }, []);

  // Cross-device Cloud Chat Sync refs (syncs messages across PC & Mobile per account)
  const cloudHydratedForUserRef = useRef<string | null>(null);
  const lastCloudUpdatedAtRef = useRef<string | null>(null);
  const applyingFromCloudRef = useRef<boolean>(false);
  const isSubmittingRef = useRef<boolean>(false);
  const cloudPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  // Pull & poll chat history from Cloud DB (Turso / SQLite) every 3s + on focus/tab return
  useEffect(() => {
    if (typeof window === 'undefined' || !currentUserId) return;
    let cancelled = false;
    cloudHydratedForUserRef.current = null;
    lastCloudUpdatedAtRef.current = null;

    const pullFromCloud = async (isInitial: boolean) => {
      if (cancelled) return;
      if (!isInitial && isSubmittingRef.current) return;
      try {
        const res = await fetch(
          `/api/chat/history?user_id=${encodeURIComponent(currentUserId)}`,
          { cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data.success || !Array.isArray(data.messages)) return;

        if (isInitial) {
          cloudHydratedForUserRef.current = currentUserId;
          if (data.messages.length > 0 && data.updatedAt) {
            lastCloudUpdatedAtRef.current = data.updatedAt;
            applyingFromCloudRef.current = true;
            messagesUserIdRef.current = currentUserId;
            const cleaned = cleanLegacyMsgs(data.messages);
            setMessages(cleaned);
            try {
              localStorage.setItem(`sgp_chat_history_${currentUserId}`, JSON.stringify(cleaned));
            } catch {}
          }
          return;
        }

        // Subsequent poll: update if another device pushed newer messages
        if (
          data.updatedAt &&
          data.updatedAt !== lastCloudUpdatedAtRef.current &&
          data.messages.length > 0
        ) {
          lastCloudUpdatedAtRef.current = data.updatedAt;
          applyingFromCloudRef.current = true;
          messagesUserIdRef.current = currentUserId;
          const cleaned = cleanLegacyMsgs(data.messages);
          setMessages(cleaned);
          try {
            localStorage.setItem(`sgp_chat_history_${currentUserId}`, JSON.stringify(cleaned));
          } catch {}
        }
      } catch {
        // Ignore transient network errors; next poll will retry
      }
    };

    // Slight delay on initial pull so it wins cleanly after initial localStorage hydration
    const initTimer = setTimeout(() => pullFromCloud(true), 250);
    const pollInterval = setInterval(() => pullFromCloud(false), 3000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') pullFromCloud(false);
    };
    const onFocus = () => pullFromCloud(false);

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      clearTimeout(initTimer);
      clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [currentUserId]);

  // Save chat messages and slots to localStorage + push to Cloud DB when updated locally
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (messagesUserIdRef.current === currentUserId && messages.length > 0) {
      try {
        localStorage.setItem(`sgp_chat_history_${currentUserId}`, JSON.stringify(messages));
        localStorage.setItem(`sgp_chat_slots_${currentUserId}`, JSON.stringify(currentSlots));
      } catch (e) {
        console.warn('Failed to save chat to localStorage:', e);
      }

      // Skip echoing back to cloud if this state update just came from cloud sync
      if (applyingFromCloudRef.current) {
        applyingFromCloudRef.current = false;
        return;
      }

      // Push local changes to Cloud DB (debounced 350ms) once initial cloud pull is complete
      if (cloudHydratedForUserRef.current === currentUserId && !isSubmitting) {
        if (cloudPushTimerRef.current) clearTimeout(cloudPushTimerRef.current);
        const targetUid = currentUserId;
        const payloadMsgs = messages.slice(-80);
        cloudPushTimerRef.current = setTimeout(async () => {
          try {
            const res = await fetch('/api/chat/history', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ user_id: targetUid, messages: payloadMsgs }),
            });
            const data = await res.json();
            if (data.success && data.updatedAt) {
              lastCloudUpdatedAtRef.current = data.updatedAt;
            }
          } catch {
            // Ignore transient network errors
          }
        }, 350);
      }
    }
  }, [messages, currentSlots, currentUserId, isSubmitting]);

  // Create clean daily greeting message based on role
  const createDailyGreeting = (
    targetUser: any,
    targetRole: string | undefined,
    pendingCount: number,
    timeStr: string,
    todayStr: string
  ): ChatMessage => {
    const isTargetGuard = targetRole === 'guard';
    const isTargetApprover = (targetRole && targetRole !== 'student' && targetRole !== 'guard') || targetRole === 'admin';

    if (isTargetApprover) {
      let greetText = `สวัสดีครับ ${getUserDisplayName(targetUser)} 👋\nผมคือ AI ผู้ช่วยประจำสายพานการพิจารณาคำร้อง ยินดีให้บริการครับ`;
      if (pendingCount > 0) {
        greetText += `\n\n📌 ขณะนี้มีคำร้องขออนุญาตออกนอกสถานศึกษารอดำเนินการในขั้นของ${getUserDisplayName(targetUser)} (${pendingCount} รายการ) ครับ\nท่านสามารถแตะเลือกเมนูด้านล่าง หรือพิมพ์ "อนุมัติ" ได้เลยครับ`;
      } else {
        greetText += `\n\n✓ ขณะนี้ไม่มีคำร้องค้างรอการพิจารณาในขั้นของ${getUserDisplayName(targetUser)} ครับ ท่านสามารถตรวจสอบคิว ติดตามนักเรียนที่กำลังอยู่นอกวิทยาลัย หรือดูสรุปรายงานได้เลยครับ`;
      }
      return {
        id: `greet-${Date.now()}`,
        sender: 'bot',
        text: greetText,
        time: timeStr,
        timestamp: Date.now(),
        dateStr: todayStr,
        poweredBy: 'Google Gemini AI',
        options: TEACHER_MENU_OPTIONS,
      };
    }

    if (isTargetGuard) {
      return {
        id: `greet-${Date.now()}`,
        sender: 'bot',
        text: `สวัสดีครับ ${getUserDisplayName(targetUser)} ประจำป้อมประตู 1 (วิทยาลัยการอาชีพองครักษ์) 👋\nระบบเชื่อมโยงข้อมูลคำร้องและกล้อง AI สแกนใบหน้าพร้อมทำงานครับ`,
        time: timeStr,
        timestamp: Date.now(),
        dateStr: todayStr,
        poweredBy: 'Google Gemini AI',
      };
    }

    // Default / Student View
    return {
      id: `greet-${Date.now()}`,
      sender: 'bot',
      text: `สวัสดีครับ ${getUserDisplayName(targetUser)} 👋\nผมคือน้องเกต AI ผู้ช่วยระบบขออนุญาตออกนอกวิทยาลัยและควบคุมไม้กั้นอัตโนมัติ ยินดีให้บริการครับ\nแตะเลือกเมนูด้านล่างหรือพิมพ์ข้อความคุยกับผมได้เลยครับ 🏫`,
      time: timeStr,
      timestamp: Date.now(),
      dateStr: todayStr,
      poweredBy: 'Google Gemini AI',
      options: MAIN_MENU_OPTIONS,
    };
  };

  const handleResetChat = () => {
    if (confirm('คุณต้องการเริ่มการสนทนาใหม่และล้างประวัติแชทใช่หรือไม่?')) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`sgp_chat_history_${currentUserId}`);
        localStorage.removeItem(`sgp_chat_slots_${currentUserId}`);
      }
      setCurrentSlots({});
      setMissingSlots([]);
      setAskAttachmentNow(false);
      setSelectedAttachmentUrl(null);
      setShowMapPicker(false);
      setChatMode('menu');
      const now = new Date();
      const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const freshGreet = createDailyGreeting(user, user?.role, pendingRequests.length, nowTime, todayStr);
      messagesUserIdRef.current = currentUserId;
      setMessages([freshGreet]);
    }
  };

  // Helper: Return to Main Menu
  const handleReturnToMainMenu = () => {
    const now = new Date();
    const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    setShowMapPicker(false);
    setCurrentSlots({});
    setMissingSlots([]);
    setAskAttachmentNow(false);
    setChatMode('menu');

    if (isApprover) {
      setMessages((prev) => [
        ...prev,
        {
          id: `teacher-menu-ret-${Date.now()}`,
          sender: 'teacher',
          text: '🏠 กลับสู่เมนูหลักอาจารย์',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-teacher-menu-${Date.now()}`,
          sender: 'bot',
          text: `ยินดีให้บริการครับ ${getUserDisplayName(user)} สามารถแตะเลือกเมนูที่ต้องการ หรือพิมพ์สั่งงานได้เลยครับ:`,
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: TEACHER_MENU_OPTIONS,
        },
      ]);
      return;
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `stu-menu-${Date.now()}`,
        sender: 'student',
        text: '🏠 กลับสู่เมนูหลัก',
        time: nowTime,
        timestamp: Date.now(),
        dateStr: todayStr,
      },
      {
        id: `bot-menu-${Date.now()}`,
        sender: 'bot',
        text: 'กลับสู่เมนูหลักเรียบร้อยครับ กรุณาเลือกรายการที่ต้องการทำรายการครับ:',
        time: nowTime,
        timestamp: Date.now() + 50,
        dateStr: todayStr,
        poweredBy: 'Google Gemini AI',
        options: MAIN_MENU_OPTIONS,
      },
    ]);
  };

  // Teacher: Check Queue of Requests
  const handleTeacherQueueCheck = async () => {
    const now = new Date();
    const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    try {
      const res = await fetch('/api/requests');
      const data = await res.json();
      const allReqs: LeaveRequest[] = data.success && data.requests ? data.requests : [];

      const waitingForMe = allReqs.filter((r) => isAssignedToCurrentStep(r));

      setPendingRequests(waitingForMe);

      if (waitingForMe.length === 0) {
        setMessages((prev) => [
          ...prev,
          {
            id: `teacher-queue-click-${Date.now()}`,
            sender: 'student',
            text: '📋 ตรวจสอบคิวรออนุมัติ',
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
          },
          {
            id: `bot-queue-empty-${Date.now()}`,
            sender: 'bot',
            text: `ขณะนี้ไม่มีคำร้องค้างรอการพิจารณาในขั้นของ${getUserDisplayName(user)} ครับ 🎉\nหากมีคำร้องใหม่ยื่นเข้ามา ระบบจะส่งเสียงแจ้งเตือนและส่งคำร้องมาที่ห้องแชทนี้ทันทีครับ`,
            time: nowTime,
            timestamp: Date.now() + 50,
            dateStr: todayStr,
            poweredBy: 'Google Gemini AI',
            options: [{ label: '🏠 เมนูหลักอาจารย์', actionValue: 'act_teacher_menu', variant: 'home' }],
          },
        ]);
      } else {
        const queueMessages: ChatMessage[] = [
          {
            id: `teacher-queue-click-${Date.now()}`,
            sender: 'student',
            text: '📋 ตรวจสอบคิวรออนุมัติ',
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
          },
          {
            id: `bot-queue-intro-${Date.now()}`,
            sender: 'bot',
            text: `พบคำร้องรอดำเนินการในขั้นของ${getUserDisplayName(user)} (${waitingForMe.length} รายการ) ครับ:\nท่านสามารถกดปุ่ม [✓ อนุมัติ] หรือ [✗ ไม่อนุมัติ] ที่การ์ดคำร้องด้านล่างได้ทันที:`,
            time: nowTime,
            timestamp: Date.now() + 20,
            dateStr: todayStr,
            poweredBy: 'Google Gemini AI',
          },
        ];

        waitingForMe.forEach((req, idx) => {
          queueMessages.push({
            id: `bot-queue-card-${req.id}-${Date.now() + idx}`,
            sender: 'bot',
            time: nowTime,
            timestamp: Date.now() + 50 + idx * 20,
            dateStr: todayStr,
            requestCard: req,
            options:
              idx === waitingForMe.length - 1
                ? [{ label: '🏠 เมนูหลักอาจารย์', actionValue: 'act_teacher_menu', variant: 'home' }]
                : undefined,
          });
        });

        setMessages((prev) => [...prev, ...queueMessages]);
      }
    } catch (err) {
      console.error(err);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-queue-err-${Date.now()}`,
          sender: 'bot',
          text: '⚠️ ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อดึงคิวรออนุมัติได้ชั่วคราว กรุณาลองใหม่อีกครั้งครับ',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
          options: [
            { label: '🔄 ลองตรวจคิวอีกครั้ง', actionValue: 'act_teacher_queue', variant: 'primary' },
            { label: '🏠 กลับสู่เมนูหลักอาจารย์', actionValue: 'act_main_menu', variant: 'home' },
          ],
        },
      ]);
    }
  };

  // Teacher: Track active outgoing students
  const handleTeacherTrackingCheck = async () => {
    const now = new Date();
    const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    try {
      const res = await fetch('/api/requests');
      const data = await res.json();
      const allReqs: LeaveRequest[] = data.success && data.requests ? data.requests : [];

      const traveling = allReqs.filter((r) => {
        if (r.overall_status === 'returned' || r.overall_status === 'rejected') return false;
        return (
          r.overall_status === 'approved' ||
          r.synced_to_gate === 1 ||
          r.trip_stage === 'heading_to_dest' ||
          r.trip_stage === 'at_dest' ||
          r.trip_stage === 'heading_back' ||
          (r.overall_status === 'completed_exit' && r.is_return_required === 1 && !r.return_arrived_at)
        );
      });

      if (traveling.length === 0) {
        setMessages((prev) => [
          ...prev,
          {
            id: `teacher-track-click-${Date.now()}`,
            sender: 'student',
            text: '🚶 ติดตามนักเรียนที่อยู่นอกวิทยาลัย',
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
          },
          {
            id: `bot-track-empty-${Date.now()}`,
            sender: 'bot',
            text: 'ขณะนี้ไม่มีนักเรียนกำลังเดินทางอยู่นอกสถานศึกษาครับ\n(นักเรียนทุกคนอยู่ภายในวิทยาลัย หรือเดินทางกลับและสแกนใบหน้ารายงานตัวเรียบร้อยแล้ว)',
            time: nowTime,
            timestamp: Date.now() + 50,
            dateStr: todayStr,
            poweredBy: 'Google Gemini AI',
            options: [{ label: '🏠 เมนูหลักอาจารย์', actionValue: 'act_teacher_menu', variant: 'home' }],
          },
        ]);
      } else {
        let msg = `📍 รายชื่อนักเรียนที่กำลังอยู่นอกสถานศึกษา (${traveling.length} คน):\n\n`;
        traveling.forEach((t, i) => {
          const stageText =
            t.trip_stage === 'at_dest'
              ? 'ถึงจุดหมายแล้ว 📍'
              : t.trip_stage === 'heading_back'
              ? 'กำลังเดินทางกลับ 🔄'
              : 'กำลังเดินทางไปจุดหมาย 🚶';
          msg += `${i + 1}. ${t.student_name} (${t.group_code || 'ปวส.2/1'})\n`;
          msg += `   • ปลายทาง: ${t.destination_name}\n`;
          msg += `   • สถานะ: ${stageText} (กำหนดกลับ: ${t.allowed_end_time} น.)\n`;
          if (t.current_lat && t.current_lng) {
            msg += `   • พิกัดดาวเทียม: ${t.current_lat.toFixed(5)}, ${t.current_lng.toFixed(5)}\n`;
          }
          msg += `   👉 [แตะเพื่อดูแผนที่เรดาร์สด](/trip/${t.id})\n\n`;
        });

        setMessages((prev) => [
          ...prev,
          {
            id: `teacher-track-click-${Date.now()}`,
            sender: 'student',
            text: '🚶 ติดตามนักเรียนที่อยู่นอกวิทยาลัย',
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
          },
          {
            id: `bot-track-list-${Date.now()}`,
            sender: 'bot',
            text: msg.trim(),
            time: nowTime,
            timestamp: Date.now() + 50,
            dateStr: todayStr,
            poweredBy: 'Google Gemini AI',
            options: [{ label: '🏠 เมนูหลักอาจารย์', actionValue: 'act_teacher_menu', variant: 'home' }],
          },
        ]);
      }
    } catch (err) {
      console.error(err);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-track-err-${Date.now()}`,
          sender: 'bot',
          text: '⚠️ ขาดการเชื่อมต่อชั่วคราว ไม่สามารถดึงพิกัดนักเรียนได้ กรุณาลองใหม่อีกครั้งครับ',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
          options: [
            { label: '🔄 ลองติดตามอีกครั้ง', actionValue: 'act_teacher_track', variant: 'primary' },
            { label: '🏠 กลับสู่เมนูหลักอาจารย์', actionValue: 'act_main_menu', variant: 'home' },
          ],
        },
      ]);
    }
  };

  // Teacher: Summary report of today
  const handleTeacherSummaryCheck = async () => {
    const now = new Date();
    const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    try {
      const res = await fetch('/api/requests');
      const data = await res.json();
      const allReqs: LeaveRequest[] = data.success && data.requests ? data.requests : [];

      const todayReqs = allReqs.filter((r) => r.leave_date === todayStr || !r.leave_date);
      const total = todayReqs.length;
      const approved = todayReqs.filter((r) => r.overall_status === 'approved' || r.synced_to_gate === 1).length;
      const pending = todayReqs.filter((r) => r.overall_status === 'pending').length;
      const returned = todayReqs.filter((r) => r.overall_status === 'returned').length;
      const rejected = todayReqs.filter((r) => r.overall_status === 'rejected').length;

      const summaryText =
        `📊 สรุปรายงานคำร้องขออนุญาตออกนอกวิทยาลัย (ประจำวันที่ ${todayStr}):\n\n` +
        `• 📋 คำร้องทั้งหมดวันนี้: ${total} รายการ\n` +
        `• ⏳ รอดำเนินการในระบบ: ${pending} รายการ (ในขั้นของ${getUserDisplayName(user)}: ${pendingRequests.length} รายการ)\n` +
        `• ✅ อนุมัติผ่านครบ 5 ขั้นแล้ว: ${approved} รายการ\n` +
        `• 🏠 รายงานตัวกลับถึงวิทยาลัยเรียบร้อย: ${returned} รายการ\n` +
        `• ❌ ไม่อนุมัติ / ปฏิเสธ: ${rejected} รายการ\n\n` +
        `ไม้กั้น AI ป้อม รปภ. ประตู 1 และระบบติดตาม GPS สด ทำงานปกติครับ 🛡️`;

      setMessages((prev) => [
        ...prev,
        {
          id: `teacher-summary-click-${Date.now()}`,
          sender: 'student',
          text: '📊 สรุปรายงานคำร้องวันนี้',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-summary-res-${Date.now()}`,
          sender: 'bot',
          text: summaryText,
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: [{ label: '🏠 เมนูหลักอาจารย์', actionValue: 'act_teacher_menu', variant: 'home' }],
        },
      ]);
    } catch (err) {
      console.error(err);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-summary-err-${Date.now()}`,
          sender: 'bot',
          text: '⚠️ ขาดการเชื่อมต่อชั่วคราว ไม่สามารถโหลดสรุปรายงานวันนี้ได้ กรุณาลองใหม่อีกครั้งครับ',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
          options: [
            { label: '🔄 ลองโหลดสรุปอีกครั้ง', actionValue: 'act_teacher_summary', variant: 'primary' },
            { label: '🏠 กลับสู่เมนูหลักอาจารย์', actionValue: 'act_main_menu', variant: 'home' },
          ],
        },
      ]);
    }
  };

  // Handle In-Chat Capsule Option Click (Self-Disappearing on Select)
  const handleOptionClick = async (messageId: string, opt: ChatOption) => {
    // 1. Immediately remove buttons from previous messages so it leaves pure chat history
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, options: undefined } : m))
    );

    const now = new Date();
    const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    // Teacher Menu Actions
    if (opt.actionValue === 'act_teacher_menu') {
      handleReturnToMainMenu();
      return;
    }
    if (opt.actionValue === 'act_teacher_queue') {
      await handleTeacherQueueCheck();
      return;
    }
    if (opt.actionValue === 'act_teacher_tracking') {
      await handleTeacherTrackingCheck();
      return;
    }
    if (opt.actionValue === 'act_teacher_summary') {
      await handleTeacherSummaryCheck();
      return;
    }
    if (opt.actionValue === 'act_teacher_rules') {
      setMessages((prev) => [
        ...prev,
        {
          id: `teacher-rules-user-${Date.now()}`,
          sender: 'student',
          text: '🛡️ สายพานการอนุมัติ 5 ขั้นตอน & ระเบียบวิทยาลัย',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `teacher-rules-bot-${Date.now()}`,
          sender: 'bot',
          text: `แนวทางและสายพานการพิจารณาคำร้อง 5 ระดับ (OICEC):\n\n1. ครูผู้สอนประจำวิชา: ตรวจสอบตารางสอนและเวลาเรียน (คาบเช้า 08:00-12:00, คาบบ่าย 13:00-17:00)\n2. ครูที่ปรึกษา: ตรวจสอบพฤติกรรม ยืนยันความจำเป็น และติดต่อผู้ปกครองหากจำเป็น\n3. หัวหน้าแผนกวิชา: ตรวจสอบความถูกต้องของแผนกวิชาพาณิชยกรรม/ธุรกิจดิจิทัล\n4. งานปกครอง: ตรวจสอบประวัติทางวินัยและการแต่งกาย\n5. รองผู้อำนวยการฝ่ายพัฒนากิจการฯ: อนุมัติขั้นสุดท้ายเพื่อส่งสิทธิ์ไปยังไม้กั้น AI ประตู 1\n\n📌 เมื่ออนุมัติครบ 5 ขั้น ไม้กั้นจะเปิดให้สแกนออกอัตโนมัติ และระบบจะเริ่มติดตาม GPS แบบเรียลไทม์`,
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: [{ label: '🏠 เมนูหลักอาจารย์', actionValue: 'act_teacher_menu', variant: 'home' }],
        },
      ]);
      return;
    }

    // A. Main Menu Action: Return to main menu
    if (opt.actionValue === 'act_main_menu') {
      handleReturnToMainMenu();
      return;
    }

    // B. Main Menu Action: Request Leave
    if (opt.actionValue === 'act_leave') {
      setChatMode('leave');
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-leave-${Date.now()}`,
          sender: 'student',
          text: '🚪 ขออนุญาตออกนอกวิทยาลัย',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-cat-${Date.now()}`,
          sender: 'bot',
          text: 'รับทราบครับ กรุณาเลือกหมวดหมู่และระบุเหตุผลความจำเป็นในการขอออกนอกวิทยาลัย หรือพิมพ์บอกผมได้เลยครับ:',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: CATEGORY_OPTIONS,
        },
      ]);
      return;
    }

    // C. Main Menu Action: Check Status
    if (opt.actionValue === 'act_status') {
      setChatMode('menu');
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-status-${Date.now()}`,
          sender: 'student',
          text: '📋 ติดตามสถานะคำร้องของฉัน',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
      ]);

      const studentId = user?.id || 'user-stu-akkaracha';
      const statusCtrl = new AbortController();
      const statusTimeout = setTimeout(() => statusCtrl.abort(), 12000);
      try {
        const res = await fetch(`/api/requests?student_id=${studentId}`, { signal: statusCtrl.signal });
        clearTimeout(statusTimeout);
        const data = await res.json();
        if (data.success && data.requests) {
          const occupied = Array.from(
            new Set(
              (data.requests as LeaveRequest[])
                .filter((r) => ['pending', 'approved', 'completed_exit'].includes(r.overall_status) && r.leave_date)
                .map((r) => String(r.leave_date))
            )
          );
          setActiveRequestDates((prev) =>
            prev.length === occupied.length && prev.every((d, i) => d === occupied[i]) ? prev : occupied
          );
        }

        const activeReqs = (data.success && Array.isArray(data.requests) ? data.requests : []).filter(
          (r: LeaveRequest) => ['pending', 'approved', 'completed_exit'].includes(r.overall_status)
        );

        if (activeReqs.length > 0) {
          const fresh = activeReqs[0];
          setLatestRequest(fresh);
          setMessages((prev) => [
            ...prev,
            {
              id: `bot-status-${Date.now()}`,
              sender: 'bot',
              text: `นี่คือข้อมูลสถานะคำร้องที่กำลังดำเนินการของคุณครับ (รหัสคำร้อง ${fresh.request_code}):`,
              time: nowTime,
              timestamp: Date.now(),
              dateStr: todayStr,
              poweredBy: 'Google Gemini AI',
              requestCard: fresh,
              options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
            },
          ]);
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: `bot-status-empty-${Date.now()}`,
              sender: 'bot',
              text: 'ขณะนี้คุณยังไม่มีคำร้องที่กำลังรอพิจารณาหรือมีผลใช้งานอยู่ในระบบครับ\n(คำร้องก่อนหน้าถูกยกเลิกหรือเสร็จสิ้นแล้ว สามารถดูประวัติย้อนหลังได้ที่หน้าแรก หรือแตะ [🚪 ขออนุญาตออกนอกวิทยาลัย] เพื่อยื่นคำร้องใหม่ได้เลยครับ)',
              time: nowTime,
              timestamp: Date.now(),
              dateStr: todayStr,
              poweredBy: 'Google Gemini AI',
              options: MAIN_MENU_OPTIONS,
            },
          ]);
        }
      } catch (err) {
        clearTimeout(statusTimeout);
        console.error(err);
        setMessages((prev) => [
          ...prev,
          {
            id: `bot-status-err-${Date.now()}`,
            sender: 'bot',
            text: '⚠️ ขาดการเชื่อมต่ออินเทอร์เน็ตชั่วคราว ไม่สามารถตรวจสอบสถานะคำร้องได้ กรุณากดลองใหม่อีกครั้งครับ',
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
            options: [
              { label: '🔄 ลองตรวจสอบสถานะอีกครั้ง', actionValue: 'act_status', variant: 'primary' },
              { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
            ],
          },
        ]);
      }
      return;
    }

    // D. Main Menu Action: FAQ List
    if (opt.actionValue === 'act_faq') {
      setChatMode('faq');
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-faq-${Date.now()}`,
          sender: 'student',
          text: '❓ คำถามที่พบบ่อย (FAQ)',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-faq-${Date.now()}`,
          sender: 'bot',
          text: 'หัวข้อคำถามที่พบบ่อยและข้อมูลแนะนำการใช้งานระบบ: สามารถแตะเลือกหัวข้อที่ต้องการทราบได้เลยครับ',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: FAQ_OPTIONS,
        },
      ]);
      return;
    }

    // E. Category Selection
    if (opt.actionValue.startsWith('cat_')) {
      setChatMode('leave');
      let cat: 'medical' | 'personal' | 'department' | 'parent_pickup' = 'personal';
      let catName = 'ธุระส่วนตัว';
      if (opt.actionValue === 'cat_medical') { cat = 'medical'; catName = 'พบแพทย์ / ป่วย'; }
      if (opt.actionValue === 'cat_department') { cat = 'department'; catName = 'ธุระแผนกวิชา'; }
      if (opt.actionValue === 'cat_parent_pickup') { cat = 'parent_pickup'; catName = 'ผู้ปกครองมารับกลับบ้านก่อนเวลา'; }

      const updated = { ...currentSlots, category: cat, reason: catName };
      setCurrentSlots(updated);
      setShowMapPicker(true);

      setMessages((prev) => [
        ...prev,
        {
          id: `stu-cat-choice-${Date.now()}`,
          sender: 'student',
          text: `หมวดหมู่: ${catName}`,
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-dest-${Date.now()}`,
          sender: 'bot',
          text: 'รับทราบหมวดหมู่เรียบร้อยครับ กรุณาระบุพิกัดสถานที่ปลายทางและช่วงเวลาเดินทางในแผนที่ GPS ด้านล่างได้เลยครับ (สามารถพิมพ์ค้นหาหรือลากหมุดได้อย่างอิสระ):',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
        },
      ]);
      return;
    }

    // F. Destination Selection: GPS Map Trigger
    if (opt.actionValue === 'dest_map') {
      setShowMapPicker(true);
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-map-${Date.now()}`,
          sender: 'student',
          text: '📍 ปักหมุดบนแผนที่ GPS',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-map-open-${Date.now()}`,
          sender: 'bot',
          text: 'กำลังเปิดแผนที่ GPS ในห้องแชท กรุณาพิมพ์ค้นหาสถานที่หรือเลื่อนหมุดตามต้องการ แล้วกด [ยืนยันพิกัดจุดหมาย & ช่วงเวลา] ด้านล่างได้เลยครับ',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
        },
      ]);
      return;
    }

    // G. Destination Selection: Preset places
    if (opt.actionValue.startsWith('dest_')) {
      let destName = 'โรงพยาบาลองครักษ์';
      let lat = 14.1205;
      let lng = 101.0020;
      let isReturn = 1;

      if (opt.actionValue === 'dest_market') { destName = 'ตลาดองครักษ์'; lat = 14.1220; lng = 101.0050; isReturn = 1; }
      if (opt.actionValue === 'dest_klong15') { destName = 'บ้านพักอาศัย (คลอง 15)'; lat = 14.1120; lng = 100.9450; isReturn = 0; }
      if (opt.actionValue === 'dest_klong16') { destName = 'บ้านพักอาศัย (คลอง 16)'; lat = 14.1350; lng = 100.9200; isReturn = 0; }

      const updated = {
        ...currentSlots,
        destination_name: destName,
        destination_lat: lat,
        destination_lng: lng,
        is_return_required: isReturn,
      };
      setCurrentSlots(updated);

      setMessages((prev) => [
        ...prev,
        {
          id: `stu-dest-choice-${Date.now()}`,
          sender: 'student',
          text: `สถานที่ปลายทาง: ${destName}`,
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-time-${Date.now()}`,
          sender: 'bot',
          text: `บันทึกสถานที่ "${destName}" เรียบร้อยครับ กรุณาระบุช่วงเวลาที่ขอออกและกลับเข้าวิทยาลัย:`,
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: TIME_OPTIONS,
        },
      ]);
      return;
    }

    // H. Time Selection
    if (opt.actionValue.startsWith('time_')) {
      let start = '12:00';
      let end = 'ไม่กลับ';
      let timeText = 'ช่วงพักเที่ยง 12:00 - ไม่กลับเข้าวิทยาลัย';

      if (opt.actionValue === 'time_lunch') {
        start = '12:00'; end = '13:00'; timeText = 'ช่วงพักเที่ยง 12:00 - 13:00 น.';
      }
      if (opt.actionValue === 'time_afternoon') {
        start = '13:00'; end = '16:30'; timeText = 'ช่วงบ่าย 13:00 - 16:30 น.';
      }

      const updated = {
        ...currentSlots,
        allowed_start_time: start,
        allowed_end_time: end,
      };
      setCurrentSlots(updated);
      setAskAttachmentNow(true);

      setMessages((prev) => [
        ...prev,
        {
          id: `stu-time-choice-${Date.now()}`,
          sender: 'student',
          text: `เวลา: ${timeText}`,
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-attach-${Date.now()}`,
          sender: 'bot',
          text: 'บันทึกเวลาเรียบร้อยครับ ท่านมีเอกสารหลักฐานหรือรูปถ่ายใบนัดแพทย์ / แชทผู้ปกครองที่ต้องการแนบเพิ่มเติมหรือไม่ครับ?',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: ATTACHMENT_OPTIONS,
        },
      ]);
      return;
    }

    // I. Attachment Selection
    if (opt.actionValue === 'attach_upload') {
      fileInputRef.current?.click();
      return;
    }

    if (opt.actionValue === 'attach_skip') {
      setAskAttachmentNow(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-skip-attach-${Date.now()}`,
          sender: 'student',
          text: 'ไม่มีเอกสารแนบครับ (ข้าม)',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-confirm-${Date.now()}`,
          sender: 'bot',
          text: `สรุปข้อมูลคำร้องขอออกนอกวิทยาลัย:\n• หมวดหมู่: ${currentSlots.reason || 'ธุระจำเป็น'}\n• สถานที่: ${currentSlots.destination_name || 'รพ.องครักษ์'}\n• วันที่ขอออก: ${currentSlots.leave_date_text || currentSlots.leave_date || todayStr}\n• เวลา: ${currentSlots.allowed_start_time || '12:00'} - ${currentSlots.allowed_end_time === 'ไม่กลับ' ? 'ไม่กลับเข้าวิทยาลัย' : (currentSlots.allowed_end_time || 'ไม่กลับ') + ' น.'}\n\nยืนยันส่งคำร้องเข้าสู่สายพานการพิจารณา 5 ขั้นตอนหรือไม่ครับ?`,
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: CONFIRM_OPTIONS,
        },
      ]);
      return;
    }

    // J. Confirm & Submit Request
    if (opt.actionValue === 'confirm_send') {
      await handleSend(undefined, false, undefined, 'ยืนยันยื่นคำร้องครับ');
      return;
    }

    // J2. Confirm Cancel Request (In-Chat Confirmation)
    if (opt.actionValue.startsWith('confirm_cancel_req:')) {
      const targetId = opt.actionValue.replace('confirm_cancel_req:', '');
      await handleConfirmCancelRequest(targetId);
      return;
    }

    if (opt.actionValue === 'abort_cancel_req') {
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-abort-cancel-${Date.now()}`,
          sender: 'student',
          text: 'ไม่ยกเลิกครับ เก็บคำขอไว้ก่อน',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-abort-cancel-${Date.now()}`,
          sender: 'bot',
          text: 'รับทราบครับ ระบบยังคงเก็บคำร้องของคุณไว้ในคิวรอการพิจารณาตามเดิมครับ',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
        },
      ]);
      return;
    }

    // K. FAQ Topics
    if (opt.actionValue === 'faq_scan') {
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-faq-scan-${Date.now()}`,
          sender: 'student',
          text: 'วิธีสแกนใบหน้าเปิดไม้กั้นประตู 1',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-faq-ans-scan-${Date.now()}`,
          sender: 'bot',
          text: 'การสแกนใบหน้าเปิดไม้กั้น AI ใช้ระบบตรวจจับ 68 จุดใบหน้าและเปรียบเทียบเวกเตอร์ 128 มิติ เมื่อคำร้องผ่านการอนุมัติครบ 5 ขั้นแล้ว สามารถเดินมาสแกนที่หน้ากล้อง ณ ป้อม รปภ. ประตู 1 ไม้กั้นจะเปิดอัตโนมัติครับ (พร้อมระบบ Live Trip Mode ติดตามพิกัด GPS ตลอดการเดินทาง)',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
        },
      ]);
      return;
    }

    if (opt.actionValue === 'faq_schedule' || opt.actionValue === 'faq_time') {
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-faq-sch-${Date.now()}`,
          sender: 'student',
          text: '📚 ดูตารางเรียนของห้องฉัน',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
      ]);

      const studentId = user?.id || 'user-stu-akkaracha';
      const schCtrl = new AbortController();
      const schTimer = setTimeout(() => schCtrl.abort(), 10000);
      try {
        const res = await fetch(`/api/schedule?student_id=${studentId}`, { signal: schCtrl.signal });
        clearTimeout(schTimer);
        const data = await res.json();
        const dayNames: Record<number, string> = { 1: 'จันทร์', 2: 'อังคาร', 3: 'พุธ', 4: 'พฤหัสบดี', 5: 'ศุกร์' };
        const allCourses = Array.isArray(data.allCourses) ? data.allCourses : [];
        const groupLabel = data.group_code || user?.group_code || 'กลุ่มเรียนของคุณ';

        let scheduleMsg = `📚 ตารางเรียนจริงของห้อง ${groupLabel} (ภาคเรียนที่ 2/2569):\n`;
        if (allCourses.length === 0) {
          scheduleMsg += '\nยังไม่มีข้อมูลตารางเรียนในระบบสำหรับบัญชีนี้ครับ';
        } else {
          for (const d of [1, 2, 3, 4, 5]) {
            const dayList = allCourses.filter((c: any) => c.day_of_week === d);
            if (dayList.length === 0) continue;
            scheduleMsg += `\n📅 วัน${dayNames[d]}:\n`;
            for (const c of dayList) {
              const isSelfStudy =
                /เรียนรู้ด้วยตนเอง|เรียนรู้ด้วยตัวเอง/i.test(c.course_name || '') ||
                /เรียนรู้ด้วยตนเอง|เรียนรู้ด้วยตัวเอง/i.test(c.room || '');
              const tName = c.teacher_name
                ? String(c.teacher_name).replace(/\s*\(.*?\)\s*/g, '').trim()
                : 'ครูประจำวิชา';
              scheduleMsg += isSelfStudy
                ? `• ${c.start_time}-${c.end_time} น. ${c.course_name} (⏭️ ไม่มีครูสอน — ข้ามขั้น 1 ส่งตรงครูที่ปรึกษา)\n`
                : `• ${c.start_time}-${c.end_time} น. ${c.course_name} (${tName})\n`;
            }
          }
          scheduleMsg += '\n💡 พักเที่ยง 12:00–13:00 น. และคาบเรียนรู้ด้วยตนเอง ระบบจะข้ามขั้นที่ 1 ส่งตรงครูที่ปรึกษาให้อัตโนมัติครับ';
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `bot-faq-sch-${Date.now()}`,
            sender: 'bot',
            text: scheduleMsg.trim(),
            time: nowTime,
            timestamp: Date.now() + 50,
            dateStr: todayStr,
            poweredBy: 'Google Gemini AI',
            options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
          },
        ]);
      } catch (err) {
        clearTimeout(schTimer);
        console.error(err);
        setMessages((prev) => [
          ...prev,
          {
            id: `bot-faq-sch-err-${Date.now()}`,
            sender: 'bot',
            text: '⚠️ ขาดการเชื่อมต่อชั่วคราว ไม่สามารถดึงตารางเรียนได้ กรุณาลองใหม่อีกครั้งครับ',
            time: nowTime,
            timestamp: Date.now() + 50,
            dateStr: todayStr,
            options: [
              { label: '🔄 ลองดึงตารางเรียนอีกครั้ง', actionValue: 'faq_schedule', variant: 'primary' },
              { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
            ],
          },
        ]);
      }
      return;
    }

    if (opt.actionValue === 'faq_rules') {
      setMessages((prev) => [
        ...prev,
        {
          id: `stu-faq-rules-${Date.now()}`,
          sender: 'student',
          text: 'กฎและขั้นตอนการอนุมัติ 5 ระดับ',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: todayStr,
        },
        {
          id: `bot-faq-ans-rules-${Date.now()}`,
          sender: 'bot',
          text: 'สายพานการพิจารณาคำร้อง 5 ระดับ:\n1. ครูประจำวิชา (ตรวจสอบเวลาเรียน)\n2. ครูที่ปรึกษา (รับทราบและยืนยัน)\n3. หัวหน้าแผนกวิชา (พิจารณาความเหมาะสม)\n4. เจ้าหน้าที่งานปกครอง (ตรวจสอบระเบียบวินัย)\n5. รองผู้อำนวยการฯ (อนุมัติขั้นสุดท้าย)\nเมื่ออนุมัติครบ ระบบจะส่งสิทธิ์ไปยังไม้กั้น AI ป้อม รปภ. ทันทีครับ',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
        },
      ]);
      return;
    }
  };

  // Helper: Get active options for a message bubble
  // Rule: ONLY the latest message in the conversation displays buttons! Old messages are clean.
  const getOptionsForMessage = (m: ChatMessage, index: number, totalCount: number): ChatOption[] | null => {
    // Only render options on the very latest message
    const isLatest = index === totalCount - 1;
    if (!isLatest || m.sender !== 'bot') return null;

    // Teacher / Approver role options: ONLY teacher options
    if (isApprover) {
      if (m.options && m.options.length > 0 && m.options.every((o) => o.actionValue.startsWith('act_teacher_'))) {
        return m.options;
      }
      return TEACHER_MENU_OPTIONS;
    }

    if (isGuard) return null;

    // Student view: MUST NEVER display teacher options!
    if (m.options && m.options.length > 0) {
      if (m.options.some((o) => o.actionValue.startsWith('act_teacher_'))) {
        return MAIN_MENU_OPTIONS;
      }
      return m.options;
    }

    // 2. If at FAQ mode
    if (chatMode === 'faq') {
      return FAQ_OPTIONS;
    }

    // 3. If at Leave mode
    if (chatMode === 'leave') {
      if (!currentSlots.category) {
        return CATEGORY_OPTIONS;
      }
      if (!currentSlots.destination_name || !currentSlots.allowed_start_time) {
        return [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }];
      }
      if (askAttachmentNow || !currentSlots.attachment_path) {
        return ATTACHMENT_OPTIONS;
      }
      return CONFIRM_OPTIONS;
    }

    // 4. Default: Main Menu Options
    return MAIN_MENU_OPTIONS;
  };

  // Fetch requests based on role with live polling & persistent clean chat history
  useEffect(() => {
    let isCancelled = false;

    async function loadRequests(isPolling = false) {
      try {
        const now = new Date();
        const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

        if (isGuard) {
          const res = await fetch('/api/requests');
          const data = await res.json();
          if (data.success && data.requests && !isCancelled) {
            const allReqs: LeaveRequest[] = data.requests;
            const approvedReqs = allReqs.filter((r) => r.overall_status === 'approved' || r.synced_to_gate === 1);
            const latest = approvedReqs[0] || allReqs[0];
            if (latest) setLatestRequest(latest);

            if (isPolling) {
              setMessages((prev) => {
                const hasChange = prev.some((m) => {
                  if (m.requestCard) {
                    const fresh = allReqs.find((r) => r.id === m.requestCard!.id);
                    return fresh && (fresh.overall_status !== m.requestCard.overall_status || fresh.current_step !== m.requestCard.current_step);
                  }
                  return false;
                });
                if (!hasChange) return prev;
                return prev.map((m) => {
                  if (m.requestCard) {
                    const fresh = allReqs.find((r) => r.id === m.requestCard!.id);
                    if (fresh) return { ...m, requestCard: fresh };
                  }
                  return m;
                });
              });
              return;
            }

            let savedHistory: ChatMessage[] = [];
            const savedHistoryStr = typeof window !== 'undefined' ? localStorage.getItem(`sgp_chat_history_${currentUserId}`) : null;
            const lastGreetDate = typeof window !== 'undefined' ? localStorage.getItem(`sgp_last_greet_date_${currentUserId}`) : null;

            if (savedHistoryStr) {
              try {
                const parsed = JSON.parse(savedHistoryStr);
                if (Array.isArray(parsed)) savedHistory = cleanLegacyMsgs(parsed);
              } catch (e) {
                console.warn('Failed to parse history:', e);
              }
            }

            if (lastGreetDate !== todayStr || savedHistory.length === 0) {
              const dailyGreet = createDailyGreeting(user, user?.role, 0, nowTime, todayStr);
              savedHistory.push(dailyGreet);
              if (typeof window !== 'undefined') {
                localStorage.setItem(`sgp_last_greet_date_${currentUserId}`, todayStr);
              }
            }

            savedHistory = deduplicateDailyGreetings(savedHistory, todayStr);
            messagesUserIdRef.current = currentUserId;
            setMessages(savedHistory);
          }
          return;
        }

        if (isApprover) {
          const res = await fetch('/api/requests');
          const data = await res.json();

          if (data.success && data.requests && !isCancelled) {
            const allReqs: LeaveRequest[] = data.requests;
            const waitingForMe = allReqs.filter((r) => isAssignedToCurrentStep(r));

            setPendingRequests(waitingForMe);
            const currentPendingIds = new Set(waitingForMe.map((r) => r.id));

            if (isPolling) {
              const newlyArrived = waitingForMe.filter((r) => !prevPendingIdsRef.current.has(r.id));
              if (newlyArrived.length > 0) {
                playNotificationSound();
                newlyArrived.forEach((req) => {
                  sendSystemNotification({
                    title: `🔔 มีคำร้องใหม่รอการอนุมัติในขั้นของ${getUserDisplayName(user)}`,
                    body: `${req.student_name} (${req.student_code || 'นศ.'}) ขอออกนอกวิทยาลัย: ${req.reason || req.category}`,
                    url: '/chat',
                    tag: `incoming-pending-${req.id}`,
                  });
                });

                const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const newBubbles: ChatMessage[] = newlyArrived.map((req) => ({
                  id: `incoming-alert-${req.id}-${Date.now()}`,
                  sender: 'bot',
                  text: `🔔 **มีคำร้องใหม่รอการพิจารณาในขั้นของ${getUserDisplayName(user)}!**\nนักเรียน: **${req.student_name}** (${req.student_code || 'นศ.'})\nหมวดหมู่/เหตุผล: ${req.reason || req.category}\nจุดหมาย: ${req.destination_name || 'ไม่ระบุ'} (${req.allowed_start_time || '12:00'} - ${req.allowed_end_time || 'ไม่กลับ'} น.)`,
                  time: nowTime,
                  timestamp: Date.now(),
                  dateStr: todayStr,
                  requestCard: req,
                  options: [
                    { label: '🏠 เมนูหลักอาจารย์', actionValue: 'act_teacher_menu', variant: 'home' },
                    { label: '📋 ตรวจสอบคิวทั้งหมด', actionValue: 'act_teacher_queue' },
                  ],
                }));

                setMessages((prev) => [...prev, ...newBubbles]);
              }

              prevPendingIdsRef.current = currentPendingIds;

              setMessages((prev) => {
                const hasChange = prev.some((m) => {
                  if (m.requestCard) {
                    const fresh = allReqs.find((r) => r.id === m.requestCard!.id);
                    return fresh && (fresh.overall_status !== m.requestCard.overall_status || fresh.current_step !== m.requestCard.current_step);
                  }
                  return false;
                });
                if (!hasChange) return prev;
                return prev.map((m) => {
                  if (m.requestCard) {
                    const fresh = allReqs.find((r) => r.id === m.requestCard!.id);
                    if (fresh) return { ...m, requestCard: fresh };
                  }
                  return m;
                });
              });
              return;
            }

            prevPendingIdsRef.current = currentPendingIds;

            let savedHistory: ChatMessage[] = [];
            const savedHistoryStr = typeof window !== 'undefined' ? localStorage.getItem(`sgp_chat_history_${currentUserId}`) : null;
            const lastGreetDate = typeof window !== 'undefined' ? localStorage.getItem(`sgp_last_greet_date_${currentUserId}`) : null;

            if (savedHistoryStr) {
              try {
                const parsed = JSON.parse(savedHistoryStr);
                if (Array.isArray(parsed)) savedHistory = cleanLegacyMsgs(parsed);
              } catch (e) {
                console.warn('Failed to parse history:', e);
              }
            }

            if (lastGreetDate !== todayStr || savedHistory.length === 0) {
              const dailyGreet = createDailyGreeting(user, user?.role, waitingForMe.length, nowTime, todayStr);
              savedHistory.push(dailyGreet);
              if (typeof window !== 'undefined') {
                localStorage.setItem(`sgp_last_greet_date_${currentUserId}`, todayStr);
              }
            }

            savedHistory = savedHistory.map((m) => {
              if (m.requestCard) {
                const fresh = allReqs.find((r) => r.id === m.requestCard!.id);
                if (fresh) return { ...m, requestCard: fresh };
              }
              return m;
            });

            // Auto-display pending request cards waiting for this approver step on chat open
            const missingWaiting = waitingForMe.filter(
              (req) => !savedHistory.some((m) => m.requestCard && m.requestCard.id === req.id)
            );
            if (missingWaiting.length > 0) {
              missingWaiting.forEach((req, idx) => {
                savedHistory.push({
                  id: `auto-pending-${req.id}-${Date.now() + idx}`,
                  sender: 'bot',
                  text: `🔔 มีคำร้องรอการพิจารณาในขั้นของ${getUserDisplayName(user)}:\nนักเรียน: ${req.student_name} (${req.student_code || 'นศ.'})\nเหตุผล: ${req.reason || req.category}\nจุดหมาย: ${req.destination_name || 'ไม่ระบุ'} (${req.allowed_start_time || '12:00'} - ${req.allowed_end_time || 'ไม่กลับ'} น.)`,
                  time: nowTime,
                  timestamp: Date.now() + 30 + idx * 10,
                  dateStr: todayStr,
                  poweredBy: 'Google Gemini AI',
                  requestCard: req,
                  options: idx === missingWaiting.length - 1 ? TEACHER_MENU_OPTIONS : undefined,
                });
              });
            }

            savedHistory = deduplicateDailyGreetings(savedHistory, todayStr);
            messagesUserIdRef.current = currentUserId;
            setMessages(savedHistory);
          }
          return;
        }

        // Student view
        const studentId = user?.id || 'user-stu-akkaracha';
        const res = await fetch(`/api/requests?student_id=${studentId}`);
        const data = await res.json();

        if (data.success && data.requests) {
          const occupied = Array.from(
            new Set(
              (data.requests as LeaveRequest[])
                .filter((r) => ['pending', 'approved', 'completed_exit'].includes(r.overall_status) && r.leave_date)
                .map((r) => String(r.leave_date))
            )
          );
          setActiveRequestDates((prev) =>
            prev.length === occupied.length && prev.every((d, i) => d === occupied[i]) ? prev : occupied
          );
        }

        if (data.success && data.requests && data.requests.length > 0) {
          const fresh = data.requests[0];
          setLatestRequest((prev) => {
            if (
              prev &&
              prev.id === fresh.id &&
              prev.overall_status === fresh.overall_status &&
              prev.current_step === fresh.current_step &&
              prev.updated_at === fresh.updated_at
            ) {
              return prev;
            }
            return fresh;
          });
        }

        if (isPolling) {
          if (data.success && data.requests) {
          const occupied = Array.from(
            new Set(
              (data.requests as LeaveRequest[])
                .filter((r) => ['pending', 'approved', 'completed_exit'].includes(r.overall_status) && r.leave_date)
                .map((r) => String(r.leave_date))
            )
          );
          setActiveRequestDates((prev) =>
            prev.length === occupied.length && prev.every((d, i) => d === occupied[i]) ? prev : occupied
          );
        }

        if (data.success && data.requests && data.requests.length > 0) {
            const fresh = data.requests[0];
            setMessages((prev) => {
              const hasChange = prev.some(
                (m) =>
                  m.requestCard &&
                  m.requestCard.id === fresh.id &&
                  (m.requestCard.overall_status !== fresh.overall_status ||
                    m.requestCard.current_step !== fresh.current_step)
              );
              if (!hasChange) return prev;
              return prev.map((m) => (m.requestCard && m.requestCard.id === fresh.id ? { ...m, requestCard: fresh } : m));
            });
          }
          return;
        }

        let savedHistory: ChatMessage[] = [];
        const savedHistoryStr = typeof window !== 'undefined' ? localStorage.getItem(`sgp_chat_history_${currentUserId}`) : null;
        const savedSlotsStr = typeof window !== 'undefined' ? localStorage.getItem(`sgp_chat_slots_${currentUserId}`) : null;
        const lastGreetDate = typeof window !== 'undefined' ? localStorage.getItem(`sgp_last_greet_date_${currentUserId}`) : null;

        if (savedHistoryStr) {
          try {
            const parsed = JSON.parse(savedHistoryStr);
            if (Array.isArray(parsed)) savedHistory = cleanLegacyMsgs(parsed);
          } catch (e) {
            console.warn('Failed to parse history:', e);
          }
        }

        if (savedSlotsStr) {
          try { setCurrentSlots(JSON.parse(savedSlotsStr)); } catch {}
        }

        if (lastGreetDate !== todayStr || savedHistory.length === 0) {
          const dailyGreet = createDailyGreeting(user, user?.role, 0, nowTime, todayStr);
          savedHistory.push(dailyGreet);
          if (typeof window !== 'undefined') {
            localStorage.setItem(`sgp_last_greet_date_${currentUserId}`, todayStr);
          }
        }

        if (data.success && data.requests) {
          const occupied = Array.from(
            new Set(
              (data.requests as LeaveRequest[])
                .filter((r) => ['pending', 'approved', 'completed_exit'].includes(r.overall_status) && r.leave_date)
                .map((r) => String(r.leave_date))
            )
          );
          setActiveRequestDates((prev) =>
            prev.length === occupied.length && prev.every((d, i) => d === occupied[i]) ? prev : occupied
          );
        }

        if (data.success && data.requests && data.requests.length > 0) {
          const fresh = data.requests[0];
          savedHistory = savedHistory.map((m) =>
            m.requestCard && m.requestCard.id === fresh.id ? { ...m, requestCard: fresh } : m
          );

          const hasCard = savedHistory.some((m) => m.requestCard && m.requestCard.id === fresh.id);
          if (!hasCard && (fresh.overall_status === 'pending' || fresh.overall_status === 'approved')) {
            savedHistory.push({
              id: `bot-restored-req-${fresh.id}`,
              sender: 'bot',
              text: `📋 ข้อมูลคำร้องล่าสุดของคุณ (#${fresh.request_code}) กำลังอยู่ระหว่างการพิจารณาในระบบครับ:`,
              time: nowTime,
              timestamp: Date.now(),
              dateStr: todayStr,
              poweredBy: 'Google Gemini AI',
              requestCard: fresh,
              options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
            });
          }
        }

        savedHistory = deduplicateDailyGreetings(savedHistory, todayStr);

        // Auto-recover stranded chats (e.g. internet dropped mid-request leaving no menu options)
        const lastSavedMsg = savedHistory[savedHistory.length - 1];
        const isStranded =
          lastSavedMsg &&
          (!lastSavedMsg.options || lastSavedMsg.options.length === 0) &&
          (lastSavedMsg.sender === 'student' || !lastSavedMsg.requestCard);
        if (isStranded) {
          savedHistory.push({
            id: `bot-recover-${Date.now()}`,
            sender: 'bot',
            text: 'เชื่อมต่อกลับมาเรียบร้อยแล้วครับ หากการทำรายการก่อนหน้าสะดุด สามารถเลือกเมนูด้านล่างเพื่อดำเนินการต่อได้เลยครับ',
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
            options: isApprover ? TEACHER_MENU_OPTIONS : MAIN_MENU_OPTIONS,
          });
        }

        messagesUserIdRef.current = currentUserId;
        setMessages(savedHistory);
      } catch (err) {
        console.error(err);
        if (!isPolling && !isCancelled) {
          const now = new Date();
          const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
          messagesUserIdRef.current = currentUserId;
          setMessages([createDailyGreeting(user, user?.role, 0, nowTime, todayStr)]);
        }
      }
    }

    loadRequests(false);
    const interval = setInterval(() => {
      loadRequests(true);
    }, 2500);

    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [currentUserId, isApprover, isGuard, userStep]);

  // Student Action: Trigger In-Chat Cancel Confirmation Prompt
  const handleRequestCancelPrompt = (req: LeaveRequest) => {
    if (isSubmitting) return;
    const now = new Date();
    const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    isUserNearBottomRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: `stu-req-cancel-${Date.now()}`,
        sender: 'student',
        text: `ต้องการยกเลิกคำร้อง ${req.request_code}`,
        time: nowTime,
        timestamp: Date.now(),
        dateStr: todayStr,
      },
      {
        id: `bot-confirm-cancel-${Date.now()}`,
        sender: 'bot',
        text: `คุณต้องการยกเลิกคำร้อง ${req.request_code} (${req.destination_name || 'ออกนอกวิทยาลัย'}) ใช่หรือไม่ครับ?\n\nหากยืนยัน ระบบจะเปลี่ยนสถานะเป็น "ยกเลิกแล้ว" และนำออกจากคิวรอพิจารณาของครูผู้สอนทันทีครับ`,
        time: nowTime,
        timestamp: Date.now() + 50,
        dateStr: todayStr,
        poweredBy: 'Google Gemini AI',
        options: [
          { label: '✕ ยืนยันยกเลิกคำขอ', actionValue: `confirm_cancel_req:${req.id}`, variant: 'danger' },
          { label: '↩️ ไม่ยกเลิก (เก็บคำขอไว้)', actionValue: 'abort_cancel_req', variant: 'default' },
        ],
      },
    ]);
    setTimeout(() => scrollToBottom(true), 60);
  };

  // Student Action: Confirm Cancel Request via API
  const handleConfirmCancelRequest = async (requestId: string) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    const now = new Date();
    const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    isUserNearBottomRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: `stu-confirm-cancel-${Date.now()}`,
        sender: 'student',
        text: 'ยืนยันยกเลิกคำขอครับ',
        time: nowTime,
        timestamp: Date.now(),
        dateStr: todayStr,
      },
    ]);

    try {
      const res = await fetch(`/api/requests/${requestId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_id: user?.id || 'user-stu-akkaracha',
        }),
      });
      const data = await res.json();

      if (data.success && data.request) {
        const cancelledReq: LeaveRequest = data.request;
        setLatestRequest((prev) => (prev && prev.id === requestId ? cancelledReq : prev));
        setMessages((prev) => [
          ...prev.map((m) =>
            m.requestCard && m.requestCard.id === requestId
              ? { ...m, requestCard: cancelledReq }
              : m
          ),
          {
            id: `bot-cancelled-${Date.now()}`,
            sender: 'bot',
            text: `✅ ยกเลิกคำร้อง ${cancelledReq.request_code} เรียบร้อยแล้วครับ\nระบบได้นำคำร้องออกจากคิวรอพิจารณาของครูผู้สอนแล้ว และบันทึกประวัติการยกเลิกไว้ในระบบ หากต้องการยื่นคำร้องใหม่สามารถเลือกจากเมนูด้านล่างได้เลยครับ`,
            time: nowTime,
            timestamp: Date.now() + 50,
            dateStr: todayStr,
            poweredBy: 'Google Gemini AI',
            options: MAIN_MENU_OPTIONS,
          },
        ]);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sgp_request_updated'));
          localStorage.setItem('sgp_last_action', Date.now().toString());
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `bot-cancel-fail-${Date.now()}`,
            sender: 'bot',
            text: `⚠️ ${data.error || 'ไม่สามารถยกเลิกคำร้องได้ในขณะนี้ครับ'}`,
            time: nowTime,
            timestamp: Date.now() + 50,
            dateStr: todayStr,
            poweredBy: 'Google Gemini AI',
            options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
          },
        ]);
      }
    } catch (err) {
      console.error('Cancel request error:', err);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-cancel-err-${Date.now()}`,
          sender: 'bot',
          text: 'เกิดข้อผิดพลาดในการเชื่อมต่อเพื่อยกเลิกคำร้อง กรุณาลองใหม่อีกครั้งครับ',
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: todayStr,
          poweredBy: 'Google Gemini AI',
          options: [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }],
        },
      ]);
    } finally {
      setIsSubmitting(false);
      setTimeout(() => scrollToBottom(true), 80);
    }
  };

  // Teacher Action: Approve or Reject
  const handleTeacherAction = async (requestId: string, action: 'approve' | 'reject', demoOverride = false) => {
    if (isSubmitting) return;
    setIsSubmitting(true);

    try {
      const res = await fetch(`/api/requests/${requestId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          approver_id: user?.id || 'demo-teacher',
          approver_role: user?.role,
          demo_override: demoOverride,
          step: userStep > 0 ? userStep : 1,
        }),
      });

      const data = await res.json();
      if (!data.success) {
        const now = new Date();
        const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        setMessages((prev) => [
          ...prev,
          {
            id: `bot-auth-deny-${Date.now()}`,
            sender: 'bot',
            text: `⚠️ ${data.error || 'คุณไม่มีสิทธิ์ดำเนินการในขั้นตอนนี้ครับ'}`,
            time: nowTime,
            timestamp: Date.now(),
            dateStr: todayStr,
            poweredBy: 'Google Gemini AI',
            options: TEACHER_MENU_OPTIONS,
          },
        ]);
        return;
      }
      if (data.success && data.request) {
        const updated = data.request;

        playNotificationSound();
        sendSystemNotification({
          title: action === 'approve' ? `✅ อนุมัติสำเร็จ: ${updated.request_code}` : `❌ ปฏิเสธคำร้อง: ${updated.request_code}`,
          body: action === 'approve'
            ? `ส่งต่อให้ขั้นที่ ${updated.current_step} เรียบร้อยแล้ว`
            : `คำร้องถูกยกเลิกแล้ว`,
          url: '/approver',
          tag: `approver-${updated.id}`,
        });

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sgp_request_updated'));
          localStorage.setItem('sgp_last_action', Date.now().toString());
        }

        setPendingRequests((prev) => prev.filter((r) => r.id !== requestId));

        setMessages((prev) =>
          prev.map((m) => {
            if (m.requestCard && m.requestCard.id === requestId) {
              return { ...m, requestCard: updated };
            }
            return m;
          })
        );

        const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setMessages((prev) => [
          ...prev,
          {
            id: `action-confirm-${Date.now()}`,
            sender: 'bot',
            text: action === 'approve'
              ? `✓ บันทึกการอนุมัติคำร้อง #${updated.request_code} เรียบร้อยแล้วครับ\nระบบได้ส่งคำร้องไปยังขั้นตอนถัดไปอัตโนมัติแล้วครับ`
              : `✕ บันทึกการไม่อนุมัติคำร้อง #${updated.request_code} เรียบร้อยแล้วครับ`,
            time: nowTime,
            poweredBy: 'Google Gemini AI',
          },
        ]);
      } else {
        alert(data.error || 'เกิดข้อผิดพลาดในการบันทึกผลการพิจารณา');
      }
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Real File Upload
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const compressedFile = await compressImageFile(file);
      const formData = new FormData();
      formData.append('file', compressedFile);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      const uploadedUrl = data.url || data.fileUrl;
      if (data.success && uploadedUrl) {
        setSelectedAttachmentUrl(uploadedUrl);
        setCurrentSlots((prev) => ({ ...prev, attachment_path: uploadedUrl }));

        await handleSend(
          undefined,
          false,
          uploadedUrl,
          'แนบไฟล์ภาพหลักฐานใบนัดแพทย์ / ภาพหน้าจอแชทผู้ปกครองเรียบร้อยแล้วครับ'
        );
      } else {
        alert(data.error || 'อัปโหลดไฟล์ไม่สำเร็จ');
      }
    } catch (err) {
      console.error('File upload error:', err);
      alert('เกิดข้อผิดพลาดในการอัปโหลดไฟล์');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Send request via Gemini AI chat endpoint
  const handleSend = async (
    e?: React.FormEvent,
    skipAttachment: boolean = false,
    overrideAttachmentUrl?: string,
    presetText?: string
  ) => {
    if (e) e.preventDefault();

    const userText = presetText !== undefined ? presetText : input.trim();
    // Do not re-attach photo to confirmation messages
    const isConfirming = /ยืนยัน/i.test(userText);
    const attachUrl = isConfirming
      ? undefined
      : overrideAttachmentUrl !== undefined
      ? overrideAttachmentUrl
      : selectedAttachmentUrl;
    setSelectedAttachmentUrl(null);

    if (!userText && !attachUrl && !skipAttachment) return;
    if (isSubmitting && !overrideAttachmentUrl) return;

    // Detect chatMode switches from userText
    if (/ขออนุญาตออก|ขอออก|ยื่นคำร้อง/i.test(userText)) {
      setChatMode('leave');
    } else if (/เมนูหลัก|หน้าหลัก/i.test(userText)) {
      setChatMode('menu');
    } else if (/คำถาม|faq|วิธีสแกน|ตารางเวลา/i.test(userText)) {
      setChatMode('faq');
    }

    if (/เลือกบนแผนที่|ปักหมุด|เปิดแผนที่|พิกัด/i.test(userText) && !isApprover) {
      setShowMapPicker(true);
    }

    setInput('');
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    isUserNearBottomRef.current = true;
    setTimeout(() => scrollToBottom(true), 50);

    // Approver typed commands & Teacher AI Co-pilot
    if (isApprover) {
      const isApproveCmd = /(อนุมัติ|อนุญาต|ผ่าน|ตกลง|ok|yes)/i.test(userText);
      const isRejectCmd = /(ไม่อนุมัติ|ปฏิเสธ|ไม่อนุญาต|ไม่ให้ไป|ตีกลับ)/i.test(userText);
      const isQueueCmd = /(คิว|คำร้อง|รออนุมัติ|ตรวจ|รายการ|มีคำร้องไหม)/i.test(userText);
      const isTrackingCmd = /(พิกัด|นักเรียนอยู่ไหน|ติดตาม|ตามนักเรียน|ใครอยู่ข้างนอก|ดูตำแหน่ง|ออกนอกวิทยาลัย|ข้างนอก|แผนที่)/i.test(userText);
      const isSummaryCmd = /(สรุป|รายงาน|สถิติ|ยอดวันนี้|มีกี่คน|กี่รายการ)/i.test(userText);
      const isRulesCmd = /(กฎ|ระเบียบ|5 ขั้นตอน|แนวทาง|เงื่อนไข|ขั้นตอน|สายพาน)/i.test(userText);
      const isMenuCmd = /(เมนู|หน้าหลัก|ตัวเลือก|เริ่มต้น|ช่วยเหลือ)/i.test(userText);

      // Append teacher's message bubble
      setMessages((prev) => [
        ...prev,
        {
          id: `teacher-${Date.now()}`,
          sender: 'student',
          text: userText,
          time: nowTime,
          timestamp: Date.now(),
          dateStr: new Date().toISOString().split('T')[0],
        },
      ]);

      // 1. Approval or Rejection Command
      if (isApproveCmd || isRejectCmd) {
        const actionType = isApproveCmd ? 'approve' : 'reject';
        let targetReq = pendingRequests.find((r) => {
          if (r.student_name && userText.includes(r.student_name)) return true;
          if (r.request_code && userText.includes(r.request_code)) return true;
          if (r.student_code && userText.includes(r.student_code)) return true;
          return false;
        });
        if (!targetReq) {
          targetReq = pendingRequests[0];
        }

        if (targetReq) {
          await handleTeacherAction(targetReq.id, actionType);
          return;
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: `bot-no-req-${Date.now()}`,
              sender: 'bot',
              text: `ขณะนี้ไม่มีคำร้องที่ค้างรอการพิจารณาในขั้นของ${getUserDisplayName(user)}แล้วครับ ขอบคุณครับ!`,
              time: nowTime,
              timestamp: Date.now() + 50,
              dateStr: new Date().toISOString().split('T')[0],
              poweredBy: 'Google Gemini AI',
              options: TEACHER_MENU_OPTIONS,
            },
          ]);
          return;
        }
      }

      // 2. Queue Check Command
      if (isQueueCmd) {
        await handleTeacherQueueCheck();
        return;
      }

      // 3. Tracking Check Command
      if (isTrackingCmd) {
        await handleTeacherTrackingCheck();
        return;
      }

      // 4. Summary Check Command
      if (isSummaryCmd) {
        await handleTeacherSummaryCheck();
        return;
      }

      // 5. Rules Command
      if (isRulesCmd) {
        setMessages((prev) => [
          ...prev,
          {
            id: `teacher-rules-bot-${Date.now()}`,
            sender: 'bot',
            text: `แนวทางและสายพานการพิจารณาคำร้อง 5 ระดับ (OICEC):\n\n1. ครูผู้สอนประจำวิชา: ตรวจสอบตารางสอนและเวลาเรียน (คาบเช้า 08:00-12:00, คาบบ่าย 13:00-17:00)\n2. ครูที่ปรึกษา: ตรวจสอบพฤติกรรม ยืนยันความจำเป็น และติดต่อผู้ปกครองหากจำเป็น\n3. หัวหน้าแผนกวิชา: ตรวจสอบความถูกต้องของแผนกวิชาพาณิชยกรรม/ธุรกิจดิจิทัล\n4. งานปกครอง: ตรวจสอบประวัติทางวินัยและการแต่งกาย\n5. รองผู้อำนวยการฝ่ายพัฒนากิจการฯ: อนุมัติขั้นสุดท้ายเพื่อส่งสิทธิ์ไปยังไม้กั้น AI ประตู 1\n\n📌 เมื่ออนุมัติครบ 5 ขั้น ไม้กั้นจะเปิดให้สแกนออกอัตโนมัติ และระบบจะเริ่มติดตาม GPS แบบเรียลไทม์`,
            time: nowTime,
            timestamp: Date.now() + 50,
            dateStr: new Date().toISOString().split('T')[0],
            poweredBy: 'Google Gemini AI',
            options: TEACHER_MENU_OPTIONS,
          },
        ]);
        return;
      }

      // 6. Menu Command
      if (isMenuCmd) {
        handleReturnToMainMenu();
        return;
      }

      // 7. General AI Co-pilot for Teachers (Answers politely and presents teacher options)
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-teacher-qa-${Date.now()}`,
          sender: 'bot',
          text: `สวัสดีครับ ${getUserDisplayName(user)} ผมคือน้องเกต AI ผู้ช่วยประจำสายพานการพิจารณาคำร้อง 🏫\n\nสามารถสั่งการด้วยการพิมพ์ เช่น:\n• "อนุมัติ" หรือ "ไม่อนุมัติ"\n• "ตรวจคิว" เพื่อดูรายการคำร้องที่รอการอนุมัติ\n• "ติดตามนักเรียน" หรือ "นักเรียนอยู่ไหน" เพื่อตรวจพิกัด GPS สด\n• "สรุปวันนี้" เพื่อดูภาพรวมสถิติการออกนอกวิทยาลัย\n\nหรือแตะเลือกปุ่มด่วนด้านล่างได้ทันทีครับ:`,
          time: nowTime,
          timestamp: Date.now() + 50,
          dateStr: new Date().toISOString().split('T')[0],
          poweredBy: 'Google Gemini AI',
          options: TEACHER_MENU_OPTIONS,
        },
      ]);
      return;
    }

    // Student Chat / General AI QA
    let bubbleText = userText;
    if (skipAttachment && !bubbleText) {
      bubbleText = 'ไม่มีเอกสารแนบครับ (ข้ามขั้นตอนแนบ)';
    } else if (attachUrl && !bubbleText) {
      bubbleText = 'แนบเอกสารหลักฐาน / รูปถ่ายแชทผู้ปกครองเรียบร้อยครับ';
    }

    const newStudentMsg: ChatMessage = {
      id: `stu-${Date.now()}`,
      sender: 'student',
      text: bubbleText,
      time: nowTime,
      timestamp: Date.now(),
      dateStr: new Date().toISOString().split('T')[0],
      attachmentUrl: attachUrl || undefined,
    };
    setMessages((prev) => [...prev, newStudentMsg]);
    setIsSubmitting(true);
    setAskAttachmentNow(false);

    const abortCtrl = new AbortController();
    const timeoutId = setTimeout(() => abortCtrl.abort(), 28000);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: abortCtrl.signal,
        body: JSON.stringify({
          message: bubbleText,
          currentSlots,
          attachment_url: attachUrl,
          skip_attachment: skipAttachment,
          apiKey: geminiApiKey,
          student_id: user?.id || 'user-stu-akkaracha',
          history: messages.slice(-4).map((m) => ({
            role: m.sender === 'student' ? 'user' : 'model',
            text: m.text || '',
          })).filter((h) => h.text.trim().length > 0),
        }),
      });

      clearTimeout(timeoutId);

      const data = await res.json();
      if (data.success) {
        let newSlots = currentSlots;
        if (data.slots) {
          newSlots = data.slots;
          setCurrentSlots(data.slots);
        }

        setMissingSlots(data.missing_slots || []);

        if (data.ask_attachment_now) {
          setAskAttachmentNow(true);
        }

        // Determine next in-chat options depending on missing slots
        let nextOptions: ChatOption[] | undefined = undefined;
        if (!isApprover && !isGuard) {
          if (!newSlots.category) {
            nextOptions = CATEGORY_OPTIONS;
          } else if (!newSlots.destination_name || !newSlots.allowed_start_time) {
            setShowMapPicker(true);
            nextOptions = [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }];
          } else if (data.ask_attachment_now || (!newSlots.attachment_path && !skipAttachment)) {
            nextOptions = ATTACHMENT_OPTIONS;
          } else {
            nextOptions = CONFIRM_OPTIONS;
          }
        }

        if (data.request) {
          setLatestRequest(data.request);
          setCurrentSlots({});
          setMissingSlots([]);
          setSelectedAttachmentUrl(null);
          setShowMapPicker(false);
          setChatMode('menu');
          nextOptions = [{ label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' }];

          playNotificationSound();
          sendSystemNotification({
            title: `🔔 ยื่นคำร้องสำเร็จ: ${data.request.request_code}`,
            body: `คำร้องของท่านถูกส่งต่อให้ ${data.request.step1_teacher_id || 'ครูผู้สอน'} เรียบร้อยแล้ว`,
            url: '/chat',
            tag: `student-sent-${data.request.id}`,
          });
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sgp_request_updated'));
            localStorage.setItem('sgp_last_action', Date.now().toString());
          }
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `bot-${Date.now()}`,
            sender: 'bot',
            text: data.reply,
            time: nowTime,
            timestamp: Date.now(),
            dateStr: new Date().toISOString().split('T')[0],
            poweredBy: data.poweredBy,
            attachmentUrl: data.slots?.attachment_path || undefined,
            requestCard: data.request || undefined,
            options: nextOptions,
          },
        ]);
      } else {
        alert(data.error || 'เกิดข้อผิดพลาดในการสนทนากับ AI');
      }
    } catch (err: any) {
      console.error(err);
      const isTimeout = err?.name === 'AbortError';
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-net-err-${Date.now()}`,
          sender: 'bot',
          text: isTimeout
            ? '⚠️ ระบบใช้เวลาตอบสนองนานเกินกำหนด กรุณาลองส่งข้อความใหม่อีกครั้งครับ'
            : '⚠️ ขาดการเชื่อมต่ออินเทอร์เน็ตชั่วคราว ไม่สามารถส่งข้อความได้ กรุณาตรวจสอบสัญญาณเน็ตแล้วลองใหม่อีกครั้งครับ',
          time: nowTime,
          timestamp: Date.now(),
          dateStr: new Date().toISOString().split('T')[0],
          options: [
            { label: '🔄 ลองตรวจสอบสถานะ', actionValue: 'act_status', variant: 'primary' },
            { label: '🏠 กลับสู่เมนูหลัก', actionValue: 'act_main_menu', variant: 'home' },
          ],
        },
      ]);
    } finally {
      clearTimeout(timeoutId);
      setIsSubmitting(false);
      setTimeout(() => scrollToBottom(false), 80);
    }
  };

  return (
    <div className="fixed inset-x-0 top-0 bottom-16 md:bottom-[4.5rem] w-full max-w-md md:max-w-3xl lg:max-w-5xl xl:max-w-6xl mx-auto flex flex-col bg-[#F4F7FB] z-20 overflow-hidden">
      {/* Lightbox Image Preview Modal */}
      {previewModalUrl && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="relative max-w-lg w-full bg-white rounded-3xl p-4 shadow-2xl">
            <button
              onClick={() => setPreviewModalUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center hover:bg-slate-700 shadow-md cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="rounded-2xl overflow-hidden border border-slate-200">
              <img
                src={previewModalUrl}
                alt="เอกสารหลักฐานแนบ"
                className="w-full h-auto max-h-[75vh] object-contain bg-slate-100"
              />
            </div>
            <div className="mt-2.5 text-center">
              <span className="text-xs font-bold text-slate-800">เอกสารหลักฐาน / รูปถ่ายเช็คอินพิกัด GPS สด</span>
              <p className="text-[11px] text-slate-500">บันทึกลงในระบบ Smart Gate Pass AI เรียบร้อย</p>
            </div>
          </div>
        </div>
      )}

      {/* Top Header */}
      <header className="px-4 py-3 bg-[#03152B] text-white shrink-0 z-30 shadow-sm">
        <div className="w-full max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-all"
            >
              <ChevronLeft className="w-5 h-5" />
            </Link>

            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-bold text-sm tracking-wide">AI Messaging</h1>
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                <span className="text-[10px] text-emerald-400 font-medium">Online</span>
              </div>
              <p className="text-[10px] text-slate-300">
                {isApprover ? getUserDisplayName(user) : 'ระบบขออนุญาต & ไม้กั้น AI (OICEC)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isApprover && (
              <Link
                href="/approver"
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-semibold rounded-full flex items-center gap-1.5 shadow-sm transition-all"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>คิวอนุมัติ</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Active Slot-Filling Tracker Banner (For student role) */}
      {!isApprover && (currentSlots.destination_name || currentSlots.reason || currentSlots.allowed_start_time || currentSlots.leave_date) && !latestRequest?.id && (
        <div className="bg-blue-50 border-b border-blue-200/80 px-4 py-2 animate-fadeIn">
          <div className="w-full max-w-4xl mx-auto flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-2 text-blue-900 font-medium truncate">
              <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
              <span className="font-bold">ข้อมูลที่ AI กำลังจำ:</span>
              <span>📅 {currentSlots.leave_date_text || currentSlots.leave_date || 'รอระบุวัน'}</span>
              <span>• 📍 {currentSlots.destination_name || 'รอระบุสถานที่'}</span>
              <span>• ⏰ {currentSlots.allowed_start_time ? `${currentSlots.allowed_start_time}-${currentSlots.allowed_end_time} น.` : 'รอระบุเวลา'}</span>
            </div>
            <button
              onClick={() => {
                setCurrentSlots({});
                setMissingSlots([]);
                setAskAttachmentNow(false);
                setChatMode('menu');
              }}
              className="text-[10px] text-blue-600 hover:underline font-semibold shrink-0 cursor-pointer"
            >
              เริ่มใหม่
            </button>
          </div>
        </div>
      )}

      {/* Messages Scroll Area */}
      <div ref={scrollContainerRef} onScroll={handleScroll} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 no-scrollbar">
        <div className="w-full max-w-4xl mx-auto space-y-4">
        {(() => {
          const cleaned = cleanLegacyMsgs(messages);
          const effectiveMessages =
            cleaned.length > 0
              ? cleaned
              : [
                  createDailyGreeting(
                    user,
                    user?.role,
                    pendingRequests.length,
                    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                    new Date().toISOString().split('T')[0]
                  ),
                ];

          return effectiveMessages.map((m, index) => {
            const prev = index > 0 ? effectiveMessages[index - 1] : undefined;
            const divider = getMessengerDivider(m, prev);
            const activeOptions = getOptionsForMessage(m, index, effectiveMessages.length);

          if (m.sender === 'student') {
            return (
              <React.Fragment key={m.id}>
                {divider.show && (
                  <div className="flex justify-center my-3.5 select-none">
                    <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 tracking-wider uppercase">
                      {divider.label}
                    </span>
                  </div>
                )}
                <div className="flex flex-col items-end">
                <div className="max-w-[85%] bg-[#DCE6F2] text-slate-800 text-xs rounded-2xl rounded-tr-xs px-4 py-3 shadow-2xs leading-relaxed space-y-2">
                  <div>{m.text}</div>

                  {/* Attached Image Bubble */}
                  {m.attachmentUrl && (
                    <div
                      onClick={() => setPreviewModalUrl(m.attachmentUrl!)}
                      className="cursor-pointer group relative rounded-xl overflow-hidden border border-slate-300 bg-white/70 p-1.5 transition-all hover:shadow-md"
                    >
                      <div className="flex items-center gap-1.5 mb-1 text-[10px] text-blue-700 font-semibold">
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>หลักฐานที่แนบ (คลิกเพื่อดูรูปเต็ม)</span>
                      </div>
                      <img
                        src={m.attachmentUrl}
                        alt="ไฟล์แนบ"
                        className="w-full max-h-36 object-contain rounded-lg bg-slate-50"
                      />
                    </div>
                  )}
                </div>
                <span className="text-[10px] text-slate-400 mt-1 mr-1">{m.time} • ส่งแล้ว</span>
              </div>
            </React.Fragment>
          );
        }

        return (
          <React.Fragment key={m.id}>
            {divider.show && (
              <div className="flex justify-center my-3.5 select-none">
                <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 tracking-wider uppercase">
                  {divider.label}
                </span>
              </div>
            )}
            <div className="flex flex-col items-start max-w-[95%] space-y-2">
              <div className="flex items-start gap-2">
                <div className="w-7 h-7 rounded-full bg-[#03152B] flex items-center justify-center shrink-0 mt-1 text-cyan-400">
                  <Sparkles className="w-4 h-4" />
                </div>

                <div className="space-y-2 flex-1">
                  {/* Natural Chat Bubble */}
                  {m.text && (
                    <div className="bg-white text-slate-800 text-xs rounded-2xl rounded-tl-xs px-4 py-3 shadow-2xs border border-slate-100 leading-relaxed whitespace-pre-line">
                      {sanitizeMessageText(m.text)}
                      {m.poweredBy && (
                        <span className="block mt-1 text-[9px] text-[#0066CC] font-semibold opacity-75">
                          ✦ {m.poweredBy}
                        </span>
                      )}

                      {/* In-Chat Option Cards (Shown ONLY on the active message under AI bubble, matching Image 2) */}
                      {activeOptions && activeOptions.length > 0 && (
                        <div className="space-y-2 mt-3 pt-2.5 border-t border-slate-100 select-none animate-fadeIn">
                          {/* Regular options rendered as vertical cards with ChevronRight */}
                          <div className="space-y-1.5">
                            {activeOptions
                              .filter((opt) => opt.variant !== 'home')
                              .map((opt, oIdx) => (
                                <button
                                  key={oIdx}
                                  type="button"
                                  onClick={() => handleOptionClick(m.id, opt)}
                                  disabled={isSubmitting}
                                  className={`w-full text-left py-2.5 px-3.5 rounded-2xl text-xs font-semibold shadow-2xs border transition-all active:scale-[0.98] cursor-pointer flex items-center justify-between gap-2 group ${
                                    opt.variant === 'primary'
                                      ? 'bg-gradient-to-r from-[#0077D7] to-[#0066CC] hover:from-[#0066CC] hover:to-[#0055AA] text-white border-transparent shadow-xs'
                                      : opt.variant === 'success'
                                      ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white border-transparent shadow-xs'
                                      : opt.variant === 'danger'
                                      ? 'bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-600 hover:to-red-700 text-white border-transparent shadow-xs'
                                      : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200 hover:border-blue-300'
                                  }`}
                                >
                                  <span className="truncate">{opt.label}</span>
                                  <ChevronRight className="w-4 h-4 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0" />
                                </button>
                              ))}
                          </div>

                          {/* Home button (Centered at bottom, like Image 2 and Image 3) */}
                          {activeOptions
                            .filter((opt) => opt.variant === 'home')
                            .map((opt, oIdx) => (
                              <div key={`home-${oIdx}`} className="flex justify-center pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleOptionClick(m.id, opt)}
                                  disabled={isSubmitting}
                                  className="px-4 py-1.5 rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 hover:border-slate-300 transition-all active:scale-95 cursor-pointer flex items-center gap-1.5 shadow-2xs"
                                >
                                  <span>{opt.label}</span>
                                </button>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 5-Tier Request Card (Interactive for both Student & Approver) */}
                  {m.requestCard && (
                    <div className="bg-[#0066CC] text-white rounded-3xl p-4 shadow-md w-full space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="bg-white/20 backdrop-blur-md px-2.5 py-0.5 rounded-full text-[11px] font-semibold">
                          {m.requestCard.overall_status === 'approved'
                            ? 'อนุมัติคำขอครบ 5 ขั้นแล้ว ✓'
                            : m.requestCard.overall_status === 'rejected'
                            ? 'ไม่อนุมัติ ✕'
                            : m.requestCard.overall_status === 'cancelled'
                            ? 'ยกเลิกคำขอแล้ว ✕'
                            : `กำลังพิจารณา (ขั้นที่ ${m.requestCard.current_step}/5)`}
                        </span>
                        <span className="font-mono text-white/80 text-[11px]">{m.requestCard.request_code}</span>
                      </div>

                      {/* Student Info Box */}
                      <div className="bg-white/10 rounded-2xl p-2.5 border border-white/15">
                        <div className="flex items-center justify-between text-xs font-bold text-white mb-0.5">
                          <span>👤 {m.requestCard.student_name || 'นายอัครชา เปมะวิภาต'}</span>
                          <span className="text-[10px] text-blue-100 font-normal">ชั้น {m.requestCard.group_code || 'ปวส.2/1'}</span>
                        </div>
                        <p className="text-[11px] text-blue-50 mt-1">
                          <span className="font-bold">เหตุผล: </span>{m.requestCard.reason}
                        </p>
                        {m.requestCard.destination_name && (
                          <p className="text-[11px] text-blue-100 mt-0.5">
                            <span className="font-bold">สถานที่: </span>{m.requestCard.destination_name}
                          </p>
                        )}
                      </div>

                      {/* 5-Step Visual Approval Pipeline Stepper (สายพานการพิจารณา 5 ขั้นตอน) */}
                      <div className="bg-white/10 rounded-2xl p-3 border border-white/15 space-y-2.5">
                        <div className="flex items-center justify-between border-b border-white/15 pb-1.5">
                          <div className="text-[11px] font-bold text-white flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-cyan-300" />
                            <span>สายพานการพิจารณา 5 ขั้นตอน (5-Step Pipeline)</span>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20 text-cyan-100">
                            {m.requestCard.overall_status === 'approved'
                              ? 'อนุมัติครบ 5 ขั้น ✓'
                              : m.requestCard.overall_status === 'rejected'
                              ? 'ไม่ผ่านการอนุมัติ ✕'
                              : m.requestCard.overall_status === 'cancelled'
                              ? 'ยกเลิกคำขอแล้ว ✕'
                              : `ขั้นที่ ${m.requestCard.current_step}/5`}
                          </span>
                        </div>

                        {/* Stepper Graphic with Progress Bar and Step Nodes */}
                        <div className="relative pt-2 pb-1">
                          {/* Background connector line */}
                          <div className="absolute top-5 left-5 right-5 h-1 bg-white/20 rounded-full -translate-y-1/2" />
                          {/* Active progress connector line */}
                          <div
                            className="absolute top-5 left-5 h-1 bg-gradient-to-r from-emerald-400 to-cyan-300 rounded-full -translate-y-1/2 transition-all duration-500"
                            style={{
                              width: m.requestCard!.overall_status === 'approved'
                                ? 'calc(100% - 40px)'
                                : `${Math.max(0, (m.requestCard!.current_step - 1) / 4) * 100}%`,
                            }}
                          />

                          <div className="grid grid-cols-5 gap-1 relative z-10">
                            {[
                              {
                                step: 1,
                                title: 'ครูผู้สอน',
                                name: !m.requestCard!.step1_teacher_id && m.requestCard!.step1_status === 'approved'
                                  ? 'ไม่มีครูผู้สอน'
                                  : getUserDisplayName(m.requestCard!.step1_approver_name || 'คุณครูประจำวิชา'),
                              },
                              { step: 2, title: 'ครูที่ปรึกษา', name: getUserDisplayName(m.requestCard!.step2_approver_name || 'คุณครูที่ปรึกษา') },
                              { step: 3, title: 'หัวหน้าแผนก', name: getUserDisplayName(m.requestCard!.step3_approver_name || 'คุณพัฒนา กลมพันธ์') },
                              { step: 4, title: 'งานปกครอง', name: getUserDisplayName(m.requestCard!.step4_approver_name || 'คุณเจ้าหน้าที่งานปกครอง') },
                              { step: 5, title: 'รอง ผอ.', name: getUserDisplayName(m.requestCard!.step5_approver_name || 'คุณชัยยศ มีสวัสดิ์') },
                            ].map((st) => {
                              const isAutoSkipped = st.step === 1 && !m.requestCard!.step1_teacher_id && m.requestCard!.step1_status === 'approved';
                              const isDone = !isAutoSkipped && (m.requestCard!.overall_status === 'approved' || st.step < m.requestCard!.current_step);
                              const isCurrent = m.requestCard!.overall_status === 'pending' && st.step === m.requestCard!.current_step;
                              const isRejected = m.requestCard!.overall_status === 'rejected' && st.step === m.requestCard!.current_step;

                              return (
                                <div key={st.step} className="flex flex-col items-center text-center">
                                  <div
                                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all shadow-sm ${
                                      isAutoSkipped
                                        ? 'bg-sky-400/90 text-slate-900 ring-2 ring-sky-200'
                                        : isDone
                                        ? 'bg-emerald-500 text-white ring-2 ring-emerald-300'
                                        : isCurrent
                                        ? 'bg-amber-400 text-amber-950 ring-4 ring-amber-300/40 animate-pulse font-extrabold scale-110'
                                        : isRejected
                                        ? 'bg-rose-500 text-white ring-2 ring-rose-300'
                                        : 'bg-white/20 text-white/60 border border-white/20'
                                    }`}
                                  >
                                    {isAutoSkipped ? '⏭' : isDone ? '✓' : isRejected ? '✕' : isCurrent ? '⏳' : st.step}
                                  </div>
                                  <span className={`text-[10px] mt-1.5 font-bold leading-tight ${isCurrent ? 'text-amber-200' : isAutoSkipped ? 'text-sky-200' : isDone ? 'text-emerald-200' : 'text-white/70'}`}>
                                    {st.title}
                                  </span>
                                  <span className="text-[9px] text-white/70 truncate max-w-[62px] leading-tight mt-0.5" title={st.name}>
                                    {st.name}
                                  </span>
                                  <span className="text-[8px] mt-0.5 font-medium">
                                    {isAutoSkipped ? (
                                      <span className="text-sky-200 font-bold">ข้ามขั้น 1</span>
                                    ) : isDone ? (
                                      <span className="text-emerald-300 font-bold">ผ่านแล้ว</span>
                                    ) : isCurrent ? (
                                      <span className="text-amber-300 font-bold">รอพิจารณา</span>
                                    ) : isRejected ? (
                                      <span className="text-rose-300 font-bold">ไม่อนุมัติ</span>
                                    ) : (
                                      <span className="text-white/40">รอคิว</span>
                                    )}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Current Step Status Callout Banner */}
                        {m.requestCard!.overall_status === 'pending' && (
                          <div className="bg-amber-500/20 border border-amber-400/40 rounded-xl p-2 text-center text-xs text-amber-100 flex items-center justify-center gap-1.5 mt-1">
                            <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            <span>
                              กำลังรอ <strong>{getUserDisplayName(
                                m.requestCard!.current_step === 1 ? m.requestCard!.step1_approver_name || 'คุณอรรถเมธ ตะโกนา' :
                                m.requestCard!.current_step === 2 ? m.requestCard!.step2_approver_name || 'คุณธนพิสิษฐ์ ทาพา' :
                                m.requestCard!.current_step === 3 ? m.requestCard!.step3_approver_name || 'คุณพัฒนา กลมพันธ์' :
                                m.requestCard!.current_step === 4 ? m.requestCard!.step4_approver_name || 'คุณเจ้าหน้าที่งานปกครอง' :
                                'คุณชัยยศ มีสวัสดิ์'
                              )}</strong> พิจารณาอนุมัติในขั้นที่ {m.requestCard!.current_step}/5 ({getRoleTitleForStep(m.requestCard!.current_step)})
                            </span>
                          </div>
                        )}
                      </div>

                      {/* 3-Point Evidence Timeline */}
                      <div className="bg-white/10 rounded-2xl p-3 border border-white/15 space-y-2">
                        <div className="text-[11px] font-bold text-white flex items-center gap-1.5 border-b border-white/15 pb-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-300" />
                          <span>ไทม์ไลน์หลักฐาน 3 จุด (3-Point Evidence Timeline)</span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-1">
                          {/* Point 1: Submission Attachment */}
                          <div className="bg-black/20 rounded-xl p-2 border border-white/10 text-center flex flex-col items-center justify-between">
                            <div className="text-[10px] font-bold text-blue-100 mb-1">1. แนบคำร้อง</div>
                            {m.requestCard.attachment_path ? (
                              <div
                                onClick={() => setPreviewModalUrl(m.requestCard!.attachment_path!)}
                                className="cursor-pointer group relative"
                              >
                                <img
                                  src={m.requestCard.attachment_path}
                                  alt="หลักฐานแนบคำร้อง"
                                  className="w-12 h-12 object-cover rounded-lg border border-white/30 group-hover:opacity-80 transition-opacity bg-white"
                                />
                                <span className="block text-[8px] text-emerald-300 font-bold mt-1">แนบแล้ว ✓</span>
                              </div>
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-white/5 border border-dashed border-white/20 flex flex-col items-center justify-center text-white/50 text-[9px]">
                                <span>ไม่มีรูป</span>
                              </div>
                            )}
                          </div>

                          {/* Point 2: Destination Live Camera Check-in */}
                          <div className="bg-black/20 rounded-xl p-2 border border-white/10 text-center flex flex-col items-center justify-between">
                            <div className="text-[10px] font-bold text-blue-100 mb-1">2. เช็คอินปลายทาง</div>
                            {m.requestCard.dest_checkin_photo_path ? (
                              <div
                                onClick={() => setPreviewModalUrl(m.requestCard!.dest_checkin_photo_path!)}
                                className="cursor-pointer group relative"
                              >
                                <img
                                  src={m.requestCard.dest_checkin_photo_path}
                                  alt="ภาพถ่ายสดเช็คอินปลายทาง"
                                  className="w-12 h-12 object-cover rounded-lg border border-white/30 group-hover:opacity-80 transition-opacity bg-white"
                                />
                                <span className="block text-[8px] text-emerald-300 font-bold mt-1">กล้องสด ✓</span>
                              </div>
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-white/5 border border-dashed border-white/20 flex flex-col items-center justify-center text-white/50 text-[9px]">
                                <span>{m.requestCard.checkin_at ? 'เช็คอินแล้ว' : 'รอเดินทาง'}</span>
                              </div>
                            )}
                          </div>

                          {/* Point 3: Return Live Camera Check-in */}
                          <div className="bg-black/20 rounded-xl p-2 border border-white/10 text-center flex flex-col items-center justify-between">
                            <div className="text-[10px] font-bold text-blue-100 mb-1">3. รายงานตัวกลับ</div>
                            {m.requestCard.return_checkin_photo_path ? (
                              <div
                                onClick={() => setPreviewModalUrl(m.requestCard!.return_checkin_photo_path!)}
                                className="cursor-pointer group relative"
                              >
                                <img
                                  src={m.requestCard.return_checkin_photo_path}
                                  alt="ภาพถ่ายสดรายงานตัวกลับ"
                                  className="w-12 h-12 object-cover rounded-lg border border-white/30 group-hover:opacity-80 transition-opacity bg-white"
                                />
                                <span className="block text-[8px] text-emerald-300 font-bold mt-1">กล้องสด ✓</span>
                              </div>
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-white/5 border border-dashed border-white/20 flex flex-col items-center justify-center text-white/50 text-[9px]">
                                <span>
                                  {m.requestCard.is_return_required === 0 ? 'ไม่กลับ' : m.requestCard.return_arrived_at ? 'รายงานตัวแล้ว' : 'รอรายงาน'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="bg-white/10 rounded-2xl p-3 border border-white/15 space-y-2">
                        <div className="flex items-center justify-between text-xs text-white/90">
                          <span className="text-[11px]">วันที่ขอออก:</span>
                          <span className="font-bold">{m.requestCard.leave_date}</span>
                        </div>

                        <div className="flex items-center justify-between text-xs text-white/90">
                          <span className="text-[11px]">ช่วงเวลาที่ขอออก-กลับ:</span>
                          <span className="font-bold">
                            {m.requestCard.allowed_start_time} - {m.requestCard.allowed_end_time} น.
                          </span>
                        </div>

                        {m.requestCard.course_name && (
                          <div className="text-[10px] text-blue-100 flex items-center gap-1">
                            <span>📚 คาบเรียน:</span>
                            <span className="font-semibold">{m.requestCard.course_name}</span>
                          </div>
                        )}

                        {/* Approver Action Buttons vs Guard View vs Student Gate Button */}
                        {isGuard ? (
                          <div className="pt-2 border-t border-white/20 space-y-2">
                            <div className="bg-emerald-500/20 border border-emerald-400/30 rounded-xl p-2 text-center text-xs text-white font-bold flex items-center justify-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                              <span>
                                {m.requestCard.overall_status === 'approved' || m.requestCard.synced_to_gate === 1
                                  ? 'สิทธิ์ผ่านไม้กั้น: อนุมัติแล้ว พร้อมสแกนใบหน้า'
                                  : `อยู่ระหว่างพิจารณา (ขั้นที่ ${m.requestCard.current_step}/5)`}
                              </span>
                            </div>
                            <Link
                              href="/gate"
                              className="w-full py-2.5 bg-white hover:bg-emerald-50 text-emerald-800 text-xs font-bold rounded-xl flex items-center justify-center gap-2 shadow-sm transition-all"
                            >
                              <ScanFace className="w-4 h-4 text-emerald-600" />
                              <span>📷 ไปที่หน้าจอสแกนไม้กั้นประตู 1 (Smart Gate)</span>
                            </Link>
                          </div>
                        ) : isApprover ? (
                          <div className="pt-2 border-t border-white/20 space-y-1.5">
                            {m.requestCard.overall_status === 'pending' ? (
                              isAssignedToCurrentStep(m.requestCard) ? (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] text-blue-100 font-medium text-center">
                                    รอดำเนินการในขั้นที่ {m.requestCard.current_step}/5 ({getUserDisplayName(user)}):
                                  </div>
                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      onClick={() => handleTeacherAction(m.requestCard!.id, 'approve', false)}
                                      disabled={isSubmitting}
                                      className="py-2.5 px-3 bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-4 h-4" />
                                      <span>{m.requestCard.current_step === 5 ? '✓ อนุมัติขั้นสุดท้าย' : '✓ อนุมัติส่งต่อ'}</span>
                                    </button>
                                    <button
                                      onClick={() => handleTeacherAction(m.requestCard!.id, 'reject', false)}
                                      disabled={isSubmitting}
                                      className="py-2.5 px-3 bg-rose-500/80 hover:bg-rose-600 active:scale-95 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                                    >
                                      <X className="w-4 h-4" />
                                      <span>✕ ไม่อนุมัติ</span>
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  <div className="bg-amber-500/20 border border-amber-400/40 rounded-xl p-2.5 text-center text-xs text-amber-100 font-medium">
                                    <div className="font-bold flex items-center justify-center gap-1.5 text-white">
                                      <Clock className="w-4 h-4 text-amber-300" />
                                      <span>กำลังรอการพิจารณาในขั้นที่ {m.requestCard.current_step}/5:</span>
                                    </div>
                                    <p className="text-[11px] text-amber-200 mt-0.5 font-bold">
                                      {getUserDisplayName(
                                        m.requestCard.current_step === 1 ? m.requestCard.step1_approver_name :
                                        m.requestCard.current_step === 2 ? m.requestCard.step2_approver_name :
                                        m.requestCard.current_step === 3 ? m.requestCard.step3_approver_name :
                                        m.requestCard.current_step === 4 ? m.requestCard.step4_approver_name :
                                        m.requestCard.step5_approver_name
                                      )} ({getRoleTitleForStep(m.requestCard.current_step)})
                                    </p>
                                  </div>
                                  <button
                                    onClick={() => handleTeacherAction(m.requestCard!.id, 'approve', true)}
                                    disabled={isSubmitting}
                                    className="w-full py-2 px-3 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-600 hover:to-emerald-700 active:scale-95 text-white text-[11px] font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
                                    title="อนุมัติข้ามขั้นตอนเพื่อการสาธิตอย่างรวดเร็ว"
                                  >
                                    <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                                    <span>⚡ อนุมัติในขั้นนี้ทันที (โหมดสาธิต)</span>
                                  </button>
                                </div>
                              )
                            ) : m.requestCard.overall_status === 'approved' ? (
                              <div className="bg-emerald-500/25 border border-emerald-400/40 rounded-xl p-2.5 text-center text-xs text-white font-bold flex items-center justify-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                                <span>อนุมัติครบ 5 ขั้นแล้ว (ส่งสิทธิ์เข้าป้อมยามประตู 1 เรียบร้อย)</span>
                              </div>
                            ) : m.requestCard.overall_status === 'cancelled' ? (
                              <div className="bg-slate-500/30 border border-white/25 rounded-xl p-2 text-center text-xs text-white/90 font-bold flex items-center justify-center gap-1.5">
                                <XCircle className="w-4 h-4 text-slate-200" />
                                <span>คำร้องถูกยกเลิกโดยนักศึกษาแล้ว</span>
                              </div>
                            ) : (
                              <div className="bg-rose-500/20 border border-rose-400/30 rounded-xl p-2 text-center text-xs text-white font-bold flex items-center justify-center gap-1.5">
                                <XCircle className="w-4 h-4 text-rose-300" />
                                <span>คำร้องถูกปฏิเสธแล้ว</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="pt-2 border-t border-white/20 space-y-2">
                            {m.requestCard.overall_status === 'approved' ? (
                              <div className="w-full py-2.5 px-3 bg-emerald-500/25 border border-emerald-300/40 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                                <span>อนุมัติครบ 5 ขั้นแล้ว ✓ เดินไปสแกนใบหน้าที่ประตู 1 ได้เลย</span>
                              </div>
                            ) : m.requestCard.overall_status === 'cancelled' ? (
                              <div className="bg-slate-900/30 border border-white/20 rounded-xl p-2.5 text-center text-xs text-white/90 font-semibold flex items-center justify-center gap-1.5">
                                <XCircle className="w-4 h-4 text-rose-300" />
                                <span>คำร้องนี้ถูกยกเลิกแล้ว</span>
                              </div>
                            ) : m.requestCard.overall_status === 'rejected' ? (
                              <div className="bg-rose-500/25 border border-rose-400/30 rounded-xl p-2.5 text-center text-xs text-white font-semibold flex items-center justify-center gap-1.5">
                                <XCircle className="w-4 h-4 text-rose-300" />
                                <span>คำร้องไม่ได้รับการอนุมัติ</span>
                              </div>
                            ) : (
                              <>
                                <div className="bg-white/10 rounded-xl p-2.5 text-center text-xs text-blue-100">
                                  <span>กำลังรอการพิจารณา (ขั้นที่ {m.requestCard.current_step}/5: {getRoleTitleForStep(m.requestCard.current_step)})</span>
                                </div>
                                {m.requestCard.overall_status === 'pending' &&
                                  (m.requestCard.current_step === 1 ||
                                    (m.requestCard.current_step === 2 && !m.requestCard.step1_teacher_id)) && (
                                  <div className="flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => handleRequestCancelPrompt(m.requestCard!)}
                                      disabled={isSubmitting}
                                      className="px-3.5 py-1.5 rounded-xl bg-rose-500/90 hover:bg-rose-600 active:scale-95 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-sm border border-rose-300/40 transition-all cursor-pointer disabled:opacity-50"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>ยกเลิกคำขอ</span>
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* GPS Destination Check-in Card */}
                  {m.checkinCard && (
                    <div className="bg-white border border-emerald-200 rounded-3xl p-4 shadow-sm w-full text-xs">
                      <div className="flex items-center gap-1.5 text-emerald-700 font-bold mb-1">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>เช็คอินพิกัด GPS ถึงจุดหมายสำเร็จ</span>
                      </div>
                      <p className="text-slate-700 font-medium">สถานที่: {m.checkinCard.destination}</p>
                      <p className="text-slate-500 text-[11px] mt-0.5">
                        ระยะห่างจากพิกัดปลายทาง: {m.checkinCard.distance_m} เมตร ({m.checkinCard.time})
                      </p>
                      <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-[10px] text-slate-400">ตรวจสอบตำแหน่งเฉพาะจุดเช็คอิน</span>
                        <a
                          href={m.checkinCard.maps_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0066CC] font-semibold text-[11px] flex items-center gap-1 hover:underline"
                        >
                          <span>ดูบน Google Maps</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </React.Fragment>
        );
      });
      })()}

        {/* Interactive Leaflet Map Picker inside chat */}
        {!isApprover && !isGuard && showMapPicker && (
          <div className="my-2 px-1 animate-fadeIn">
            <ChatMapPicker
              onSelect={(loc) => {
                const hasPhoto = Boolean(loc.attachmentPath);
                const updated = {
                  ...currentSlots,
                  leave_date: loc.leaveDate,
                  leave_date_text: loc.leaveDateLabel,
                  destination_name: loc.name,
                  destination_lat: loc.lat,
                  destination_lng: loc.lng,
                  is_return_required: loc.isReturnRequired,
                  allowed_start_time: loc.startTime,
                  allowed_end_time: loc.endTime,
                  attachment_path: loc.attachmentPath || currentSlots.attachment_path || null,
                };
                setCurrentSlots(updated);
                setShowMapPicker(false);
                if (loc.attachmentPath) {
                  setSelectedAttachmentUrl(null);
                  setAskAttachmentNow(false);
                } else {
                  setAskAttachmentNow(true);
                }

                const now = new Date();
                const nowTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

                const summaryText = `📍 ${loc.name} • วันที่ ${loc.leaveDateLabel} • เวลา ${loc.startTime} - ${
                  loc.endTime === 'ไม่กลับ' ? 'ไม่กลับเข้าวิทยาลัย' : loc.endTime + ' น.'
                } (${loc.isReturnRequired === 1 ? 'ต้องกลับวิทยาลัย' : 'กลับบ้านเลย'})${
                  hasPhoto ? ' 📎 [แนบภาพหลักฐานแล้ว ✓]' : ''
                }`;

                setMessages((prev) => [
                  ...prev,
                  {
                    id: `stu-loc-time-${Date.now()}`,
                    sender: 'student',
                    text: summaryText,
                    time: nowTime,
                    timestamp: Date.now(),
                    dateStr: todayStr,
                    attachmentUrl: loc.attachmentPath || null,
                  },
                  hasPhoto
                    ? {
                        id: `bot-confirm-${Date.now()}`,
                        sender: 'bot',
                        text: `บันทึกพิกัด วันที่ ช่วงเวลา และภาพหลักฐานเรียบร้อยครับ ✅\n(สถานที่: ${loc.name} | วันที่: ${loc.leaveDateLabel} | เวลา: ${
                          loc.startTime
                        } - ${loc.endTime === 'ไม่กลับ' ? 'ไม่กลับเข้าวิทยาลัย' : loc.endTime + ' น.'})\n\nพร้อมยื่นคำร้องขออนุญาตออกนอกวิทยาลัยหรือไม่ครับ?`,
                        time: nowTime,
                        timestamp: Date.now() + 50,
                        dateStr: todayStr,
                        poweredBy: 'Google Gemini AI',
                        options: CONFIRM_OPTIONS,
                      }
                    : {
                        id: `bot-attach-${Date.now()}`,
                        sender: 'bot',
                        text: `บันทึกพิกัด วันที่ และช่วงเวลาเรียบร้อยครับ ✅\n(สถานที่: ${loc.name} | วันที่: ${loc.leaveDateLabel} | เวลา: ${
                          loc.startTime
                        } - ${
                          loc.endTime === 'ไม่กลับ' ? 'ไม่กลับเข้าวิทยาลัย' : loc.endTime + ' น.'
                        })\n\nท่านมีเอกสารหลักฐาน เช่น ใบนัดแพทย์ หรือแชทผู้ปกครอง ที่ต้องการแนบเพิ่มเติมหรือไม่ครับ?`,
                        time: nowTime,
                        timestamp: Date.now() + 50,
                        dateStr: todayStr,
                        poweredBy: 'Google Gemini AI',
                        options: ATTACHMENT_OPTIONS,
                      },
                ]);
              }}
              onCancel={() => setShowMapPicker(false)}
              initialLat={currentSlots.destination_lat || undefined}
              initialLng={currentSlots.destination_lng || undefined}
              initialName={currentSlots.destination_name || 'โรงพยาบาลองครักษ์'}
              initialStartTime={currentSlots.allowed_start_time || '12:00'}
              initialEndTime={currentSlots.allowed_end_time || '13:00'}
              occupiedDates={activeRequestDates}
            />
          </div>
        )}

        {/* AI Typing Indicator */}
        {(isSubmitting || isUploading) && (
          <div className="flex items-start gap-2 max-w-[85%] animate-fadeIn">
            <div className="w-7 h-7 rounded-full bg-[#03152B] flex items-center justify-center shrink-0 mt-1 text-cyan-400">
              <Sparkles className="w-4 h-4 animate-spin" />
            </div>
            <div className="bg-white text-slate-600 text-xs rounded-2xl rounded-tl-xs px-4 py-3 shadow-2xs border border-slate-100 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-cyan-500 animate-ping"></span>
              <span>
                {isUploading
                  ? 'กำลังอัปโหลดไฟล์ภาพหลักฐาน...'
                  : selectedAttachmentUrl
                  ? 'น้องเกต AI กำลังอ่านและตรวจสอบเอกสารหลักฐาน... 🔍'
                  : 'น้องเกต AI กำลังประมวลผลคำสั่ง...'}
              </span>
            </div>
          </div>
        )}

        </div>
        <div ref={messagesEndRef} />
      </div>

      {/* Hidden File Input for Real File Upload */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept="image/*"
        className="hidden"
      />

      {/* Floating Jump-to-Bottom Button */}
      {showScrollBottomBtn && (
        <div className="absolute bottom-28 inset-x-0 z-30 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            className="pointer-events-auto bg-white/95 hover:bg-white text-[#0066CC] shadow-md border border-blue-200/80 rounded-full px-3.5 py-1.5 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 animate-bounce backdrop-blur cursor-pointer"
            title="เลื่อนลงดูข้อความล่าสุด"
          >
            <span>↓ ข้อความล่าสุด</span>
          </button>
        </div>
      )}

      {/* Bottom Input Field Bar + Compact Student Test-Pass Controls */}
      <div className="px-3 pt-2 pb-2.5 bg-white border-t border-slate-200/80 shrink-0 z-30">
        <div className="w-full max-w-4xl mx-auto space-y-2">
          {!isApprover && !isGuard && (
            <div className="flex items-center gap-1.5 w-full min-w-0">
              <button
                type="button"
                onClick={handleCreateTestPass}
                disabled={testPassBusy !== null || hasActiveTestPass}
                className="flex-1 min-w-0 py-1.5 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 active:scale-[0.98] text-amber-800 border border-amber-200/90 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                title={
                  hasActiveTestPass
                    ? 'มีคำร้องทดสอบกำลังใช้งานอยู่ กรุณาเดินทางให้จบหรือกดลบคำร้องทดสอบก่อน'
                    : 'สร้างคำร้องทดสอบที่อนุมัติครบ 5 ขั้นทันที สแกนหน้าประตูได้ตลอด 24 ชม.'
                }
              >
                <Zap className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="truncate">
                  {testPassBusy === 'create'
                    ? 'กำลังสร้าง...'
                    : hasActiveTestPass
                    ? `ทดสอบพร้อมใช้ (${latestRequest?.request_code})`
                    : 'ทดสอบขอออก (24 ชม.)'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleDeleteTestPass}
                disabled={testPassBusy !== null}
                className="py-1.5 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 active:scale-[0.98] text-rose-700 border border-rose-200/90 text-[11px] font-bold flex items-center justify-center gap-1 shrink-0 transition-all cursor-pointer disabled:opacity-50"
                title="ลบเฉพาะคำร้องทดสอบทั้งหมด (ไม่กระทบคำร้องจริง)"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                <span>{testPassBusy === 'delete' ? 'ลบ...' : 'ลบ'}</span>
              </button>
            </div>
          )}

          <form onSubmit={(e) => handleSend(e, false)} className="flex items-center gap-2">
          {!isApprover && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-2 text-slate-500 hover:text-[#0066CC] transition-colors relative cursor-pointer"
              title="แนบรูปถ่ายใบนัดแพทย์หรือแชทผู้ปกครองจากเครื่อง"
            >
              <Paperclip className="w-5 h-5 -rotate-45" />
            </button>
          )}

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isApprover
                ? 'พิมพ์ "อนุมัติ", "ไม่อนุมัติ" หรือสอบถามระบบได้เลย...'
                : 'พิมพ์คุยกับน้องเกต AI หรือเลือกหัวข้อด้านบน...'
            }
            className="flex-1 py-2.5 px-4 bg-slate-100 border border-slate-200/60 rounded-2xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0066CC]/20 focus:border-[#0066CC] transition-all"
          />

          <button
            type="submit"
            disabled={!input.trim() || isSubmitting}
            className={`w-10 h-10 rounded-2xl flex items-center justify-center transition-all ${
              input.trim()
                ? 'bg-[#0077D7] hover:bg-[#0066CC] text-white shadow-sm cursor-pointer'
                : 'bg-slate-100 text-slate-400'
            }`}
          >
            <Send className="w-4 h-4 ml-0.5" />
          </button>
        </form>
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-xs text-slate-400">กำลังโหลดระบบแชท AI...</div>}>
      <ChatContent />
    </Suspense>
  );
}
