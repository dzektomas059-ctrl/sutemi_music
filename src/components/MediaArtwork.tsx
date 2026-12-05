import React, { useState } from 'react';
import { Music } from 'lucide-react';
import { buildCoverProxyUrl } from '../utils/playbackMath';

interface MediaArtworkProps {
  src?: string;
  alt: string;
  fallbackQuery?: string;
  className?: string;
  rounded?: string;
  palette?: [string, string, string];
  sizeHint?: 'sm' | 'md' | 'lg';
}

export function MediaArtwork({
  src,
  alt,
  fallbackQuery,
  className = 'w-12 h-12',
  rounded = 'rounded-lg',
  palette = ['#FFDB4D', '#EC4899', '#3B0764'],
  sizeHint = 'md',
}: MediaArtworkProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const safeSrc = buildCoverProxyUrl(src, fallbackQuery);
  const failed = !safeSrc || failedSrc === safeSrc;

  if (failed) {
    const iconSize = sizeHint === 'sm' ? 'w-4 h-4' : sizeHint === 'lg' ? 'w-10 h-10' : 'w-6 h-6';
    return (
      <div
        className={`${className} ${rounded} relative overflow-hidden flex items-center justify-center shrink-0 select-none`}
        style={{
          background: `linear-gradient(135deg, ${palette[0]}44, ${palette[1]}66, ${palette[2]})`,
        }}
        aria-label={alt}
      >
        <Music className={`${iconSize} text-white/75`} />
      </div>
    );
  }

  return (
    <img
      key={safeSrc}
      src={safeSrc}
      alt={alt}
      decoding="async"
      onError={() => setFailedSrc(safeSrc)}
      className={`${className} ${rounded} object-cover shrink-0 bg-[#1a1a1d]`}
    />
  );
}
