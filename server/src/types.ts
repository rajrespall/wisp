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

export const WISP_TTL_SECONDS = 86_400; // 24 hours
export const WISP_TTL_MS = WISP_TTL_SECONDS * 1000;
export const MAX_ACTIVE_WISPS = 150;
export const MAX_TEXT_LENGTH = 240;
export const MAX_DOODLE_BYTES = 15 * 1024; // 15 KB
export const FLAG_REMOVAL_THRESHOLD = 3;
