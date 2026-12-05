import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDuration,
  parseLrc,
  findActiveLyricIndex,
  exportPlaylistToM3U8,
  buildWaveQueryString,
  buildWaveSeedList,
  describeWaveSettings,
} from './formatters';
import { parseId3v2Tags, cleanTrackFilename } from './audioMetadata';
import { parseItunesDuration, parsePodcastRss } from './rssParser';
import { extractPaletteFromTrack } from './coverArt';
import { resolveWheelTargetIndex } from './wheelMath';
import {
  adaptQueueToRotorFeedback,
  createRotorSessionState,
  getRotorWaveParams,
  mapSettingsToRotorParams,
  mapWaveToStationId,
  recordRotorFeedback,
  shouldTriggerRotorRebatch,
} from './rotorEngine';
import type { Playlist, Track, WavePreset, WaveSettings } from '../types/music';

test('formatDuration formats mm:ss and hh:mm:ss correctly', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(150), '02:30');
  assert.equal(formatDuration(3665), '1:01:05');
  assert.equal(formatDuration(-5), '00:00');
});

test('parseLrc and findActiveLyricIndex parse timestamps and locate current line', () => {
  const sample = `
[00:10.50] Первая строчка
[00:22.00] Вторая строчка
[01:05.25] Третья строчка
  `;
  const lines = parseLrc(sample);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].text, 'Первая строчка');
  assert.ok(Math.abs(lines[0].time - 10.5) < 0.01);
  assert.equal(findActiveLyricIndex(lines, 5), -1);
  assert.equal(findActiveLyricIndex(lines, 12), 0);
  assert.equal(findActiveLyricIndex(lines, 25), 1);
  assert.equal(findActiveLyricIndex(lines, 70), 2);
});

test('exportPlaylistToM3U8 generates valid EXTM3U content', () => {
  const playlist: Playlist = {
    id: 'pl-1',
    title: 'Ночной вайб',
    coverUrl: '',
    trackIds: ['t1'],
    createdAt: 1,
    updatedAt: 1,
  };
  const tracks: Track[] = [
    {
      id: 't1',
      title: 'Лампочки',
      artist: 'ARTIK & ASTI',
      duration: 204,
      coverUrl: '',
      audioUrl: 'https://example.com/1.mp3',
      source: 'seed',
    },
  ];
  const m3u = exportPlaylistToM3U8(playlist, tracks);
  assert.ok(m3u.includes('#EXTM3U'));
  assert.ok(m3u.includes('#PLAYLIST:Ночной вайб'));
  assert.ok(m3u.includes('#EXTINF:204,ARTIK & ASTI - Лампочки'));
});

test('buildWaveQueryString and describeWaveSettings reflect wave filters', () => {
  const wave: WavePreset = {
    id: 'wave-rock',
    title: 'Е-е-е, рок!',
    iconType: 'rock',
    searchQuery: 'rock',
    colors: ['#000', '#111', '#222'],
  };
  const settings: WaveSettings = {
    activity: 'road',
    character: 'popular',
    mood: 'energetic',
    language: 'russian',
  };
  const q = buildWaveQueryString(wave, settings);
  assert.ok(q.includes('rock'));
  assert.ok(q.includes('russian'));
  const desc = describeWaveSettings(settings);
  assert.equal(desc, 'В дороге · Популярное · Энергичное · Русский');
});

test('parseId3v2Tags extracts TIT2 and TPE1 from ID3v2.3 buffer', () => {
  const titleBytes = new TextEncoder().encode('\x03Night Track');
  const artistBytes = new TextEncoder().encode('\x03Synth Artist');

  const frame1Size = titleBytes.length;
  const frame2Size = artistBytes.length;
  const totalBody = 10 + frame1Size + 10 + frame2Size;

  const buf = new Uint8Array(10 + totalBody);
  // ID3v2.3 header
  buf.set([0x49, 0x44, 0x33, 0x03, 0x00, 0x00], 0);
  buf[6] = (totalBody >> 21) & 0x7f;
  buf[7] = (totalBody >> 14) & 0x7f;
  buf[8] = (totalBody >> 7) & 0x7f;
  buf[9] = totalBody & 0x7f;

  let offset = 10;
  // TIT2
  buf.set([0x54, 0x49, 0x54, 0x32, 0, 0, 0, frame1Size, 0, 0], offset);
  offset += 10;
  buf.set(titleBytes, offset);
  offset += frame1Size;

  // TPE1
  buf.set([0x54, 0x50, 0x45, 0x31, 0, 0, 0, frame2Size, 0, 0], offset);
  offset += 10;
  buf.set(artistBytes, offset);

  const tags = parseId3v2Tags(buf.buffer);
  assert.equal(tags.title, 'Night Track');
  assert.equal(tags.artist, 'Synth Artist');
});

test('cleanTrackFilename splits Artist - Title cleanly', () => {
  const parsed = cleanTrackFilename('Дайте танк (!) - Утро.flac');
  assert.equal(parsed.artist, 'Дайте танк (!)');
  assert.equal(parsed.title, 'Утро');
});

