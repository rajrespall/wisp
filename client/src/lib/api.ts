import { io, type Socket } from 'socket.io-client';
import type { DoodleStroke, SongMetadata, Wisp, WispColor } from '../types';
import { notifyWispCreated } from './notify';

const RAW_API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim() || '';
export const API_BASE = RAW_API_URL.replace(/\/+$/, '');

export function createSocket(): Socket {
  return io(API_BASE || undefined, {
    transports: ['websocket', 'polling'],
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
  });
}

export async function fetchWisps(): Promise<{
  wisps: Wisp[];
  serverTime: number;
  visitors: number;
}> {
  const res = await fetch(`${API_BASE}/api/wisps`);
  if (!res.ok) {
    throw new Error('Could not load wisps.');
  }
  return res.json();
}

export async function previewSongUrl(url: string): Promise<SongMetadata> {
  const res = await fetch(`${API_BASE}/api/oembed?url=${encodeURIComponent(url)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not resolve song link.');
  }
  return data.song as SongMetadata;
}

export type CreateWispPayload =
  | {
      type: 'text';
      payload: { text: string };
      color: WispColor;
      x?: number;
      y?: number;
      turnstileToken?: string;
    }
  | {
      type: 'doodle';
      payload: { strokes: DoodleStroke[] };
      color: WispColor;
      x?: number;
      y?: number;
      turnstileToken?: string;
    }
  | {
      type: 'song';
      payload: { url: string };
      color: WispColor;
      x?: number;
      y?: number;
      turnstileToken?: string;
    };

export async function createWisp(body: CreateWispPayload): Promise<Wisp> {
  const res = await fetch(`${API_BASE}/api/wisps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not drop your wisp.');
  }
  const wisp = data.wisp as Wisp;
  void notifyWispCreated(wisp);
  return wisp;
}

export async function flagWisp(id: string): Promise<{ ok: boolean; removed: boolean }> {
  const res = await fetch(`${API_BASE}/api/wisps/${encodeURIComponent(id)}/flag`, {
    method: 'POST',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not flag wisp.');
  }
  return data;
}
