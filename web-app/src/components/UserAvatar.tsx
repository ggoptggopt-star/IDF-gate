'use client';

import React, { useState } from 'react';

interface UserAvatarProps {
  src?: string | null;
  alt?: string;
  className?: string;
}

export function isCustomAvatarUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  // Ignore legacy stock demo Unsplash URLs — default everyone to anonymous silhouette
  if (trimmed.includes('unsplash.com')) return false;
  return true;
}

/**
 * Clean anonymous person silhouette SVG (used when user has not uploaded a profile photo)
 */
export function AnonymousAvatarSvg({ className = 'w-full h-full' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="รูปโปรไฟล์ไม่ระบุตัวตน"
    >
      <rect width="120" height="120" fill="#E2E8F0" />
      <circle cx="60" cy="44" r="22" fill="#94A3B8" />
      <path
        d="M20 118 C20 88, 38 74, 60 74 C82 74, 100 88, 100 118 Z"
        fill="#94A3B8"
      />
    </svg>
  );
}

export default function UserAvatar({ src, alt = 'รูปโปรไฟล์', className = 'w-full h-full' }: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = isCustomAvatarUrl(src) && !imgFailed;

  if (showImage) {
    return (
      <img
        src={src!}
        alt={alt}
        onError={() => setImgFailed(true)}
        className={`${className} object-cover`}
      />
    );
  }

  return <AnonymousAvatarSvg className={className} />;
}
