export interface ParsedAudioTags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  coverBytes?: Uint8Array;
  coverMime?: string;
}

function decodeTextFrame(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const encoding = bytes[0];
  const content = bytes.subarray(1);
  try {
    if (encoding === 0) {
      // ISO-8859-1 / Windows-1251 fallback
      return new TextDecoder('latin1').decode(content).replace(/\0+$/g, '').trim();
    }
    if (encoding === 1 || encoding === 2) {
      // UTF-16 with BOM or UTF-16BE
      const label = encoding === 2 ? 'utf-16be' : 'utf-16le';
      if (encoding === 1 && content.length >= 2 && content[0] === 0xfe && content[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(content.subarray(2)).replace(/\0+$/g, '').trim();
      }
      if (encoding === 1 && content.length >= 2 && content[0] === 0xff && content[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(content.subarray(2)).replace(/\0+$/g, '').trim();
      }
      return new TextDecoder(label).decode(content).replace(/\0+$/g, '').trim();
    }
    // encoding === 3 -> UTF-8
    return new TextDecoder('utf-8').decode(content).replace(/\0+$/g, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(content).replace(/\0+$/g, '').trim();
  }
}

function parseSyncSafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function parseUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function parseApicFrame(bytes: Uint8Array): { mime: string; image: Uint8Array } | null {
  if (bytes.length < 4) return null;
  const encoding = bytes[0];
  let idx = 1;
  while (idx < bytes.length && bytes[idx] !== 0) idx += 1;
  const mime = new TextDecoder('latin1').decode(bytes.subarray(1, idx)) || 'image/jpeg';
  idx += 1; // skip null byte
  if (idx >= bytes.length) return null;
  idx += 1; // picture type byte

  // Skip description (1-byte null for enc 0/3, 2-byte null for enc 1/2)
  if (encoding === 1 || encoding === 2) {
    while (idx + 1 < bytes.length && !(bytes[idx] === 0 && bytes[idx + 1] === 0)) {
      idx += 2;
    }
    idx += 2;
  } else {
    while (idx < bytes.length && bytes[idx] !== 0) idx += 1;
    idx += 1;
  }

  if (idx >= bytes.length) return null;
  return { mime, image: bytes.subarray(idx) };
}

export function parseId3v2Tags(buffer: ArrayBuffer): ParsedAudioTags {
  const bytes = new Uint8Array(buffer);
  const result: ParsedAudioTags = {};

  if (bytes.length < 10) return result;
  // Check "ID3" header
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
    return result;
  }

  const majorVersion = bytes[3];
  if (majorVersion < 3 || majorVersion > 4) return result;

  const tagSize = parseSyncSafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);
  let offset = 10;

  // Extended header flag
  if ((bytes[5] & 0x40) !== 0 && offset + 4 <= tagEnd) {
    const extSize =
      majorVersion === 4 ? parseSyncSafeInt(bytes, offset) : parseUint32BE(bytes, offset);
    offset += majorVersion === 4 ? extSize : extSize + 4;
  }

  while (offset + 10 <= tagEnd) {
    const frameId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      majorVersion === 4
        ? parseSyncSafeInt(bytes, offset + 4)
        : parseUint32BE(bytes, offset + 4);
    offset += 10;

    if (frameSize <= 0 || offset + frameSize > tagEnd) break;
    const payload = bytes.subarray(offset, offset + frameSize);

    if (frameId === 'TIT2') result.title = decodeTextFrame(payload);
    else if (frameId === 'TPE1') result.artist = decodeTextFrame(payload);
    else if (frameId === 'TALB') result.album = decodeTextFrame(payload);
    else if (frameId === 'TCON') result.genre = decodeTextFrame(payload);
    else if (frameId === 'TYER' || frameId === 'TDRC') {
      const y = Number(decodeTextFrame(payload).slice(0, 4));
      if (Number.isFinite(y) && y > 1900 && y < 2100) result.year = y;
    } else if (frameId === 'APIC' && !result.coverBytes) {
      const pic = parseApicFrame(payload);
      if (pic && pic.image.length > 0) {
        result.coverMime = pic.mime;
        result.coverBytes = pic.image;
      }
    }

    offset += frameSize;
  }

  return result;
}

export function cleanTrackFilename(fileName: string): { artist: string; title: string } {
  const base = fileName.replace(/\.[^/.]+$/, '').trim();
  const sepIdx = base.indexOf(' - ');
  if (sepIdx > 0) {
    return {
      artist: base.slice(0, sepIdx).trim() || 'Локальный артист',
      title: base.slice(sepIdx + 3).trim() || base,
    };
  }
  return {
    artist: 'Локальный артист',
    title: base || 'Без названия',
  };
}

export function uint8ToDataUrl(bytes: Uint8Array, mime = 'image/jpeg'): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}
