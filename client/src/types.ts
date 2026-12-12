export type WispType = 'text' | 'doodle' | 'song';

export type WispColor = 'cream' | 'amber' | 'sage' | 'blush' | 'sky';

export interface DoodleStroke {
  color: string;
  width: number;
  points: [number, number][];
}

export interface SongMetadata {
  url: string;
  title: string;
  author: string;
  thumbnailUrl?: string;
  provider: 'spotify' | 'youtube';
}

export interface WispPayload {
  text?: string;
  strokes?: DoodleStroke[];
  song?: SongMetadata;
}

export interface Wisp {
  id: string;
  type: WispType;
  payload: WispPayload;
  color: WispColor;
  x: number;
  y: number;
  createdAt: number;
  expiresAt: number;
}

export const WISP_TTL_MS = 86_400_000; // 24 hours
export const MAX_TEXT_LENGTH = 240;
export const MAX_DOODLE_BYTES = 15 * 1024;

export const WISP_COLORS: Record<
  WispColor,
  { label: string; bg: string; border: string; swatch: string }
> = {
  cream: {
    label: 'Paper',
    bg: 'bg-[#FFFDF8]',
    border: 'border-[#E7DFCF]',
    swatch: '#FFFDF8',
  },
  amber: {
    label: 'Warm Amber',
    bg: 'bg-[#FBF3DE]',
    border: 'border-[#E8D8B0]',
    swatch: '#FBF3DE',
  },
  sage: {
    label: 'Soft Sage',
    bg: 'bg-[#EDF3EB]',
    border: 'border-[#D1DFCD]',
    swatch: '#EDF3EB',
  },
  blush: {
    label: 'Dusty Rose',
    bg: 'bg-[#F8ECEB]',
    border: 'border-[#E6CECC]',
    swatch: '#F8ECEB',
  },
  sky: {
    label: 'Mist Blue',
    bg: 'bg-[#ECF2F7]',
    border: 'border-[#CEDCE8]',
    swatch: '#ECF2F7',
  },
};

export const INK_COLORS = [
  { label: 'Charcoal', value: '#2C2A27' },
  { label: 'Terracotta', value: '#B85D43' },
  { label: 'Forest', value: '#3F6A52' },
  { label: 'Indigo', value: '#3B5482' },
] as const;

export const BRUSH_SIZES = [
  { label: 'Fine', value: 2.5 },
  { label: 'Bold', value: 6 },
] as const;

/**
 * Visual Decay Engine:
 * Tapers smoothly from 1.0 down to a readable floor of 0.25 over 24 hours.
 */
export function computeWispOpacity(expiresAt: number, now: number): number {
  const remainingMs = expiresAt - now;
  if (remainingMs <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, remainingMs / WISP_TTL_MS));
  return Number((0.25 + 0.75 * ratio).toFixed(3));
}

export function formatTimeRemaining(expiresAt: number, now: number): string {
  const remainingMs = Math.max(0, expiresAt - now);
  const totalMinutes = Math.floor(remainingMs / 60_000);
  if (totalMinutes < 1) return '<1m';
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours >= 6 || mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/**
 * Deterministic slight tilt between -3deg and +3deg based on wisp ID.
 */
export function getWispRotation(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const normalized = (Math.abs(hash) % 601) / 100 - 3; // -3.00 to +3.00
  return Number(normalized.toFixed(2));
}
