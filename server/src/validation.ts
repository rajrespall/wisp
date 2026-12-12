import { z } from 'zod';
import { MAX_DOODLE_BYTES, MAX_TEXT_LENGTH } from './types.js';
import { parseSupportedSongUrl } from './oembed.js';

export const ALLOWED_COLORS = ['cream', 'amber', 'sage', 'blush', 'sky'] as const;

export const ALLOWED_INK_COLORS = [
  '#2C2A27', // charcoal
  '#B85D43', // terracotta
  '#3F6A52', // forest
  '#3B5482', // indigo
] as const;

const pointSchema = z.tuple([
  z.number().finite().min(0).max(240),
  z.number().finite().min(0).max(240),
]);

const strokeSchema = z.object({
  color: z.enum(ALLOWED_INK_COLORS),
  width: z.union([z.literal(2.5), z.literal(6)]),
  points: z.array(pointSchema).min(1).max(600),
});

const baseFields = {
  color: z.enum(ALLOWED_COLORS).default('cream'),
  x: z.number().finite().min(0).max(1).optional(),
  y: z.number().finite().min(0).max(1).optional(),
  turnstileToken: z.string().max(4096).optional(),
};

const textWispSchema = z.object({
  ...baseFields,
  type: z.literal('text'),
  payload: z.object({
    text: z
      .string()
      .transform((s) => s.trim())
      .refine((s) => s.length >= 1, 'Note cannot be empty.')
      .refine(
        (s) => s.length <= MAX_TEXT_LENGTH,
        `Note must be ${MAX_TEXT_LENGTH} characters or fewer.`,
      ),
  }),
});

const doodleWispSchema = z.object({
  ...baseFields,
  type: z.literal('doodle'),
  payload: z
    .object({
      strokes: z.array(strokeSchema).min(1, 'Draw at least one stroke.').max(120),
    })
    .refine(
      (val) => Buffer.byteLength(JSON.stringify(val.strokes), 'utf8') <= MAX_DOODLE_BYTES,
      'Doodle is too complex (exceeds 15 KB limit). Try clearing or drawing fewer strokes.',
    ),
});

const songWispSchema = z.object({
  ...baseFields,
  type: z.literal('song'),
  payload: z.object({
    url: z
      .string()
      .trim()
      .refine((url) => parseSupportedSongUrl(url) !== null, {
        message: 'Only Spotify track links and YouTube video links are supported.',
      }),
  }),
});

export const createWispSchema = z.discriminatedUnion('type', [
  textWispSchema,
  doodleWispSchema,
  songWispSchema,
]);

export type CreateWispInput = z.infer<typeof createWispSchema>;
