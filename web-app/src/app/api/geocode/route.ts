import { NextRequest, NextResponse } from 'next/server';
import {
  VERIFIED_LOCATIONS,
  searchVerifiedLocations,
  calcDistanceKm,
  OICEC_COLLEGE,
} from '@/lib/ongkharakLocations';

// Helper: Resolve Lat/Lng and Place Name from Google Maps link
async function resolveGoogleMapsUrl(urlStr: string) {
  try {
    let finalUrl = urlStr.trim();
    let placeName = 'สถานที่จาก Google Maps';

    if (
      finalUrl.includes('maps.app.goo.gl') ||
      finalUrl.includes('goo.gl/maps') ||
      finalUrl.includes('bit.ly')
    ) {
      const response = await fetch(finalUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'th,en;q=0.9',
        },
      });
      finalUrl = response.url || finalUrl;

      // Extract title from HTML if available
      try {
        const html = await response.text();
        const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
        if (titleMatch && titleMatch[1]) {
          const rawTitle = titleMatch[1].replace(/\s*-\s*Google\s*Maps.*$/i, '').trim();
          if (
            rawTitle &&
            !rawTitle.toLowerCase().includes('google maps') &&
            !rawTitle.toLowerCase().includes('ก่อนที่จะไปยัง')
          ) {
            placeName = rawTitle;
          }
        }
      } catch {}
    }

    // Extract place name from URL /place/NAME/...
    const placeMatch = finalUrl.match(/\/place\/([^/@?]+)/);
    if (placeMatch && placeMatch[1]) {
      try {
        const decoded = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
        if (decoded) placeName = decoded;
      } catch {}
    }

    // 1. Coordinates from @lat,lng
    const atMatch = finalUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atMatch) {
      return {
        lat: parseFloat(atMatch[1]),
        lng: parseFloat(atMatch[2]),
        name: placeName,
      };
    }

    // 2. Coordinates from !3dlat!4dlng
    const protoMatch = finalUrl.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    if (protoMatch) {
      return {
        lat: parseFloat(protoMatch[1]),
        lng: parseFloat(protoMatch[2]),
        name: placeName,
      };
    }

    // 3. Coordinates from ?q=lat,lng or ?ll=lat,lng
    const qMatch = finalUrl.match(/[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (qMatch) {
      return {
        lat: parseFloat(qMatch[1]),
        lng: parseFloat(qMatch[2]),
        name: placeName,
      };
    }
  } catch (err) {
    console.warn('Error resolving Google Maps URL:', err);
  }
  return null;
}

// Calculate real driving road distance and route geometry via OSRM Driving Engine
export interface RoadRouteInfo {
  distanceKm: number;
  durationMin: number;
  distanceText: string;
  durationText: string;
  summaryText: string;
  geometry: [number, number][]; // [lat, lng][] for Leaflet polyline
}

