import React from 'react';
import type { WaveIconType } from '../types/music';

export function SutemiFlashLogo({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
      <path
        d="M18 2L20.7 12.2L29.5 6.2L23.5 15L34 17.5L23.8 20.6L30.2 29L20.8 23.4L18.2 34L15.4 23.5L6.5 29.8L12.4 20.8L2 18L12.4 15.1L6.2 6.5L15.2 12.4L18 2Z"
        fill="#FFE000"
      />
    </svg>
  );
}

export function WaveNavSparkIcon({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5" aria-hidden="true">
      <path
        d="M12 2.5L13.9 9.1L20.1 5.4L15.8 11.1L22 13L15.6 14.9L19.6 20.4L13.7 16.5L12 22.5L10.2 16.5L4.4 20.4L8.4 14.9L2 13L8.2 11.1L3.9 5.4L10.1 9.1L12 2.5Z"
        fill={active ? '#FFFFFF' : 'currentColor'}
      />
    </svg>
  );
}

export function ShakeWaveArrowIcon({ className = 'w-16 h-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="shakeGrad" x1="10" y1="42" x2="54" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FED42B" />
          <stop offset="100%" stopColor="#FFF08A" />
        </linearGradient>
      </defs>
      <path
        d="M11 41C16 41 18 26 24 26C30 26 30 39 36 39C42 39 44 21 52 21"
        stroke="url(#shakeGrad)"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M44 13.5L53.5 21L46 30.5"
        stroke="url(#shakeGrad)"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BackToUsualArrowIcon({ className = 'w-16 h-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path
        d="M46 44C46 29 36 20 20 20"
        stroke="#FFE000"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M27 12L17 20L27 28"
        stroke="#FFE000"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WaveSettingsSparkIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      {/* Angled speaker/horn silhouette + sound arc + diagonal slash (Yandex Wave tune style) */}
      <path
        d="M5.5 11.5L9.5 7.5L16.5 14.5L12.5 18.5C11.7 19.3 10.4 19.3 9.6 18.5L5.5 14.4C4.7 13.6 4.7 12.3 5.5 11.5Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M14.2 6.8C16.2 6.2 18.3 7.5 18.6 9.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M5 5L18.5 18.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function WaveBlobIcon({
  type,
  colors,
  className = 'w-16 h-16',
}: {
  type: WaveIconType;
  colors: [string, string, string];
  className?: string;
}) {
  const [c1, c2, c3] = colors;
  const uid = React.useId().replace(/:/g, '');

  if (type === 'shake') {
    return <ShakeWaveArrowIcon className={className} />;
  }

  if (type === 'back') {
    return <BackToUsualArrowIcon className={className} />;
  }

  if (type === 'rock') {
    // Angular lightning / comet burst
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#93C5FD" />
            <stop offset="45%" stopColor={c1} />
            <stop offset="100%" stopColor={c2} />
          </linearGradient>
        </defs>
        <path
          d="M14 14L27 20L36 7L39 24L56 20L44 35L53 51L33 45L22 57L24 39L8 34L21 25L14 14Z"
          fill={`url(#g-${uid})`}
        />
        <path
          d="M27 20L36 7L39 24L32 32L27 20Z"
          fill="#FFFFFF"
          fillOpacity="0.22"
        />
      </svg>
    );
  }

  if (type === 'rap') {
    // Bold stylized 3D gradient X
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#5EEAD4" />
            <stop offset="50%" stopColor={c1} />
            <stop offset="100%" stopColor={c2} />
          </linearGradient>
        </defs>
        <path
          d="M14 11C18 8 25 14 32 21C39 14 46 8 50 11C54 15 48 24 42 32C48 40 54 49 50 53C46 56 39 50 32 43C25 50 18 56 14 53C10 49 16 40 22 32C16 24 10 15 14 11Z"
          fill={`url(#g-${uid})`}
        />
        <path
          d="M18 14C22 14 28 21 32 27C36 21 42 14 46 14"
          stroke="#FFFFFF"
          strokeOpacity="0.28"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (type === 'blues') {
    // Smooth layered sphere & wave crescent
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#86EFAC" />
            <stop offset="55%" stopColor={c1} />
            <stop offset="100%" stopColor={c2} />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="22" fill={`url(#g-${uid})`} />
        <path
          d="M14 28C22 22 33 25 39 30C45 35 49 32 52 28C51 42 41 53 28 53C18 52 11 41 14 28Z"
          fill="#064E3B"
          fillOpacity="0.35"
        />
        <circle cx="24" cy="22" r="7" fill="#FFFFFF" fillOpacity="0.22" />
      </svg>
    );
  }

  if (type === 'indie') {
    // Flowing organic K / droplet ribbon
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="12" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#93C5FD" />
            <stop offset="55%" stopColor={c1} />
            <stop offset="100%" stopColor={c2} />
          </linearGradient>
        </defs>
        <path
          d="M15 15C23 9 39 12 45 21C51 30 53 45 43 51C33 57 17 52 14 41C11 30 7 21 15 15Z"
          fill={`url(#g-${uid})`}
        />
        <path
          d="M27 17L33 32L25 48M33 32L46 21M33 32L46 44"
          stroke="#FFFFFF"
          strokeOpacity="0.35"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (type === 'party') {
    // Cocktail glass 3D gradient icon
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="12" y1="12" x2="52" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F9A8D4" />
            <stop offset="50%" stopColor="#EC4899" />
            <stop offset="100%" stopColor="#7C3AED" />
          </linearGradient>
        </defs>
        <path
          d="M14 14H50L35 34V49H44V54H20V49H29V34L14 14Z"
          fill={`url(#g-${uid})`}
        />
        <path d="M20 19H44L32 32L20 19Z" fill="#FFFFFF" fillOpacity="0.25" />
        <circle cx="44" cy="14" r="5" fill="#FFE000" />
      </svg>
    );
  }

  if (type === 'special') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="8" y1="10" x2="56" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F472B6" />
            <stop offset="55%" stopColor="#9333EA" />
            <stop offset="100%" stopColor="#4F46E5" />
          </linearGradient>
        </defs>
        <rect x="9" y="12" width="46" height="40" rx="12" fill={`url(#g-${uid})`} />
        <path
          d="M46 10L48.5 18L56 20.5L48.5 23L46 31L43.5 23L36 20.5L43.5 18L46 10Z"
          fill="#FFE000"
        />
        <circle cx="27" cy="32" r="9" fill="#FFFFFF" fillOpacity="0.24" />
      </svg>
    );
  }

  if (type === 'duo') {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <circle cx="24" cy="32" r="15" fill="#FFE000" fillOpacity="0.92" />
        <circle cx="40" cy="32" r="15" fill="#EC4899" fillOpacity="0.82" />
      </svg>
    );
  }

  if (type === 'happy') {
    // Radiant warm sun with glowing beams
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="50%" stopColor="#FB923C" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="14" fill={`url(#g-${uid})`} />
        <path
          d="M32 6V13M32 51V58M6 32H13M51 32H58M13.6 13.6L18.5 18.5M45.5 45.5L50.4 50.4M50.4 13.6L45.5 18.5M18.5 45.5L13.6 50.4"
          stroke={`url(#g-${uid})`}
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <circle cx="27" cy="27" r="4.5" fill="#FFFFFF" fillOpacity="0.35" />
      </svg>
    );
  }

  if (type === 'phonk') {
    // Sharp crimson-violet drift bolt & flame crest
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FB7185" />
            <stop offset="52%" stopColor="#E11D48" />
            <stop offset="100%" stopColor="#581C87" />
          </linearGradient>
        </defs>
        <path
          d="M37 6L15 35H30L25 58L49 28H34L37 6Z"
          fill={`url(#g-${uid})`}
        />
        <path
          d="M34 15L22 32H33L30 47L42 31H32L34 15Z"
          fill="#FFFFFF"
          fillOpacity="0.22"
        />
      </svg>
    );
  }

  if (type === 'focus') {
    // Calm cyan/indigo concentric orbital rings + diamond core
    return (
      <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id={`g-${uid}`} x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7DD3FC" />
            <stop offset="55%" stopColor="#0284C7" />
            <stop offset="100%" stopColor="#1E3A8A" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="22" stroke={`url(#g-${uid})`} strokeWidth="4.5" strokeOpacity="0.85" />
        <circle cx="32" cy="32" r="13.5" stroke="#BAE6FD" strokeWidth="3.5" strokeOpacity="0.65" />
        <path d="M32 22L42 32L32 42L22 32L32 22Z" fill={`url(#g-${uid})`} />
        <circle cx="32" cy="32" r="3" fill="#FFFFFF" fillOpacity="0.7" />
      </svg>
    );
  }

  // Default expressive starburst
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`g-${uid}`} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={c1} />
          <stop offset="55%" stopColor={c2} />
          <stop offset="100%" stopColor={c3} />
        </linearGradient>
      </defs>
      <path
        d="M32 7L38 22L53 18L45 31L57 41L41 43L42 57L31 48L19 56L22 42L8 36L21 28L17 15L29 21L32 7Z"
        fill={`url(#g-${uid})`}
      />
      <circle cx="32" cy="32" r="7" fill="#FFFFFF" fillOpacity="0.22" />
    </svg>
  );
}
