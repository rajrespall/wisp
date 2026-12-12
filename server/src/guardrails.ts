import crypto from 'node:crypto';
import type { Request } from 'express';

const IP_HASH_SALT = process.env.IP_HASH_SALT || 'wisp-local-dev-salt';

/**
 * Extracts the client IP (respecting Express `trust proxy` on Render)
 * and returns a non-reversible SHA-256 hash so raw IPs are never stored.
 */
export function getHashedClientIp(req: Request): string {
  const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
  return crypto
    .createHash('sha256')
    .update(`${IP_HASH_SALT}:${rawIp}`)
    .digest('hex')
    .slice(0, 24);
}

/**
 * Verifies a Cloudflare Turnstile token server-side.
 * If TURNSTILE_SECRET_KEY is not configured (local development), verification is skipped.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp?: string,
): Promise<{ ok: boolean; error?: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true };
  }

  if (!token || !token.trim()) {
    return { ok: false, error: 'Verification challenge required. Please try again.' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const formData = new URLSearchParams();
    formData.set('secret', secret);
    formData.set('response', token.trim());
    if (remoteIp) {
      formData.set('remoteip', remoteIp);
    }

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formData.toString(),
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, error: 'Bot verification service unavailable. Please retry.' };
    }

    const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (!data.success) {
      return { ok: false, error: 'Human verification failed. Please refresh and try again.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Bot verification timed out. Please retry.' };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Lightweight word-boundary profanity / hate-speech filter for text wisps.
 */
const BLOCKED_TERMS = [
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'kike',
  'spic',
  'chink',
  'tranny',
  'cunt',
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'motherfucker',
  'dickhead',
  'slut',
  'whore',
  'kys',
];

const PROFANITY_REGEX = new RegExp(`\\b(${BLOCKED_TERMS.join('|')})(s|es|ed|ing)?\\b`, 'i');

export function containsProfanity(text: string): boolean {
  // Normalize common leetspeak substitutions before checking
  const normalized = text
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's');

  return PROFANITY_REGEX.test(text) || PROFANITY_REGEX.test(normalized);
}
