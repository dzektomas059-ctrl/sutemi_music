import React, { useRef } from 'react';
import {
  Search,
  Music2,
  Ticket,
  BookOpen,
  Heart,
  SlidersHorizontal,
  Upload,
  Settings,
} from 'lucide-react';
import type { NavSection } from '../types/music';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { SutemiFlashLogo, WaveNavSparkIcon } from './Icons';

interface NavItem {
  id: NavSection;
  label: string;
  renderIcon: (active: boolean) => React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'search',
    label: 'Поиск',
    renderIcon: (active) => (
      <Search className={`w-[19px] h-[19px] transition-colors ${active ? 'text-white' : 'text-[#8C8C8C] group-hover:text-white'}`} />
    ),
  },
  {
    id: 'wave',
    label: 'Моя волна',
    renderIcon: (active) => <WaveNavSparkIcon active={active} />,
  },
  {
    id: 'trends',
    label: 'Для вас и Тренды',
    renderIcon: (active) => (
      <Music2 className={`w-[19px] h-[19px] transition-colors ${active ? 'text-white' : 'text-[#8C8C8C] group-hover:text-white'}`} />
    ),
  },
  {
    id: 'concerts',
    label: 'Концерты',
    renderIcon: (active) => (
      <Ticket className={`w-[19px] h-[19px] transition-colors ${active ? 'text-white' : 'text-[#8C8C8C] group-hover:text-white'}`} />
    ),
  },
  {
    id: 'podcasts',
    label: 'Книги и подкасты',
    renderIcon: (active) => (
      <BookOpen className={`w-[19px] h-[19px] transition-colors ${active ? 'text-white' : 'text-[#8C8C8C] group-hover:text-white'}`} />
    ),
  },
  {
    id: 'collection',
    label: 'Коллекция',
    renderIcon: (active) => (
      <Heart className={`w-[19px] h-[19px] transition-colors ${active ? 'text-white' : 'text-[#8C8C8C] group-hover:text-white'}`} />
    ),
  },
];

