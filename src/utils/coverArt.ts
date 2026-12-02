export function createCoverDataUrl(
  title: string,
  artist: string,
  colors: [string, string, string] = ['#FFDB4D', '#D946EF', '#1D4ED8'],
  variant = 0
): string {
  const [c1, c2, c3] = colors;
  const seed = (title.length * 13 + artist.length * 7 + variant * 47) % 360;
  const cx1 = 120 + (seed % 140);
  const cy1 = 100 + ((seed * 3) % 160);
  const cx2 = 280 - (seed % 120);
  const cy2 = 270 - ((seed * 2) % 130);

  // Clean, text-free artistic album artwork (no text overlaid on cover!)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}" />
        <stop offset="52%" stop-color="${c2}" />
        <stop offset="100%" stop-color="${c3}" />
      </linearGradient>
      <radialGradient id="orb1" cx="35%" cy="30%" r="65%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.38" />
        <stop offset="100%" stop-color="#000000" stop-opacity="0.18" />
      </radialGradient>
      <radialGradient id="orb2" cx="70%" cy="75%" r="55%">
        <stop offset="0%" stop-color="${c1}" stop-opacity="0.55" />
        <stop offset="100%" stop-color="${c3}" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="400" height="400" fill="url(#bg)" />
    <rect width="400" height="400" fill="url(#orb1)" />
    <rect width="400" height="400" fill="url(#orb2)" />
    <g transform="translate(200 200) rotate(${seed})">
      <circle cx="${cx1 - 200}" cy="${cy1 - 200}" r="115" fill="${c1}" fill-opacity="0.34" />
      <circle cx="${cx2 - 200}" cy="${cy2 - 200}" r="88" fill="#000000" fill-opacity="0.24" />
      <rect x="-82" y="-82" width="164" height="164" rx="44" fill="none" stroke="#ffffff" stroke-opacity="0.28" stroke-width="4" />
      <circle cx="0" cy="0" r="34" fill="#ffffff" fill-opacity="0.16" />
    </g>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function extractPaletteFromTrack(
  title: string,
  artist: string,
  explicitPalette?: [string, string, string]
): [string, string, string] {
  if (explicitPalette) return explicitPalette;

  const palettes: [string, string, string][] = [
    ['#4F6C9B', '#FFE000', '#312E81'],
    ['#38BDF8', '#6366F1', '#0F172A'],
    ['#34D399', '#059669', '#1E3A8A'],
    ['#FB923C', '#E11D48', '#4C1D95'],
    ['#FACC15', '#F97316', '#7F1D1D'],
    ['#A78BFA', '#EC4899', '#312E81'],
    ['#2DD4BF', '#0EA5E9', '#1E1B4B'],
  ];

  const key = `${artist}-${title}`;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}
