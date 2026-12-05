import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Play } from 'lucide-react';
import type { WavePreset } from '../types/music';
import { computeWheelLayout, resolveWheelTargetIndex } from '../utils/wheelMath';
import { MediaArtwork } from './MediaArtwork';
import { BackToUsualArrowIcon, ShakeWaveArrowIcon, WaveBlobIcon } from './Icons';

export type WheelEntry =
  | { kind: 'wave'; id: string; wave: WavePreset }
  | { kind: 'shake'; id: 'wheel-shake' }
  | { kind: 'back'; id: 'wheel-back' };

interface WheelDesktopProps {
  waves: WavePreset[];
  activeWaveId: string;
  shaking: boolean;
  isWaveLoading?: boolean;
  onSelectWave: (wave: WavePreset) => void;
  onPrefetchWave?: (wave: WavePreset) => void;
  onShakeWave: () => void;
  onBackToUsual: () => void;
}

export function WheelDesktop({
  waves,
  activeWaveId,
  shaking,
  isWaveLoading = false,
  onSelectWave,
  onPrefetchWave,
  onShakeWave,
  onBackToUsual,
}: WheelDesktopProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerHeight, setContainerHeight] = useState(820);

  const entries = useMemo<WheelEntry[]>(() => {
    const list: WheelEntry[] = [];
    waves.forEach((wave, idx) => {
      // Place "Встряхнуть Мою волну" after "Хочется инди" (index 4) to match Yandex Music wheel
      if (idx === 4) {
        if (activeWaveId !== 'my-wave') {
          list.push({ kind: 'back', id: 'wheel-back' });
        }
        list.push({ kind: 'shake', id: 'wheel-shake' });
      }
      list.push({ kind: 'wave', id: wave.id, wave });
    });
    return list;
  }, [waves, activeWaveId]);

  const defaultIndex = useMemo(() => {
    const shakeIdx = entries.findIndex((e) => e.kind === 'shake');
    return shakeIdx >= 0 ? shakeIdx : 0;
  }, [entries]);

  const scrollRef = useRef<number>(defaultIndex);
  const velocityRef = useRef<number>(0);
  const targetRef = useRef<number | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const activePointerIdRef = useRef<number | null>(null);
  const dragStartYRef = useRef<number>(0);
  const dragLastYRef = useRef<number>(0);
  const dragMovedRef = useRef<boolean>(false);
  const snapTimerRef = useRef<number | null>(null);
  const pendingEntryIdRef = useRef<string | null>(null);
  const prevHadBackRef = useRef<boolean>(entries.some((e) => e.kind === 'back'));
  const prevEntriesLenRef = useRef<number>(entries.length);
  const entriesCountRef = useRef<number>(entries.length);
  entriesCountRef.current = entries.length;

  const [renderScroll, setRenderScroll] = useState<number>(defaultIndex);

  // Measure wheel height for responsive C-arc spacing across 720p and 1080p viewports
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      if (el.clientHeight > 0) setContainerHeight(el.clientHeight);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const centerToIndex = (index: number, listLength = entries.length) => {
    if (index < 0 || listLength <= 0) return;
    const currWrapped = ((scrollRef.current % listLength) + listLength) % listLength;
    let diff = index - currWrapped;
    if (diff > listLength / 2) diff -= listLength;
    if (diff < -listLength / 2) diff += listLength;
    targetRef.current = scrollRef.current + diff;
  };

  // Compensate scrollRef when "wheel-back" is inserted/removed at index 4 and re-center accurately on the target entry
  const prevActiveWaveIdRef = useRef(activeWaveId);
  useEffect(() => {
    const hasBackNow = entries.some((e) => e.kind === 'back');
    const prevCount = prevEntriesLenRef.current;
    if (prevHadBackRef.current !== hasBackNow && prevCount > 0) {
      const wrappedPrev = ((scrollRef.current % prevCount) + prevCount) % prevCount;
      if (!prevHadBackRef.current && hasBackNow && wrappedPrev >= 3.5) {
        scrollRef.current += 1;
        if (targetRef.current !== null) targetRef.current += 1;
        setRenderScroll(scrollRef.current);
      } else if (prevHadBackRef.current && !hasBackNow && wrappedPrev >= 4.5) {
        scrollRef.current -= 1;
        if (targetRef.current !== null) targetRef.current -= 1;
        setRenderScroll(scrollRef.current);
      }
    }
    prevHadBackRef.current = hasBackNow;
    prevEntriesLenRef.current = entries.length;

    if (prevActiveWaveIdRef.current !== activeWaveId || pendingEntryIdRef.current) {
      prevActiveWaveIdRef.current = activeWaveId;
      const targetIdx = resolveWheelTargetIndex(
        entries,
        activeWaveId,
        pendingEntryIdRef.current
      );
      pendingEntryIdRef.current = null;
      if (targetIdx >= 0) {
        centerToIndex(targetIdx, entries.length);
      }
    }
  }, [activeWaveId, entries]);

  // Smooth delta-time normalized RAF inertial loop with nearest-item snap (mounted once)
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const count = Math.max(1, entriesCountRef.current);
      let changed = false;

      if (targetRef.current !== null) {
        const diff = targetRef.current - scrollRef.current;
        if (Math.abs(diff) < 0.004) {
          scrollRef.current = targetRef.current;
          targetRef.current = null;
          velocityRef.current = 0;
          changed = true;
        } else {
          const factor = 1 - Math.exp(-15 * dtSec);
          scrollRef.current += diff * factor;
          changed = true;
        }
      } else if (!isDraggingRef.current && Math.abs(velocityRef.current) > 0.0008) {
        const frameScale = dtSec * 60;
        scrollRef.current += velocityRef.current * frameScale;
        velocityRef.current *= Math.pow(0.91, frameScale);
        changed = true;
        if (Math.abs(velocityRef.current) <= 0.004) {
          velocityRef.current = 0;
          targetRef.current = Math.round(scrollRef.current);
        }
      }

      if (changed) {
        // Keep bounded without snapping jumps
        if (scrollRef.current > count * 10 || scrollRef.current < -count * 10) {
          scrollRef.current = ((scrollRef.current % count) + count) % count;
          if (targetRef.current !== null) {
            targetRef.current = ((targetRef.current % count) + count) % count;
          }
        }
        setRenderScroll(scrollRef.current);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
    };
  }, []);

  const stepPx = Math.max(82, Math.min(106, Math.round(containerHeight * 0.118)));
  const radiusPx = Math.max(430, Math.round(containerHeight * 0.56));
  const layouts = computeWheelLayout(entries.length, renderScroll, stepPx, radiusPx, 4.1);

  const scheduleSnap = () => {
    if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
    snapTimerRef.current = window.setTimeout(() => {
      if (!isDraggingRef.current && Math.abs(velocityRef.current) < 0.03) {
        targetRef.current = Math.round(scrollRef.current);
      }
    }, 140);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetRef.current = null;
      const delta = e.deltaY / Math.max(70, stepPx);
      velocityRef.current = Math.max(-0.55, Math.min(0.55, velocityRef.current + delta * 0.24));
      scrollRef.current += delta * 0.38;
      setRenderScroll(scrollRef.current);
      scheduleSnap();
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [stepPx]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    isDraggingRef.current = true;
    activePointerIdRef.current = e.pointerId;
    dragStartYRef.current = e.clientY;
    dragLastYRef.current = e.clientY;
    dragMovedRef.current = false;
    targetRef.current = null;
    velocityRef.current = 0;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || activePointerIdRef.current !== e.pointerId) return;
    const dy = e.clientY - dragLastYRef.current;
    if (Math.abs(e.clientY - dragStartYRef.current) > 10) {
      dragMovedRef.current = true;
    }
    dragLastYRef.current = e.clientY;
    if (!dragMovedRef.current) return;
    const stepDelta = -dy / stepPx;
    scrollRef.current += stepDelta;
    velocityRef.current = stepDelta * 0.55;
    setRenderScroll(scrollRef.current);
  };

  const handlePointerUp = () => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    activePointerIdRef.current = null;
    if (dragMovedRef.current) {
      if (Math.abs(velocityRef.current) < 0.025) {
        targetRef.current = Math.round(scrollRef.current);
      } else {
        scheduleSnap();
      }
    }
    window.setTimeout(() => {
      dragMovedRef.current = false;
    }, 50);
  };

  const handleWheelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      targetRef.current = Math.round(scrollRef.current) + 1;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      targetRef.current = Math.round(scrollRef.current) - 1;
    }
  };

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Круговое колесо волн"
      data-testid="wheel-desktop"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleWheelKeyDown}
      className="hidden lg:block relative w-[340px] xl:w-[365px] shrink-0 h-full overflow-hidden select-none z-20 wheel-vertical-mask touch-none bg-transparent"
    >
      {entries.map((entry, idx) => {
        const layout = layouts[idx];
        if (!layout || !layout.isVisible) return null;

        const isCentered = Math.abs(layout.offset) < 0.35;
        const isWaveSelected = entry.kind === 'wave' && entry.wave.id === activeWaveId;
        const isLoadingItem =
          isWaveLoading &&
          ((entry.kind === 'wave' && entry.wave.id === activeWaveId) ||
            (entry.kind === 'shake' && activeWaveId === 'my-wave' && shaking));

        const glowColor =
          entry.kind === 'shake' || entry.kind === 'back'
            ? '#FFE000'
            : entry.wave.colors[0];

        const handleClick = () => {
          if (dragMovedRef.current) return;
          if (entry.kind === 'shake') {
            if (activeWaveId === 'my-wave') {
              pendingEntryIdRef.current = null;
              centerToIndex(idx, entries.length);
            } else {
              pendingEntryIdRef.current = 'wheel-shake';
            }
            onShakeWave();
          } else if (entry.kind === 'back') {
            pendingEntryIdRef.current = 'wheel-shake';
            onBackToUsual();
          } else if (entry.wave.isSpecial || entry.wave.isDuo) {
            pendingEntryIdRef.current = null;
            centerToIndex(idx, entries.length);
            onSelectWave(entry.wave);
          } else {
            if (entry.wave.id === activeWaveId) {
              pendingEntryIdRef.current = null;
              centerToIndex(idx, entries.length);
            } else {
              pendingEntryIdRef.current = entry.id;
            }
            onSelectWave(entry.wave);
          }
        };

        return (
          <button
            key={entry.id}
            type="button"
            onClick={handleClick}
            onMouseEnter={() => {
              if (
                entry.kind === 'wave' &&
                !entry.wave.isSpecial &&
                !entry.wave.isDuo &&
                entry.wave.id !== activeWaveId
              ) {
                onPrefetchWave?.(entry.wave);
              }
            }}
            onFocus={() => {
              if (
                entry.kind === 'wave' &&
                !entry.wave.isSpecial &&
                !entry.wave.isDuo &&
                entry.wave.id !== activeWaveId
              ) {
                onPrefetchWave?.(entry.wave);
              }
            }}
            data-wheel-id={entry.id}
            data-wheel-index={idx}
            data-wheel-centered={isCentered ? 'true' : 'false'}
            data-wheel-dx={Math.round(layout.dx)}
            data-wheel-dy={Math.round(layout.dy)}
            aria-current={isWaveSelected ? 'true' : undefined}
            style={{
              transform: `translate3d(${layout.dx.toFixed(1)}px, ${layout.dy.toFixed(1)}px, 0) translateY(-50%) scale(${layout.scale.toFixed(3)})`,
              opacity: layout.opacity,
            }}
            className={`absolute top-1/2 left-5 xl:left-7 flex items-center gap-3.5 text-left cursor-pointer group will-change-transform outline-none focus:outline-none focus-visible:outline-none hover:brightness-110 focus-visible:brightness-125 ${
              entry.kind === 'shake' && shaking ? 'scale-95' : ''
            }`}
          >
            {/* Icon / Avatar with subtle ambient aura and hover Play icon */}
            <div
              className={`relative w-[58px] h-[58px] xl:w-[64px] xl:h-[64px] shrink-0 flex items-center justify-center ${
                isLoadingItem ? 'animate-pulse' : ''
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-1 rounded-full blur-xl transition-opacity pointer-events-none ${
                  isWaveSelected ? 'opacity-65' : 'opacity-35 group-hover:opacity-65'
                }`}
                style={{ backgroundColor: glowColor }}
              />

              {entry.kind === 'wave' && entry.wave.iconType === 'artist' ? (
                <div className="relative w-full h-full">
                  <MediaArtwork
                    src={entry.wave.avatarUrl}
                    alt={entry.wave.title}
                    fallbackQuery={entry.wave.artistName || entry.wave.title}
                    className="w-full h-full"
                    rounded="rounded-full"
                    palette={entry.wave.colors}
                    sizeHint="sm"
                  />
                  <span className="absolute inset-0 rounded-full bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Play className="w-5 h-5 text-white fill-current translate-x-[1px]" />
                  </span>
                </div>
              ) : entry.kind === 'shake' ? (
                <ShakeWaveArrowIcon className="relative w-full h-full transition-transform duration-300 group-hover:scale-105 group-hover:rotate-6" />
              ) : entry.kind === 'back' ? (
                <BackToUsualArrowIcon className="relative w-full h-full transition-transform duration-300 group-hover:scale-105" />
              ) : (
                <div className="relative w-full h-full flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                  <WaveBlobIcon
                    type={entry.wave.iconType}
                    colors={entry.wave.colors}
                    className="w-full h-full"
                  />
                  {!entry.wave.isSpecial && !entry.wave.isDuo && (
                    <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <span className="w-7 h-7 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center">
                        <Play className="w-3.5 h-3.5 text-white fill-current translate-x-[0.5px]" />
                      </span>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Label without any rectangular card or border */}
            <div className="min-w-0 max-w-[180px] xl:max-w-[195px]">
              {entry.kind === 'shake' ? (
                <span className="block text-[15px] font-bold text-[#FFE000] leading-snug">
                  Встряхнуть Мою волну
                </span>
              ) : entry.kind === 'back' ? (
                <span className="block text-[15px] font-bold text-[#FFE000] leading-snug">
                  Назад к привычному
                </span>
              ) : entry.wave.iconType === 'artist' ? (
                <>
                  <span className="block text-[12px] font-medium text-white/55 leading-tight mb-0.5">
                    В стиле артиста
                  </span>
                  <span
                    className={`block text-[15px] font-bold leading-snug truncate transition-colors ${
                      isCentered || isWaveSelected
                        ? 'text-white'
                        : 'text-white/85 group-hover:text-white'
                    }`}
                  >
                    {entry.wave.artistName}
                  </span>
                </>
              ) : (
                <span
                  className={`flex items-center gap-1.5 text-[15px] font-bold leading-snug transition-colors ${
                    isCentered || isWaveSelected
                      ? 'text-white'
                      : 'text-white/85 group-hover:text-white'
                  }`}
                >
                  <span className="leading-snug">{entry.wave.title}</span>
                  {(entry.wave.isSpecial || entry.wave.isDuo) && (
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-white/85 text-black shrink-0">
                      <ArrowUpRight className="w-3 h-3 stroke-[2.5]" />
                    </span>
                  )}
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
