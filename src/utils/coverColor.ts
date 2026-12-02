export type RgbTuple = [number, number, number];

export function hexToRgb(hex: string): RgbTuple {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) / 255,
      parseInt(clean[1] + clean[1], 16) / 255,
      parseInt(clean[2] + clean[2], 16) / 255,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
  }
  return [0.31, 0.42, 0.61];
}

/**
 * Determines whether hero headings & capsule track labels should render in pure white (#FFFFFF)
 * instead of signature yellow (#FFE000) when the sphere palette is bright/warm yellow.
 */
export function shouldUseLightHeroText(
  palette: [string, string, string] = ['#4F6C9B', '#FFE000', '#7C3AED']
): boolean {
  const c1 = hexToRgb(palette[0]);
  const c2 = hexToRgb(palette[1]);

  const measureColor = ([r, g, b]: RgbTuple) => {
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const isWarmYellow = r > 0.72 && g > 0.56 && b < 0.48;
    const isVeryBright = lum > 0.54;
    return isWarmYellow || isVeryBright;
  };

  // Require primary dominant color or strong average warmth/brightness to flip to white
  const lum1 = 0.2126 * c1[0] + 0.7152 * c1[1] + 0.0722 * c1[2];
  const lum2 = 0.2126 * c2[0] + 0.7152 * c2[1] + 0.0722 * c2[2];
  return measureColor(c1) || (lum1 > 0.38 && lum2 > 0.58 && measureColor(c2));
}

/**
 * Samples dominant saturated colors from an artwork URL using an offscreen canvas.
 * Falls back cleanly to track/wave palette when CORS blocks pixel readback.
 */
export async function extractDominantColorsFromImage(
  imageUrl: string | undefined,
  fallbackPalette: [string, string, string] = ['#4F6C9B', '#FFE000', '#7C3AED']
): Promise<[RgbTuple, RgbTuple, RgbTuple]> {
  const fallback: [RgbTuple, RgbTuple, RgbTuple] = [
    hexToRgb(fallbackPalette[0]),
    hexToRgb(fallbackPalette[1]),
    hexToRgb(fallbackPalette[2]),
  ];

  if (!imageUrl || typeof document === 'undefined') {
    return fallback;
  }

  const safeUrl = /^https?:\/\//i.test(imageUrl)
    ? `/api/cover-proxy?url=${encodeURIComponent(imageUrl)}`
    : imageUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(fallback), 1500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;

        let bestSat = -1;
        let primary: RgbTuple = fallback[0];
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] / 255;
          const g = data[i + 1] / 255;
          const b = data[i + 2] / 255;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const l = (max + min) / 2;
          const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));

          if (l > 0.14 && l < 0.88) {
            rSum += r;
            gSum += g;
            bSum += b;
            count += 1;
            if (sat > bestSat) {
              bestSat = sat;
              primary = [r, g, b];
            }
          }
        }

        if (count === 0 || bestSat < 0.25) {
          resolve(fallback);
          return;
        }

        const avg: RgbTuple = [
          (rSum / count) * 0.6 + fallback[1][0] * 0.4,
          (gSum / count) * 0.6 + fallback[1][1] * 0.4,
          (bSum / count) * 0.6 + fallback[1][2] * 0.4,
        ];
        const boostedPrimary: RgbTuple = [
          primary[0] * 0.75 + fallback[0][0] * 0.25,
          primary[1] * 0.75 + fallback[0][1] * 0.25,
          primary[2] * 0.75 + fallback[0][2] * 0.25,
        ];
        const accent: RgbTuple = [
          fallback[2][0] * 0.65 + primary[0] * 0.35,
          fallback[2][1] * 0.65 + primary[1] * 0.35,
          fallback[2][2] * 0.65 + primary[2] * 0.35,
        ];
        resolve([boostedPrimary, avg, accent]);
      } catch {
        resolve(fallback);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(fallback);
    };

    img.src = safeUrl;
  });
}
