import type { Wisp } from './types.js';

const NTFY_TIMEOUT_MS = 4_000;

function getNtfyEndpoint(): string | null {
  const rawTopic = process.env.NTFY_TOPIC?.trim();
  if (!rawTopic) return null;

  if (/^https?:\/\//i.test(rawTopic)) {
    return rawTopic;
  }

  const base = (process.env.NTFY_SERVER?.trim() || 'https://ntfy.sh').replace(/\/+$/, '');
  return `${base}/${encodeURIComponent(rawTopic)}`;
}

function getWallUrl(): string | null {
  const origins = (process.env.CLIENT_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== '*' && /^https?:\/\//i.test(s));

  return origins[0] ?? null;
}

function formatWispNotification(wisp: Wisp): { title: string; tags: string; body: string } {
  if (wisp.type === 'text') {
    return {
      title: 'New note on Wisp',
      tags: 'memo',
      body: wisp.payload.text || '(empty note)',
    };
  }

  if (wisp.type === 'song') {
    const song = wisp.payload.song;
    const headline = song
      ? song.author
        ? `${song.title} — ${song.author}`
        : song.title
      : 'A song was pinned';
    const body = song?.url ? `${headline}\n${song.url}` : headline;

    return {
      title: 'New song on Wisp',
      tags: 'musical_note',
      body,
    };
  }

  const strokes = wisp.payload.strokes?.length ?? 0;
  return {
    title: 'New doodle on Wisp',
    tags: 'art',
    body: `Someone pinned a ${wisp.color} doodle (${strokes} stroke${strokes === 1 ? '' : 's'}).`,
  };
}

/**
 * Fire-and-forget mobile push notification via ntfy.sh (or a self-hosted ntfy server).
 * Silently skips if NTFY_TOPIC is not configured.
 */
export async function notifyWispCreated(wisp: Wisp): Promise<void> {
  const endpoint = getNtfyEndpoint();
  if (!endpoint) return;

  const { title, tags, body } = formatWispNotification(wisp);
  const headers: Record<string, string> = {
    'Content-Type': 'text/plain; charset=utf-8',
    Title: title,
    Tags: tags,
  };

  const wallUrl = getWallUrl();
  if (wallUrl) {
    headers.Click = wallUrl;
  }

  const token = process.env.NTFY_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(NTFY_TIMEOUT_MS),
    });

    if (!response.ok) {
      console.error(`[Notify] ntfy responded with ${response.status} ${response.statusText}`);
    }
  } catch (err) {
    console.error('[Notify] ntfy request failed:', err);
  }
}