async function getRoadRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number
): Promise<RoadRouteInfo> {
  const straightDist = calcDistanceKm(originLat, originLng, destLat, destLng);
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      if (data.code === 'Ok' && data.routes && data.routes[0]) {
        const route = data.routes[0];
        const distKm = Math.round((route.distance / 1000) * 10) / 10;
        const durMin = Math.max(1, Math.round(route.duration / 60));
        // OSRM returns coordinates as [lng, lat], convert to [lat, lng] for Leaflet
        const coords: [number, number][] = (route.geometry?.coordinates || []).map(
          ([lng, lat]: [number, number]) => [lat, lng]
        );
        return {
          distanceKm: distKm,
          durationMin: durMin,
          distanceText: `${distKm} กม.`,
          durationText: `ประมาณ ${durMin} นาที`,
          summaryText: `${distKm} กม. (ประมาณ ${durMin} นาที)`,
          geometry: coords,
        };
      }
    }
  } catch (e) {
    console.warn('OSRM routing fallback to estimate:', e);
  }

  // Fallback if OSRM is offline: estimated driving road distance is ~1.25x straight-line
  const estRoadKm = Math.round(straightDist * 1.25 * 10) / 10;
  const estDurMin = Math.max(2, Math.round(estRoadKm * 1.6));
  return {
    distanceKm: estRoadKm,
    durationMin: estDurMin,
    distanceText: `${estRoadKm} กม.`,
    durationText: `ประมาณ ${estDurMin} นาที`,
    summaryText: `${estRoadKm} กม. (ประมาณ ${estDurMin} นาที)`,
    geometry: [
      [originLat, originLng],
      [destLat, destLng],
    ],
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawQuery = (body.query || '').trim();
    const userLat = typeof body.userLat === 'number' && body.userLat > 0 ? body.userLat : OICEC_COLLEGE.lat;
    const userLng = typeof body.userLng === 'number' && body.userLng > 0 ? body.userLng : OICEC_COLLEGE.lng;

    // Direct routing check if destination coordinates are provided
    if (body.destLat && body.destLng) {
      const routeInfo = await getRoadRoute(userLat, userLng, body.destLat, body.destLng);
      return NextResponse.json({
        success: true,
        route: routeInfo,
      });
    }

    if (!rawQuery) {
      return NextResponse.json({
        success: false,
        error: 'กรุณาวางลิงก์ Google Maps หรือระบุพิกัดปลายทาง',
      });
    }

    // 1. Google Maps URL Detection & Resolution
    if (
      rawQuery.includes('http://') ||
      rawQuery.includes('https://') ||
      rawQuery.includes('maps.app.goo.gl') ||
      rawQuery.includes('google.com/maps') ||
      rawQuery.includes('goo.gl/maps')
    ) {
      const urlResult = await resolveGoogleMapsUrl(rawQuery);
      if (urlResult) {
        const routeInfo = await getRoadRoute(userLat, userLng, urlResult.lat, urlResult.lng);
        return NextResponse.json({
          success: true,
          source: 'google_maps',
          result: {
            name: urlResult.name,
            lat: urlResult.lat,
            lng: urlResult.lng,
            address: `ตำแหน่งจาก Google Maps (${routeInfo.summaryText})`,
            icon: '📍',
            distance: routeInfo.distanceKm,
            distanceText: routeInfo.distanceText,
            durationText: routeInfo.durationText,
            summaryText: routeInfo.summaryText,
            routeGeometry: routeInfo.geometry,
          },
        });
      } else {
        return NextResponse.json({
          success: false,
          error: 'ไม่สามารถดึงพิกัดจากลิงก์ Google Maps นี้ได้ กรุณากดแชร์แล้วคัดลอกลิงก์ใหม่อีกครั้งครับ',
        });
      }
    }

    // 2. Direct Coordinate Detection (e.g. "14.1091, 101.0624")
    const coordMatch = rawQuery.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]);
      const lng = parseFloat(coordMatch[2]);
      const routeInfo = await getRoadRoute(userLat, userLng, lat, lng);
      return NextResponse.json({
        success: true,
        source: 'coordinate',
        result: {
          name: `พิกัดระบุเอง (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
          lat,
          lng,
          address: `พิกัดตำแหน่ง (${routeInfo.summaryText})`,
          icon: '📍',
          distance: routeInfo.distanceKm,
          distanceText: routeInfo.distanceText,
          durationText: routeInfo.durationText,
          summaryText: routeInfo.summaryText,
          routeGeometry: routeInfo.geometry,
        },
      });
    }

    // 3. Fallback to Local Verified Locations in Ongkharak
    const matches = searchVerifiedLocations(rawQuery);
    if (matches.length > 0) {
      const top = matches[0];
      const routeInfo = await getRoadRoute(userLat, userLng, top.lat, top.lng);
      return NextResponse.json({
        success: true,
        source: 'verified',
        result: {
          name: top.name,
          lat: top.lat,
          lng: top.lng,
          address: top.address,
          icon: top.icon,
          isReturn: top.isReturn !== undefined ? top.isReturn : 1,
          distance: routeInfo.distanceKm,
          distanceText: routeInfo.distanceText,
          durationText: routeInfo.durationText,
          summaryText: routeInfo.summaryText,
          routeGeometry: routeInfo.geometry,
        },
      });
    }

    return NextResponse.json({
      success: false,
      error: 'ไม่พบตำแหน่งจากข้อความนี้ แนะนำให้กดปุ่ม "เปิด Google Maps" เพื่อเลือกสถานที่และแชร์ลิงก์มาวางครับ',
    });
  } catch (error: any) {
    console.error('Geocode API Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'เกิดข้อผิดพลาดในการประมวลผลพิกัด' },
      { status: 500 }
    );
  }
}
