export interface ParsedPodcastEpisode {
  id: string;
  title: string;
  audioUrl: string;
  duration: number;
  pubDate: string;
  description: string;
  coverUrl?: string;
}

export interface ParsedPodcastFeed {
  title: string;
  description: string;
  coverUrl?: string;
  episodes: ParsedPodcastEpisode[];
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const escaped = tagName.replace(':', '\\:');
  const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = block.match(regex);
  return match ? decodeXmlEntities(match[1]) : '';
}

function extractAttr(block: string, tagName: string, attrName: string): string {
  const escaped = tagName.replace(':', '\\:');
  const tagRegex = new RegExp(`<${escaped}\\s+([^>]*?)\\/?>`, 'i');
  const tagMatch = block.match(tagRegex);
  if (!tagMatch) return '';
  const attrRegex = new RegExp(`${attrName}=["']([^"']+)["']`, 'i');
  const attrMatch = tagMatch[1].match(attrRegex);
  return attrMatch ? attrMatch[1].trim() : '';
}

export function parseItunesDuration(raw: string): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  const parts = trimmed.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

export function parsePodcastRss(xml: string, fallbackCover = ''): ParsedPodcastFeed {
  const channelMatch = xml.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
  const channelContent = channelMatch ? channelMatch[1] : xml;

  const firstItemIdx = channelContent.search(/<item\b/i);
  const headerPart = firstItemIdx >= 0 ? channelContent.slice(0, firstItemIdx) : channelContent;

  const feedTitle = extractTag(headerPart, 'title') || 'Подкаст';
  const feedDescription =
    extractTag(headerPart, 'itunes:summary') || extractTag(headerPart, 'description') || '';
  const feedCover =
    extractAttr(headerPart, 'itunes:image', 'href') ||
    extractTag(headerPart, 'url') ||
    fallbackCover;

  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const episodes: ParsedPodcastEpisode[] = [];
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = itemRegex.exec(channelContent)) !== null && idx < 40) {
    const item = match[1];
    const audioUrl = extractAttr(item, 'enclosure', 'url');
    if (!audioUrl) continue;

    const title = extractTag(item, 'title') || `Выпуск #${idx + 1}`;
    const guid = extractTag(item, 'guid') || `${audioUrl}-${idx}`;
    const pubDate = extractTag(item, 'pubDate') || '';
    const durationRaw = extractTag(item, 'itunes:duration');
    const duration = parseItunesDuration(durationRaw) || 1800;
    const description =
      extractTag(item, 'itunes:summary') || extractTag(item, 'description') || '';
    const epCover = extractAttr(item, 'itunes:image', 'href') || feedCover;

    episodes.push({
      id: guid,
      title,
      audioUrl,
      duration,
      pubDate,
      description,
      coverUrl: epCover,
    });
    idx += 1;
  }

  return {
    title: feedTitle,
    description: feedDescription,
    coverUrl: feedCover,
    episodes,
  };
}
