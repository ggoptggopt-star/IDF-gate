import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import BottomNav from '@/components/BottomNav';
import PdpaGpsModal from '@/components/PdpaGpsModal';
import NotificationManager from '@/components/NotificationManager';
import ActiveTripGuard from '@/components/ActiveTripGuard';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Smart Gate Pass AI — วิทยาลัยการอาชีพองครักษ์ (OICEC)',
  description: 'ระบบขออนุญาตออกนอกสถานศึกษาผ่านแชทและสั่งเปิดไม้กั้นอัตโนมัติด้วยเทคโนโลยีปัญญาประดิษฐ์จดจำใบหน้า',
  manifest: '/manifest.json',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <head>
        <meta name="theme-color" content="#0066CC" />
        <link rel="icon" href="/icon.png?v=2" type="image/png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2" />
      </head>
      <body className="antialiased bg-slate-900 min-h-screen text-slate-800 font-sans selection:bg-blue-100 selection:text-blue-900 overflow-x-hidden">
        <AuthProvider>
          {/* Web Push Notification Handler & Sound Alert Manager */}
          <NotificationManager />

          {/* 1-Step PDPA Consent & GPS Activation Modal */}
          <PdpaGpsModal />

          {/* Global Auto-Sync & Locked GPS Redirect Guard for Students */}
          <ActiveTripGuard />

          {/* Responsive Adaptive Container (Mobile to Desktop) */}
          <div className="w-full max-w-md md:max-w-3xl lg:max-w-5xl xl:max-w-6xl mx-auto min-h-screen bg-[#F4F7FB] shadow-2xl relative flex flex-col pb-20 md:pb-24 transition-all overflow-x-hidden">
            {children}
            <BottomNav />
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
