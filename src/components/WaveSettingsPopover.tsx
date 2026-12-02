import React, { useEffect, useRef } from 'react';
import { X, RotateCcw, SlidersHorizontal, Check } from 'lucide-react';
import type {
  WaveActivity,
  WaveCharacter,
  WaveLanguage,
  WaveMood,
} from '../types/music';
import { usePlayerStore } from '../store/usePlayerStore';

const ACTIVITY_OPTIONS: { id: WaveActivity; label: string }[] = [
  { id: 'any', label: 'Любое' },
  { id: 'energetic', label: 'Бодрое' },
  { id: 'wake', label: 'Проснуться' },
  { id: 'road', label: 'В дороге' },
  { id: 'work', label: 'Работа' },
  { id: 'workout', label: 'Тренировка' },
  { id: 'sleep', label: 'Сон' },
];

const CHARACTER_OPTIONS: { id: WaveCharacter; label: string }[] = [
  { id: 'any', label: 'Любой' },
  { id: 'favorite', label: 'Любимое' },
  { id: 'unfamiliar', label: 'Незнакомое' },
  { id: 'popular', label: 'Популярное' },
];

const MOOD_OPTIONS: { id: WaveMood; label: string }[] = [
  { id: 'any', label: 'Любое' },
  { id: 'happy', label: 'Весёлое' },
  { id: 'calm', label: 'Спокойное' },
  { id: 'sad', label: 'Грустное' },
  { id: 'energetic', label: 'Энергичное' },
];

const LANGUAGE_OPTIONS: { id: WaveLanguage; label: string }[] = [
  { id: 'any', label: 'Любой' },
  { id: 'russian', label: 'Русский' },
  { id: 'foreign', label: 'Иностранный' },
];

export function WaveSettingsPopover({
  onApply,
}: {
  onApply: () => void;
}) {
  const isOpen = usePlayerStore((s) => s.isWaveSettingsOpen);
  const setOpen = usePlayerStore((s) => s.setWaveSettingsOpen);
  const waveSettings = usePlayerStore((s) => s.waveSettings);
  const updateWaveSettings = usePlayerStore((s) => s.updateWaveSettings);
  const resetWaveSettings = usePlayerStore((s) => s.resetWaveSettings);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);

  const dirtyRef = useRef(false);
  const applyTimerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (applyTimerRef.current !== null) {
      window.clearTimeout(applyTimerRef.current);
      applyTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearTimer();
  }, []);

  if (!isOpen) return null;

  const selectAndSchedule = (patch: Partial<typeof waveSettings>) => {
    updateWaveSettings(patch);
    dirtyRef.current = true;
    clearTimer();
    applyTimerRef.current = window.setTimeout(() => {
      if (dirtyRef.current) {
        dirtyRef.current = false;
        onApply();
      }
    }, 450);
  };

  const closeAndFlush = () => {
    clearTimer();
    const shouldApply = dirtyRef.current;
    dirtyRef.current = false;
    setOpen(false);
    if (shouldApply) {
      onApply();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Настроить волну"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={closeAndFlush}
    >
      <div
        className="w-full max-w-[520px] rounded-3xl bg-[#16161a]/95 border border-white/12 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-bold text-white">Настроить волну</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                clearTimer();
                dirtyRef.current = false;
                resetWaveSettings();
                onApply();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Сбросить</span>
            </button>
            <button
              type="button"
              onClick={closeAndFlush}
              aria-label="Закрыть настройки волны"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="space-y-5">
          <div>
            <p className="text-xs font-semibold text-zinc-400 mb-2">Под занятие</p>
            <div className="flex flex-wrap gap-2">
              {ACTIVITY_OPTIONS.map((opt) => {
                const active = waveSettings.activity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectAndSchedule({ activity: opt.id })}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors duration-75 cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#FFDB4D] text-black'
                        : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.15]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-zinc-400 mb-2">По характеру</p>
            <div className="flex flex-wrap gap-2">
              {CHARACTER_OPTIONS.map((opt) => {
                const active = waveSettings.character === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectAndSchedule({ character: opt.id })}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors duration-75 cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#FFDB4D] text-black'
                        : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.15]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-zinc-400 mb-2">По настроению</p>
            <div className="flex flex-wrap gap-2">
              {MOOD_OPTIONS.map((opt) => {
                const active = waveSettings.mood === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectAndSchedule({ mood: opt.id })}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors duration-75 cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#FFDB4D] text-black'
                        : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.15]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-zinc-400 mb-2">По языку</p>
            <div className="flex flex-wrap gap-2">
              {LANGUAGE_OPTIONS.map((opt) => {
                const active = waveSettings.language === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectAndSchedule({ language: opt.id })}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors duration-75 cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#FFDB4D] text-black'
                        : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.15]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">Только полные треки в «Моей волне»</p>
              <p className="text-[11px] text-zinc-400">Автоматически пропускать 30с превью</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={waveSettings.onlyFullTracksInWave !== false}
              aria-label="Только полные треки в Моей волне"
              onClick={() =>
                selectAndSchedule({
                  onlyFullTracksInWave: !(waveSettings.onlyFullTracksInWave !== false),
                })
              }
              className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                waveSettings.onlyFullTracksInWave !== false ? 'bg-[#FFDB4D]' : 'bg-white/15'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-black transition-transform ${
                  waveSettings.onlyFullTracksInWave !== false ? 'translate-x-[22px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </div>

          <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                closeAndFlush();
                setEqOpen(true);
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-zinc-200 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#FFE000]" />
              <span>Эквалайзер</span>
            </button>

            <button
              type="button"
              onClick={closeAndFlush}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-xs font-bold text-black transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Готово</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
