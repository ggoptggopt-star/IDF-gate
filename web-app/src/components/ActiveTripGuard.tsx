'use client';

import React, { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';

/**
 * Global Active Trip Guard for Students:
 * - Polls /api/requests/active-trip every 3s (and on focus / visibilitychange / route change).
 * - Whenever a student passes the exit gate (overall_status = 'completed_exit', trip_stage != 'completed'),
 *   automatically redirects them into /trip/[id] and keeps them there even if they close/reopen the browser
 *   or try to navigate to another page.
 */
function ActiveTripGuardContent() {
  const { user, isLoading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (isLoading || !user || user.role !== 'student') return;
    if (pathname === '/login') return;

    let cancelled = false;

    const checkActiveTrip = async () => {
      if (cancelled || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const res = await fetch(
          `/api/requests/active-trip?student_id=${encodeURIComponent(user.id)}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;

        const activeId: string | undefined = data?.activeTrip?.id;
        if (activeId) {
          const targetPath = `/trip/${activeId}`;
          if (pathname !== targetPath) {
            router.replace(targetPath);
          }
        }
      } catch {
        // Ignore transient network errors; next poll will retry
      } finally {
        inFlightRef.current = false;
      }
    };

    // Immediate check on mount / route change
    checkActiveTrip();

    // Poll every 3 seconds so passing the gate triggers GPS immediately
    const interval = setInterval(checkActiveTrip, 3000);

    // Re-check immediately when student reopens tab/app after disconnect
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkActiveTrip();
      }
    };
    const onFocus = () => checkActiveTrip();
    const onOnline = () => checkActiveTrip();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [user, isLoading, pathname, router]);

  return null;
}

export default function ActiveTripGuard() {
  return (
    <React.Suspense fallback={null}>
      <ActiveTripGuardContent />
    </React.Suspense>
  );
}