test('parsePodcastRss parses RSS feed items and durations', () => {
  assert.equal(parseItunesDuration('01:15:30'), 4530);
  assert.equal(parseItunesDuration('42:10'), 2530);
  assert.equal(parseItunesDuration('180'), 180);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
      <channel>
        <title>Тестовый Подкаст</title>
        <description>Описание шоу</description>
        <itunes:image href="https://example.com/cover.jpg" />
        <item>
          <title>Выпуск 1: Звук</title>
          <guid>ep-1</guid>
          <enclosure url="https://example.com/ep1.mp3" type="audio/mpeg" />
          <itunes:duration>25:10</itunes:duration>
          <pubDate>Mon, 10 Nov 2026 10:00:00 GMT</pubDate>
        </item>
      </channel>
    </rss>`;
  const parsed = parsePodcastRss(xml);
  assert.equal(parsed.title, 'Тестовый Подкаст');
  assert.equal(parsed.episodes.length, 1);
  assert.equal(parsed.episodes[0].title, 'Выпуск 1: Звук');
  assert.equal(parsed.episodes[0].duration, 1510);
  assert.equal(parsed.episodes[0].audioUrl, 'https://example.com/ep1.mp3');
});

test('extractPaletteFromTrack returns deterministic 3-color palette', () => {
  const p1 = extractPaletteFromTrack('Лампочки', 'ARTIK & ASTI');
  const p2 = extractPaletteFromTrack('Лампочки', 'ARTIK & ASTI');
  assert.deepEqual(p1, p2);
  assert.equal(p1.length, 3);
});

import { computeArcDx, computeWheelLayout, wrapCircularOffset } from './wheelMath';

test('wheelMath computes C-arc horizontal offsets and circular wrap cleanly', () => {
  assert.equal(computeArcDx(0, 720), 0);
  const dx1 = computeArcDx(118, 720);
  const dx2 = computeArcDx(236, 720);
  assert.ok(dx1 > 5 && dx1 < 15);
  assert.ok(dx2 > dx1 * 3);

  assert.equal(wrapCircularOffset(0, 0, 10), 0);
  assert.equal(wrapCircularOffset(9, 0, 10), -1);
  assert.equal(wrapCircularOffset(0, 9, 10), 1);

  const layout = computeWheelLayout(10, 0, 118, 720);
  assert.equal(layout[0].dx, 0);
  assert.equal(layout[0].opacity, 1);
  assert.ok(layout[1].dx > 0);
  assert.ok(layout[1].opacity < 1);
});

import {
  BOUNDED_RANGE_CHUNK_SIZE,
  computeBoundedUpstreamChunkRange,
  computeEffectiveCrossfade,
  computeLruEvictions,
  extractPrimaryArtist,
  filterWaveBatch,
  hasNonStudioStopWords,
  interleaveDiverseTracks,
  isGoogleVideoUrl,
  isValidArtistWikiArticle,
  normalizeTrackKey,
  parseContentRangeHeader,
  parseHttpRangeHeader,
  parseIso8601Duration,
  parseRequestedRangeWindow,
  parseYouTubeVideoId,
  scoreAudiusOriginalCandidate,
  scoreSoundCloudCandidate,
  scoreTrackMatch,
  scoreYouTubeStudioCandidate,
  transliterateToLatin,
} from './playbackMath';
import { decryptDesEcbBase64, encryptDesEcbBase64 } from './desEcb';

test('computeEffectiveCrossfade prevents early cutoffs on short tracks and clamps to 15%', () => {
  assert.equal(computeEffectiveCrossfade(4, 30, false), 0);
  assert.equal(computeEffectiveCrossfade(8, 30, true), 4.5);
  assert.equal(computeEffectiveCrossfade(6, 200, false), 6);
  assert.equal(computeEffectiveCrossfade(12, 40, false), 6);
});

test('parseIso8601Duration and parseYouTubeVideoId parse valid YouTube formats', () => {
  assert.equal(parseIso8601Duration('PT3M42S'), 222);
  assert.equal(parseIso8601Duration('PT1H02M05S'), 3725);
  assert.equal(parseIso8601Duration('PT45S'), 45);

  assert.equal(parseYouTubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://music.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeVideoId('https://example.com/not-youtube'), null);
});

test('scoreTrackMatch and normalizeTrackKey match artist/title cleanly', () => {
  assert.equal(normalizeTrackKey('ARTIK & ASTI', 'Лампочки (feat. Demo)'), 'artik::лампочки');
  const exact = scoreTrackMatch('Дайте танк (!)', 'Утро', 'Дайте танк (!)', 'Утро', 190);
  const mismatch = scoreTrackMatch('Дайте танк (!)', 'Утро', 'Other Band', 'Completely Different', 190);
  assert.ok(exact >= 90);
  assert.ok(mismatch < 30);
});

test('parseHttpRangeHeader parses byte ranges accurately', () => {
  assert.deepEqual(parseHttpRangeHeader('bytes=0-1023', 10000), { start: 0, end: 1023 });
  assert.deepEqual(parseHttpRangeHeader('bytes=500-', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseHttpRangeHeader('bytes=-200', 1000), { start: 800, end: 999 });
  assert.equal(parseHttpRangeHeader('bytes=2000-3000', 1000), null);
});

test('scoreYouTubeStudioCandidate prefers studio audio topic over live/concert versions', () => {
  const studioScore = scoreYouTubeStudioCandidate({
    targetArtist: 'Дайте танк (!)',
    targetTitle: 'Утро',
    expectedDurationSec: 185,
    candidateTitle: 'Утро (Official Audio)',
    candidateChannel: 'Дайте танк (!) - Topic',
    candidateDurationSec: 186,
  });
  const liveScore = scoreYouTubeStudioCandidate({
    targetArtist: 'Дайте танк (!)',
    targetTitle: 'Утро',
    expectedDurationSec: 185,
    candidateTitle: 'Дайте танк (!) - Утро (Live Concert 2025)',
    candidateChannel: 'Fan Channel',
    candidateDurationSec: 340,
  });
  assert.ok(studioScore > liveScore + 40);

  const translitStudio = scoreYouTubeStudioCandidate({
    targetArtist: 'ARTIK & ASTI',
    targetTitle: 'Лампочки',
    expectedDurationSec: 196,
    candidateTitle: 'Lampochki',
    candidateChannel: 'ARTIK & ASTI',
    candidateDurationSec: 196,
  });
  const wrongArtist = scoreYouTubeStudioCandidate({
    targetArtist: 'ARTIK & ASTI',
    targetTitle: 'Лампочки',
    expectedDurationSec: 196,
    candidateTitle: 'До лампочки',
    candidateChannel: 'Maestro Barsik',
    candidateDurationSec: 208,
  });
  assert.ok(translitStudio > wrongArtist + 40);
});

import { shouldUseLightHeroText } from './coverColor';

test('computeLruEvictions evicts oldest accessed entries beyond maxBytes', () => {
  const result = computeLruEvictions(
    [
      { key: 'old', sizeBytes: 500, lastAccessedAt: 10 },
      { key: 'mid', sizeBytes: 600, lastAccessedAt: 20 },
      { key: 'new', sizeBytes: 500, lastAccessedAt: 30 },
    ],
    1150
  );
  assert.deepEqual(
    result.keep.map((x) => x.key),
    ['new', 'mid']
  );
  assert.deepEqual(
    result.evict.map((x) => x.key),
    ['old']
  );
});

test('shouldUseLightHeroText switches to white on warm yellow/bright palettes and keeps yellow on cool/dark palettes', () => {
  assert.equal(shouldUseLightHeroText(['#4F6C9B', '#7C3AED', '#1E3A8A']), false);
  assert.equal(shouldUseLightHeroText(['#065F46', '#10B981', '#064E3B']), false);
  assert.equal(shouldUseLightHeroText(['#FFE000', '#F59E0B', '#FDE047']), true);
  assert.equal(shouldUseLightHeroText(['#FACC15', '#FB923C', '#EA580C']), true);
});

test('interleaveDiverseTracks spreads artists so the same primary artist does not play consecutively', () => {
  const input = [
    { id: '1', artist: 'Artist A', title: 'Track 1' },
    { id: '2', artist: 'Artist A', title: 'Track 2' },
    { id: '3', artist: 'Artist A', title: 'Track 3' },
    { id: '4', artist: 'Artist B', title: 'Track 4' },
    { id: '5', artist: 'Artist C', title: 'Track 5' },
  ];
  const result = interleaveDiverseTracks(input);
  assert.equal(result.length, 5);
  for (let i = 1; i < result.length; i += 1) {
    assert.notEqual(
      extractPrimaryArtist(result[i].artist),
      extractPrimaryArtist(result[i - 1].artist)
    );
  }
});

test('filterWaveBatch removes disliked and excluded tracks while preserving minimum diverse pool', () => {
  const tracks = [
    { id: 't1', artist: 'Artist A', title: 'Played Song' },
    { id: 't2', artist: 'Artist B', title: 'Disliked Song' },
    { id: 't3', artist: 'Artist C', title: 'Fresh Song 1' },
    { id: 't4', artist: 'Artist D', title: 'Fresh Song 2' },
    { id: 't5', artist: 'Artist C', title: 'Fresh Song 1' }, // duplicate norm key
  ];
  const excludeKeys = new Set(['artist a::played song']);
  const filtered = filterWaveBatch(tracks, {
    dislikedIds: ['t2'],
    excludeKeys,
    minDesired: 2,
  });
  assert.deepEqual(
    filtered.map((t) => t.id),
    ['t3', 't4']
  );
});

test('buildWaveSeedList blends user artists and supplements with discovery tags when likes < 5', () => {
  const wave: WavePreset = {
    id: 'my-wave',
    title: 'Моя волна',
    iconType: 'rock',
    searchQuery: '',
    colors: ['#FFE000', '#FF6B00', '#1E1B4B'],
  };
  const settings: WaveSettings = {
    activity: 'any',
    character: 'any',
    mood: 'any',
    language: 'russian',
  };
  const seeds = buildWaveSeedList(wave, settings, ['Zivert'], ['Дайте танк (!)']);
  assert.ok(seeds.length >= 5);
  assert.ok(seeds.includes('Zivert'));
  assert.ok(seeds.includes('Дайте танк (!)'));
});

test('scoreSoundCloudCandidate parses Artist - Title uploads, third-party channels, and transliteration', () => {
  const fullOriginal = scoreSoundCloudCandidate({
    targetArtist: 'madk1d',
    targetTitle: 'ДИНАСТИЯ',
    expectedDurationSec: 165,
    candidateTitle: 'madk1d - ДИНАСТИЯ',
    candidateUploader: 'Russian Underground Archive',
    candidateDurationSec: 164,
  });
  const thirdPartyUpload = scoreSoundCloudCandidate({
    targetArtist: 'MORGENSHTERN',
    targetTitle: 'Cadillac',
    expectedDurationSec: 176,
    candidateTitle: 'MORGENSHTERN - Cadillac',
    candidateUploader: 'Music Top',
    candidateDurationSec: 176,
  });
  const noDashThirdParty = scoreSoundCloudCandidate({
    targetArtist: 'MORGENSHTERN',
    targetTitle: 'Cadillac',
    expectedDurationSec: 176,
    candidateTitle: 'MORGENSHTERN Cadillac (Official Audio)',
    candidateUploader: 'Music Top',
    candidateDurationSec: 176,
  });
  const wrongArtist = scoreSoundCloudCandidate({
    targetArtist: 'MORGENSHTERN',
    targetTitle: 'Cadillac',
    expectedDurationSec: 176,
    candidateTitle: 'Other Rapper - Cadillac',
    candidateUploader: 'Music Top',
    candidateDurationSec: 176,
  });
  const slowedRemix = scoreSoundCloudCandidate({
    targetArtist: 'madk1d',
    targetTitle: 'ДИНАСТИЯ',
    expectedDurationSec: 165,
    candidateTitle: 'madk1d - ДИНАСТИЯ (slowed + reverb remix)',
    candidateUploader: 'Slowed Edits',
    candidateDurationSec: 195,
  });
  const snip30 = scoreSoundCloudCandidate({
    targetArtist: 'madk1d',
    targetTitle: 'ДИНАСТИЯ',
    expectedDurationSec: 165,
    candidateTitle: 'madk1d - ДИНАСТИЯ',
    candidateUploader: 'madk1d',
    candidateDurationSec: 30,
  });

  assert.ok(fullOriginal >= 70);
  assert.ok(thirdPartyUpload >= 80);
  assert.ok(noDashThirdParty >= 75);
  assert.equal(wrongArtist, 0);
  assert.ok(fullOriginal > slowedRemix + 25);
  assert.equal(snip30, 0);
  assert.equal(transliterateToLatin('Дайте танк'), 'dayte tank');
});

test('decryptDesEcbBase64 decrypts JioSaavn DES-ECB URLs accurately without OpenSSL legacy', () => {
  const sampleUrl = 'https://aac.saavncdn.com/527/2d4b8c3f9a1e0b77c8e9123456789abc_96.mp4';
  const encrypted = encryptDesEcbBase64(sampleUrl, '38346591');
  assert.equal(decryptDesEcbBase64(encrypted, '38346591'), sampleUrl);

  const fixedVector = encryptDesEcbBase64('01234567', '38346591');
  assert.equal(fixedVector, 'vCyu7G5SwsQYFOzGrFvJ/w==');
  assert.equal(decryptDesEcbBase64('vCyu7G5SwsQYFOzGrFvJ/w==', '38346591'), '01234567');

  const realJioSaavnCipher =
    'ID2ieOjCrwfgWvL5sXl4B1ImC5QfbsDy/iOvjXKR8iCEOW2dguAy/Okl33cFPMTIXjkcukbzmO5O2dk63ArxPxw7tS9a8Gtq';
  assert.equal(
    decryptDesEcbBase64(realJioSaavnCipher, '38346591'),
    'https://aac.saavncdn.com/591/a686dd17fadc77e239a13d1e3e95a1bc_96.mp4'
  );
});

test('bounded Range helpers split open-ended googlevideo ranges into <= 1 MiB chunks', () => {
  assert.equal(
    isGoogleVideoUrl('https://rr3---sn-4g5e6nsz.googlevideo.com/videoplayback?itag=140'),
    true
  );
  assert.equal(isGoogleVideoUrl('https://cf-media.sndcdn.com/track.mp3'), false);

  const openEnded = parseRequestedRangeWindow('bytes=0-');
  assert.equal(openEnded.isRangeRequest, true);
  assert.equal(openEnded.start, 0);
  assert.equal(openEnded.end, undefined);

  const firstChunk = computeBoundedUpstreamChunkRange(openEnded.start, openEnded.end, 3500000);
  assert.deepEqual(firstChunk, { start: 0, end: BOUNDED_RANGE_CHUNK_SIZE - 1 });

  const lastChunk = computeBoundedUpstreamChunkRange(3145728, undefined, 3500000);
  assert.deepEqual(lastChunk, { start: 3145728, end: 3499999 });

  const cr = parseContentRangeHeader('bytes 0-1048575/3500000');
  assert.deepEqual(cr, { start: 0, end: 1048575, total: 3500000 });
});

test('scoreAudiusOriginalCandidate rejects third-party cover channels, remixes, and short snippets', () => {
  assert.equal(
    scoreAudiusOriginalCandidate({
      targetArtist: 'Michael Jackson',
      targetTitle: 'Billie Jean',
      expectedDurationSec: 294,
      candidateArtist: 'Maximum Hit Music',
      candidateTitle: 'Michael Jackson — Billie Jean',
      candidateDurationSec: 294,
    }),
    0
  );

  assert.equal(
    scoreAudiusOriginalCandidate({
      targetArtist: 'Michael Jackson',
      targetTitle: 'Billie Jean',
      expectedDurationSec: 294,
      candidateArtist: 'Michael Jackson',
      candidateTitle: 'Billie Jean (Katar Edit)',
      candidateDurationSec: 290,
    }),
    0
  );

  assert.equal(
    scoreAudiusOriginalCandidate({
      targetArtist: 'Adele',
      targetTitle: 'Easy On Me',
      expectedDurationSec: 224,
      candidateArtist: 'Adele',
      candidateTitle: 'Easy On Me',
      candidateDurationSec: 30,
    }),
    0
  );

  const validOriginal = scoreAudiusOriginalCandidate({
    targetArtist: 'Adele',
    targetTitle: 'Easy On Me',
    expectedDurationSec: 224,
    candidateArtist: 'Adele',
    candidateTitle: 'Easy On Me',
    candidateDurationSec: 224,
  });
  assert.ok(validOriginal >= 85);
});

test('isValidArtistWikiArticle rejects fuzzy street/chemical mismatches and accepts musicians', () => {
  assert.equal(
    isValidArtistWikiArticle(
      'Kattysound',
      'Kattesundet',
      'Kattesundet is a street in the Old Town of Copenhagen.',
      'opensearch'
    ),
    false
  );

  assert.equal(
    isValidArtistWikiArticle(
      'Платина',
      'Платина',
      'Платина (Pt) — химический элемент 10-й группы периодической системы.',
      'direct'
    ),
    false
  );

  assert.equal(
    isValidArtistWikiArticle(
      'Платина',
      'Платина (рэпер)',
      'Платина (настоящее имя — Роберт Плаудис) — латвийский и российский рэпер и музыкальный исполнитель.',
      'direct'
    ),
    true
  );

  assert.equal(
    isValidArtistWikiArticle(
      'Adele',
      'Adele',
      'Adele Laurie Blue Adkins is an English singer and songwriter.',
      'direct'
    ),
    true
  );
});

test('hasNonStudioStopWords flags remix/slowed/type beat/minus and allows clean titles', () => {
  assert.equal(hasNonStudioStopWords('Круэлла - Маленькие сисечки'), false);
  assert.equal(hasNonStudioStopWords('madk1d - ДИНАСТИЯ (Official Audio)'), false);
  assert.equal(hasNonStudioStopWords('Ice Cube - It Was A Good Day (type beat)'), true);
  assert.equal(hasNonStudioStopWords('Круэлла - Маленькие сисечки (slowed + reverb)'), true);
  assert.equal(hasNonStudioStopWords('Круэлла - Маленькие сисечки (минус)'), true);
});

test('scoreSoundCloudCandidate promotes Russian fan reuploads > 55s even with random uploader', () => {
  const fanReupload = scoreSoundCloudCandidate({
    targetArtist: 'Круэлла',
    targetTitle: 'Маленькие сисечки',
    expectedDurationSec: 158,
    candidateTitle: 'Круэлла — Маленькие сисечки (полная версия)',
    candidateUploader: 'user-84920193',
    candidateDurationSec: 159,
  });
  const remixReupload = scoreSoundCloudCandidate({
    targetArtist: 'Круэлла',
    targetTitle: 'Маленькие сисечки',
    expectedDurationSec: 158,
    candidateTitle: 'Круэлла — Маленькие сисечки (speed up remix)',
    candidateUploader: 'Nightcore Hub',
    candidateDurationSec: 130,
  });
  assert.ok(fanReupload >= 92, `Expected >= 92, got ${fanReupload}`);
  assert.ok(fanReupload > remixReupload + 30);
});

import {
  ClientBreaker,
  cleanWikiExtract,
  isNonMusicNoiseTrack,
  isResolvableWaveTrack,
  isTrackReadyForInstantPlayback,
  parseNetscapeCookies,
  parsePipeOrCommaList,
  pickFastPlaybackWinner,
  prioritizeReadyWaveTracks,
  upgradeArtworkUrl,
} from './playbackMath';
import {
  mergeLibrarySnapshots,
  repairTrackWithLocalMap,
  sanitizeTrackForPersistence,
} from './libraryMerge';
import { computeSapisidHash } from '../server/innertubeService';

test('parsePipeOrCommaList splits ||-delimited items without breaking artist names containing commas', () => {
  assert.deepEqual(
    parsePipeOrCommaList('Дайте танк (!)||MORGENSHTERN, Lil Pump||ARTIK & ASTI'),
    ['Дайте танк (!)', 'MORGENSHTERN, Lil Pump', 'ARTIK & ASTI']
  );
  assert.deepEqual(parsePipeOrCommaList('artist one, artist two'), ['artist one', 'artist two']);
  assert.deepEqual(parsePipeOrCommaList('   '), []);
});

test('upgradeArtworkUrl upgrades YouTube/Google and Apple artwork URLs cleanly', () => {
  assert.equal(
    upgradeArtworkUrl('https://lh3.googleusercontent.com/abc123=w120-h120-l90-rj'),
    'https://lh3.googleusercontent.com/abc123=w600-h600-l90-rj'
  );
  assert.equal(
    upgradeArtworkUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg'),
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
  );
  assert.equal(
    upgradeArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/v4/cover/100x100bb.jpg'),
    'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/cover/600x600bb.jpg'
  );
});

test('parseNetscapeCookies and computeSapisidHash extract SAPISID and format deterministic SAPISIDHASH', () => {
  const netscape = [
    '# Netscape HTTP Cookie File',
    '.youtube.com\tTRUE\t/\tTRUE\t1800000000\tVISITOR_INFO1_LIVE\tabc123',
    '#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t1800000000\tSAPISID\tsecret_sapisid_val',
    '.example.com\tTRUE\t/\tFALSE\t1800000000\tIGNORED\t1',
  ].join('\n');

  const parsed = parseNetscapeCookies(netscape);
  assert.equal(parsed.sapisid, 'secret_sapisid_val');
  assert.ok(parsed.cookieHeader.includes('VISITOR_INFO1_LIVE=abc123'));
  assert.ok(parsed.cookieHeader.includes('SAPISID=secret_sapisid_val'));
  assert.equal(parsed.cookieHeader.includes('IGNORED=1'), false);

  const hash = computeSapisidHash('secret_sapisid_val', 'https://www.youtube.com', 1700000000);
  assert.match(hash, /^SAPISIDHASH 1700000000_[0-9a-f]{40}$/);
  assert.equal(
    hash,
    computeSapisidHash('secret_sapisid_val', 'https://www.youtube.com', 1700000000)
  );
});

test('ClientBreaker applies bounded per-client cooldown and ignores unplayable errors', () => {
  const breaker = new ClientBreaker(15_000, 30_000);
  const t0 = 1_000_000;

  // unplayable should never trip breaker
  breaker.recordFailure('ANDROID', 'unplayable', t0);
  assert.equal(breaker.isOpen('ANDROID', t0 + 1), false);

  // bot_or_403 trips 15s cooldown on ANDROID only, leaving TV open
  breaker.recordFailure('ANDROID', 'bot_or_403', t0);
  assert.equal(breaker.isOpen('ANDROID', t0 + 5_000), true);
  assert.equal(breaker.isOpen('TV', t0 + 5_000), false);
  assert.equal(breaker.isOpen('ANDROID', t0 + 16_000), false);

  // second failure caps at 30s and resets on success
  breaker.recordFailure('ANDROID', 'network', t0 + 20_000);
  assert.equal(breaker.isOpen('ANDROID', t0 + 49_000), true);
  breaker.recordSuccess('ANDROID');
  assert.equal(breaker.isOpen('ANDROID', t0 + 49_000), false);
});

test('libraryMerge sanitizes ephemeral URLs, repairs stale blob URLs, and merges client+server snapshots', () => {
  const ephemeralTrack: Track = {
    id: 'tr-1',
    title: 'Лампочки',
    artist: 'ARTIK & ASTI',
    duration: 204,
    coverUrl: 'https://example.com/c.jpg',
    audioUrl: '/api/audio/proxy-stream/xyz',
    source: 'deezer',
    resolvedSource: 'youtube',
  };

  const sanitized = sanitizeTrackForPersistence(ephemeralTrack);
  assert.equal(sanitized.audioUrl, '');
  assert.equal(sanitized.resolvedSource, undefined);

  const staleBlobTrack: Track = {
    id: 'local-42',
    title: 'Demo',
    artist: 'Local',
    duration: 120,
    coverUrl: '',
    audioUrl: 'blob:http://localhost:45731/old-uuid',
    source: 'local',
    resolvedSource: 'local',
  };
  assert.equal(
    repairTrackWithLocalMap(staleBlobTrack, { 'local-42': 'blob:http://localhost:45731/new-uuid' })
      .audioUrl,
    'blob:http://localhost:45731/new-uuid'
  );
  const clearedBlob = repairTrackWithLocalMap(staleBlobTrack, {});
  assert.equal(clearedBlob.audioUrl, '');
  assert.equal(clearedBlob.resolvedSource, undefined);

  const merged = mergeLibrarySnapshots(
    {
      likedTracks: [ephemeralTrack],
      playlists: [
        {
          id: 'pl-1',
          title: 'Local New',
          coverUrl: '',
          trackIds: ['tr-1'],
          tracks: [ephemeralTrack],
          createdAt: 10,
          updatedAt: 200,
        },
      ],
      dislikedIds: ['tr-1'],
    },
    {
      likedTracks: [
        {
          id: 'tr-2',
          title: 'Утро',
          artist: 'Дайте танк (!)',
          duration: 185,
          coverUrl: '',
          audioUrl: '',
          source: 'deezer',
        },
      ],
      playlists: [
        {
          id: 'pl-1',
          title: 'Server Old',
          coverUrl: '',
          trackIds: [],
          createdAt: 10,
          updatedAt: 100,
        },
      ],
      waveSettings: {
        activity: 'road',
        character: 'popular',
        mood: 'happy',
        language: 'russian',
        onlyFullTracksInWave: true,
      },
    }
  );

  assert.deepEqual(
    merged.likedTracks.map((t) => t.id),
    ['tr-1', 'tr-2']
  );
  assert.equal(merged.dislikedIds.includes('tr-1'), false);
  assert.equal(merged.playlists[0].title, 'Local New');
  assert.equal(merged.waveSettings?.activity, 'road');
});

test('cleanWikiExtract removes unexpanded Шаблон artifacts and repairs parentheses', () => {
  assert.equal(
    cleanWikiExtract(
      'Артём Игоревич Умрихин (более известен под псевдонимом Артик, Шаблон:Род.'
    ),
    'Артём Игоревич Умрихин (более известен под псевдонимом Артик)'
  );
  assert.equal(
    cleanWikiExtract('MORGENSHTERN (наст. имя — Алишер Тагирович, Шаблон:Род. 1998) — рэпер.'),
    'MORGENSHTERN (наст. имя — Алишер Тагирович) — рэпер.'
  );
  assert.equal(cleanWikiExtract('Простой текст без шаблонов.'), 'Простой текст без шаблонов.');
});

test('isResolvableWaveTrack retains YouTube Music tracks without audioUrl while excluding seeds', () => {
  assert.equal(
    isResolvableWaveTrack({ source: 'youtube', youtubeVideoId: 'dQw4w9WgXcQ', audioUrl: '' }),
    true
  );
  assert.equal(
    isResolvableWaveTrack({ source: 'deezer', audioUrl: '' }),
    true
  );
  assert.equal(
    isResolvableWaveTrack({ source: 'itunes', audioUrl: '' }),
    true
  );
  assert.equal(
    isResolvableWaveTrack({ source: 'soundcloud', audioUrl: 'https://example.com/sc.mp3' }),
    true
  );
  assert.equal(
    isResolvableWaveTrack({ source: 'seed', audioUrl: 'https://example.com/seed.mp3' }),
    false
  );
  assert.equal(
    isResolvableWaveTrack({ source: 'unknown', audioUrl: '' }),
    false
  );
});

test('isNonMusicNoiseTrack rejects skits and short promos while retaining real songs', () => {
  assert.equal(
    isNonMusicNoiseTrack({ title: 'SKIT OT @VSBATTLEVIDEO', duration: 47, explicitDuration: true }),
    true
  );
  assert.equal(
    isNonMusicNoiseTrack({ title: 'Интро (Teaser)', duration: 40, explicitDuration: true }),
    true
  );
  assert.equal(
    isNonMusicNoiseTrack({ title: 'Cadillac', duration: 176, explicitDuration: true }),
    false
  );
});

test('prioritizeReadyWaveTracks moves a ready full track of target artist to index 0', () => {
  const input = [
    {
      id: 'yt-unres',
      artist: 'MORGENSHTERN',
      title: 'B',
      source: 'youtube',
      audioUrl: '',
      duration: 182,
    },
    {
      id: 'sc-other',
      artist: 'Other Artist',
      title: 'Track',
      source: 'soundcloud',
      resolvedSource: 'soundcloud',
      audioUrl: '/api/soundcloud/stream/1',
      duration: 190,
    },
    {
      id: 'sc-target',
      artist: 'МОRGЕNSНТЕRN',
      title: 'ПОЙДЕТ',
      source: 'soundcloud',
      resolvedSource: 'soundcloud',
      audioUrl: '/api/soundcloud/stream/2',
      duration: 120,
    },
  ];
  assert.equal(isTrackReadyForInstantPlayback(input[0]), false);
  assert.equal(isTrackReadyForInstantPlayback(input[2]), true);
  const sorted = prioritizeReadyWaveTracks(input, 'MORGENSHTERN');
  assert.equal(sorted[0].id, 'sc-target');
});

test('pickFastPlaybackWinner does not wait 9.5s for YouTube when SoundCloud succeeds quickly, yet keeps YouTube priority on fast YT', async () => {
  type RaceHit = { resolvedSource: string; audioUrl: string };
  // Slow YouTube (> 500ms) + Fast SoundCloud (15ms) with 40ms grace -> picks SoundCloud rapidly
  const fastSc = await pickFastPlaybackWinner<RaceHit>({
    ytPromise: new Promise((resolve) => setTimeout(() => resolve({ resolvedSource: 'youtube', audioUrl: '/yt' }), 500)),
    fastFallbacks: [
      new Promise((resolve) => setTimeout(() => resolve({ resolvedSource: 'soundcloud', audioUrl: '/sc' }), 15)),
    ],
    audiusPromise: Promise.resolve(null),
    ytGraceMs: 40,
  });
  assert.equal(fastSc?.resolvedSource, 'soundcloud');

  // Fast YouTube (20ms) + Fast SoundCloud (5ms) with 60ms grace -> YouTube wins priority
  const fastYt = await pickFastPlaybackWinner<RaceHit>({
    ytPromise: new Promise((resolve) => setTimeout(() => resolve({ resolvedSource: 'youtube', audioUrl: '/yt' }), 20)),
    fastFallbacks: [
      new Promise((resolve) => setTimeout(() => resolve({ resolvedSource: 'soundcloud', audioUrl: '/sc' }), 5)),
    ],
    audiusPromise: Promise.resolve(null),
    ytGraceMs: 60,
  });
  assert.equal(fastYt?.resolvedSource, 'youtube');

  // Fast fallbacks all return null -> still awaits YouTube (80ms > graceMs)
  const slowYtWhenNoFallback = await pickFastPlaybackWinner<RaceHit>({
    ytPromise: new Promise((resolve) => setTimeout(() => resolve({ resolvedSource: 'youtube', audioUrl: '/yt' }), 80)),
    fastFallbacks: [Promise.resolve(null)],
    audiusPromise: Promise.resolve(null),
    ytGraceMs: 15,
  });
  assert.equal(slowYtWhenNoFallback?.resolvedSource, 'youtube');
});

test('mapWaveToStationId and mapSettingsToRotorParams follow Yandex Rotor taxonomy', () => {
  const myWave: WavePreset = {
    id: 'my-wave',
    title: 'Моя волна',
    iconType: 'default',
    searchQuery: '',
    colors: ['#FFE600', '#EC4899', '#581C87'],
  };
  const artistWave: WavePreset = {
    id: 'wave-artist-morgen',
    title: 'В стиле артиста MORGENSHTERN',
    iconType: 'artist',
    artistName: 'MORGENSHTERN',
    searchQuery: 'MORGENSHTERN',
    colors: ['#A1A1AA', '#52525B', '#18181B'],
  };

  assert.equal(mapWaveToStationId(myWave), 'user:onyourwave');
  assert.equal(mapWaveToStationId(artistWave), 'artist:morgenshtern');

  const rotorParams = mapSettingsToRotorParams({
    activity: 'workout',
    character: 'unfamiliar',
    mood: 'happy',
    language: 'russian',
  });
  assert.deepEqual(rotorParams, {
    moodEnergy: 'fun',
    diversity: 'discover',
    language: 'russian',
  });
});

test('Rotor feedback updates artist affinity, prunes skipped/disliked artists, and triggers rebatch on skipStreak', () => {
  const wave: WavePreset = {
    id: 'my-wave',
    title: 'Моя волна',
    iconType: 'default',
    searchQuery: '',
    colors: ['#FFE600', '#EC4899', '#581C87'],
  };
  const settings: WaveSettings = {
    activity: 'any',
    character: 'any',
    mood: 'any',
    language: 'any',
  };

  let session = createRotorSessionState(wave, settings, null, 1000);
  const trackA1: Track = {
    id: 'a1',
    title: 'Song A1',
    artist: 'Artist Alpha',
    duration: 200,
    coverUrl: '',
    audioUrl: '/a1.mp3',
    source: 'soundcloud',
    resolvedSource: 'soundcloud',
  };
  const trackA2: Track = {
    id: 'a2',
    title: 'Song A2',
    artist: 'Artist Alpha',
    duration: 210,
    coverUrl: '',
    audioUrl: '/a2.mp3',
    source: 'soundcloud',
    resolvedSource: 'soundcloud',
  };
  const trackB: Track = {
    id: 'b1',
    title: 'Song B1',
    artist: 'Artist Beta',
    duration: 185,
    coverUrl: '',
    audioUrl: '/b1.mp3',
    source: 'soundcloud',
    resolvedSource: 'soundcloud',
  };
  const trackC: Track = {
    id: 'c1',
    title: 'Song C1',
    artist: 'Artist Gamma',
    duration: 195,
    coverUrl: '',
    audioUrl: '/c1.mp3',
    source: 'soundcloud',
    resolvedSource: 'soundcloud',
  };

  // Early skip twice on Artist Alpha -> affinity drops to -4 and skipStreak reaches 2
  session = recordRotorFeedback(session, { type: 'skip', track: trackA1, totalPlayedSeconds: 6 });
  session = recordRotorFeedback(session, { type: 'skip', track: trackA1, totalPlayedSeconds: 9 });
  session = recordRotorFeedback(session, { type: 'like', track: trackC, totalPlayedSeconds: 40 });
  assert.equal(session.skipStreak, 0); // like resets skipStreak

  // Skip twice without like -> rebatch needed
  session = recordRotorFeedback(session, { type: 'skip', track: trackA1, totalPlayedSeconds: 4 });
  session = recordRotorFeedback(session, { type: 'skip', track: trackA1, totalPlayedSeconds: 5 });
  assert.equal(shouldTriggerRotorRebatch(session, 5), true);

  const waveParams = getRotorWaveParams(session);
  assert.ok(waveParams.excludeArtists.includes('artist alpha'));
  assert.ok(waveParams.boostArtists.includes('artist gamma'));

  // Adapt queue: Artist Alpha upcoming track should be pruned, Artist Gamma boosted ahead of Beta
  const queue = [trackB, trackA2, trackB, trackC];
  const adapted = adaptQueueToRotorFeedback(queue, 0, session);
  assert.equal(adapted.nextQueue[0].id, 'b1'); // Head untouched
  assert.equal(adapted.nextQueue.some((t) => t.id === 'a2'), false);
  assert.equal(adapted.nextQueue[1].id, 'c1');
});

test('resolveWheelTargetIndex always resolves exact post-toggle entry index without off-by-one jump', () => {
  const entriesWithBack = [
    { id: 'wave-rock', kind: 'wave', wave: { id: 'wave-rock' } },
    { id: 'wave-rap', kind: 'wave', wave: { id: 'wave-rap' } },
    { id: 'wave-blues', kind: 'wave', wave: { id: 'wave-blues' } },
    { id: 'wave-indie', kind: 'wave', wave: { id: 'wave-indie' } },
    { id: 'wheel-back', kind: 'back' },
    { id: 'wheel-shake', kind: 'shake' },
    { id: 'wave-artist-morgen', kind: 'wave', wave: { id: 'wave-artist-morgen' } },
  ];

  // After selecting wave-artist-morgen from my-wave, wheel-back is inserted at idx 4, pushing morgen to idx 6
  assert.equal(
    resolveWheelTargetIndex(entriesWithBack, 'wave-artist-morgen', 'wave-artist-morgen'),
    6
  );

  // Returning back to my-wave removes wheel-back, centering wheel-shake at idx 4
  const entriesNoBack = entriesWithBack.filter((e) => e.id !== 'wheel-back');
  assert.equal(resolveWheelTargetIndex(entriesNoBack, 'my-wave', 'wheel-shake'), 4);
});

import {
  generateSearchQueries,
  mergeAndDeduplicateCatalogTracks,
  scoreCandidateMatch,
  transliterateCyrillic,
} from './trackMatcher';
import { isSoundCloudGoPlusSnippet } from '../server/soundcloudService';
import { ProviderCircuitBreaker } from '../server/providersConfig';

test('transliterateCyrillic and generateSearchQueries build multi-script and ISRC variants', () => {
  assert.equal(transliterateCyrillic('Кизару Привет'), 'kizaru privet');

  const queries = generateSearchQueries({
    artist: 'Arut, kizaru',
    title: "Let's get it (Explicit)",
    isrc: 'RUXX12345678',
  });
  assert.ok(queries.some((q) => q.includes("Arut, kizaru Let's get it")));
  assert.ok(queries.some((q) => q === "Arut Let's get it"));
  assert.ok(queries.some((q) => q === "Arut Let's get it official audio"));
  assert.ok(queries.includes('RUXX12345678'));

  const ruQueries = generateSearchQueries({
    artist: 'Дайте танк (!)',
    title: 'Маленький',
  });
  assert.ok(ruQueries.some((q) => q.includes('dayte tank')));
});

test('scoreCandidateMatch rejects slowed/remix/karaoke/wrong-duration and accepts Topic/exact match', () => {
  const exact = scoreCandidateMatch({
    artistOrChannel: 'kizaru - Topic',
    title: "Let's get it",
    durationSec: 155,
    targetArtist: 'Arut, kizaru',
    targetTitle: "Let's get it",
    targetDurationSec: 155,
    isOfficialTopic: true,
  });
  assert.equal(exact.rejected, false);
  assert.ok(exact.score >= 80);

  const slowed = scoreCandidateMatch({
    artistOrChannel: 'Edits Hub',
    title: "Arut, kizaru - Let's get it (slowed reverb)",
    durationSec: 185,
    targetArtist: 'Arut, kizaru',
    targetTitle: "Let's get it",
    targetDurationSec: 155,
  });
  assert.equal(slowed.rejected, true);

  const typeBeat = scoreCandidateMatch({
    artistOrChannel: 'Beats',
    title: "Arut x kizaru type beat - Let's get it",
    durationSec: 155,
    targetArtist: 'Arut, kizaru',
    targetTitle: "Let's get it",
    targetDurationSec: 155,
  });
  assert.equal(typeBeat.rejected, true);

  const wrongDuration = scoreCandidateMatch({
    artistOrChannel: 'Arut',
    title: "Let's get it",
    durationSec: 30,
    targetArtist: 'Arut, kizaru',
    targetTitle: "Let's get it",
    targetDurationSec: 155,
  });
  assert.equal(wrongDuration.rejected, true);
});

test('mergeAndDeduplicateCatalogTracks merges duplicates by ISRC and enriches metadata', () => {
  const deezerTrack: Track = {
    id: 'dz-1',
    title: "Let's get it",
    artist: 'Arut, kizaru',
    duration: 155,
    coverUrl: 'https://cdn.deezer.com/cover.jpg',
    audioUrl: 'https://cdnt-preview.dzcdn.net/prev.mp3',
    previewUrl: 'https://cdnt-preview.dzcdn.net/prev.mp3',
    isrc: 'QM8A12300001',
    deezerId: '999',
    source: 'deezer',
  };
  const ytTrack: Track = {
    id: 'yt-1',
    title: "Let's get it",
    artist: 'Arut, kizaru',
    duration: 155,
    coverUrl: '',
    audioUrl: '',
    isrc: 'qm8a12300001',
    youtubeVideoId: 'dQw4w9WgXcQ',
    source: 'youtube',
  };
  const hifiTrack: Track = {
    id: 'hifi-1',
    title: "Let's get it",
    artist: 'Arut, kizaru',
    duration: 155,
    coverUrl: '',
    audioUrl: '/api/audio/proxy-stream/abc',
    hifiId: '4242',
    isFullTrack: true,
    source: 'hifi',
  };

  const merged = mergeAndDeduplicateCatalogTracks([deezerTrack, ytTrack, hifiTrack]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].source, 'hifi');
  assert.equal(merged[0].hifiId, '4242');
  assert.equal(merged[0].youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(merged[0].deezerId, '999');
  assert.equal(merged[0].coverUrl, 'https://cdn.deezer.com/cover.jpg');
});

test('isSoundCloudGoPlusSnippet rejects SNIP policy, 30s Go+ previews, and snipped-only transcodings', () => {
  assert.equal(isSoundCloudGoPlusSnippet({ policy: 'SNIP', duration: 30000, full_duration: 180000 }), true);
  assert.equal(isSoundCloudGoPlusSnippet({ policy: 'ALLOW', duration: 30000, full_duration: 180000 }), true);
  assert.equal(
    isSoundCloudGoPlusSnippet({
      policy: 'ALLOW',
      duration: 180000,
      full_duration: 180000,
      media: {
        transcodings: [{ snipped: true, duration: 30000, url: 'https://api-v2.soundcloud.com/media/1' }],
      },
    }),
    true
  );
  assert.equal(
    isSoundCloudGoPlusSnippet({
      policy: 'ALLOW',
      duration: 180000,
      full_duration: 180000,
      media: {
        transcodings: [{ snipped: false, duration: 180000, url: 'https://api-v2.soundcloud.com/media/1' }],
      },
    }),
    false
  );
});

test('ProviderCircuitBreaker opens cooldown on failure and clears on success', () => {
  const cb = new ProviderCircuitBreaker({ defaultCooldownMs: 5000, failureThreshold: 1 });
  assert.equal(cb.isOpen('https://mirror.example'), false);
  cb.recordFailure('https://mirror.example', 'HTTP 502', 5000);
  assert.equal(cb.isOpen('https://mirror.example'), true);
  assert.equal(cb.listOpen().length, 1);
  cb.recordSuccess('https://mirror.example');
  assert.equal(cb.isOpen('https://mirror.example'), false);
});

import { detectElectronDesktop } from './desktopWindow';

test('detectElectronDesktop identifies Electron UA and window-controls-overlay while keeping standard web clean', () => {
  assert.equal(
    detectElectronDesktop(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Electron/35.0.0 Safari/537.36',
      false
    ),
    true
  );
  assert.equal(
    detectElectronDesktop('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36', true),
    true
  );
  assert.equal(
    detectElectronDesktop('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36', false),
    false
  );
});

import { getPresetGenreQueries, pickPresetAnchorArtists } from '../data/seedCatalog';
import {
  buildOffsetStreamUrl,
  computePlainLyricSeekSeconds,
  computePointerSeekTarget,
  isPresetNoisyTrack,
  resolveProxyHttpStatus,
} from './playbackMath';

test('buildWaveSeedList keeps genre presets pure without mixing unrelated liked pop/rock artists', () => {
  const rapWave: WavePreset = {
    id: 'wave-rap',
    title: 'Йо, рэп',
    iconType: 'rap',
    searchQuery: 'hip hop rap',
    colors: ['#2DD4BF', '#10B981', '#064E3B'],
  };
  const anySettings: WaveSettings = {
    activity: 'any',
    character: 'any',
    mood: 'any',
    language: 'any',
  };
  const rapSeeds = buildWaveSeedList(
    rapWave,
    anySettings,
    ['ARTIK & ASTI', 'Zivert', 'Дайте танк (!)'],
    ['Billie Eilish']
  );
  assert.deepEqual(rapSeeds, []);

  const rapAnchors = pickPresetAnchorArtists('wave-rap', 'russian', 5, true);
  assert.equal(rapAnchors.anchors.length, 5);
  assert.ok(rapAnchors.anchors.every((a) => !/ARTIK|Zivert|Дайте танк/i.test(a)));

  const rapQueries = getPresetGenreQueries('wave-rap', 'any');
  assert.ok(rapQueries.some((q) => /рэп/i.test(q)));
  assert.ok(rapQueries.some((q) => /hip hop/i.test(q)));
});

test('isPresetNoisyTrack rejects type beats, prod by, slowed edits, and minus tracks on vocal presets', () => {
  assert.equal(
    isPresetNoisyTrack({ artist: 'Beatz', title: 'Travis Scott x Drake Type Beat (Free)' }, 'wave-rap'),
    true
  );
  assert.equal(
    isPresetNoisyTrack({ artist: 'DJ', title: 'Track (Slowed + Reverb)' }, 'wave-rap'),
    true
  );
  assert.equal(
    isPresetNoisyTrack({ artist: 'Баста', title: 'Сансара' }, 'wave-rap'),
    false
  );
  assert.equal(
    isPresetNoisyTrack({ artist: 'Nujabes', title: 'Aruarian Dance (Instrumental)' }, 'wave-focus'),
    false
  );
});

test('seek math helpers calculate pointer scrub seconds, plain-lyric jumps, offset URLs, and valid 206 status', () => {
  const mid = computePointerSeekTarget(300, 100, 400, 240);
  assert.equal(mid.pct, 50);
  assert.equal(mid.seconds, 120);

  const clampedLeft = computePointerSeekTarget(50, 100, 400, 240);
  assert.equal(clampedLeft.pct, 0);
  assert.equal(clampedLeft.seconds, 0);

  assert.equal(computePlainLyricSeekSeconds(0, 20, 200), 0);
  assert.equal(computePlainLyricSeekSeconds(10, 20, 200), 100);
  assert.equal(computePlainLyricSeekSeconds(19, 20, 200), 190);

  assert.equal(resolveProxyHttpStatus(206, true), 206);
  assert.equal(resolveProxyHttpStatus(206, false), 200);
  assert.equal(resolveProxyHttpStatus(200, false), 200);

  assert.equal(buildOffsetStreamUrl('/api/soundcloud/stream/123?start=40', 95.8), '/api/soundcloud/stream/123?start=95');
  assert.equal(buildOffsetStreamUrl('/api/soundcloud/stream/123?start=40', 0), '/api/soundcloud/stream/123');
});

import { resolveWavePresetForShake } from './wheelMath';
import { WAVE_PRESETS } from '../data/seedCatalog';

test('resolveWavePresetForShake always returns my-wave preset and centers wheel-shake after leaving Хочется инди', () => {
  const target = resolveWavePresetForShake(WAVE_PRESETS);
  assert.ok(target);
  assert.equal(target.id, 'my-wave');
  assert.equal(target.title, 'Моя волна');

  const entriesNoBack = [
    { id: 'wave-rock', kind: 'wave', wave: { id: 'wave-rock' } },
    { id: 'wave-rap', kind: 'wave', wave: { id: 'wave-rap' } },
    { id: 'wave-blues', kind: 'wave', wave: { id: 'wave-blues' } },
    { id: 'wave-indie', kind: 'wave', wave: { id: 'wave-indie' } },
    { id: 'wheel-shake', kind: 'shake' },
  ];
  assert.equal(resolveWheelTargetIndex(entriesNoBack, target.id, 'wheel-shake'), 4);
});

import {
  buildCoverProxyUrl,
  buildTrimmedSearchFallbackQuery,
  deriveSearchEntitiesFromTracks,
  shouldResolveFallbackImmediately,
} from './playbackMath';

test('buildCoverProxyUrl preserves data/local URIs and appends fallback query q for remote artwork URLs', () => {
  assert.equal(buildCoverProxyUrl('', 'Arut'), '');
  assert.equal(buildCoverProxyUrl('data:image/svg+xml;utf8,<svg/>', 'Arut'), 'data:image/svg+xml;utf8,<svg/>');
  assert.equal(buildCoverProxyUrl('/api/cover-proxy?url=x', 'Arut'), '/api/cover-proxy?url=x');
  assert.equal(
    buildCoverProxyUrl('https://yt3.googleusercontent.com/abc', 'Arut, kizaru   Lets get it'),
    '/api/cover-proxy?url=https%3A%2F%2Fyt3.googleusercontent.com%2Fabc&q=Arut%2C%20kizaru%20Lets%20get%20it'
  );
  assert.equal(
    buildCoverProxyUrl('https://is1-ssl.mzstatic.com/image/thumb/x.jpg'),
    '/api/cover-proxy?url=https%3A%2F%2Fis1-ssl.mzstatic.com%2Fimage%2Fthumb%2Fx.jpg'
  );
});

test('buildTrimmedSearchFallbackQuery trims partial 3+ word queries and skips short queries', () => {
  assert.equal(buildTrimmedSearchFallbackQuery('kizaru arut let'), 'kizaru arut');
  assert.equal(buildTrimmedSearchFallbackQuery('kizaru arut'), null);
  assert.equal(buildTrimmedSearchFallbackQuery('kizaru'), null);
});

test('deriveSearchEntitiesFromTracks extracts query-relevant artists and albums when catalog omits them', () => {
  const sampleTracks: Track[] = [
    {
      id: '1',
      title: "Let's get it",
      artist: 'Arut, kizaru',
      album: 'Let’s get it - Single',
      duration: 155,
      coverUrl: 'https://is1-ssl.mzstatic.com/art1.jpg',
      audioUrl: '',
      source: 'itunes',
    },
    {
      id: '2',
      title: 'На моём аккаунте',
      artist: 'kizaru',
      album: 'First Day Out',
      duration: 106,
      coverUrl: 'https://is1-ssl.mzstatic.com/art2.jpg',
      audioUrl: '',
      source: 'itunes',
    },
  ];
  const derived = deriveSearchEntitiesFromTracks(sampleTracks, [], [], 'kizaru arut let');
  assert.ok(derived.artists.some((a) => a.name === 'kizaru'));
  assert.ok(derived.artists.some((a) => a.name === 'Arut'));
  assert.ok(derived.artists.every((a) => Boolean(a.pictureUrl)));
  assert.equal(derived.albums.length, 2);
});

test('shouldResolveFallbackImmediately only returns true once all higher-priority sources settle', () => {
  assert.equal(shouldResolveFallbackImmediately({ hifi: true, yandex: true, youtube: false }), false);
  assert.equal(shouldResolveFallbackImmediately({ hifi: false, yandex: true, youtube: true }), false);
  assert.equal(shouldResolveFallbackImmediately({ hifi: true, yandex: true, youtube: true }), true);
});

import { parseHlsMediaPlaylist, pickBestItunesCoverCandidate } from './playbackMath';

test('parseHlsMediaPlaylist classifies fMP4 (#EXT-X-MAP + .m4s), MP3, TS, and empty playlists', () => {
  const fmp4M3u8 = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-MAP:URI="https://cf-hls-media.sndcdn.com/media/0/0/init.mp4?Policy=abc"',
    '#EXTINF:5.0,',
    'https://cf-hls-media.sndcdn.com/media/0/80000/seg1.m4s?Policy=abc',
    '#EXTINF:5.0,',
    'seg2.m4s?Policy=abc',
    '#EXT-X-ENDLIST',
  ].join('\n');

  const parsedFmp4 = parseHlsMediaPlaylist(fmp4M3u8, 'https://cf-hls-media.sndcdn.com/playlist/p.m3u8');
  assert.equal(parsedFmp4.kind, 'fmp4');
  assert.equal(parsedFmp4.mapUri, 'https://cf-hls-media.sndcdn.com/media/0/0/init.mp4?Policy=abc');
  assert.equal(parsedFmp4.segmentUrls.length, 2);
  assert.equal(parsedFmp4.segmentUrls[1], 'https://cf-hls-media.sndcdn.com/playlist/seg2.m4s?Policy=abc');

  const mp3M3u8 = ['#EXTM3U', '#EXTINF:10,', 'https://cf-hls-media.sndcdn.com/seg1.mp3', '#EXT-X-ENDLIST'].join('\n');
  assert.equal(parseHlsMediaPlaylist(mp3M3u8, 'https://cf-hls-media.sndcdn.com/p.m3u8').kind, 'mp3');

  const tsM3u8 = ['#EXTM3U', '#EXTINF:10,', 'https://cdn.example.com/chunk1.ts', '#EXT-X-ENDLIST'].join('\n');
  assert.equal(parseHlsMediaPlaylist(tsM3u8, 'https://cdn.example.com/p.m3u8').kind, 'ts');

  assert.equal(parseHlsMediaPlaylist('#EXTM3U\n#EXT-X-ENDLIST', 'https://example.com/p.m3u8').kind, 'empty');
});

test('pickBestItunesCoverCandidate rejects unrelated artists matching only song title and picks authentic cover', () => {
  const wrongArtistOnly = pickBestItunesCoverCandidate('kizaru Дежавю', [
    {
      artistName: 'Авраам Руссо',
      trackName: 'Дежавю',
      collectionName: 'Избранное',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/wrong/100x100bb.jpg',
    },
    {
      artistName: 'Диана Гурцкая',
      trackName: 'Дежавю',
      collectionName: 'Дежавю',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/wrong2/100x100bb.jpg',
    },
  ]);
  assert.equal(wrongArtistOnly, '');

  const validHit = pickBestItunesCoverCandidate('kizaru Дежавю', [
    {
      artistName: 'Авраам Руссо',
      trackName: 'Дежавю',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/wrong/100x100bb.jpg',
    },
    {
      artistName: 'kizaru',
      trackName: 'Дежавю',
      collectionName: 'Karmageddon',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/kizaru/100x100bb.jpg',
    },
  ]);
  assert.equal(validHit, 'https://is1-ssl.mzstatic.com/image/thumb/kizaru/600x600bb.jpg');

  const collabHit = pickBestItunesCoverCandidate('kizaru ALBLAK 52 WHOOP WHOOP', [
    {
      artistName: 'kizaru & ALBLAK 52',
      trackName: 'WHOOP WHOOP',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/whoop/100x100bb.jpg',
    },
  ]);
  assert.equal(collabHit, 'https://is1-ssl.mzstatic.com/image/thumb/whoop/600x600bb.jpg');
});

import {
  isGenericArtistName,
  rankMergedSearchTracks,
  stripFeatAndBrackets,
  stripGenericArtistPlaceholder,
} from './trackMatcher';

test('stripFeatAndBrackets and stripGenericArtistPlaceholder clean soundtrack/remaster tags and placeholder artists', () => {
  assert.equal(
    stripFeatAndBrackets('All The Stars (From "Black Panther: The Album")'),
    'All The Stars'
  );
  assert.equal(
    stripFeatAndBrackets('Wonderful Christmastime (Edited Version / Remastered 2011)'),
    'Wonderful Christmastime'
  );
  assert.equal(stripFeatAndBrackets('INVITE ONLY [FREESTYLE]'), 'INVITE ONLY');

  assert.equal(isGenericArtistName('Исполнитель'), true);
  assert.equal(isGenericArtistName('kizaru'), false);
  assert.deepEqual(stripGenericArtistPlaceholder('Исполнитель', 'RM - INVITE ONLY [FREESTYLE]'), {
    artist: 'RM',
    title: 'INVITE ONLY [FREESTYLE]',
  });

  const placeholderQueries = generateSearchQueries({
    artist: 'Исполнитель',
    title: 'RM - INVITE ONLY [FREESTYLE]',
  });
  assert.equal(placeholderQueries[0], 'RM INVITE ONLY');
  assert.ok(placeholderQueries.every((q) => !q.toLowerCase().includes('исполнитель')));
});

test('scoreSoundCloudCandidate matches soundtrack-bracketed tracks cleanly', () => {
  const scScore = scoreSoundCloudCandidate({
    targetArtist: 'Kendrick Lamar, SZA',
    targetTitle: 'All The Stars (From "Black Panther: The Album")',
    expectedDurationSec: 232,
    candidateTitle: 'Kendrick Lamar & SZA - All The Stars',
    candidateUploader: 'TDE Audio',
    candidateDurationSec: 233,
  });
  assert.ok(scScore >= 85);
});

test('rankMergedSearchTracks prioritizes primary artist matches over features, CJK homonyms, and placeholders', () => {
  const tracks: Track[] = [
    {
      id: 'it-feat',
      title: 'TOKYO DRIFT (feat. kizaru)',
      artist: '1horse',
      duration: 140,
      coverUrl: 'https://is1-ssl.mzstatic.com/1.jpg',
      audioUrl: '',
      source: 'itunes',
    },
    {
      id: 'it-jp',
      title: '螺旋階段',
      artist: 'KIZARU',
      duration: 180,
      coverUrl: 'https://is1-ssl.mzstatic.com/2.jpg',
      audioUrl: '',
      source: 'itunes',
    },
    {
      id: 'yt-placeholder',
      title: 'kizaru clip',
      artist: 'Исполнитель',
      duration: 120,
      coverUrl: '',
      audioUrl: '',
      source: 'youtube',
    },
    {
      id: 'dz-real',
      title: 'Дежавю',
      artist: 'kizaru',
      duration: 174,
      coverUrl: 'https://cdn.deezer.com/dz.jpg',
      audioUrl: '',
      source: 'deezer',
    },
    {
      id: 'sc-real',
      title: 'Зеркало',
      artist: 'kizaru',
      duration: 150,
      coverUrl: '',
      audioUrl: '/api/soundcloud/stream/1',
      isFullTrack: true,
      source: 'soundcloud',
    },
  ];

  const ranked = rankMergedSearchTracks(tracks, 'kizaru');
  assert.deepEqual(new Set(ranked.slice(0, 2).map((t) => t.id)), new Set(['sc-real', 'dz-real']));
  assert.equal(ranked[0].id, 'sc-real');
  assert.equal(ranked[1].id, 'dz-real');
  assert.ok(ranked.findIndex((t) => t.id === 'yt-placeholder') === ranked.length - 1);
  assert.ok(
    ranked.findIndex((t) => t.id === 'dz-real') < ranked.findIndex((t) => t.id === 'it-jp')
  );
  assert.ok(
    ranked.findIndex((t) => t.id === 'dz-real') < ranked.findIndex((t) => t.id === 'it-feat')
  );
});


