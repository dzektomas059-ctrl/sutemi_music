import React from 'react';
import { X, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { EQ_FREQUENCIES, type EqPresetName } from '../types/music';
import { EQ_PRESETS } from '../data/seedCatalog';
import { usePlayerStore } from '../store/usePlayerStore';

function formatFreq(freq: number): string {
  return freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
}

export function EqualizerModal() {
  const isEqOpen = usePlayerStore((s) => s.isEqOpen);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const eqSettings = usePlayerStore((s) => s.eqSettings);
  const setEqBand = usePlayerStore((s) => s.setEqBand);
  const setEqPreset = usePlayerStore((s) => s.setEqPreset);
  const updateEqSettings = usePlayerStore((s) => s.updateEqSettings);

  if (!isEqOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Эквалайзер и настройки звука"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={() => setEqOpen(false)}
    >
      <div
        className="w-full max-w-[660px] rounded-2xl bg-[#141417] border border-white/10 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFDB4D]/15 text-[#FFDB4D] flex items-center justify-center">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[19px] font-bold text-white">Эквалайзер и Звук</h2>
              <p className="text-[12px] text-zinc-400">10-полосный параметрический процессор Web Audio</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateEqSettings({ enabled: !eqSettings.enabled })}
              aria-pressed={eqSettings.enabled}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                eqSettings.enabled
                  ? 'bg-[#FFDB4D] text-black'
                  : 'bg-white/10 text-zinc-300 hover:bg-white/15'
              }`}
            >
              {eqSettings.enabled ? 'Включён' : 'Выключен'}
            </button>
            <button
              type="button"
              onClick={() => setEqOpen(false)}
              aria-label="Закрыть эквалайзер"
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Presets */}
        <div className="flex flex-wrap items-center gap-2 mb-6">
          {(Object.keys(EQ_PRESETS) as EqPresetName[]).map((presetKey) => {
            const active = eqSettings.preset === presetKey;
            return (
              <button
                key={presetKey}
                type="button"
                onClick={() => setEqPreset(presetKey)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]'
                }`}
              >
                {EQ_PRESETS[presetKey].label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setEqPreset('flat')}
            className="ml-auto flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Сброс</span>
          </button>
        </div>

        {/* 10-band sliders */}
        <div className="grid grid-cols-10 gap-2 bg-black/40 border border-white/[0.06] rounded-xl p-4 mb-6">
          {EQ_FREQUENCIES.map((freq, idx) => {
            const val = eqSettings.bands[idx] ?? 0;
            return (
              <div key={freq} className="flex flex-col items-center gap-2">
                <span className="text-[11px] font-mono-tabular text-[#FFDB4D]">
                  {val > 0 ? `+${val}` : val}
                </span>
                <div className="h-36 flex items-center justify-center">
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={val}
                    disabled={!eqSettings.enabled}
                    onChange={(e) => setEqBand(idx, Number(e.target.value))}
                    aria-label={`Частота ${formatFreq(freq)} Гц`}
                    style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                    className="h-32 w-2 accent-[#FFDB4D] cursor-pointer disabled:opacity-40"
                  />
                </div>
                <span className="text-[11px] font-mono-tabular text-zinc-400">{formatFreq(freq)}</span>
              </div>
            );
          })}
        </div>

        {/* Crossfade & Normalization */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[13px] font-semibold text-white">Кроссфейд между треками</span>
              <span className="text-[13px] font-mono-tabular text-[#FFDB4D]">
                {eqSettings.crossfadeSeconds} сек
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={eqSettings.crossfadeSeconds}
              onChange={(e) => updateEqSettings({ crossfadeSeconds: Number(e.target.value) })}
              aria-label="Кроссфейд в секундах"
              className="ym-slider w-full mb-3"
            />
            <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400 cursor-pointer">
              <span>Разрешить на превью (&lt; 35 сек)</span>
              <input
                type="checkbox"
                checked={Boolean(eqSettings.allowShortCrossfade)}
                onChange={(e) => updateEqSettings({ allowShortCrossfade: e.target.checked })}
                className="accent-[#FFDB4D] cursor-pointer"
              />
            </label>
          </div>

          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-semibold text-white">Нормализация громкости</p>
              <p className="text-[11px] text-zinc-400">Выравнивает уровень разных треков</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={eqSettings.normalizeVolume}
              onClick={() => updateEqSettings({ normalizeVolume: !eqSettings.normalizeVolume })}
              className={`w-12 h-7 rounded-full transition-colors p-1 cursor-pointer shrink-0 ${
                eqSettings.normalizeVolume ? 'bg-[#FFDB4D]' : 'bg-white/20'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-black transition-transform ${
                  eqSettings.normalizeVolume ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
