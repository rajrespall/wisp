import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Music2, PenTool, Sparkles, Type, X } from 'lucide-react';
import { createWisp, previewSongUrl } from '../lib/api';
import {
  MAX_TEXT_LENGTH,
  WISP_COLORS,
  type DoodleStroke,
  type SongMetadata,
  type Wisp,
  type WispColor,
  type WispType,
} from '../types';
import { DoodleCanvas } from './DoodleCanvas';
import { TurnstileWidget } from './TurnstileWidget';

interface WispComposerModalProps {
  open: boolean;
  coords?: { x: number; y: number } | null;
  onClose: () => void;
  onCreated: (wisp: Wisp) => void;
}

const COLOR_KEYS = Object.keys(WISP_COLORS) as WispColor[];

export function WispComposerModal({
  open,
  coords,
  onClose,
  onCreated,
}: WispComposerModalProps) {
  const [tab, setTab] = useState<WispType>('text');
  const [color, setColor] = useState<WispColor>('cream');

  // Text state
  const [text, setText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Doodle state
  const [strokes, setStrokes] = useState<DoodleStroke[]>([]);

  // Song state
  const [songUrl, setSongUrl] = useState('');
  const [songPreview, setSongPreview] = useState<SongMetadata | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Submission & Turnstile state
  const [turnstileToken, setTurnstileToken] = useState<string | undefined>(undefined);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleTurnstileToken = useCallback((token: string | undefined) => {
    setTurnstileToken(token);
  }, []);

  // Auto-focus textarea when modal opens on Text tab
  useEffect(() => {
    if (open && tab === 'text') {
      const id = setTimeout(() => textareaRef.current?.focus(), 60);
      return () => clearTimeout(id);
    }
  }, [open, tab]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Debounced song preview lookup
  useEffect(() => {
    if (tab !== 'song') return;
    const trimmed = songUrl.trim();
    if (!trimmed) {
      setSongPreview(null);
      setPreviewError(null);
      return;
    }

    const looksValid =
      /open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/[A-Za-z0-9]{22}/.test(trimmed) ||
      /(?:youtube\.com\/watch\?.*v=|youtu\.be\/)[A-Za-z0-9_-]{11}/.test(trimmed);

    if (!looksValid) {
      setSongPreview(null);
      setPreviewError('Paste a Spotify track link or YouTube video URL.');
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);

    const timer = setTimeout(async () => {
      try {
        const meta = await previewSongUrl(trimmed);
        if (!cancelled) {
          setSongPreview(meta);
          setPreviewError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSongPreview(null);
          setPreviewError(err instanceof Error ? err.message : 'Could not fetch song info.');
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [songUrl, tab]);

  if (!open) return null;

  const canSubmit =
    !submitting &&
    ((tab === 'text' && text.trim().length > 0 && text.trim().length <= MAX_TEXT_LENGTH) ||
      (tab === 'doodle' && strokes.length > 0) ||
      (tab === 'song' && songPreview !== null && !previewLoading));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);

    try {
      const common = {
        color,
        x: coords?.x,
        y: coords?.y,
        turnstileToken,
      };

      let created: Wisp;
      if (tab === 'text') {
        created = await createWisp({
          ...common,
          type: 'text',
          payload: { text: text.trim() },
        });
      } else if (tab === 'doodle') {
        created = await createWisp({
          ...common,
          type: 'doodle',
          payload: { strokes },
        });
      } else {
        created = await createWisp({
          ...common,
          type: 'song',
          payload: { url: songUrl.trim() },
        });
      }

      // Reset form cleanly
      setText('');
      setStrokes([]);
      setSongUrl('');
      setSongPreview(null);
      setTurnstileReset((n) => n + 1);
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setTurnstileReset((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-paper-ink/35 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="composer-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[#E2DACB] bg-[#FAF7F0] p-5 shadow-2xl animate-wisp-enter"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between">
          <div>
            <h2 id="composer-title" className="font-serif text-xl font-medium text-paper-ink">
              Drop a Wisp
            </h2>
            <p className="text-xs text-paper-muted">
              Stays on the wall for 24 hours, then fades away.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="rounded-lg p-1.5 text-paper-muted transition hover:bg-black/5 hover:text-paper-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Three-mode tabs */}
        <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-black/[0.045] p-1">
          {(
            [
              { id: 'text', label: 'Note', icon: Type },
              { id: 'doodle', label: 'Doodle', icon: PenTool },
              { id: 'song', label: 'Song', icon: Music2 },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={[
                'flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition',
                tab === id
                  ? 'bg-white text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink',
              ].join(' ')}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Mode 1: Text */}
          {tab === 'text' && (
            <div>
              <textarea
                ref={textareaRef}
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, MAX_TEXT_LENGTH))}
                rows={4}
                maxLength={MAX_TEXT_LENGTH}
                placeholder="Write a passing thought, a quiet reminder, or something kind…"
                className={[
                  'w-full resize-none rounded-xl border p-3.5 font-serif text-[16px] leading-relaxed text-paper-ink placeholder:text-paper-muted/55 focus:outline-none focus:ring-2 focus:ring-paper-ink/15',
                  WISP_COLORS[color].bg,
                  WISP_COLORS[color].border,
                ].join(' ')}
              />
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-paper-muted">
                <span>No accounts, no edits</span>
                <span
                  className={[
                    'font-mono',
                    text.length >= MAX_TEXT_LENGTH - 20 ? 'text-amber-800 font-medium' : '',
                  ].join(' ')}
                >
                  {text.length} / {MAX_TEXT_LENGTH}
                </span>
              </div>
            </div>
          )}

          {/* Mode 2: Doodle */}
          {tab === 'doodle' && <DoodleCanvas strokes={strokes} onChange={setStrokes} />}

          {/* Mode 3: Song */}
          {tab === 'song' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="song-url" className="block text-xs font-medium text-paper-muted">
                  Spotify track or YouTube link
                </label>
                <input
                  id="song-url"
                  type="url"
                  value={songUrl}
                  onChange={(e) => setSongUrl(e.target.value)}
                  placeholder="https://open.spotify.com/track/... or https://youtu.be/..."
                  className="mt-1.5 w-full rounded-xl border border-[#DFD7C8] bg-white px-3.5 py-2.5 text-sm text-paper-ink placeholder:text-paper-muted/50 focus:outline-none focus:ring-2 focus:ring-paper-ink/15"
                />
              </div>

              {previewLoading && (
                <div className="flex items-center gap-2 rounded-xl border border-[#E5DDD0] bg-white/60 p-3 text-xs text-paper-muted">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Looking up track metadata…
                </div>
              )}

              {previewError && !previewLoading && (
                <p className="text-xs text-amber-800">{previewError}</p>
              )}

              {songPreview && !previewLoading && (
                <div
                  className={[
                    'flex items-center gap-3 rounded-xl border p-3',
                    WISP_COLORS[color].bg,
                    WISP_COLORS[color].border,
                  ].join(' ')}
                >
                  {songPreview.thumbnailUrl ? (
                    <img
                      src={songPreview.thumbnailUrl}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-md object-cover ring-1 ring-black/10"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-paper-ink/5">
                      <Music2 className="h-5 w-5 text-paper-muted" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-paper-muted">
                      {songPreview.provider}
                    </span>
                    <p className="truncate text-sm font-medium text-paper-ink">
                      {songPreview.title}
                    </p>
                    <p className="truncate text-xs text-paper-muted">{songPreview.author}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Paper tint swatches */}
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-paper-muted">Paper tint</span>
            <div className="flex items-center gap-2">
              {COLOR_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColor(key)}
                  title={WISP_COLORS[key].label}
                  aria-label={WISP_COLORS[key].label}
                  className={[
                    'h-6 w-6 rounded-full border transition',
                    color === key
                      ? 'scale-110 border-paper-ink ring-2 ring-paper-ink/20'
                      : 'border-black/15 hover:scale-105',
                  ].join(' ')}
                  style={{ backgroundColor: WISP_COLORS[key].swatch }}
                />
              ))}
            </div>
          </div>

          {/* Invisible/Managed Cloudflare Turnstile */}
          <TurnstileWidget onToken={handleTurnstileToken} resetSignal={turnstileReset} />

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={!canSubmit}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-paper-ink px-4 py-2.5 text-sm font-medium text-[#FAF7F0] shadow-sm transition hover:bg-[#3A3630] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Pinning to wall…
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Pin to Wall
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
