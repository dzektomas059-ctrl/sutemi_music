export function detectElectronDesktop(
  userAgent: string,
  hasWindowControlsOverlay: boolean
): boolean {
  if (/Electron/i.test(userAgent)) {
    return true;
  }
  return hasWindowControlsOverlay;
}

export function isElectronDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let hasWco = false;
  try {
    hasWco = window.matchMedia('(display-mode: window-controls-overlay)').matches;
  } catch {
    hasWco = false;
  }
  return detectElectronDesktop(ua, hasWco);
}
