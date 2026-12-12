# Wisp

A zero-login, real-time public sticky wall where visitors pin one short text note, tiny doodle, or song link that visually fades over 24 hours before permanently disappearing.

## Architecture

- **Frontend (`client/`)**: React + Vite + TypeScript + Tailwind CSS + Socket.IO client
- **Backend (`server/`)**: Node.js + Express + Socket.IO + Zod + `ioredis`
- **Ephemeral Store**: Redis (`wisp:{id}` keys with `EX 86400` + `wisps:active` Sorted Set) with an automatic in-memory TTL fallback for local development
- **Guardrails**: Cloudflare Turnstile verification, per-hashed-IP sliding-window rate limits (1 per 2 min, max 5 per 24h), text profanity filter, and silent community flagging (3 unique IPs removes a wisp)

## Local Development

1. Install dependencies for both `server` and `client`:
   ```bash
   npm run install:all
   ```
2. (Optional) Copy `server/.env.example` to `server/.env` and set `REDIS_URL`. If left unset, the server uses an in-memory TTL store automatically.
3. Start the backend and frontend in separate terminals:
   ```bash
   npm run dev:server
   npm run dev:client
   ```
4. Open `http://localhost:5173`. Vite proxies `/api`, `/health`, and `/socket.io` to `http://localhost:3001`.

## Deploying Both Frontend & Backend to Render

This repo includes a [`render.yaml`](./render.yaml) Blueprint that provisions:
1. **`wisp-api`** — Render Web Service (Node.js + Express + Socket.IO, health check at `/health`)
2. **`wisp-web`** — Render Static Site (Vite React bundle with SPA fallback)

### Steps

1. **Create a Redis instance**:
   - Create a free Redis database on [Upstash](https://upstash.com/) (copy the `rediss://...` URL) **or** create a Render Key Value instance in your Render dashboard.
2. **(Optional, recommended) Create a Cloudflare Turnstile widget**:
   - Add your Render Static Site domain (`wisp-web.onrender.com` or custom domain) in Cloudflare Turnstile to get a **Site Key** and **Secret Key**.
3. **Deploy via Blueprint**:
   - In Render, click **New + -> Blueprint**, connect this repository, and apply `render.yaml`.
4. **Set the environment variables** on both services:
   - On **`wisp-api`**:
     - `CLIENT_ORIGIN`: `https://<your-wisp-web>.onrender.com` (no trailing slash)
     - `REDIS_URL`: your Upstash `rediss://...` or Render Key Value URL
     - `TURNSTILE_SECRET_KEY`: your Cloudflare Turnstile Secret Key
   - On **`wisp-web`**:
     - `VITE_API_URL`: `https://<your-wisp-api>.onrender.com` (no trailing slash)
     - `VITE_TURNSTILE_SITE_KEY`: your Cloudflare Turnstile Site Key
   - Trigger a manual redeploy of `wisp-web` after setting `VITE_*` variables so Vite bakes them into the static bundle.
5. **Seed starter wisps right before launch**:
   ```bash
   REDIS_URL="rediss://..." npm run seed
   ```
6. **Keep-alive ping (Render Free Tier)**:
   - Render Free Web Services sleep after 15 minutes of inactivity. Point a free uptime monitor (e.g. UptimeRobot or Cron-job.org) at `https://<your-wisp-api>.onrender.com/health` every 10–14 minutes if you want instant cold-start-free visits.
