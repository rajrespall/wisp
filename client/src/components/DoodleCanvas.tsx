import { useEffect, useRef, useState } from 'react';
import { Trash2, Undo2 } from 'lucide-react';
import {
  BRUSH_SIZES,
  INK_COLORS,
  MAX_DOODLE_BYTES,
  type DoodleStroke,
} from '../types';

interface DoodleCanvasProps {
  strokes: DoodleStroke[];
  onChange: (strokes: DoodleStroke[]) => void;
}

const CANVAS_SIZE = 240;
const MIN_POINT_DISTANCE = 2.5;

export function DoodleCanvas({ strokes, onChange }: DoodleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[0].value);
  const [brushSize, setBrushSize] = useState<number>(BRUSH_SIZES[0].value);
  const activeStrokeRef = useRef<DoodleStroke | null>(null);
  const isDrawingRef = useRef(false);

  const byteSize = new TextEncoder().encode(JSON.stringify(strokes)).length;
  const usagePct = Math.min(100, Math.round((byteSize / MAX_DOODLE_BYTES) * 100));

  // Redraw canvas whenever committed strokes change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== CANVAS_SIZE * dpr) {
      canvas.width = CANVAS_SIZE * dpr;
      canvas.height = CANVAS_SIZE * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    for (const stroke of strokes) {
      drawStroke(ctx, stroke);
    }
    ctx.restore();
  }, [strokes]);

  function drawStroke(ctx: CanvasRenderingContext2D, stroke: DoodleStroke) {
    if (stroke.points.length === 0) return;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.points.length === 1) {
      const [x, y] = stroke.points[0];
      ctx.beginPath();
      ctx.arc(x, y, stroke.width / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0][0], stroke.points[0][1]);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i][0], stroke.points[i][1]);
    }
    ctx.stroke();
  }

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE;
    return [
      Number(Math.min(CANVAS_SIZE, Math.max(0, x)).toFixed(1)),
      Number(Math.min(CANVAS_SIZE, Math.max(0, y)).toFixed(1)),
    ];
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (byteSize >= MAX_DOODLE_BYTES) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    isDrawingRef.current = true;
    activeStrokeRef.current = {
      color: inkColor,
      width: brushSize,
      points: [pt],
    };

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const dpr = window.devicePixelRatio || 1;
      ctx.save();
      ctx.scale(dpr, dpr);
      drawStroke(ctx, activeStrokeRef.current);
      ctx.restore();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getPoint(e);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    const dist = Math.hypot(pt[0] - last[0], pt[1] - last[1]);
    if (dist < MIN_POINT_DISTANCE) return;
    if (pts.length >= 580) return;

    pts.push(pt);

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const dpr = window.devicePixelRatio || 1;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.strokeStyle = activeStrokeRef.current.color;
      ctx.lineWidth = activeStrokeRef.current.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(last[0], last[1]);
      ctx.lineTo(pt[0], pt[1]);
      ctx.stroke();
      ctx.restore();
    }
  };

  const commitStroke = () => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    isDrawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    onChange([...strokes, finished]);
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative overflow-hidden rounded-xl border border-[#DFD7C8] bg-[#FFFDF9] shadow-inner">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={commitStroke}
          onPointerCancel={commitStroke}
          className="block h-[240px] w-[240px] cursor-crosshair touch-none"
        />
        {strokes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-paper-muted/50">
            Draw something small…
          </div>
        )}
      </div>

      {/* Controls: 4 ink colors, 2 brush sizes, Undo & Clear */}
      <div className="flex w-full items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5" role="group" aria-label="Ink color">
          {INK_COLORS.map((ink) => (
            <button
              key={ink.value}
              type="button"
              onClick={() => setInkColor(ink.value)}
              title={ink.label}
              aria-label={ink.label}
              className={[
                'h-6 w-6 rounded-full border transition',
                inkColor === ink.value
                  ? 'scale-110 border-paper-ink ring-2 ring-paper-ink/20'
                  : 'border-black/15 hover:scale-105',
              ].join(' ')}
              style={{ backgroundColor: ink.value }}
            />
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-black/[0.04] p-0.5">
          {BRUSH_SIZES.map((size) => (
            <button
              key={size.value}
              type="button"
              onClick={() => setBrushSize(size.value)}
              className={[
                'flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition',
                brushSize === size.value
                  ? 'bg-white text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink',
              ].join(' ')}
            >
              <span
                className="rounded-full bg-current"
                style={{ width: size.value * 1.4, height: size.value * 1.4 }}
              />
              {size.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChange(strokes.slice(0, -1))}
            disabled={strokes.length === 0}
            title="Undo last stroke"
            className="rounded-lg p-1.5 text-paper-muted transition hover:bg-black/5 hover:text-paper-ink disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            disabled={strokes.length === 0}
            title="Clear canvas"
            className="rounded-lg p-1.5 text-paper-muted transition hover:bg-black/5 hover:text-rose-700 disabled:opacity-35"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {usagePct >= 75 && (
        <p className="font-mono text-[11px] text-amber-800">
          Ink budget: {usagePct}% used (15 KB max)
        </p>
      )}
    </div>
  );
}
