import { EQ_FREQUENCIES, type EqualizerSettings, type Track } from '../types/music';
import { computeEffectiveCrossfade } from '../utils/playbackMath';

interface EngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onCrossfadeNext?: () => void;
  onNext: () => void;
  onPrev: () => void;
  onTogglePlay: (playing: boolean) => void;
  onStreamError?: (track: Track | null) => void;
}

/**
 * Full Web Audio Engine:
 * - Dual HTMLAudioElement decks for crossfade transitions
 * - 10-band BiquadFilterNode parametric/peaking equalizer (32Hz..16kHz)
 * - DynamicsCompressorNode for loudness normalization
 * - Master GainNode + AnalyserNode for real-time 64-bin FFT aura reactivity
 * - Media Session API integration for hardware/OS media keys
 */
class WebAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private fftData: Uint8Array<ArrayBuffer> | null = null;

  private deckA: HTMLAudioElement | null = null;
  private deckB: HTMLAudioElement | null = null;
  private deckAGain: GainNode | null = null;
  private deckBGain: GainNode | null = null;
  private activeDeck: 'A' | 'B' = 'A';

  private currentTrack: Track | null = null;
  private currentAudioUrl = '';
  private crossfadeTriggeredForTrackId: string | null = null;
  private isPlayingState = false;
  private volumeState = 0.8;
  private isMutedState = false;
  private playbackRateState = 1;
  private eqSettings: EqualizerSettings | null = null;

  private callbacks: EngineCallbacks | null = null;

  init(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    if (typeof window === 'undefined') return;

    if (!this.deckA) {
      this.deckA = new Audio();
      this.deckA.crossOrigin = 'anonymous';
      this.deckA.preload = 'auto';
      this.attachDeckListeners(this.deckA, 'A');
    }
    if (!this.deckB) {
      this.deckB = new Audio();
      this.deckB.crossOrigin = 'anonymous';
      this.deckB.preload = 'auto';
      this.attachDeckListeners(this.deckB, 'B');
    }

    this.setupMediaSession();
  }

  private ensureAudioGraph() {
    if (typeof window === 'undefined') return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.82;
    this.fftData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.25;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.isMutedState ? 0 : this.volumeState;

    // 10-band peaking EQ
    this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = this.ctx!.createBiquadFilter();
      filter.type =
        idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = 1.2;
      filter.gain.value = 0;
      return filter;
    });

    // Wire EQ chain -> compressor -> analyser -> masterGain -> destination
    for (let i = 0; i < this.eqFilters.length - 1; i += 1) {
      this.eqFilters[i].connect(this.eqFilters[i + 1]);
    }
    const lastEq = this.eqFilters[this.eqFilters.length - 1];
    lastEq.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // Connect decks
    this.deckAGain = this.ctx.createGain();
    this.deckBGain = this.ctx.createGain();
    this.deckAGain.gain.value = 1;
    this.deckBGain.gain.value = 0;

    if (this.deckA) {
      const srcA = this.ctx.createMediaElementSource(this.deckA);
      srcA.connect(this.deckAGain);
      this.deckAGain.connect(this.eqFilters[0]);
    }
    if (this.deckB) {
      const srcB = this.ctx.createMediaElementSource(this.deckB);
      srcB.connect(this.deckBGain);
      this.deckBGain.connect(this.eqFilters[0]);
    }

    if (this.eqSettings) {
      this.applyEqualizer(this.eqSettings);
    }
  }

  private attachDeckListeners(audio: HTMLAudioElement, deckId: 'A' | 'B') {
    audio.addEventListener('timeupdate', () => {
      if (this.activeDeck !== deckId) return;
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : this.currentTrack?.duration || 30;
      this.callbacks?.onTimeUpdate(audio.currentTime, dur);

      if (
        this.isPlayingState &&
        this.currentTrack &&
        this.crossfadeTriggeredForTrackId !== this.currentTrack.id &&
        Number.isFinite(dur) &&
        dur > 10
      ) {
        const effectiveCrossfade = computeEffectiveCrossfade(
          this.eqSettings?.crossfadeSeconds ?? 0,
          dur,
          Boolean(this.eqSettings?.allowShortCrossfade)
        );
        const remaining = dur - audio.currentTime;
        if (effectiveCrossfade > 0.4 && remaining <= effectiveCrossfade && remaining > 0.2) {
          this.crossfadeTriggeredForTrackId = this.currentTrack.id;
          this.callbacks?.onCrossfadeNext?.();
        }
      }
    });

    audio.addEventListener('ended', () => {
      if (this.activeDeck !== deckId) return;
      this.callbacks?.onEnded();
    });

    audio.addEventListener('error', () => {
      if (this.activeDeck !== deckId || !this.isPlayingState || !audio.getAttribute('src')) return;
      this.callbacks?.onStreamError?.(this.currentTrack);
    });
  }

  private resolvePlayableUrl(track: Track): string {
    if (!track.audioUrl) return '';
    if (
      track.audioUrl.startsWith('blob:') ||
      track.audioUrl.startsWith('data:') ||
      track.audioUrl.startsWith('/api/')
    ) {
      return track.audioUrl;
    }
    return `/api/audio-proxy?url=${encodeURIComponent(track.audioUrl)}`;
  }

  async loadAndPlay(
    track: Track,
    shouldPlay: boolean,
    seekSeconds = 0,
    options?: { immediateCut?: boolean }
  ) {
    const playableUrl = this.resolvePlayableUrl(track);
    const isSameStream =
      this.currentTrack?.id === track.id && this.currentAudioUrl === playableUrl;
    if (!isSameStream) {
      this.crossfadeTriggeredForTrackId = null;
    }
    this.currentTrack = track;
    this.currentAudioUrl = playableUrl;
    this.updateMediaSessionMetadata(track);

    if (shouldPlay) {
      this.ensureAudioGraph();
    }

    if (isSameStream) {
      const activeEl = this.activeDeck === 'A' ? this.deckA : this.deckB;
      if (activeEl && activeEl.src) {
        if (seekSeconds > 0) activeEl.currentTime = seekSeconds;
        activeEl.playbackRate = this.playbackRateState;
        if (shouldPlay) {
          this.isPlayingState = true;
          try {
            await activeEl.play();
          } catch (err) {
            const name = (err as { name?: string } | null)?.name;
            if (name !== 'AbortError') {
              this.callbacks?.onStreamError?.(track);
            }
          }
        } else {
          this.isPlayingState = false;
          activeEl.pause();
        }
        return;
      }
    }

    if (!playableUrl) {
      this.isPlayingState = false;
      if (shouldPlay) {
        this.callbacks?.onStreamError?.(track);
      }
      return;
    }

    const crossfadeSec = options?.immediateCut ? 0 : (this.eqSettings?.crossfadeSeconds ?? 0);
    const prevDeck = this.activeDeck;
    const nextDeck: 'A' | 'B' = prevDeck === 'A' ? 'B' : 'A';
    const nextEl = nextDeck === 'A' ? this.deckA : this.deckB;
    const prevEl = prevDeck === 'A' ? this.deckA : this.deckB;
    const nextGain = nextDeck === 'A' ? this.deckAGain : this.deckBGain;
    const prevGain = prevDeck === 'A' ? this.deckAGain : this.deckBGain;

    if (!nextEl) return;

    const prevDur =
      prevEl && Number.isFinite(prevEl.duration) && prevEl.duration > 0
        ? prevEl.duration
        : track.duration || 0;
    const effectiveCrossfade = options?.immediateCut
      ? 0
      : computeEffectiveCrossfade(
          crossfadeSec,
          prevDur,
          Boolean(this.eqSettings?.allowShortCrossfade)
        );

    this.activeDeck = nextDeck;
    nextEl.src = playableUrl;
    nextEl.playbackRate = this.playbackRateState;
    if (seekSeconds > 0) {
      nextEl.currentTime = seekSeconds;
    }

    if (this.ctx && nextGain && prevGain) {
      const now = this.ctx.currentTime;
      if (effectiveCrossfade > 0 && prevEl && !prevEl.paused) {
        const rampSec = Math.min(effectiveCrossfade, 4);
        nextGain.gain.cancelScheduledValues(now);
        nextGain.gain.setValueAtTime(0.001, now);
        nextGain.gain.linearRampToValueAtTime(1, now + rampSec);

        prevGain.gain.cancelScheduledValues(now);
        prevGain.gain.setValueAtTime(prevGain.gain.value, now);
        prevGain.gain.linearRampToValueAtTime(0, now + rampSec);
        window.setTimeout(() => {
          if (this.activeDeck !== prevDeck) prevEl.pause();
        }, rampSec * 1000 + 60);
      } else {
        nextGain.gain.setValueAtTime(1, now);
        prevGain.gain.setValueAtTime(0, now);
        prevEl?.pause();
      }
    } else {
      prevEl?.pause();
    }

    if (shouldPlay) {
      this.isPlayingState = true;
      try {
        await nextEl.play();
      } catch (err) {
        // Ignore AbortError caused by rapid track switching / resolving
        const name = (err as { name?: string } | null)?.name;
        if (name !== 'AbortError') {
          this.callbacks?.onStreamError?.(track);
        }
      }
    } else {
      this.isPlayingState = false;
      nextEl.pause();
    }
  }

  pause() {
    this.isPlayingState = false;
    this.deckA?.pause();
    this.deckB?.pause();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
  }

  async resume() {
    this.ensureAudioGraph();
    this.isPlayingState = true;
    const el = this.activeDeck === 'A' ? this.deckA : this.deckB;
    if (el && el.src && this.currentAudioUrl) {
      try {
        await el.play();
      } catch (err) {
        const name = (err as { name?: string } | null)?.name;
        if (name !== 'AbortError') {
          this.callbacks?.onStreamError?.(this.currentTrack);
        }
      }
    } else if (this.currentTrack && this.currentTrack.audioUrl) {
      await this.loadAndPlay(this.currentTrack, true);
    } else if (this.currentTrack) {
      this.callbacks?.onStreamError?.(this.currentTrack);
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
  }

  seek(seconds: number) {
    const clamped = Math.max(0, seconds);
    const el = this.activeDeck === 'A' ? this.deckA : this.deckB;
    if (el && Number.isFinite(el.duration)) {
      el.currentTime = Math.min(clamped, el.duration);
      this.callbacks?.onTimeUpdate(el.currentTime, el.duration);
    }
  }

  setVolume(volume: number, muted: boolean) {
    this.volumeState = volume;
    this.isMutedState = muted;
    const gainVal = muted ? 0 : volume;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(gainVal, this.ctx.currentTime, 0.02);
    }
    if (this.deckA) this.deckA.volume = this.ctx ? 1 : gainVal;
    if (this.deckB) this.deckB.volume = this.ctx ? 1 : gainVal;
  }

  setPlaybackRate(rate: number) {
    this.playbackRateState = rate;
    if (this.deckA) this.deckA.playbackRate = rate;
    if (this.deckB) this.deckB.playbackRate = rate;
  }

  applyEqualizer(settings: EqualizerSettings) {
    this.eqSettings = settings;
    if (!this.ctx || this.eqFilters.length === 0) return;

    const now = this.ctx.currentTime;
    this.eqFilters.forEach((filter, idx) => {
      const targetGain = settings.enabled ? (settings.bands[idx] ?? 0) : 0;
      filter.gain.setTargetAtTime(targetGain, now, 0.03);
    });

    if (this.compressor) {
      this.compressor.ratio.setTargetAtTime(settings.normalizeVolume ? 4 : 1, now, 0.05);
      this.compressor.threshold.setTargetAtTime(settings.normalizeVolume ? -18 : 0, now, 0.05);
    }
  }

  /** Returns normalized [bass, mid, energy] in 0..1 from real FFT AnalyserNode */
  sampleAudioEnergy(): { bass: number; mid: number; energy: number } {
    if (!this.isPlayingState) {
      return { bass: 0.08, mid: 0.06, energy: 0.07 };
    }
    if (!this.analyser || !this.fftData) {
      const t = performance.now() * 0.003;
      return {
        bass: 0.35 + 0.15 * Math.sin(t),
        mid: 0.3 + 0.12 * Math.cos(t * 1.3),
        energy: 0.33,
      };
    }

    this.analyser.getByteFrequencyData(this.fftData);
    const len = this.fftData.length;
    if (len === 0) return { bass: 0.1, mid: 0.1, energy: 0.1 };

    let bassSum = 0;
    let midSum = 0;
    let totalSum = 0;
    const bassEnd = Math.max(4, Math.floor(len * 0.16));
    const midEnd = Math.max(bassEnd + 4, Math.floor(len * 0.55));

    for (let i = 0; i < len; i += 1) {
      const val = this.fftData[i] / 255;
      totalSum += val;
      if (i < bassEnd) bassSum += val;
      else if (i < midEnd) midSum += val;
    }

    return {
      bass: bassSum / bassEnd,
      mid: midSum / Math.max(1, midEnd - bassEnd),
      energy: totalSum / len,
    };
  }

  private setupMediaSession() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', () => {
      void this.resume();
      this.callbacks?.onTogglePlay(true);
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      this.pause();
      this.callbacks?.onTogglePlay(false);
    });
    navigator.mediaSession.setActionHandler('previoustrack', () => this.callbacks?.onPrev());
    navigator.mediaSession.setActionHandler('nexttrack', () => this.callbacks?.onNext());
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        this.seek(details.seekTime);
      }
    });
  }

  private updateMediaSessionMetadata(track: Track) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const rawCover = track.coverUrl || '';
    const coverSrc =
      rawCover && !rawCover.startsWith('data:image/svg')
        ? /^https?:\/\//i.test(rawCover)
          ? `/api/cover-proxy?url=${encodeURIComponent(rawCover)}`
          : rawCover
        : '';
    const artwork = coverSrc
      ? [{ src: coverSrc, sizes: '512x512', type: 'image/jpeg' }]
      : [];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || 'Sutemi Музыка',
      artwork,
    });
  }
}

export const audioEngine = new WebAudioEngine();
