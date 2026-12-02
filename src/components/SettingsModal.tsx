import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  Upload,
  Keyboard,
  Sparkles,
  HardDrive,
  RefreshCw,
  Trash2,
  Copy,
  CheckCircle2,
  AlertTriangle,
  FolderOpen,
} from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import {
  clearAudioCacheApi,
  getSourcesStatusApi,
  refreshSourceDiagnosticsApi,
  scanServerLocalMusicApi,
  updateSourcesConfigApi,
} from '../api/musicClient';
import type { SourcesStatus } from '../types/music';

const HOTKEYS = [
  { key: 'Space', desc: 'Воспроизведение / Пауза' },
  { key: '← / →', desc: 'Перемотка на -5 / +5 секунд' },
  { key: 'Shift + N / P', desc: 'Следующий / Предыдущий трек' },
  { key: 'M', desc: 'Выключить / включить звук' },
  { key: 'L', desc: 'Лайкнуть текущий трек' },
  { key: '/', desc: 'Перейти и сфокусироваться в Поиск' },
  { key: 'F', desc: 'Полноэкранный плеер и Караоке' },
];

export function SettingsModal() {
  const isSettingsOpen = usePlayerStore((s) => s.isSettingsOpen);
  const setSettingsOpen = usePlayerStore((s) => s.setSettingsOpen);
  const appSettings = usePlayerStore((s) => s.appSettings);
  const updateAppSettings = usePlayerStore((s) => s.updateAppSettings);
  const showToast = usePlayerStore((s) => s.showToast);

  const exportBackupJson = useLibraryStore((s) => s.exportBackupJson);
  const importBackupJson = useLibraryStore((s) => s.importBackupJson);
  const likedCount = useLibraryStore((s) => s.likedTracks.length);
  const playlistsCount = useLibraryStore((s) => s.playlists.length);
  const localCount = useLibraryStore((s) => s.localTracks.length);

  const [brandInput, setBrandInput] = useState(appSettings.brandTitle);
  const [status, setStatus] = useState<SourcesStatus | null>(null);
  const [localDirInput, setLocalDirInput] = useState('');
  const [navUrlInput, setNavUrlInput] = useState('');
  const [navUserInput, setNavUserInput] = useState('');
  const [navPassInput, setNavPassInput] = useState('');
  const [ytKeyInput, setYtKeyInput] = useState('');
  const [poTokenUrlInput, setPoTokenUrlInput] = useState('');
  const [cacheMaxMb, setCacheMaxMb] = useState(1536);
  const [savingSources, setSavingSources] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isSettingsOpen) return;
    setBrandInput(appSettings.brandTitle);
    void getSourcesStatusApi().then((st) => {
      if (!st) return;
      setStatus(st);
      setLocalDirInput(st.localMusicDir || '');
      setNavUrlInput(st.navidromeUrl || '');
      setNavUserInput(st.navidromeUser || '');
      setPoTokenUrlInput(st.poTokenUrl || '');
      setCacheMaxMb(st.audioCacheMaxMb || 1536);
    });
  }, [isSettingsOpen, appSettings.brandTitle]);

  if (!isSettingsOpen) return null;

  const handleExport = async () => {
    const json = await exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sutemi-music-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Резервная копия JSON сохранена');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importBackupJson(text);
      showToast('Коллекция успешно восстановлена из бэкапа');
    } catch {
      showToast('Ошибка импорта: проверьте формат JSON-файла');
    } finally {
      e.target.value = '';
    }
  };

  const handleScanLocalDir = async () => {
    if (!localDirInput.trim()) {
      showToast('Укажите путь к папке с музыкой');
      return;
    }
    setSavingSources(true);
    try {
      const res = await scanServerLocalMusicApi(localDirInput.trim());
      if (res.status) setStatus(res.status);
      if (res.error) {
        showToast(res.error);
      } else {
        showToast(`Проиндексировано локальных треков: ${res.tracks.length}`);
      }
    } finally {
      setSavingSources(false);
    }
  };

  const handleSaveSources = async () => {
    setSavingSources(true);
    try {
      const res = await updateSourcesConfigApi({
        localMusicDir: localDirInput.trim(),
        navidromeUrl: navUrlInput.trim(),
        navidromeUser: navUserInput.trim(),
        ...(navPassInput ? { navidromePassword: navPassInput } : {}),
        ...(ytKeyInput.trim() ? { youtubeApiKey: ytKeyInput.trim() } : {}),
        poTokenUrl: poTokenUrlInput.trim(),
        audioCacheMaxMb: cacheMaxMb,
      });
      if (res.status) setStatus(res.status);
      if (res.error) {
        showToast(res.error);
      } else {
        setNavPassInput('');
        setYtKeyInput('');
        showToast('Настройки источников сохранены');
      }
    } finally {
      setSavingSources(false);
    }
  };

  const handleRefreshDiagnostics = async () => {
    setSavingSources(true);
    try {
      const next = await refreshSourceDiagnosticsApi();
      if (next) setStatus(next);
      showToast('Диагностика окружения обновлена');
    } finally {
      setSavingSources(false);
    }
  };

  const handleClearCache = async () => {
    setSavingSources(true);
    try {
      const res = await clearAudioCacheApi();
      if (res.status) setStatus(res.status);
      showToast(`Аудиокэш очищен (удалено файлов: ${res.cleared ?? 0})`);
    } finally {
      setSavingSources(false);
    }
  };

  const cacheMb = status ? (status.audioCacheBytes / (1024 * 1024)).toFixed(1) : '0.0';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Настройки и резервная копия"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="w-full max-w-[660px] max-h-[88vh] overflow-y-auto rounded-2xl bg-[#141417] border border-white/10 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-[19px] font-bold text-white">Настройки и Бэкап</h2>
            <p className="text-[12px] text-zinc-400">
              Все данные хранятся локально в IndexedDB браузера и на сервере
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Закрыть настройки"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary of local storage */}
        <div className="grid grid-cols-3 gap-3 mb-5">
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3">
            <p className="text-xs text-zinc-400">Лайки</p>
            <p className="text-xl font-bold text-white tabular-nums mt-0.5">{likedCount}</p>
          </div>
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3">
            <p className="text-xs text-zinc-400">Плейлисты</p>
            <p className="text-xl font-bold text-white tabular-nums mt-0.5">{playlistsCount}</p>
          </div>
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3">
            <p className="text-xs text-zinc-400">Локальные треки</p>
            <p className="text-xl font-bold text-white tabular-nums mt-0.5">{localCount}</p>
          </div>
        </div>

        {/* Full-Track Audio Engine & yt-dlp Diagnostics */}
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-4 mb-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[#FFDB4D]" />
              <h3 className="text-sm font-bold text-white">Источники полных треков и yt-dlp</h3>
            </div>
            <button
              type="button"
              disabled={savingSources}
              onClick={handleRefreshDiagnostics}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-zinc-200 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${savingSources ? 'animate-spin' : ''}`} />
              <span>Проверить</span>
            </button>
          </div>

          {/* Built-in youtubei.js + optional binary diagnostics row */}
          <div
            className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 text-xs ${
              status?.youtubeError
                ? 'bg-amber-500/10 border-amber-400/25'
                : 'bg-emerald-500/10 border-emerald-400/20'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {status?.youtubeError ? (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span
                className={`font-semibold truncate ${
                  status?.youtubeError ? 'text-amber-100' : 'text-emerald-100'
                }`}
              >
                {status?.youtubeError
                  ? `YouTube Music: ${status.youtubeError} (активен SoundCloud / Audius / Превью)`
                  : 'Встроенный движок YouTube Music (youtubei.js) активен — полные треки играют сразу без установки программ'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="rounded-lg bg-black/40 border border-white/[0.06] p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">yt-dlp (диск-кэш)</span>
                {status?.ytdlpInstalled ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                )}
              </div>
              <p className="text-white font-semibold mt-1 truncate">
                {status?.ytdlpInstalled ? status.ytdlpVersion : 'Опционально'}
              </p>
            </div>

            <div className="rounded-lg bg-black/40 border border-white/[0.06] p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">ffmpeg</span>
                {status?.ffmpegInstalled ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                )}
              </div>
              <p className="text-white font-semibold mt-1 truncate">
                {status?.ffmpegInstalled ? status.ffmpegVersion || 'Установлен' : 'Опционально'}
              </p>
            </div>

            <div className="rounded-lg bg-black/40 border border-white/[0.06] p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">JS-runtime</span>
                {status?.jsRuntime && status.jsRuntime !== 'none' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                )}
              </div>
              <p className="text-white font-semibold mt-1 truncate">
                {status?.jsRuntime && status.jsRuntime !== 'none'
                  ? `${status.jsRuntime} ${status.jsRuntimeVersion}`
                  : 'Не найден'}
              </p>
            </div>
          </div>

          {status && !status.ytdlpInstalled && (
            <div className="rounded-lg bg-white/[0.03] border border-white/[0.08] p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-zinc-200">
                  Опционально: установите yt-dlp для фонового дискового кэша треков:
                </p>
                <code className="text-[11px] font-mono-tabular text-zinc-400 block mt-0.5 truncate">
                  {status.installHint}
                </code>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(status.installHint).catch(() => undefined);
                  showToast('Команда установки скопирована');
                }}
                aria-label="Скопировать команду установки"
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Копировать</span>
              </button>
            </div>
          )}

          {/* Disk LRU audio cache */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/[0.06]">
            <div>
              <p className="text-xs font-semibold text-white">
                Дисковый LRU-кэш: {status?.audioCacheCount ?? 0} треков · {cacheMb} МБ
              </p>
              <p className="text-[11px] text-zinc-400">
                Потоки M4A/WebM + автоматический pre-fetch следующего трека
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={cacheMaxMb}
                onChange={(e) => setCacheMaxMb(Number(e.target.value))}
                aria-label="Лимит кэша"
                className="px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/10 text-xs text-white"
              >
                <option value={512}>512 МБ</option>
                <option value={1024}>1 ГБ</option>
                <option value={1536}>1.5 ГБ</option>
                <option value={2048}>2 ГБ</option>
                <option value={4096}>4 ГБ</option>
              </select>
              <button
                type="button"
                disabled={savingSources}
                onClick={handleClearCache}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-500/20 text-xs text-zinc-200 hover:text-rose-200 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Очистить</span>
              </button>
            </div>
          </div>

          {/* Local PC / Server folder */}
          <div>
            <label htmlFor="local-dir-input" className="block text-xs font-semibold text-zinc-300 mb-1.5">
              Локальная папка с музыкой на ПК / сервере (индексация MP3/FLAC/M4A · {status?.localIndexedCount ?? 0} треков)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <FolderOpen className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="local-dir-input"
                  type="text"
                  value={localDirInput}
                  onChange={(e) => setLocalDirInput(e.target.value)}
                  placeholder="C:\Music или /Users/name/Music"
                  className="w-full pl-8 pr-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-[#FFDB4D]"
                />
              </div>
              <button
                type="button"
                disabled={savingSources}
                onClick={handleScanLocalDir}
                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer shrink-0"
              >
                Сканировать
              </button>
            </div>
          </div>

          {/* Navidrome / Subsonic & Optional YT Data API key */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={navUrlInput}
              onChange={(e) => setNavUrlInput(e.target.value)}
              placeholder="Navidrome URL (опц.)"
              aria-label="Navidrome URL"
              className="px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-[#FFDB4D]"
            />
            <input
              type="text"
              value={navUserInput}
              onChange={(e) => setNavUserInput(e.target.value)}
              placeholder="Логин"
              aria-label="Navidrome логин"
              className="px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-[#FFDB4D]"
            />
            <input
              type="password"
              value={navPassInput}
              onChange={(e) => setNavPassInput(e.target.value)}
              placeholder={status?.navidromeHasPassword ? 'Пароль сохранён' : 'Пароль'}
              aria-label="Navidrome пароль"
              className="px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-[#FFDB4D]"
            />
          </div>

          <div>
            <label htmlFor="po-token-url-input" className="block text-xs font-semibold text-zinc-300 mb-1.5">
              PO-Token сервер URL (опц., напр. http://127.0.0.1:4416/get_pot)
            </label>
            <input
              id="po-token-url-input"
              type="text"
              value={poTokenUrlInput}
              onChange={(e) => setPoTokenUrlInput(e.target.value)}
              placeholder="http://127.0.0.1:4416/get_pot"
              aria-label="PO-Token сервер URL"
              className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-[#FFDB4D]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={appSettings.enableYoutubeFallback !== false}
                onChange={(e) => updateAppSettings({ enableYoutubeFallback: e.target.checked })}
                className="accent-[#FFDB4D] cursor-pointer"
              />
              <span>Использовать YouTube Music (yt-dlp) для полных треков</span>
            </label>
            <button
              type="button"
              disabled={savingSources}
              onClick={handleSaveSources}
              className="px-4 py-1.5 rounded-lg bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-xs font-bold cursor-pointer"
            >
              Сохранить источники
            </button>
          </div>
        </div>

        {/* Backup Export / Import */}
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-4 mb-5">
          <h3 className="text-sm font-bold text-white mb-1">Экспорт и импорт базы (JSON)</h3>
          <p className="text-xs text-zinc-400 mb-4">
            Переносите лайки, плейлисты, историю, закладки концертов, прогресс подкастов и настройки эквалайзера между браузерами.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-xs font-bold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Экспортировать в JSON</span>
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Импортировать JSON</span>
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImport}
              className="hidden"
            />
          </div>
        </div>

        {/* Appearance */}
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-4 mb-5 space-y-4">
          <div>
            <label htmlFor="brand-title-input" className="block text-xs font-semibold text-zinc-300 mb-1.5">
              Название в шапке сайдбара
            </label>
            <div className="flex gap-2">
              <input
                id="brand-title-input"
                type="text"
                value={brandInput}
                onChange={(e) => setBrandInput(e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-sm text-white focus:outline-none focus:border-[#FFDB4D]"
              />
              <button
                type="button"
                onClick={() => {
                  updateAppSettings({ brandTitle: brandInput.trim() || 'Sutemi Музыка' });
                  showToast('Название обновлено');
                }}
                className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
              >
                Применить
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
                <Sparkles className="w-3.5 h-3.5 text-[#FFDB4D]" />
                Яркость аудио-реактивной ауры
              </span>
              <span className="text-xs font-mono-tabular text-[#FFDB4D]">
                {Math.round(appSettings.auraIntensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={1.5}
              step={0.1}
              value={appSettings.auraIntensity}
              onChange={(e) => updateAppSettings({ auraIntensity: Number(e.target.value) })}
              aria-label="Интенсивность ауры"
              className="ym-slider w-full"
            />
          </div>
        </div>

        {/* Hotkeys */}
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-4">
          <div className="flex items-center gap-2 mb-3">
            <Keyboard className="w-4 h-4 text-[#FFDB4D]" />
            <h3 className="text-sm font-bold text-white">Горячие клавиши</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {HOTKEYS.map((hk) => (
              <div key={hk.key} className="flex items-center justify-between text-xs py-1">
                <span className="text-zinc-400">{hk.desc}</span>
                <kbd className="px-2 py-0.5 rounded bg-white/10 text-zinc-200 font-mono-tabular">
                  {hk.key}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
