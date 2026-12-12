import 'dotenv/config';
import crypto from 'node:crypto';
import { resolveSongOEmbed } from './oembed.js';
import { createStore } from './store.js';
import { WISP_TTL_MS, type SongMetadata, type Wisp } from './types.js';

async function run() {
  if (!process.env.REDIS_URL) {
    console.error(
      'REDIS_URL is not set. Set REDIS_URL in server/.env (or environment) to seed your Redis wall.',
    );
    process.exit(1);
  }

  const store = createStore();
  const now = Date.now();
  const hour = 60 * 60 * 1000;

  // Resolve a calm, timeless track via YouTube oEmbed (fallback to static metadata if offline)
  let songPayload: SongMetadata = {
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    title: 'lofi hip hop radio - beats to relax/study to',
    author: 'Lofi Girl',
    thumbnailUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
    provider: 'youtube',
  };

  try {
    songPayload = await resolveSongOEmbed(songPayload.url);
  } catch {
    console.warn('[Seed] oEmbed fetch failed, using fallback song metadata.');
  }

  const starterWisps: Wisp[] = [
    {
      id: `wsp_${crypto.randomBytes(4).toString('hex')}`,
      type: 'text',
      payload: {
        text: 'Welcome to Wisp. Leave a passing thought, a tiny doodle, or a song you love — everything here fades gently away after 24 hours.',
      },
      color: 'cream',
      x: 0.24,
      y: 0.28,
      createdAt: now - 15 * 60 * 1000,
      expiresAt: now - 15 * 60 * 1000 + WISP_TTL_MS,
    },
    {
      id: `wsp_${crypto.randomBytes(4).toString('hex')}`,
      type: 'doodle',
      payload: {
        strokes: [
          // Tiny crescent moon
          {
            color: '#3B5482',
            width: 2.5,
            points: [
              [138, 62],
              [118, 68],
              [102, 84],
              [96, 108],
              [100, 134],
              [116, 156],
              [140, 166],
              [162, 162],
              [142, 150],
              [130, 132],
              [126, 108],
              [130, 84],
              [138, 62],
            ],
          },
          // Little sparkle star 1
          {
            color: '#B85D43',
            width: 2.5,
            points: [
              [172, 76],
              [172, 98],
            ],
          },
          {
            color: '#B85D43',
            width: 2.5,
            points: [
              [161, 87],
              [183, 87],
            ],
          },
          // Little sparkle star 2
          {
            color: '#B85D43',
            width: 2.5,
            points: [
              [72, 152],
              [72, 166],
            ],
          },
          {
            color: '#B85D43',
            width: 2.5,
            points: [
              [65, 159],
              [79, 159],
            ],
          },
        ],
      },
      color: 'sky',
      x: 0.56,
      y: 0.24,
      createdAt: now - 2 * hour,
      expiresAt: now - 2 * hour + WISP_TTL_MS,
    },
    {
      id: `wsp_${crypto.randomBytes(4).toString('hex')}`,
      type: 'song',
      payload: { song: songPayload },
      color: 'sage',
      x: 0.74,
      y: 0.54,
      createdAt: now - 4 * hour,
      expiresAt: now - 4 * hour + WISP_TTL_MS,
    },
    {
      id: `wsp_${crypto.randomBytes(4).toString('hex')}`,
      type: 'text',
      payload: {
        text: 'Late night deploys hit different when the coffee is still warm and the rain just started outside.',
      },
      color: 'amber',
      x: 0.36,
      y: 0.66,
      createdAt: now - 9 * hour,
      expiresAt: now - 9 * hour + WISP_TTL_MS,
    },
    {
      id: `wsp_${crypto.randomBytes(4).toString('hex')}`,
      type: 'text',
      payload: {
        text: 'Drink some water and unclench your jaw. Whatever you are building today, you are doing fine.',
      },
      color: 'blush',
      x: 0.16,
      y: 0.72,
      createdAt: now - 16 * hour,
      expiresAt: now - 16 * hour + WISP_TTL_MS,
    },
  ];

  for (const wisp of starterWisps) {
    await store.createWisp(wisp);
    console.log(`[Seed] Pinned ${wisp.type} wisp ${wisp.id}`);
  }

  await store.close();
  console.log(`[Seed] Done! Seeded ${starterWisps.length} starter wisps.`);
}

run().catch((err) => {
  console.error('[Seed] Failed:', err);
  process.exit(1);
});
