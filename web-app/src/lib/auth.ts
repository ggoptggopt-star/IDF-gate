import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

export const SESSION_COOKIE_NAME = 'sgp_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSessionSecret(): string {
  return process.env.SGP_SESSION_SECRET || 'oicec-smart-gate-pass-session-secret-2026';
}

export interface SessionPayload {
  id: string;
  username: string;
  role: string;
  exp: number;
}

// --- Password Hashing (Node built-in scrypt) ---

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(
  plain: string,
  stored: string | null | undefined
): { valid: boolean; needsRehash: boolean } {
  if (!stored) return { valid: false, needsRehash: false };

  const cleanPlain = String(plain).trim();
  const cleanStored = String(stored).trim();

  if (cleanStored.startsWith('scrypt$')) {
    const parts = cleanStored.split('$');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const [, salt, storedHex] = parts;
    try {
      const derived = crypto.scryptSync(cleanPlain, salt, 64);
      const storedBuf = Buffer.from(storedHex, 'hex');
      if (derived.length !== storedBuf.length) {
        return { valid: false, needsRehash: false };
      }
      return {
        valid: crypto.timingSafeEqual(derived, storedBuf),
        needsRehash: false,
      };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Legacy plaintext fallback (triggers automatic rehash on successful login)
  const a = Buffer.from(cleanPlain, 'utf8');
  const b = Buffer.from(cleanStored, 'utf8');
  const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  return { valid, needsRehash: valid };
}

// --- Signed HttpOnly Session Cookie ---

export function createSessionToken(user: { id: string; username: string; role: string }): string {
  const payload: SessionPayload = {
    id: user.id,
    username: user.username,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload?.id || !payload?.role || !payload?.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function getSessionFromRequest(req: NextRequest): SessionPayload | null {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function setSessionCookie(
  res: NextResponse,
  req: NextRequest,
  user: { id: string; username: string; role: string }
): void {
  const token = createSessionToken(user);
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '');
  const isHttps = proto === 'https';

  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function isStrictApiAuthEnabled(): boolean {
  return process.env.STRICT_API_AUTH === 'true';
}

export function requireAuth(
  req: NextRequest
): { session: SessionPayload; error?: undefined } | { session?: undefined; error: NextResponse } {
  const session = getSessionFromRequest(req);
  if (!session) {
    return {
      error: NextResponse.json(
        { success: false, error: 'กรุณาเข้าสู่ระบบก่อนดำเนินการ (Unauthorized)' },
        { status: 401 }
      ),
    };
  }
  return { session };
}

export function requireRoles(
  req: NextRequest,
  allowedRoles: string[]
): { session: SessionPayload; error?: undefined } | { session?: undefined; error: NextResponse } {
  const session = getSessionFromRequest(req);
  if (!session) {
    return {
      error: NextResponse.json(
        { success: false, error: 'กรุณาเข้าสู่ระบบก่อนดำเนินการ (Unauthorized)' },
        { status: 401 }
      ),
    };
  }
  if (!allowedRoles.includes(session.role)) {
    return {
      error: NextResponse.json(
        { success: false, error: 'ไม่มีสิทธิ์เข้าถึงส่วนนี้ (Forbidden)' },
        { status: 403 }
      ),
    };
  }
  return { session };
}
