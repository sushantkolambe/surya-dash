// Adapted from Radial Progress on 21st.dev, ported from doodle-ui (https://github.com/KanchanaSW/doodle-ui).
// Copyright (c) 2026 KanchanaSW (doodle-ui), MIT License. Raw copy in vendor/21st/radial-progress.tsx.txt.
// Kept: the open tick gauge (48 ticks, 270° from the bottom left), lit ticks up to the value, a wave travelling
// along the ticks, a still gauge under reduced motion, and the progressbar role.
// Changed: its utils folder was not included, so this is one file; the wave runs in CSS (animate-tick-wave, defined in globals.css)
// instead of re-rendering every frame, so this needs no client JavaScript; the hand-drawn jitter is gone;
// Solstice tokens replace the doodle theme, with square tick ends; the centre always takes children.

import type { CSSProperties, ReactNode } from "react";

const VIEWBOX = 200;
const CENTER = VIEWBOX / 2;
const INNER_R = 62;
const OUTER_R = 88;
const WAVE = 6 / (OUTER_R - INNER_R); // the wave lengthens a lit tick by up to 6 units
const WAVES_ON_ARC = 2;
const PERIOD_S = 2;

type Props = {
  value: number;
  max: number;
  /** Diameter in px. */
  size: number;
  /** Run the travelling wave, e.g. only while power is flowing. */
  isLive: boolean;
  label: string;
  children: ReactNode;
  tickCount?: number;
};

export function RadialProgress({ value, max, size, isLive, label, children, tickCount = 48 }: Props) {
  const lit = max > 0 ? Math.round((Math.min(max, Math.max(0, value)) / max) * tickCount) : 0;
  const ticks = Array.from({ length: tickCount }, (_, i) => {
    const u = i / (tickCount - 1);
    const a = ((225 + u * 270 - 90) * Math.PI) / 180; // 0° is the top, clockwise
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const r = (v: number) => Math.round(v * 100) / 100;
    return {
      x1: r(CENTER + cos * INNER_R),
      y1: r(CENTER + sin * INNER_R),
      x2: r(CENTER + cos * OUTER_R),
      y2: r(CENTER + sin * OUTER_R),
      on: i < lit,
      // a negative delay starts each tick part-way through its cycle, so the crests travel along the arc
      delay: -Math.round(((WAVES_ON_ARC * u) % 1) * PERIOD_S * 1000) / 1000,
    };
  });

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      aria-label={label}
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`} className="block size-full overflow-visible" aria-hidden="true">
        {ticks.map((t, i) => (
          <line
            key={i}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            strokeWidth={3}
            className={`${t.on ? "stroke-gold" : "stroke-rule"} ${isLive ? "animate-tick-wave motion-reduce:animate-none transform-view" : ""}`}
            style={
              {
                transformOrigin: `${t.x1}px ${t.y1}px`,
                animationDelay: `${t.delay}s`,
                "--wave": t.on ? WAVE : WAVE / 4, // unlit ticks ripple a quarter as much, as upstream
              } as CSSProperties
            }
          />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}
