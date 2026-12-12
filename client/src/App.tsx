import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, Map as MapIcon, Plus, Sparkles } from 'lucide-react';
import { WispCard } from './components/WispCard';
import { WispComposerModal } from './components/WispComposerModal';
import { createSocket, fetchWisps, flagWisp } from './lib/api';
import type { Wisp } from './types';

export default function App() {
  const [wisps, setWisps] = useState<Wisp[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [visitors, setVisitors] = useState(1);
  const [connected, setConnected] = useState(false);

  // Clock used by the Visual Decay Engine — updated every 60 seconds
  const [now, setNow] = useState(() => Date.now());

  // Desktop view mode: freeform spatial canvas (default) or tidy masonry/grid
  const [desktopMode, setDesktopMode] = useState<'freeform' | 'grid'>('freeform');
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  // Composer modal state
  const [composerOpen, setComposerOpen] = useState(false);
  const [pendingCoords, setPendingCoords] = useState<{ x: number; y: number } | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);

  // Track viewport breakpoint for automatic mobile feed fallback
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // 60-second decay tick: recalculates opacity and cleanly unmounts expired wisps
  useEffect(() => {
    const interval = setInterval(() => {
      const current = Date.now();
      setNow(current);
      setWisps((prev) => prev.filter((w) => w.expiresAt > current));
    }, 60_000);
    return () => clearInterval(interval);
  }, []);

  // Hydrate initial wisps + connect Socket.IO
  useEffect(() => {
    let active = true;

    fetchWisps()
      .then((data) => {
        if (!active) return;
        setWisps(data.wisps);
        setVisitors(Math.max(1, data.visitors || 1));
        setNow(Date.now());
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Could not reach the wall.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const socket = createSocket();

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    socket.on('presence:count', (payload: { visitors: number; activeWisps: number }) => {
      if (typeof payload?.visitors === 'number') {
        setVisitors(Math.max(1, payload.visitors));
      }
    });

    socket.on('wisp:created', (incoming: Wisp) => {
      setWisps((prev) => {
        if (prev.some((w) => w.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 150);
      });
    });

    socket.on('wisp:removed', ({ id }: { id: string }) => {
      setWisps((prev) => prev.filter((w) => w.id !== id));
    });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, []);

  const visibleWisps = useMemo(
    () =>
      wisps
        .filter((w) => w.expiresAt > now)
        .sort((a, b) => b.createdAt - a.createdAt),
    [wisps, now],
  );

  const handleCreated = useCallback((wisp: Wisp) => {
    setNow(Date.now());
    setWisps((prev) => {
      if (prev.some((w) => w.id === wisp.id)) return prev;
      return [wisp, ...prev].slice(0, 150);
    });
  }, []);

  const handleFlag = useCallback(async (id: string) => {
    const result = await flagWisp(id);
    if (result.removed) {
      setWisps((prev) => prev.filter((w) => w.id !== id));
    }
  }, []);

  const handleBoardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isMobile || desktopMode !== 'freeform') return;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Number(Math.min(0.92, Math.max(0.08, (e.clientX - rect.left) / rect.width)).toFixed(4));
    const y = Number(Math.min(0.92, Math.max(0.08, (e.clientY - rect.top) / rect.height)).toFixed(4));
    setPendingCoords({ x, y });
    setComposerOpen(true);
  };

  const openFreshComposer = () => {
    setPendingCoords(null);
    setComposerOpen(true);
  };

  const effectiveMode = isMobile ? 'mobile-feed' : desktopMode;

  return (
    <div className="paper-wall-bg flex min-h-screen flex-col">
      {/* Minimal ambient top header */}
      <header className="sticky top-0 z-40 border-b border-[#E4DCCD]/80 bg-[#F6F3EC]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-baseline gap-2.5">
            <h1 className="font-serif text-2xl font-medium tracking-tight text-paper-ink">Wisp</h1>
            <span className="hidden text-xs text-paper-muted sm:inline">
              ephemeral public wall · fades in 24h
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Ambient presence pill */}
            <div
              className="flex items-center gap-2 rounded-full border border-[#E2DACB] bg-white/75 px-3 py-1.5 text-xs text-paper-muted shadow-sm"
              title={connected ? 'Live updates connected' : 'Reconnecting…'}
            >
              <span
                className={[
                  'h-2 w-2 rounded-full',
                  connected ? 'bg-emerald-500 animate-gentle-pulse' : 'bg-amber-400',
                ].join(' ')}
              />
              <span className="font-mono text-[11px] text-paper-ink">
                {visitors} {visitors === 1 ? 'here' : 'here'}
              </span>
              <span className="text-[#C7BFAE]">·</span>
              <span className="font-mono text-[11px]">
                {visibleWisps.length} {visibleWisps.length === 1 ? 'wisp' : 'wisps'}
              </span>
            </div>

            {/* Desktop layout toggle */}
            {!isMobile && (
              <div className="flex items-center rounded-full border border-[#E2DACB] bg-white/70 p-0.5 text-paper-muted">
                <button
                  type="button"
                  onClick={() => setDesktopMode('freeform')}
                  title="Freeform Wall"
                  className={[
                    'rounded-full p-1.5 transition',
                    desktopMode === 'freeform'
                      ? 'bg-paper-ink text-[#FAF7F0]'
                      : 'hover:text-paper-ink',
                  ].join(' ')}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDesktopMode('grid')}
                  title="Tidy Grid"
                  className={[
                    'rounded-full p-1.5 transition',
                    desktopMode === 'grid'
                      ? 'bg-paper-ink text-[#FAF7F0]'
                      : 'hover:text-paper-ink',
                  ].join(' ')}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Wall Area */}
      <main className="relative flex-1">
        {loading && (
          <div className="flex min-h-[60vh] items-center justify-center">
            <p className="font-serif text-base italic text-paper-muted">Warming up the wall…</p>
          </div>
        )}

        {!loading && loadError && (
          <div className="mx-auto mt-16 max-w-sm rounded-2xl border border-[#E4DCCD] bg-white/80 p-6 text-center shadow-sm">
            <p className="font-serif text-lg text-paper-ink">The wall is quiet right now</p>
            <p className="mt-1 text-xs text-paper-muted">{loadError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-paper-ink px-4 py-2 text-xs font-medium text-[#FAF7F0] hover:bg-[#3A3630]"
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !loadError && visibleWisps.length === 0 && (
          <div className="flex min-h-[65vh] flex-col items-center justify-center px-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E2DACB] bg-white/75 text-paper-muted shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="mt-4 font-serif text-2xl text-paper-ink">A fresh, blank wall</h2>
            <p className="mt-1.5 max-w-xs text-sm text-paper-muted">
              Be the first to leave a short note, tiny doodle, or favorite track. Everything disappears
              after 24 hours.
            </p>
            <button
              type="button"
              onClick={openFreshComposer}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-paper-ink px-5 py-2.5 text-sm font-medium text-[#FAF7F0] shadow-md transition hover:bg-[#3A3630]"
            >
              <Plus className="h-4 w-4" />
              Drop the first Wisp
            </button>
          </div>
        )}

        {/* Desktop Freeform Spatial Wall */}
        {!loading && !loadError && visibleWisps.length > 0 && effectiveMode === 'freeform' && (
          <div className="relative h-[calc(100vh-61px)] w-full overflow-auto">
            <div
              ref={boardRef}
              onClick={handleBoardClick}
              title="Click any open space to pin a wisp there"
              className="relative mx-auto min-h-[760px] min-w-[1120px] h-full w-full cursor-cell"
            >
              {visibleWisps.map((wisp) => (
                <WispCard
                  key={wisp.id}
                  wisp={wisp}
                  now={now}
                  layout="freeform"
                  onFlag={handleFlag}
                />
              ))}
            </div>
          </div>
        )}

        {/* Desktop Tidy Grid OR Mobile Single-Column Feed (newest first) */}
        {!loading && !loadError && visibleWisps.length > 0 && effectiveMode !== 'freeform' && (
          <div className="mx-auto max-w-5xl px-4 pb-28 pt-6 sm:px-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleWisps.map((wisp) => (
                <WispCard key={wisp.id} wisp={wisp} now={now} layout="feed" onFlag={handleFlag} />
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Floating "Drop a Wisp" CTA */}
      <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
        <button
          type="button"
          onClick={openFreshComposer}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[#3B3630] bg-paper-ink px-5 py-3 text-sm font-medium text-[#FAF7F0] shadow-xl transition hover:-translate-y-0.5 hover:bg-[#3A3630] active:translate-y-0"
        >
          <Plus className="h-4 w-4" />
          Drop a Wisp
        </button>
      </div>

      {/* Three-Mode Composer Modal */}
      <WispComposerModal
        open={composerOpen}
        coords={pendingCoords}
        onClose={() => {
          setComposerOpen(false);
          setPendingCoords(null);
        }}
        onCreated={handleCreated}
      />
    </div>
  );
}
