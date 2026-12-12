import { useState } from 'react';
import { ExternalLink, Flag, Music2 } from 'lucide-react';
import {
  WISP_COLORS,
  computeWispOpacity,
  formatTimeRemaining,
  getWispRotation,
  type DoodleStroke,
  type Wisp,
} from '../types';

interface WispCardProps {
  wisp: Wisp;
  now: number;
  layout: 'freeform' | 'feed';
  onFlag: (id: string) => Promise<void>;
}

function strokeToSvgPath(stroke: DoodleStroke): string {
  const pts = stroke.points;
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    const [x, y] = pts[0];
    return `M ${x} ${y} L ${x + 0.1} ${y + 0.1}`;
  }
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i][0]} ${pts[i][1]}`;
  }
  return d;
}

export function WispCard({ wisp, now, layout, onFlag }: WispCardProps) {
  const [hovered, setHovered] = useState(false);
  const [flagged, setFlagged] = useState(false);
  const [flagging, setFlagging] = useState(false);

  const theme = WISP_COLORS[wisp.color] ?? WISP_COLORS.cream;
  const decayOpacity = computeWispOpacity(wisp.expiresAt, now);
  const timeLeft = formatTimeRemaining(wisp.expiresAt, now);
  const rotation = layout === 'freeform' ? getWispRotation(wisp.id) : 0;

  const handleFlag = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (flagged || flagging) return;
    setFlagging(true);
    try {
      await onFlag(wisp.id);
      setFlagged(true);
    } catch {
      // Silently ignore if already removed
    } finally {
      setFlagging(false);
    }
  };

  const freeformStyle: React.CSSProperties | undefined =
    layout === 'freeform'
      ? {
          left: `${wisp.x * 100}%`,
          top: `${wisp.y * 100}%`,
          transform: `translate(-50%, -50%) rotate(${hovered ? 0 : rotation}deg) scale(${
            hovered ? 1.03 : 1
          })`,
          zIndex: hovered ? 30 : 10,
        }
      : undefined;

  return (
    <article
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={(e) => e.stopPropagation()}
      style={{
        ...freeformStyle,
        opacity: hovered ? 1 : decayOpacity,
      }}
      className={[
        'group rounded-xl border p-4 transition-[opacity,transform,box-shadow] duration-300 ease-out animate-wisp-enter',
        theme.bg,
        theme.border,
        hovered ? 'shadow-wisp-hover' : 'shadow-wisp',
        layout === 'freeform' ? 'absolute w-[248px]' : 'relative w-full',
      ].join(' ')}
    >
      {/* Subtle paper pin dot */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-paper-ink/15"
      />

      {/* Content */}
      <div className="pt-1.5">
        {wisp.type === 'text' && (
          <p className="whitespace-pre-wrap break-words font-serif text-[16px] leading-relaxed text-paper-ink">
            {wisp.payload.text}
          </p>
        )}

        {wisp.type === 'doodle' && wisp.payload.strokes && (
          <div className="mx-auto aspect-square w-full max-w-[216px] overflow-hidden rounded-lg bg-white/55 ring-1 ring-black/5">
            <svg
              viewBox="0 0 240 240"
              className="h-full w-full"
              role="img"
              aria-label="Hand-drawn doodle wisp"
            >
              {wisp.payload.strokes.map((stroke, idx) => (
                <path
                  key={idx}
                  d={strokeToSvgPath(stroke)}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={stroke.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </svg>
          </div>
        )}

        {wisp.type === 'song' && wisp.payload.song && (
          <a
            href={wisp.payload.song.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start gap-3 rounded-lg bg-white/60 p-2.5 ring-1 ring-black/5 transition hover:bg-white/90"
          >
            {wisp.payload.song.thumbnailUrl ? (
              <img
                src={wisp.payload.song.thumbnailUrl}
                alt=""
                loading="lazy"
                className="h-12 w-12 shrink-0 rounded-md object-cover ring-1 ring-black/10"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-paper-ink/5 text-paper-muted">
                <Music2 className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={[
                    'inline-block rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider',
                    wisp.payload.song.provider === 'spotify'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800',
                  ].join(' ')}
                >
                  {wisp.payload.song.provider}
                </span>
                <ExternalLink className="ml-auto h-3 w-3 shrink-0 text-paper-muted opacity-70" />
              </div>
              <p className="mt-1 line-clamp-2 text-[13px] font-medium leading-snug text-paper-ink">
                {wisp.payload.song.title}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-paper-muted">
                {wisp.payload.song.author}
              </p>
            </div>
          </a>
        )}
      </div>

      {/* Footer: subtle lifespan + silent flag */}
      <div className="mt-3 flex items-center justify-between text-[11px] text-paper-muted/80">
        <span className="font-mono tracking-tight" title="Time left before this wisp fades away">
          {timeLeft} left
        </span>

        <button
          type="button"
          onClick={handleFlag}
          disabled={flagged || flagging}
          title={flagged ? 'Flagged' : 'Quietly flag this wisp'}
          className={[
            'inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition',
            flagged
              ? 'text-paper-muted/60 cursor-default'
              : 'opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-black/5 hover:text-paper-ink',
          ].join(' ')}
        >
          <Flag className="h-3 w-3" />
          {flagged && <span>Flagged</span>}
        </button>
      </div>
    </article>
  );
}