export function Sidebar() {
  const activeSection = usePlayerStore((s) => s.activeSection);
  const activeWave = usePlayerStore((s) => s.activeWave);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const setActiveSection = usePlayerStore((s) => s.setActiveSection);
  const setCollectionTab = usePlayerStore((s) => s.setCollectionTab);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const setSettingsOpen = usePlayerStore((s) => s.setSettingsOpen);
  const requestReturnToMyWave = usePlayerStore((s) => s.requestReturnToMyWave);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const eqEnabled = usePlayerStore((s) => s.eqSettings.enabled);
  const eqPreset = usePlayerStore((s) => s.eqSettings.preset);
  const brandTitle = usePlayerStore((s) => s.appSettings.brandTitle);
  const showToast = usePlayerStore((s) => s.showToast);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const importLocalFiles = useLibraryStore((s) => s.importLocalFiles);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleNavClick = (section: NavSection) => {
    if (section !== 'wave') {
      setActiveSection(section);
      return;
    }
    if (activeSection !== 'wave') {
      setActiveSection('wave');
      return;
    }
    if (activeWave.id !== 'my-wave' || currentTrack?.source === 'seed') {
      requestReturnToMyWave();
    } else if (!isPlaying) {
      togglePlay();
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const added = await importLocalFiles(files);
    e.target.value = '';
    if (added.length > 0) {
      showToast(`Загружено треков: ${added.length}`);
      setActiveSection('collection');
      setCollectionTab('local');
      playTrack(added[0], added, 0);
    } else {
      showToast('Не найдено поддерживаемых аудиофайлов');
    }
  };

  const titleTrimmed = (brandTitle || 'Sutemi Музыка').trim();
  const isDefaultBrand = titleTrimmed === 'Sutemi Музыка' || titleTrimmed === 'Sutemi';

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac,.opus"
        className="hidden"
        onChange={handleFileImport}
        aria-label="Загрузить локальные аудиофайлы"
      />

      {/* Desktop seamless left sidebar — pure #000000 with zero dividers */}
      <aside className="hidden md:flex flex-col w-[224px] shrink-0 h-full bg-black px-5 py-6 select-none z-30 app-drag-region">
        <div className="app-no-drag">
          <button
            type="button"
            onClick={() => handleNavClick('wave')}
            aria-label="Sutemi Музыка — Моя волна"
            className="flex items-center gap-2.5 px-1 mb-8 text-left group cursor-pointer"
          >
            <SutemiFlashLogo className="w-8 h-8 shrink-0 transition-transform duration-200 group-hover:scale-105" />
            {isDefaultBrand ? (
              <span className="flex flex-col leading-none">
                <span className="text-[11px] font-bold text-white tracking-tight mb-0.5">
                  Sutemi
                </span>
                <span className="text-[19px] font-extrabold text-[#FFE000] tracking-tight leading-none">
                  Музыка
                </span>
              </span>
            ) : (
              <span className="text-[18px] font-extrabold tracking-tight text-[#FFE000] leading-none whitespace-nowrap">
                {titleTrimmed}
              </span>
            )}
          </button>

          <nav aria-label="Основная навигация" className="flex flex-col gap-1.5">
            {NAV_ITEMS.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`group flex items-center gap-3.5 px-1.5 py-2 text-[14px] transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'text-white font-bold'
                      : 'text-[#8C8C8C] font-medium hover:text-white'
                  }`}
                >
                  {item.renderIcon(active)}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex-1 min-h-4 app-drag-region" />

        {/* Minimal quiet bottom utilities without dividers or clutter */}
        <div className="flex flex-col gap-1 app-no-drag">
          <button
            type="button"
            onClick={() => setEqOpen(true)}
            className="group flex items-center justify-between px-1.5 py-1.5 text-[12.5px] font-medium text-[#737373] hover:text-white transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#8C8C8C] group-hover:text-[#FFE000] transition-colors" />
              <span>Эквалайзер и Звук</span>
            </span>
            {eqEnabled && eqPreset !== 'flat' && (
              <span className="text-[10px] font-semibold text-[#FFE000]">Вкл</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="group flex items-center gap-2.5 px-1.5 py-1.5 text-[12.5px] font-medium text-[#737373] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#8C8C8C] group-hover:text-white transition-colors" />
            <span>Загрузить музыку</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="group flex items-center gap-2.5 px-1.5 py-1.5 text-[12.5px] font-medium text-[#737373] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 text-[#8C8C8C] group-hover:text-white transition-colors" />
            <span>Настройки и Бэкап</span>
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="md:hidden flex items-center justify-between px-4 py-2.5 bg-black shrink-0">
        <button
          type="button"
          onClick={() => handleNavClick('wave')}
          className="flex items-center gap-2 text-left"
        >
          <SutemiFlashLogo className="w-6 h-6" />
          <span className="text-[15px] font-extrabold text-white whitespace-nowrap">
            {brandTitle || 'Sutemi Музыка'}
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEqOpen(true)}
            aria-label="Эквалайзер"
            className="p-2 rounded-full bg-white/[0.08] text-zinc-200"
          >
            <SlidersHorizontal className="w-4 h-4 text-[#FFDB4D]" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Загрузить музыку"
            className="p-2 rounded-full bg-white/[0.08] text-zinc-200"
          >
            <Upload className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Настройки и Бэкап"
            className="p-2 rounded-full bg-white/[0.08] text-zinc-200"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile bottom tab bar (compact, <= 15% height) */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0d0d10]/95 backdrop-blur-xl border-t border-white/10 flex items-center justify-around px-1 py-1.5"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-label={item.label}
              className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-lg min-w-[48px] text-[10px] font-medium ${
                active ? 'text-[#FFDB4D]' : 'text-zinc-400'
              }`}
            >
              {item.renderIcon(active)}
              <span className="truncate max-w-[60px]">
                {item.id === 'trends'
                  ? 'Тренды'
                  : item.id === 'podcasts'
                  ? 'Подкасты'
                  : item.id === 'wave'
                  ? 'Волна'
                  : item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
