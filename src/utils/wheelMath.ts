export interface WheelItemLayout {
  index: number;
  offset: number; // wrapped signed distance from current scroll position
  dy: number; // vertical px from wheel center
  dx: number; // horizontal C-arc offset in px (>= 0, 0 at center)
  opacity: number;
  scale: number;
  isVisible: boolean;
}

export function wrapCircularOffset(index: number, scrollPos: number, count: number): number {
  if (count <= 0) return 0;
  let diff = (index - scrollPos) % count;
  if (diff > count / 2) diff -= count;
  if (diff < -count / 2) diff += count;
  // Handle negative modulo edge case cleanly
  if (diff > count / 2) diff -= count;
  if (diff < -count / 2) diff += count;
  return diff;
}

export function computeArcDx(dy: number, radius = 720): number {
  const clampedDy = Math.min(Math.abs(dy), radius * 0.94);
  return radius - Math.sqrt(Math.max(0, radius * radius - clampedDy * clampedDy));
}

export function computeWheelLayout(
  count: number,
  scrollPos: number,
  stepPx = 118,
  radiusPx = 720,
  maxVisibleOffset = 4.2
): WheelItemLayout[] {
  const layouts: WheelItemLayout[] = [];
  for (let i = 0; i < count; i += 1) {
    const offset = wrapCircularOffset(i, scrollPos, count);
    const absOff = Math.abs(offset);
    const dy = offset * stepPx;
    const dx = computeArcDx(dy, radiusPx);
    const opacity = Math.max(0, Math.min(1, 1 - Math.pow(absOff / maxVisibleOffset, 1.45)));
    const scale = Math.max(0.86, 1 - absOff * 0.035);
    layouts.push({
      index: i,
      offset,
      dy,
      dx,
      opacity,
      scale,
      isVisible: absOff <= maxVisibleOffset,
    });
  }
  return layouts;
}

export function resolveWheelTargetIndex(
  entries: ReadonlyArray<{ id: string; kind: string; wave?: { id: string } }>,
  activeWaveId: string,
  pendingEntryId?: string | null
): number {
  if (entries.length === 0) return -1;
  if (pendingEntryId) {
    const pendingIdx = entries.findIndex((e) => e.id === pendingEntryId);
    if (pendingIdx >= 0) return pendingIdx;
  }
  if (activeWaveId === 'my-wave') {
    const shakeIdx = entries.findIndex((e) => e.kind === 'shake');
    if (shakeIdx >= 0) return shakeIdx;
  }
  return entries.findIndex(
    (e) => e.id === activeWaveId || (e.kind === 'wave' && e.wave?.id === activeWaveId)
  );
}

export function resolveWavePresetForShake<T extends { id: string }>(presets: readonly T[]): T | null {
  if (presets.length === 0) return null;
  return presets.find((p) => p.id === 'my-wave') || presets[0];
}
