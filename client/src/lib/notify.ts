import type { Wisp } from '../types';

function getNtfyBaseUrl(): string | null {
  const rawTopic = (import.meta.env.VITE_NTFY_TOPIC as string | undefined)?.trim();
  if (!rawTopic) return null;

  if (/^https?:\/\//i.test(rawTopic)) {
    return rawTopic.replace(/\/+$/, '');
  }

  return `https://ntfy.sh/${encodeURIComponent(rawTopic)}`;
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
 * Fire-and-forget mobile push notification via ntfy.sh directly from the browser
 * so each visitor uses their own IP instead of Render's shared outbound IP.
 * Silently skips if VITE_NTFY_TOPIC is not configured.
 */
export async function notifyWispCreated(wisp: Wisp): Promise<void> {
  const baseUrl = getNtfyBaseUrl();
  if (!baseUrl) return;

  const { title, tags, body } = formatWispNotification(wisp);
  const params = new URLSearchParams({
    title,
    tags,
    click: window.location.origin,
  });

  try {
    await fetch(`${baseUrl}?${params.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body,
      keepalive: true,
    });
  } catch {
    // Ignore network or adblocker errors so posting UX is never affected
  }
}
