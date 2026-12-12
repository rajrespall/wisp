import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { containsProfanity, getHashedClientIp, verifyTurnstileToken } from './guardrails.js';
import { notifyWispCreated } from './notify.js';
import { resolveSongOEmbed } from './oembed.js';
import { createStore } from './store.js';
import { WISP_TTL_MS, type Wisp } from './types.js';
import { createWispSchema } from './validation.js';

const PORT = Number(process.env.PORT || 3001);
const ALLOWED_ORIGINS = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();

// Required on Render (and any reverse proxy) so req.ip reflects the real client IP
app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser requests (health checks, curl, seed scripts)
    if (!origin) return callback(null, true);
    if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS`));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  credentials: false,
};

app.use(cors(corsOptions));
app.use(express.json({ limit: '32kb' }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ALLOWED_ORIGINS.includes('*') ? '*' : ALLOWED_ORIGINS,
    methods: ['GET', 'POST'],
  },
  transports: ['websocket', 'polling'],
});

const store = createStore();

async function broadcastPresence(): Promise<void> {
  try {
    const activeWisps = await store.getActiveCount();
    const visitors = io.engine.clientsCount;
    io.emit('presence:count', { visitors, activeWisps });
  } catch (err) {
    console.error('[Presence] broadcast failed:', err);
  }
}

io.on('connection', (socket) => {
  void broadcastPresence();

  socket.on('disconnect', () => {
    void broadcastPresence();
  });
});

// Health endpoint for Render health checks & keep-alive pings
app.get('/health', async (_req, res) => {
  try {
    const activeWisps = await store.getActiveCount();
    res.json({
      status: 'ok',
      store: store.kind,
      activeWisps,
      visitors: io.engine.clientsCount,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: Date.now(),
    });
  } catch (err) {
    console.error('[Health] error:', err);
    res.status(503).json({ status: 'degraded', error: 'Store unreachable' });
  }
});

// Hydrate active wisps (prunes expired IDs from Sorted Set, MGETs active payloads, caps at 150)
app.get('/api/wisps', async (_req, res) => {
  try {
    const wisps = await store.getActiveWisps();
    res.json({
      wisps,
      serverTime: Date.now(),
      visitors: io.engine.clientsCount,
    });
  } catch (err) {
    console.error('[GET /api/wisps] error:', err);
    res.status(500).json({ error: 'Could not load the wall right now.' });
  }
});

// Server-side oEmbed preview for Spotify & YouTube links
app.get('/api/oembed', async (req, res) => {
  const url = typeof req.query.url === 'string' ? req.query.url : '';
  if (!url) {
    res.status(400).json({ error: 'Missing url query parameter.' });
    return;
  }

  try {
    const ipHash = getHashedClientIp(req);
    const limit = await store.checkOEmbedRateLimit(ipHash);
    if (!limit.allowed) {
      res.status(429).json({ error: limit.reason, retryAfterSeconds: limit.retryAfterSeconds });
      return;
    }

    const song = await resolveSongOEmbed(url);
    res.json({ song });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to preview song.';
    res.status(400).json({ error: message });
  }
});

// Create a new wisp
app.post('/api/wisps', async (req, res) => {
  const parsed = createWispSchema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Invalid wisp payload.';
    res.status(400).json({ error: firstIssue });
    return;
  }

  const input = parsed.data;

  // 1. Verify Cloudflare Turnstile token (if configured)
  const turnstile = await verifyTurnstileToken(input.turnstileToken, req.ip);
  if (!turnstile.ok) {
    res.status(403).json({ error: turnstile.error });
    return;
  }

  // 2. Check profanity on text wisps before consuming rate limit
  if (input.type === 'text' && containsProfanity(input.payload.text)) {
    res.status(400).json({
      error: 'Please keep the wall gentle — that note tripped our word filter.',
    });
    return;
  }

  // 3. Enforce per-hashed-IP rate limit (unless explicitly bypassed via local seed header? No — keep strict)
  const ipHash = getHashedClientIp(req);
  const rateLimit = await store.checkAndRecordPostRateLimit(ipHash);
  if (!rateLimit.allowed) {
    res.status(429).json({
      error: rateLimit.reason,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    });
    return;
  }

  try {
    const now = Date.now();
    const id = `wsp_${crypto.randomBytes(4).toString('hex')}`;

    // Clamp normalized coordinates to keep cards comfortably inside the board bounds
    const clampCoord = (v: number | undefined) => {
      if (typeof v !== 'number' || Number.isNaN(v)) {
        return Number((0.08 + Math.random() * 0.84).toFixed(4));
      }
      return Number(Math.min(0.94, Math.max(0.06, v)).toFixed(4));
    };

    let wisp: Wisp;

    if (input.type === 'text') {
      wisp = {
        id,
        type: 'text',
        payload: { text: input.payload.text },
        color: input.color,
        x: clampCoord(input.x),
        y: clampCoord(input.y),
        createdAt: now,
        expiresAt: now + WISP_TTL_MS,
      };
    } else if (input.type === 'doodle') {
      wisp = {
        id,
        type: 'doodle',
        payload: { strokes: input.payload.strokes },
        color: input.color,
        x: clampCoord(input.x),
        y: clampCoord(input.y),
        createdAt: now,
        expiresAt: now + WISP_TTL_MS,
      };
    } else {
      const song = await resolveSongOEmbed(input.payload.url);
      wisp = {
        id,
        type: 'song',
        payload: { song },
        color: input.color,
        x: clampCoord(input.x),
        y: clampCoord(input.y),
        createdAt: now,
        expiresAt: now + WISP_TTL_MS,
      };
    }

    await store.createWisp(wisp);
    io.emit('wisp:created', wisp);
    void broadcastPresence();
    void notifyWispCreated(wisp);

    res.status(201).json({ wisp });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not pin your wisp.';
    res.status(400).json({ error: message });
  }
});

// Silent community flag endpoint — 3 unique IPs removes the wisp
app.post('/api/wisps/:id/flag', async (req, res) => {
  const id = req.params.id;
  if (!/^wsp_[a-f0-9]{6,12}$/.test(id)) {
    res.status(400).json({ error: 'Invalid wisp ID.' });
    return;
  }

  try {
    const ipHash = getHashedClientIp(req);
    const result = await store.flagWisp(id, ipHash);

    if (!result.found) {
      res.status(404).json({ error: 'Wisp not found or already faded.' });
      return;
    }

    if (result.removed) {
      io.emit('wisp:removed', { id });
      void broadcastPresence();
    }

    res.json({ ok: true, removed: result.removed });
  } catch (err) {
    console.error('[POST /api/wisps/:id/flag] error:', err);
    res.status(500).json({ error: 'Could not submit flag.' });
  }
});

server.listen(PORT, () => {
  console.log(`[Wisp API] Listening on port ${PORT}`);
  console.log(`[Wisp API] Allowed origins: ${ALLOWED_ORIGINS.join(', ')}`);
  console.log(
    `[Wisp API] Turnstile verification: ${process.env.TURNSTILE_SECRET_KEY ? 'enabled' : 'disabled (dev mode)'}`,
  );
});

const shutdown = async () => {
  console.log('[Wisp API] Shutting down...');
  io.close();
  await store.close();
  server.close(() => process.exit(0));
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
