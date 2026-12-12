import type { SongMetadata } from './types.js';

export interface ParsedSongUrl {
  provider: 'spotify' | 'youtube';
  canonicalUrl: string;
}

/**
 * Strictly validates Spotify track URLs and YouTube watch / youtu.be URLs.
 * Prevents SSRF by never allowing arbitrary hosts or paths.
 */
export function parseSupportedSongUrl(rawUrl: string): ParsedSongUrl | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  // Spotify: https://open.spotify.com/track/{id} (also allow /intl-xx/track/{id})
  if (host === 'open.spotify.com') {
    const match = parsed.pathname.match(/^(?:\/intl-[a-z]{2})?\/track\/([A-Za-z0-9]{22})\/?$/);
    if (!match) return null;
    return {
      provider: 'spotify',
      canonicalUrl: `https://open.spotify.com/track/${match[1]}`,
    };
  }

  // YouTube: https://www.youtube.com/watch?v={id} or https://m.youtube.com/watch?v={id}
  if (host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
    if (parsed.pathname === '/watch') {
      const videoId = parsed.searchParams.get('v');
      if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)) {
        return {
          provider: 'youtube',
          canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
        };
      }
    }
    return null;
  }

  // YouTube short link: https://youtu.be/{id}
  if (host === 'youtu.be') {
    const match = parsed.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/);
    if (match) {
      return {
        provider: 'youtube',
        canonicalUrl: `https://www.youtube.com/watch?v=${match[1]}`,
      };
    }
    return null;
  }

  return null;
}

interface OEmbedResponse {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
}

export async function resolveSongOEmbed(rawUrl: string): Promise<SongMetadata> {
  const parsed = parseSupportedSongUrl(rawUrl);
  if (!parsed) {
    throw new Error('Unsupported song link. Use a Spotify track or YouTube video URL.');
  }

  const endpoint =
    parsed.provider === 'spotify'
      ? `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}`
      : `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WispWall/1.0 (+https://wisp.app)',
      },
    });

    if (!res.ok) {
      throw new Error('Could not find that track or video. Check that the link is public.');
    }

    const data = (await res.json()) as OEmbedResponse;
    const title = (data.title || '').trim().slice(0, 140);
    if (!title) {
      throw new Error('Metadata for this link was incomplete.');
    }

    const author = (data.author_name || (parsed.provider === 'spotify' ? 'Spotify' : 'YouTube'))
      .trim()
      .slice(0, 100);

    const thumbnailUrl =
      typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')
        ? data.thumbnail_url
        : undefined;

    return {
      url: parsed.canonicalUrl,
      title,
      author,
      thumbnailUrl,
      provider: parsed.provider,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Timed out while looking up song info. Please try again.');
    }
    throw err instanceof Error ? err : new Error('Failed to look up song metadata.');
  } finally {
    clearTimeout(timeout);
  }
}
