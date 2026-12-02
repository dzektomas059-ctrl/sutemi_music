import React, { useState } from 'react';
import { X, Sparkles } from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { createCoverDataUrl } from '../utils/coverArt';

const QUICK_PAIRS = [
  { label: 'Инди', query: 'indie' },
  { label: 'Рэп', query: 'hip hop rap' },
  { label: 'Электроника', query: 'electronic' },
  { label: 'Рок', query: 'rock' },
  { label: 'Поп', query: 'pop' },
  { label: 'Джаз', query: 'jazz' },
];

export function WaveForTwoModal({
  onLaunchDuo,
}: {
  onLaunchDuo: (firstQuery: string, secondQuery: string, firstLabel: string, secondLabel: string) => void;
}) {
  const isOpen = usePlayerStore((s) => s.isWaveForTwoOpen);
  const setOpen = usePlayerStore((s) => s.setWaveForTwoOpen);

  const [firstInput, setFirstInput] = useState('ARTIK & ASTI');
  const [secondInput, setSecondInput] = useState('Дайте танк (!)');

  if (!isOpen) return null;

  const previewCover1 = createCoverDataUrl(firstInput || 'Первый вкус', 'Вкус 1', ['#FFDB4D', '#F59E0B', '#18181B'], 1);
  const previewCover2 = createCoverDataUrl(secondInput || 'Второй вкус', 'Вкус 2', ['#EC4899', '#8B5CF6', '#1E1B4B'], 2);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const l1 = firstInput.trim() || 'Поп';
    const l2 = secondInput.trim() || 'Инди';
    onLaunchDuo(l1, l2, l1, l2);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Моя волна на двоих"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-[520px] rounded-3xl bg-[#151519] border border-white/12 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="text-xl font-extrabold text-white">Моя волна на двоих</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Смешайте двух любимых артистов или два жанра в один поток
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Закрыть окно волны на двоих"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dual blended cover preview */}
        <div className="flex items-center justify-center my-5">
          <div className="relative flex items-center">
            <img
              src={previewCover1}
              alt={firstInput}
              className="w-24 h-24 rounded-2xl object-cover shadow-xl -rotate-6 border border-white/20"
            />
            <img
              src={previewCover2}
              alt={secondInput}
              className="w-24 h-24 rounded-2xl object-cover shadow-xl rotate-6 -ml-5 border border-white/20"
            />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="duo-first" className="block text-xs font-semibold text-zinc-400 mb-1.5">
                Первый артист или жанр
              </label>
              <input
                id="duo-first"
                type="text"
                value={firstInput}
                onChange={(e) => setFirstInput(e.target.value)}
                placeholder="Например: Баста или Поп"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/12 text-sm text-white focus:outline-none focus:border-[#FFDB4D]"
              />
            </div>

            <div>
              <label htmlFor="duo-second" className="block text-xs font-semibold text-zinc-400 mb-1.5">
                Второй артист или жанр
              </label>
              <input
                id="duo-second"
                type="text"
                value={secondInput}
                onChange={(e) => setSecondInput(e.target.value)}
                placeholder="Например: Земфира или Рок"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/12 text-sm text-white focus:outline-none focus:border-[#FFDB4D]"
              />
            </div>
          </div>

          <div>
            <p className="text-[11px] text-zinc-500 mb-2">Быстрый выбор жанра для второго вкуса:</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PAIRS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  onClick={() => setSecondInput(qp.label)}
                  className="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-xs text-zinc-200 cursor-pointer"
                >
                  {qp.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-sm font-bold transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Запустить волну на двоих</span>
          </button>
        </form>
      </div>
    </div>
  );
}
