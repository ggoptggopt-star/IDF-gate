'use client';

import React, { useState, useEffect, useRef } from 'react';
import { compressImageFile } from '@/lib/imageCompressor';
import {
  MapPin,
  Crosshair,
  X,
  CheckCircle2,
  Clock,
  Loader2,
  AlertCircle,
  Layers,
  Paperclip,
  Image as ImageIcon,
  Trash2,
  ExternalLink,
  Link as LinkIcon,
  Navigation,
  Sparkles,
  Calendar,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { calcDistanceKm, OICEC_COLLEGE } from '@/lib/ongkharakLocations';

export interface LocationTimeResult {
  name: string;
  lat: number;
  lng: number;
  isReturnRequired: number;
  leaveDate: string;
  leaveDateLabel: string;
  startTime: string;
  endTime: string;
  attachmentPath?: string | null;
}

const THAI_DAYS_SHORT = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const THAI_MONTHS_FULL = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDaysToStr(baseStr: string, days: number): string {
  const d = new Date(`${baseStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
}

function isWeekendDate(dateStr: string): boolean {
  const dow = new Date(`${dateStr}T12:00:00`).getDay();
  return dow === 0 || dow === 6;
}

function getFirstValidWeekday(baseStr: string): string {
  let cur = baseStr;
  for (let i = 0; i < 4; i++) {
    if (!isWeekendDate(cur)) return cur;
    cur = addDaysToStr(cur, 1);
  }
  return baseStr;
}

function formatThaiDateLabel(dateStr: string): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T12:00:00`);
  const dayName = THAI_DAYS_SHORT[d.getDay()] || '';
  const monthName = THAI_MONTHS_SHORT[d.getMonth()] || '';
  const buddhistYear = d.getFullYear() + 543;
  return `วัน${dayName}ที่ ${d.getDate()} ${monthName} ${buddhistYear}`;
}

interface ChatMapPickerProps {
  onSelect: (result: LocationTimeResult) => void;
  onCancel?: () => void;
  initialLat?: number;
  initialLng?: number;
  initialName?: string;
  initialStartTime?: string;
  initialEndTime?: string;
  occupiedDates?: string[];
}

const THAI_HOURS = ['08', '09', '10', '11', '12', '13', '14', '15', '16', '17'];
const THAI_MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

// Quick verified destinations in Ongkharak
const QUICK_VERIFIED_PRESETS = [
  {
    name: 'เซเว่นอีเลฟเว่น สาขาหน้า วก.องครักษ์',
    lat: 14.1095,
    lng: 101.062,
    address: 'หน้าวิทยาลัยการอาชีพองครักษ์',
    isReturn: 1,
    icon: '🏪',
  },
  {
    name: 'โรงพยาบาลองครักษ์',
    lat: 14.12075,
    lng: 101.00185,
    address: 'ถ.รังสิต-นครนายก ต.องครักษ์',
    isReturn: 1,
    icon: '🏥',
  },
  {
    name: 'เซเว่นอีเลฟเว่น สาขา ปตท. องครักษ์ (กม.43)',
    lat: 14.1209,
    lng: 101.0182,
    address: 'ในปั๊ม ปตท. องครักษ์ ถ.รังสิต-นครนายก',
    isReturn: 1,
    icon: '⛽',
  },
  {
    name: 'เซเว่นอีเลฟเว่น สาขาตลาดองครักษ์',
    lat: 14.12285,
    lng: 101.00412,
    address: 'สี่แยกตลาดองครักษ์',
    isReturn: 1,
    icon: '🏪',
  },
  {
    name: 'เซเว่นอีเลฟเว่น สาขาหน้า มศว องครักษ์',
    lat: 14.1065,
    lng: 100.9841,
    address: 'หน้า มศว องครักษ์ (คลอง 16)',
    isReturn: 1,
    icon: '🏪',
  },
  {
    name: 'บ้านพักบุคลากร วิทยาลัยการอาชีพองครักษ์',
    lat: 14.1085,
    lng: 101.0618,
    address: 'โซนบ้านพักบุคลากร/บ้านพักครู ในวิทยาลัย',
    isReturn: 0,
    icon: '🏠',
  },
];

function normalizeHHMM(val: string | undefined | null, fallback: string): string {
  if (!val || val === 'ไม่กลับ') return fallback;
  const parts = String(val).trim().split(':');
  if (parts.length < 2) return fallback;
  const h = parts[0].padStart(2, '0');
  const m = parts[1].padStart(2, '0');
  const validH = THAI_HOURS.includes(h) ? h : fallback.split(':')[0];
  const validM = THAI_MINUTES.includes(m) ? m : '00';
  return `${validH}:${validM}`;
}

function ChatMapPickerComponent({
  onSelect,
  onCancel,
  initialLat,
  initialLng,
  initialName = 'วิทยาลัยการอาชีพองครักษ์ (ป้อมประตู 1)',
  initialStartTime = '08:30',
  initialEndTime = '16:30',
  occupiedDates = [],
}: ChatMapPickerProps) {
  const occupiedSet = new Set(occupiedDates);
  const [selectedLat, setSelectedLat] = useState(initialLat || OICEC_COLLEGE.lat);
  const [selectedLng, setSelectedLng] = useState(initialLng || OICEC_COLLEGE.lng);
  const [locationName, setLocationName] = useState(initialName);
  const [locationAddress, setLocationAddress] = useState<string>('อ.องครักษ์ จ.นครนายก');
  const [isReturn, setIsReturn] = useState(initialName.includes('บ้าน') || initialName.includes('หอพัก') ? 0 : 1);
  const [startTime, setStartTime] = useState(() => normalizeHHMM(initialStartTime, '12:00'));
  const [endTime, setEndTime] = useState(() =>
    initialEndTime === 'ไม่กลับ' ? 'ไม่กลับ' : normalizeHHMM(initialEndTime, '13:00')
  );

  const handleStartTimeChange = (newStart: string) => {
    setStartTime(newStart);
    if (isReturn === 1 && endTime !== 'ไม่กลับ') {
      const [sh, sm] = newStart.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      if (sh * 60 + sm >= eh * 60 + em) {
        const nextH = Math.min(17, sh + 1);
        const nextM = nextH === 17 ? '00' : String(sm).padStart(2, '0');
        setEndTime(`${String(nextH).padStart(2, '0')}:${nextM}`);
      }
    }
  };

  // Leave date state (today to +14 days, weekdays Mon-Fri only; cutoff at 16:30 น. for today)
  const nowObj = new Date();
  const nowMinutes = nowObj.getHours() * 60 + nowObj.getMinutes();
  const isTodayPastDismissal = nowMinutes >= 16 * 60 + 30;
  const todayStr = toLocalDateStr(nowObj);
  const maxDateStr = addDaysToStr(todayStr, 14);
  const tomorrowStr = addDaysToStr(todayStr, 1);
  const dayAfterStr = addDaysToStr(todayStr, 2);
  const minSelectableDate = isTodayPastDismissal
    ? getFirstValidWeekday(tomorrowStr)
    : getFirstValidWeekday(todayStr);
  const [leaveDate, setLeaveDate] = useState<string>(() => minSelectableDate);
  const [showCalendar, setShowCalendar] = useState(false);
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date(`${minSelectableDate}T12:00:00`);
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  const handleDateSelect = (val: string) => {
    if (!val || val < minSelectableDate || val > maxDateStr || isWeekendDate(val)) return;
    setLeaveDate(val);
    setShowCalendar(false);
  };

  // Validate past times when leaveDate is today
  const pastTimeError: string | null = (() => {
    if (leaveDate < todayStr) {
      return 'ไม่สามารถเลือกวันที่ย้อนหลังได้ กรุณาเลือกวันเรียนถัดไปครับ';
    }
    if (leaveDate === todayStr) {
      if (isTodayPastDismissal) {
        return 'เลยเวลาเลิกเรียนของวันนี้แล้ว (หลัง 16:30 น.) ไม่สามารถยื่นคำร้องสำหรับวันนี้ได้ กรุณาเลือกวันเรียนถัดไปครับ';
      }
      const [sh, sm] = startTime.split(':').map(Number);
      const startMin = sh * 60 + sm;
      if (isReturn === 1 && endTime !== 'ไม่กลับ') {
        const [eh, em] = endTime.split(':').map(Number);
        const endMin = eh * 60 + em;
        if (nowMinutes >= endMin) {
          return `ช่วงเวลาที่เลือก (${startTime} - ${endTime} น.) ผ่านไปแล้ว กรุณาเลือกช่วงเวลาหลังจากนี้หรือวันเรียนถัดไปครับ`;
        }
      }
      if (nowMinutes > startMin + 15) {
        return `เวลาขอออก (${startTime} น.) ผ่านไปแล้ว กรุณาเลือกเวลาปัจจุบันหรือเวลาหลังจากนี้ครับ`;
      }
    }
    return null;
  })();

  // Build calendar cells for current calMonth
  const calendarCells = (() => {
    const firstDayOfMonth = new Date(calMonth.year, calMonth.month, 1).getDay();
    const daysInMonth = new Date(calMonth.year, calMonth.month + 1, 0).getDate();
    const cells: Array<{ day: number | null; dateStr?: string; disabled?: boolean; isWeekend?: boolean }> = [];
    for (let i = 0; i < firstDayOfMonth; i++) {
      cells.push({ day: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${calMonth.year}-${String(calMonth.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const weekend = isWeekendDate(dateStr);
      const outOfRange = dateStr < minSelectableDate || dateStr > maxDateStr;
      cells.push({
        day,
        dateStr,
        isWeekend: weekend,
        disabled: weekend || outOfRange,
      });
    }
    return cells;
  })();

  const minCalDate = new Date(`${todayStr}T12:00:00`);
  const maxCalDate = new Date(`${maxDateStr}T12:00:00`);
  const canGoPrevMonth =
    calMonth.year > minCalDate.getFullYear() ||
    (calMonth.year === minCalDate.getFullYear() && calMonth.month > minCalDate.getMonth());
  const canGoNextMonth =
    calMonth.year < maxCalDate.getFullYear() ||
    (calMonth.year === maxCalDate.getFullYear() && calMonth.month < maxCalDate.getMonth());

  // Road distance and travel duration via OSRM
  const [roadDistKm, setRoadDistKm] = useState<number>(() =>
    calcDistanceKm(OICEC_COLLEGE.lat, OICEC_COLLEGE.lng, initialLat || OICEC_COLLEGE.lat, initialLng || OICEC_COLLEGE.lng)
  );
  const [roadDurationText, setRoadDurationText] = useState<string>('ประมาณ 1 นาที');

  // Google Maps link input state
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [isLoadingLocation, setIsLoadingLocation] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  // Map layer: 'satellite' vs 'roadmap'
  const [mapLayer, setMapLayer] = useState<'satellite' | 'roadmap'>('satellite');

  // Evidence Attachment state
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [gpsLoading, setGpsLoading] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const collegeMarkerRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const tileLayerRef = useRef<any>(null);

  // Draw road route polyline on Leaflet map
  const drawRouteOnMap = async (coords: [number, number][]) => {
    if (!mapInstanceRef.current || !coords || coords.length === 0) return;
    const L = await import('leaflet');

    if (polylineRef.current) {
      mapInstanceRef.current.removeLayer(polylineRef.current);
      polylineRef.current = null;
    }

    const polyline = L.polyline(coords, {
      color: '#0077D7',
      weight: 5,
      opacity: 0.9,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(mapInstanceRef.current);

    polylineRef.current = polyline;

    // Fit view to include college and destination smoothly
    mapInstanceRef.current.fitBounds(polyline.getBounds(), {
      padding: [35, 35],
      maxZoom: 16,
    });
  };

  // Fetch real road route from OSRM
  const fetchRoadRoute = async (destLat: number, destLng: number) => {
    try {
      const res = await fetch('/api/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userLat: OICEC_COLLEGE.lat,
          userLng: OICEC_COLLEGE.lng,
          destLat,
          destLng,
        }),
      });
      const data = await res.json();
      if (data.success && data.route) {
        setRoadDistKm(data.route.distanceKm);
        setRoadDurationText(data.route.durationText);
        if (data.route.geometry && data.route.geometry.length > 0) {
          drawRouteOnMap(data.route.geometry);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch road route:', e);
    }
  };

  // Initialize Map in Leaflet on client
  useEffect(() => {
    let isMounted = true;

    async function initLeaflet() {
      if (typeof window === 'undefined' || !mapContainerRef.current) return;

      const L = await import('leaflet');

      if (!document.getElementById('leaflet-css')) {
        const link = document.createElement('link');
        link.id = 'leaflet-css';
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const map = L.map(mapContainerRef.current, {
        center: [selectedLat, selectedLng],
        zoom: 15,
        zoomControl: true,
      });

      const tileUrl =
        mapLayer === 'satellite'
          ? 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
          : 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}';

      const tileLayer = L.tileLayer(tileUrl, {
        attribution: mapLayer === 'satellite' ? '&copy; Google Satellite' : '&copy; Google Maps',
        maxZoom: 20,
      }).addTo(map);

      tileLayerRef.current = tileLayer;

      // 1. College Gate 1 Icon (Start Point)
      const collegeIcon = L.divIcon({
        className: 'college-pin',
        html: `
          <div style="position: relative; width: 32px; height: 32px; transform: translate(-50%, -50%);">
            <div style="width: 32px; height: 32px; background: #0077D7; border: 2.5px solid #FFFFFF; border-radius: 50%; box-shadow: 0 3px 6px rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center; font-size: 16px;">
              🏫
            </div>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const collegeMarker = L.marker([OICEC_COLLEGE.lat, OICEC_COLLEGE.lng], {
        icon: collegeIcon,
        draggable: false,
        interactive: false,
      }).addTo(map);
      collegeMarkerRef.current = collegeMarker;

      // 2. Destination Pin Icon (LOCKED: Draggable = false)
      const destPinIcon = L.divIcon({
        className: 'custom-pin',
        html: `
          <div style="position: relative; width: 34px; height: 42px; transform: translate(-50%, -100%);">
            <svg viewBox="0 0 24 24" width="34" height="42" fill="#E11D48" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0 3px 5px rgba(0,0,0,0.45));">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
              <circle cx="12" cy="10" r="3.2" fill="#FFFFFF"></circle>
            </svg>
            <div style="position: absolute; bottom: 0; left: 50%; width: 10px; height: 4px; background: rgba(0,0,0,0.3); border-radius: 50%; transform: translateX(-50%);"></div>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      // Locked marker (Read-only on map)
      const marker = L.marker([selectedLat, selectedLng], {
        icon: destPinIcon,
        draggable: false,
      }).addTo(map);

      mapInstanceRef.current = map;
      markerRef.current = marker;

      // Initial route calculation if destination is not college
      if (selectedLat !== OICEC_COLLEGE.lat || selectedLng !== OICEC_COLLEGE.lng) {
        fetchRoadRoute(selectedLat, selectedLng);
      }
    }

    initLeaflet();

    return () => {
      isMounted = false;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Handle Layer Toggle (Roadmap vs Satellite)
  const toggleMapLayer = async () => {
    if (!mapInstanceRef.current || !tileLayerRef.current) return;
    const L = await import('leaflet');
    const nextLayer = mapLayer === 'satellite' ? 'roadmap' : 'satellite';
    setMapLayer(nextLayer);

    mapInstanceRef.current.removeLayer(tileLayerRef.current);
    const tileUrl =
      nextLayer === 'satellite'
        ? 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
        : 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}';

    const newLayer = L.tileLayer(tileUrl, {
      attribution: nextLayer === 'satellite' ? '&copy; Google Satellite' : '&copy; Google Maps',
      maxZoom: 20,
    }).addTo(mapInstanceRef.current);

    tileLayerRef.current = newLayer;
  };

  const updatePin = (lat: number, lng: number, name: string, returnReq?: number, address?: string) => {
    setSelectedLat(lat);
    setSelectedLng(lng);
    setLocationName(name);
    if (address) setLocationAddress(address);
    if (returnReq !== undefined) {
      setIsReturn(returnReq);
    }

    if (mapInstanceRef.current && markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
      mapInstanceRef.current.flyTo([lat, lng], 16, { duration: 0.8 });
    }

    fetchRoadRoute(lat, lng);
  };

  // Resolve Google Maps link or coordinates
  const handleResolveGoogleMaps = async () => {
    const url = googleMapsUrl.trim();
    if (!url) {
      setResolveError('กรุณาวางลิงก์ Google Maps ที่แชร์มา หรือกรอกพิกัดจุดหมายครับ');
      return;
    }

    setIsLoadingLocation(true);
    setResolveError(null);
    try {
      const res = await fetch('/api/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: url,
          userLat: OICEC_COLLEGE.lat,
          userLng: OICEC_COLLEGE.lng,
        }),
      });
      const data = await res.json();
      if (data.success && data.result) {
        const item = data.result;
        updatePin(item.lat, item.lng, item.name, item.isReturn !== undefined ? item.isReturn : 1, item.address);
        setRoadDistKm(item.distance);
        setRoadDurationText(item.durationText);
        if (item.routeGeometry && item.routeGeometry.length > 0) {
          drawRouteOnMap(item.routeGeometry);
        }
        setGoogleMapsUrl('');
      } else {
        setResolveError(data.error || 'ไม่พบพิกัดจากข้อความนี้ กรุณาคัดลอกลิงก์จาก Google Maps อีกครั้งครับ');
      }
    } catch (err) {
      setResolveError('เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsLoadingLocation(false);
    }
  };

  // Paste from clipboard helper
  const handlePasteClipboard = async () => {
    try {
      if (typeof window !== 'undefined' && navigator?.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          setGoogleMapsUrl(text.trim());
          setResolveError(null);
        }
      }
    } catch (e) {
      console.warn('Clipboard read error:', e);
    }
  };

  const handleGetCurrentLocation = () => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      alert('เบราว์เซอร์ไม่รองรับ GPS');
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        updatePin(pos.coords.latitude, pos.coords.longitude, 'พิกัด GPS ปัจจุบันของฉัน', 0, 'ดึงตำแหน่งจาก GPS ในอุปกรณ์');
      },
      (err) => {
        setGpsLoading(false);
        console.warn(err);
        alert('ไม่สามารถดึงตำแหน่งปัจจุบันได้ กรุณานำเข้าพิกัดจาก Google Maps ครับ');
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  };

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

      if (data.success && data.fileUrl) {
        setAttachmentUrl(data.fileUrl);
      } else {
        alert(data.error || 'อัปโหลดรูปภาพไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      }
    } catch (err) {
      console.error('Upload error:', err);
      alert('เกิดข้อผิดพลาดในการอัปโหลดรูปภาพ');
    } finally {
      setIsUploading(false);
    }
  };

  const [startH, startM] = normalizeHHMM(startTime, '12:00').split(':');
  const [endH, endM] = (endTime === 'ไม่กลับ' ? ['13', '00'] : normalizeHHMM(endTime, '13:00').split(':'));

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 shadow-md p-3.5 space-y-3 max-w-full text-xs">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <div className="flex items-center gap-1.5 font-bold text-slate-800 text-xs">
          <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
          <span>ระบุพิกัดปลายทาง & เวลาเดินทาง</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] bg-blue-50 text-[#0066CC] font-bold px-2 py-0.5 rounded-full border border-blue-200 flex items-center gap-1">
            <Navigation className="w-3 h-3 text-[#0066CC]" />
            <span>{roadDistKm} กม. ({roadDurationText})</span>
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
              title="ปิดหน้าต่างแผนที่"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 1. Google Maps Integration Section */}
      <div className="space-y-2">
        {/* Big Action Button to Open Google Maps */}
        <a
          href="https://www.google.com/maps"
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-2 px-3 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-[0.98] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
        >
          <ExternalLink className="w-4 h-4 text-blue-100" />
          <span>🗺️ แตะเปิด Google Maps เพื่อค้นหาจุดหมาย</span>
        </a>

        {/* Link Paste & Import Box */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <LinkIcon className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={googleMapsUrl}
              onChange={(e) => {
                setGoogleMapsUrl(e.target.value);
                setResolveError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleResolveGoogleMaps();
                }
              }}
              placeholder="วางลิงก์ที่แชร์จาก Google Maps เช่น https://maps.app.goo.gl/..."
              className="w-full pl-8 pr-16 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#0066CC] focus:outline-none text-xs text-slate-800 placeholder:text-slate-400 transition-colors shadow-2xs"
            />
            <button
              type="button"
              onClick={handlePasteClipboard}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded-lg border border-blue-200 transition-all cursor-pointer active:scale-95"
              title="วางจากคลิปบอร์ด"
            >
              📋 วางลิงก์
            </button>
          </div>
          <button
            type="button"
            onClick={handleResolveGoogleMaps}
            disabled={isLoadingLocation}
            className="px-3.5 py-2 rounded-xl bg-[#0077D7] hover:bg-[#0066CC] disabled:bg-slate-300 text-white font-semibold text-xs flex items-center gap-1 transition-all shrink-0 shadow-xs cursor-pointer active:scale-95"
          >
            {isLoadingLocation ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>ดึงพิกัด</span>}
          </button>
        </div>

        {/* Helpful Instruction Tip */}
        <p className="text-[10px] text-slate-500 bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200/80 flex items-center gap-1.5">
          <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
          <span>วิธีใช้: ใน Google Maps ให้กดปุ่ม <strong>"แชร์" (Share)</strong> ➔ กด <strong>"คัดลอกลิงก์"</strong> แล้วนำมาวางที่นี่</span>
        </p>

        {resolveError && (
          <p className="text-[10px] text-rose-700 bg-rose-50 px-2.5 py-1.5 rounded-lg border border-rose-200 flex items-center gap-1 animate-fadeIn">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{resolveError}</span>
          </p>
        )}
      </div>

      {/* 2. Quick Popular Presets in Ongkharak */}
      <div className="space-y-1 pt-1 border-t border-slate-100">
        <span className="text-[10px] text-slate-500 font-semibold block">หรือแตะเลือกสถานที่ยอดนิยมใน อ.องครักษ์:</span>
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
          {QUICK_VERIFIED_PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => updatePin(p.lat, p.lng, p.name, p.isReturn, p.address)}
              className="px-2 py-1 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-700 rounded-xl text-[10px] font-medium transition-all shrink-0 flex items-center gap-1 cursor-pointer active:scale-95 shadow-2xs"
            >
              <span>{p.icon}</span>
              <span className="truncate max-w-[120px]">{p.name.replace('เซเว่นอีเลฟเว่น สาขา', '7-11 ')}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={handleGetCurrentLocation}
            disabled={gpsLoading}
            className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 rounded-xl text-[10px] font-bold transition-all shrink-0 flex items-center gap-1 cursor-pointer active:scale-95 shadow-2xs"
          >
            {gpsLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Crosshair className="w-3 h-3 text-emerald-600" />}
            <span>GPS ของฉัน</span>
          </button>
        </div>
      </div>

      {/* 3. Read-Only Map with Driving Road Polyline */}
      <div className="relative rounded-2xl overflow-hidden border border-slate-200 shadow-inner">
        <div ref={mapContainerRef} className="w-full h-44 z-0" style={{ touchAction: 'pan-x pan-y' }} />

        {/* Lock indicator banner */}
        <div className="absolute top-2 left-2 z-10 bg-slate-900/80 backdrop-blur text-white text-[9px] font-semibold px-2 py-0.5 rounded-lg shadow-sm border border-slate-700 flex items-center gap-1">
          <span>🔒 พิกัดล็อกตาม Google Maps (ซูม/เลื่อนดูได้)</span>
        </div>

        {/* Toggle Layer Button (Top-Right Floating) */}
        <button
          type="button"
          onClick={toggleMapLayer}
          className="absolute top-2 right-2 z-10 bg-white/95 hover:bg-white text-slate-800 text-[10px] font-bold px-2 py-1 rounded-lg shadow-md border border-slate-200 flex items-center gap-1 backdrop-blur cursor-pointer transition-all active:scale-95"
        >
          <Layers className="w-3 h-3 text-[#0066CC]" />
          <span>{mapLayer === 'satellite' ? 'ภาพดาวเทียม Google' : 'แผนที่ถนน Google'}</span>
        </button>

        {/* Selected Coordinates Chip (Bottom-Left Floating) */}
        <div className="absolute bottom-2 left-2 z-10 bg-white/95 backdrop-blur px-2 py-0.5 rounded-md text-[10px] font-mono text-slate-700 shadow-xs border border-slate-200 flex items-center gap-1">
          <MapPin className="w-3 h-3 text-rose-500" />
          <span>
            {selectedLat.toFixed(4)}, {selectedLng.toFixed(4)}
          </span>
        </div>
      </div>

      {/* Selected Location Summary Box (Clean distance without 'จริงตามถนน') */}
      <div className="bg-slate-50 p-2.5 rounded-2xl border border-slate-200 space-y-1">
        <div className="flex items-center justify-between gap-1">
          <span className="font-bold text-slate-800 text-xs truncate">{locationName}</span>
          <span className="text-[10px] font-bold text-blue-700 bg-blue-100/90 px-2 py-0.5 rounded-full border border-blue-200 shrink-0 flex items-center gap-1">
            <Navigation className="w-3 h-3 text-blue-600" />
            <span>{roadDistKm} กม. ({roadDurationText})</span>
          </span>
        </div>
        <p className="text-[10px] text-slate-500 truncate">{locationAddress}</p>
      </div>

      {/* 3.5 Leave Date Picker (Today to +14 days, Mon-Fri only) */}
      <div className="space-y-2 pt-1 border-t border-slate-100">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-700 text-xs flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-[#0066CC]" />
            <span>วันที่ขอออกนอกวิทยาลัย:</span>
          </span>
          <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
            จันทร์ - ศุกร์ (ล่วงหน้า 14 วัน)
          </span>
        </div>

        {/* Quick Date Chips + Calendar Input */}
        <div className="grid grid-cols-3 gap-1.5">
          {[
            { label: 'วันนี้', dateVal: todayStr },
            { label: 'พรุ่งนี้', dateVal: tomorrowStr },
            { label: 'มะรืนนี้', dateVal: dayAfterStr },
          ].map((item) => {
            const weekend = isWeekendDate(item.dateVal);
            const pastDismissalToday = item.dateVal === todayStr && isTodayPastDismissal;
            const isDisabled = weekend || pastDismissalToday;
            const isOccupied = occupiedSet.has(item.dateVal);
            const active = leaveDate === item.dateVal;
            const dObj = new Date(`${item.dateVal}T12:00:00`);
            const shortDay = `${dObj.getDate()} ${THAI_MONTHS_SHORT[dObj.getMonth()]}`;
            return (
              <button
                key={item.label}
                type="button"
                disabled={isDisabled}
                onClick={() => handleDateSelect(item.dateVal)}
                className={`py-1.5 px-2 rounded-xl text-[11px] font-bold transition-all border flex flex-col items-center justify-center ${
                  isDisabled
                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed opacity-70'
                    : isOccupied
                    ? active
                      ? 'bg-rose-600 text-white border-transparent shadow-xs cursor-pointer'
                      : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 cursor-pointer'
                    : active
                    ? 'bg-[#0077D7] text-white border-transparent shadow-xs cursor-pointer'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300 cursor-pointer'
                }`}
              >
                <span>{item.label}</span>
                <span className={`text-[9px] font-medium ${active ? 'text-blue-100' : isOccupied ? 'text-rose-600' : 'text-slate-400'}`}>
                  {weekend
                    ? 'วันหยุด (ส.-อา.)'
                    : pastDismissalToday
                    ? 'เลย 16:30 น.'
                    : isOccupied
                    ? `${shortDay} • มีคำร้องแล้ว`
                    : shortDay}
                </span>
              </button>
            );
          })}
        </div>

        {/* Custom Thai Calendar Trigger & Popover (Sat/Sun strictly disabled) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowCalendar((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 bg-slate-50 hover:bg-blue-50/50 p-2 rounded-xl border border-slate-200 hover:border-blue-300 transition-all cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] text-slate-600 font-semibold shrink-0">เลือกวันอื่น:</span>
              <span className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-800 truncate">
                {formatThaiDateLabel(leaveDate)}
              </span>
            </div>
            <span className="text-[11px] font-bold text-[#0066CC] flex items-center gap-1 shrink-0">
              <Calendar className="w-3.5 h-3.5" />
              <span>{showCalendar ? 'ปิดปฏิทิน' : 'ปฏิทิน'}</span>
            </span>
          </button>

          {showCalendar && (
            <div className="mt-1.5 bg-white border border-slate-200 rounded-2xl p-3 shadow-lg space-y-2.5 animate-fadeIn">
              {/* Month Header */}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  disabled={!canGoPrevMonth}
                  onClick={() =>
                    setCalMonth((prev) =>
                      prev.month === 0 ? { year: prev.year - 1, month: 11 } : { year: prev.year, month: prev.month - 1 }
                    )
                  }
                  className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer text-slate-600"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-slate-800">
                  {THAI_MONTHS_FULL[calMonth.month]} {calMonth.year + 543}
                </span>
                <button
                  type="button"
                  disabled={!canGoNextMonth}
                  onClick={() =>
                    setCalMonth((prev) =>
                      prev.month === 11 ? { year: prev.year + 1, month: 0 } : { year: prev.year, month: prev.month + 1 }
                    )
                  }
                  className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer text-slate-600"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Weekday Labels */}
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold">
                {['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map((d, idx) => (
                  <div
                    key={d}
                    className={`py-1 ${idx === 0 || idx === 6 ? 'text-slate-300' : 'text-slate-600'}`}
                  >
                    {d}
                  </div>
                ))}
              </div>

              {/* Days Grid */}
              <div className="grid grid-cols-7 gap-1">
                {calendarCells.map((cell, idx) => {
                  if (cell.day === null) {
                    return <div key={`empty-${idx}`} className="h-8" />;
                  }
                  const isSelected = cell.dateStr === leaveDate;
                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      disabled={cell.disabled}
                      onClick={() => cell.dateStr && handleDateSelect(cell.dateStr)}
                      className={`h-8 rounded-xl text-xs transition-all flex items-center justify-center ${
                        isSelected
                          ? 'bg-[#0077D7] text-white font-extrabold shadow-xs cursor-pointer'
                          : cell.disabled
                          ? 'text-slate-300 bg-slate-50/70 cursor-not-allowed line-through decoration-slate-300/60'
                          : 'text-slate-800 font-bold hover:bg-blue-50 hover:text-[#0066CC] cursor-pointer'
                      }`}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 4. Departure & Return Time Settings (Custom Flexible 08:00 - 17:00) */}
      <div className="space-y-2 pt-1 border-t border-slate-100">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-700 text-xs flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#0066CC]" />
            <span>กำหนดเวลาออก-เวลากลับ (ช่วงเวลาเรียน 08:00 - 17:00 น.):</span>
          </span>
          <span className="text-[10px] text-blue-700 font-semibold bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
            ตั้งเวลาอิสระ
          </span>
        </div>

        {/* Quick Time Presets */}
        <div className="grid grid-cols-4 gap-1.5">
          {[
            { label: '08:00-12:00', s: '08:00', e: '12:00' },
            { label: '12:00-13:00', s: '12:00', e: '13:00' },
            { label: '13:00-15:00', s: '13:00', e: '15:00' },
            { label: '13:00-17:00', s: '13:00', e: '17:00' },
          ].map((preset) => {
            const active = isReturn === 1 && startTime === preset.s && endTime === preset.e;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setIsReturn(1);
                  setStartTime(preset.s);
                  setEndTime(preset.e);
                }}
                className={`py-1 px-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                  active
                    ? 'bg-[#0066CC] text-white border-[#0066CC] shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* 24-Hour Thai Time Selectors */}
        <div className="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-2xl border border-slate-200">
          {/* Departure Time */}
          <div>
            <label className="block text-[11px] text-slate-700 mb-1 font-bold flex items-center justify-between">
              <span>เวลาที่ขอออก:</span>
              <span className="text-[10px] text-blue-700 font-bold bg-blue-100/80 px-1.5 py-0.5 rounded-md">{startTime} น.</span>
            </label>
            <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-xl px-2 py-1.5 shadow-2xs">
              <select
                value={startH}
                onChange={(e) => {
                  handleStartTimeChange(`${e.target.value}:${startM || '00'}`);
                }}
                className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer text-center flex-1"
              >
                {THAI_HOURS.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
              <span className="font-bold text-slate-400">:</span>
              <select
                value={startM}
                onChange={(e) => {
                  handleStartTimeChange(`${startH || '08'}:${e.target.value}`);
                }}
                className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer text-center flex-1"
              >
                {THAI_MINUTES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <span className="text-[10px] text-slate-500 font-medium shrink-0 ml-0.5">น.</span>
            </div>
          </div>

          {/* Return Time */}
          <div>
            <label className="block text-[11px] text-slate-700 mb-1 font-bold flex items-center justify-between">
              <span>เวลาที่ต้องกลับ:</span>
              <span className="text-[10px] text-blue-700 font-bold bg-blue-100/80 px-1.5 py-0.5 rounded-md">
                {isReturn === 0 ? 'กลับบ้านเลย' : `${endTime} น.`}
              </span>
            </label>
            {isReturn === 0 ? (
              <div className="w-full bg-slate-100 border border-slate-200 text-slate-500 rounded-xl px-2 py-1.5 text-center text-[11px] font-bold">
                🏠 ไม่กลับเข้าวิทยาลัย
              </div>
            ) : (
              <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-xl px-2 py-1.5 shadow-2xs">
                <select
                  value={endH}
                  onChange={(e) => {
                    setEndTime(`${e.target.value}:${endM || '00'}`);
                  }}
                  className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer text-center flex-1"
                >
                  {THAI_HOURS.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
                <span className="font-bold text-slate-400">:</span>
                <select
                  value={endM}
                  onChange={(e) => {
                    setEndTime(`${endH || '16'}:${e.target.value}`);
                  }}
                  className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer text-center flex-1"
                >
                  {THAI_MINUTES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-500 font-medium shrink-0 ml-0.5">น.</span>
              </div>
            )}
          </div>
        </div>

        {/* Return to College Choice Buttons */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setIsReturn(1);
              if (endTime === 'ไม่กลับ') setEndTime('16:30');
            }}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
              isReturn === 1
                ? 'bg-[#0077D7] text-white border-transparent shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span>🔄 ต้องกลับเข้าวิทยาลัย</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsReturn(0);
              setEndTime('ไม่กลับ');
            }}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
              isReturn === 0
                ? 'bg-slate-800 text-white border-transparent shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <span>🏠 กลับบ้านเลย (ไม่กลับ)</span>
          </button>
        </div>

        {/* Thai Time Summary Badge */}
        <div className="bg-blue-50/90 border border-blue-200/80 rounded-xl px-2.5 py-1.5 text-[11px] text-blue-900 flex items-center justify-between gap-2 font-medium">
          <div className="flex items-center gap-1.5 min-w-0">
            <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span className="truncate">
              {formatThaiDateLabel(leaveDate)} •{' '}
              {isReturn === 1
                ? `ออก ${startTime} น. ➔ กลับ ${endTime} น.`
                : `ออก ${startTime} น. ➔ กลับบ้านเลย`}
            </span>
          </div>
          {isReturn === 1 && (
            <span className="text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded-full font-bold shrink-0">
              ต้องกลับวิทยาลัย
            </span>
          )}
        </div>
      </div>

      {/* 5. Evidence Photo Attachment Section */}
      <div className="pt-2 border-t border-slate-100 space-y-1.5">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
          <span className="flex items-center gap-1.5">
            <Paperclip className="w-3.5 h-3.5 text-[#0066CC]" />
            <span>แนบรูปเอกสารใบนัดแพทย์ หรือ แชทผู้ปกครอง (ถ้ามี):</span>
          </span>
          {attachmentUrl && (
            <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-0.5">
              <CheckCircle2 className="w-3 h-3" />
              <span>แนบแล้ว</span>
            </span>
          )}
        </div>

        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileUpload}
          accept="image/*"
          className="hidden"
        />

        {attachmentUrl ? (
          <div className="relative rounded-2xl border border-emerald-300 bg-emerald-50/70 p-2 flex items-center gap-3 animate-fadeIn">
            <img
              src={attachmentUrl}
              alt="หลักฐานที่แนบ"
              className="w-14 h-14 object-cover rounded-xl border border-emerald-200 bg-white shrink-0"
            />
            <div className="flex-1 min-w-0 text-xs">
              <p className="font-semibold text-emerald-900 truncate">แนบรูปหลักฐานเรียบร้อย</p>
              <p className="text-[10px] text-emerald-700">ครูและผู้บริหารจะเห็นรูปนี้ประกอบการพิจารณา</p>
            </div>
            <button
              type="button"
              onClick={() => setAttachmentUrl(null)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              title="ลบรูปหลักฐาน"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="w-full py-2.5 px-3 rounded-2xl border border-dashed border-slate-300 hover:border-blue-400 bg-slate-50/60 hover:bg-blue-50/50 text-slate-600 hover:text-blue-700 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
          >
            {isUploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span className="text-xs font-semibold">กำลังอัปโหลดรูปภาพ...</span>
              </>
            ) : (
              <>
                <ImageIcon className="w-4 h-4 text-blue-600" />
                <span className="text-xs font-semibold">แตะเพื่อถ่ายรูป หรือ เลือกรูปจากอัลบั้ม</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Security Rule Notice */}
      <div className="bg-amber-50/90 border border-amber-200/90 rounded-2xl p-2.5 text-amber-900 text-[11px] leading-relaxed flex items-start gap-2">
        <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">กฎการผ่านไม้กั้น: </span>
          <span>
            ระบบจะอนุญาตให้นักเรียนสแกนใบหน้าเปิดไม้กั้นได้{' '}
            <span className="font-bold text-amber-950 underline">เมื่อถึงเวลาที่เลือก ({startTime} น.)</span>{' '}
            เท่านั้น
          </span>
        </div>
      </div>

      {/* Past Time / Cutoff Warning Banner */}
      {pastTimeError && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-[11px] text-rose-800 font-semibold">
          ⛔ {pastTimeError}
        </div>
      )}

      {/* Occupied Date Warning Banner */}
      {occupiedSet.has(leaveDate) && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-[11px] text-rose-800 font-semibold">
          ⚠️ {formatThaiDateLabel(leaveDate)} มีคำร้องที่ยังไม่จบอยู่แล้ว (ขอได้วันละ 1 คำร้อง) กรุณารอให้คำร้องเดิมจบหรือยกเลิกก่อน หรือเลือกวันถัดไปที่ยังว่างครับ
        </div>
      )}

      {/* 6. Confirm Button */}
      <button
        type="button"
        disabled={isWeekendDate(leaveDate) || occupiedSet.has(leaveDate) || Boolean(pastTimeError)}
        onClick={() => {
          if (isWeekendDate(leaveDate) || occupiedSet.has(leaveDate) || pastTimeError) return;
          onSelect({
            name: locationName,
            lat: selectedLat,
            lng: selectedLng,
            isReturnRequired: isReturn,
            leaveDate,
            leaveDateLabel: formatThaiDateLabel(leaveDate),
            startTime,
            endTime: isReturn === 0 ? 'ไม่กลับ' : endTime,
            attachmentPath: attachmentUrl,
          });
        }}
        className="w-full py-3 bg-[#0077D7] hover:bg-[#0066CC] active:scale-[0.98] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold rounded-2xl flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
      >
        <CheckCircle2 className="w-4 h-4" />
        <span>ยืนยันพิกัด วันที่ & เวลาเดินทาง ({roadDistKm} กม.)</span>
      </button>
    </div>
  );
}

const ChatMapPicker = React.memo(ChatMapPickerComponent);
export default ChatMapPicker;
