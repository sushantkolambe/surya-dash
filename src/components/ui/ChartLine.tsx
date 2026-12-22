"use client";

// Adapted from 21st.dev's Chart Line (id 39296, mirukullacode); raw copy in vendor/21st/chart-line.tsx.txt.
// Kept: the smooth line, the dotted area under it, the draw-in, the pulsing marker on the last point,
// the snapping crosshair with a tooltip, and arrow-key stepping.
// Changed: the fetch lacked its chart-kit helpers, so this is one self-contained file; CSS animations replace the
// motion package; x is a number (minutes), so a half-finished day fills only its part of the axis; one series plus
// an optional dashed expected line, labelled by the page; the headline and card are left to the page; Solstice tokens
// replace the dark theme.

import * as React from "react";
import { smoothPath, type Point } from "@/lib/smooth";

type LinePoint = { x: number; y: number; label: string; value: string };
type Tick = { at: number; label: string };

type Props = {
  points: LinePoint[];
  /** A dashed reference line behind the series, such as the forecast. */
  expected?: { x: number; y: number }[];
  xMin: number;
  xMax: number;
  yMax: number;
  xTicks: Tick[];
  yTicks: Tick[];
  ariaLabel: string;
};

const PAD = { t: 12, r: 14, b: 26, l: 52 };

export function ChartLine({ points, expected, xMin, xMax, yMax, xTicks, yTicks, ariaLabel }: Props) {
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const box = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState({ w: 360, h: 200 }); // drawn at this size until measured, so it shows without scripts
  const [active, setActive] = React.useState<number | null>(null);

  React.useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { w, h } = size;
  const plotW = Math.max(w - PAD.l - PAD.r, 1), plotH = Math.max(h - PAD.t - PAD.b, 1);
  const xAt = (x: number) => PAD.l + ((x - xMin) / (xMax - xMin)) * plotW;
  const yAt = (y: number) => PAD.t + (1 - y / yMax) * plotH;
  const base = yAt(0);
  const pts: Point[] = points.map((p) => [xAt(p.x), yAt(p.y)]);
  const line = smoothPath(pts);
  const area = pts.length ? `${line}L${pts.at(-1)![0]},${base}L${pts[0][0]},${base}Z` : "";
  const last = pts.at(-1);
  const n = points.length;

  const nearest = (px: number) => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(pts[i][0] - px) < Math.abs(pts[best][0] - px)) best = i;
    return best;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const moves: Record<string, (a: number | null) => number | null> = {
      ArrowRight: (a) => (a === null ? 0 : Math.min(n - 1, a + 1)),
      ArrowLeft: (a) => (a === null ? n - 1 : Math.max(0, a - 1)),
      Home: () => 0,
      End: () => n - 1,
      Escape: () => null,
    };
    const move = moves[e.key];
    if (!move || !n) return;
    e.preventDefault();
    setActive(move);
  };

  const a = active === null ? null : { p: points[active], x: pts[active][0], y: pts[active][1] };

  return (
    <div
      ref={box}
      tabIndex={0}
      role="group"
      aria-label={`${ariaLabel} Use the arrow keys to read each reading.`}
      onKeyDown={onKeyDown}
      onBlur={() => setActive(null)}
      className="relative min-h-40 flex-1 touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
        onPointerMove={(e) => setActive(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left))}
        onPointerLeave={() => setActive(null)}
      >
        <defs>
          <pattern id={`${uid}-dots`} width="5" height="5" patternUnits="userSpaceOnUse">
            <circle cx="1.25" cy="1.25" r="1.1" className="fill-gold" />
            <circle cx="3.75" cy="3.75" r="1.1" className="fill-gold" />
          </pattern>
        </defs>

        {yTicks.map((t) => (
          <g key={t.at}>
            <line x1={PAD.l} x2={w - PAD.r} y1={yAt(t.at)} y2={yAt(t.at)} className="stroke-rule" strokeDasharray="3 4" />
            <text x={PAD.l - 10} y={yAt(t.at)} textAnchor="end" dominantBaseline="middle" className="fill-muted font-outlier text-sm font-semibold tabular-nums">
              {t.label}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t.at} x={xAt(t.at)} y={h - 6} textAnchor="middle" className="fill-muted font-outlier text-sm font-semibold tabular-nums">
            {t.label}
          </text>
        ))}

        <path d={area} fill={`url(#${uid}-dots)`} className="animate-chart-reveal motion-reduce:animate-none" />
        {expected && (
          // a paper halo under the dashes keeps them readable across the dotted area
          <g className="fill-none" strokeLinecap="round" strokeLinejoin="round">
            <path d={smoothPath(expected.map((p) => [xAt(p.x), yAt(p.y)]))} className="stroke-paper-2" strokeWidth={5} />
            <path d={smoothPath(expected.map((p) => [xAt(p.x), yAt(p.y)]))} className="stroke-ink" strokeWidth={2} strokeDasharray="6 5" />
          </g>
        )}
        <path d={line} pathLength={1} strokeDasharray={1} className="animate-chart-draw motion-reduce:animate-none fill-none stroke-ink" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />

        {a && (
          <g pointerEvents="none">
            <line x1={a.x} x2={a.x} y1={PAD.t - 4} y2={base} className="stroke-ink" strokeOpacity={0.3} strokeDasharray="3 3" />
            <circle cx={a.x} cy={a.y} r={5} className="fill-gold stroke-paper-2" strokeWidth={2.5} />
          </g>
        )}

        {last && (
          <g pointerEvents="none" transform={`translate(${last[0]} ${last[1]})`}>
            <circle r={7} className="animate-chart-pulse motion-reduce:hidden origin-center opacity-0 transform-fill fill-accent" />
            <circle r={7.5} className="fill-paper-2" />
            <circle r={4.5} className="fill-accent" />
          </g>
        )}
      </svg>

      {a && (
        <p
          className="pointer-events-none absolute whitespace-nowrap font-outlier text-sm font-semibold tabular-nums z-10 -translate-x-1/2 -translate-y-full bg-ink px-2 py-1 text-paper-2"
          style={{ left: Math.min(Math.max(a.x, 60), w - 60), top: Math.max(a.y - 10, 24) }}
        >
          {a.p.label} <span className="text-paper-3">{a.p.value}</span>
        </p>
      )}
    </div>
  );
}
