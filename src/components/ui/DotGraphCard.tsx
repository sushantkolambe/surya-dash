"use client";

// Adapted from 21st.dev's Dot Graph Card (id 44867, aloksivastava1025); raw copy in vendor/21st/dot-graph-card.tsx.txt.
// Kept: the counting headline, the tab switch, dot columns that pop in on a diagonal stagger, hover dimming with a tooltip.
// Changed: data comes from props, columns render in React instead of innerHTML, Solstice tokens replace the card's
// own colours and fonts, the surrounding well is the card, and the right-edge fade is gone because it hid the latest period.

import * as React from "react";

const PITCH = 10; // one dot (size-1.5) plus the gap between dots (gap-1), in px
const easeOutQuart = (x: number) => 1 - (1 - x) ** 4;

type DotGraphCardProps = {
  title: string;
  /** The headline figure; it counts up from the last one shown. */
  value: number;
  unit: string;
  caption: string;
  data: number[];
  labels: string[];
  /** A tick per column at a value to compare with, such as the forecast; null leaves a column without one. */
  compare?: { label: string; values: (number | null)[] };
  /** Index of the column drawn in the accent colour, such as the best period. */
  highlight?: number;
  tabs: string[];
  tab: string;
  onTabChange: (tab: string) => void;
  format: (v: number) => string;
};

export function DotGraphCard({ title, value, unit, caption, data, labels, compare, highlight, tabs, tab, onTabChange, format }: DotGraphCardProps) {
  const counter = React.useRef<HTMLSpanElement>(null);
  const shownValue = React.useRef(0);
  const graph = React.useRef<HTMLDivElement>(null);
  const [rows, setRows] = React.useState(16); // a fair guess until the box is measured, so the dots render without scripts
  const [hover, setHover] = React.useState<number | null>(null);

  React.useEffect(() => {
    const el = counter.current!;
    const from = shownValue.current;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      shownValue.current = value;
      el.textContent = format(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(Math.max((now - t0) / 1200, 0), 1); // the first frame can be stamped before t0
      shownValue.current = from + (value - from) * easeOutQuart(p);
      el.textContent = format(Math.round(shownValue.current));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, format]);

  React.useEffect(() => {
    const el = graph.current!;
    const ro = new ResizeObserver(() => setRows(Math.max(4, Math.floor((el.clientHeight + PITCH / 2.5) / PITCH))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = Math.max(...data, ...(compare?.values ?? []).map((v) => v ?? 0), 1);
  const mark = hover == null ? null : compare?.values[hover];
  const tip = hover == null ? null : { left: `${((hover + 0.5) / data.length) * 100}%`, text: `${labels[hover]} ${format(data[hover])} ${unit}${mark != null ? `, ${format(mark)} ${compare!.label}` : ""}` };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col gap-0.5">
          <p className="small">{title}</p>
          <p className="font-display text-5xl leading-none tabular-nums text-ink">
            <span ref={counter}>{format(value)}</span>
            <span className="ml-1 font-body text-sm text-muted">{unit}</span>
          </p>
        </div>
        <div className="flex gap-3" role="group" aria-label="Period">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === tab}
              onClick={() => onTabChange(t)}
              className={`small cursor-pointer border-b-2 pb-0.5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:text-accent ${
                t === tab ? "border-accent text-ink" : "border-transparent"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <p className="small border-t border-rule pt-3">{caption}</p>
      <div className="relative flex min-h-24 flex-1 flex-col">
        {tip && (
          <p
            className="pointer-events-none absolute whitespace-nowrap font-outlier text-sm font-semibold tabular-nums -top-2 z-10 -translate-x-1/2 -translate-y-full bg-ink px-2 py-1 text-paper-2"
            style={{ left: tip.left }}
          >
            {tip.text}
          </p>
        )}
        <div
          ref={graph}
          role="img"
          aria-label={`${title} by period, ${labels[0]} to ${labels.at(-1)}. The table below lists every value.`}
          className="group flex min-h-0 flex-1 items-end justify-between"
          onPointerLeave={() => setHover(null)}
        >
          {data.map((v, c) => {
            const n = v > 0 ? Math.max(1, Math.round((v / max) * rows)) : 0;
            return (
              <div
                key={`${tab} ${labels[c]}`} // a new tab remounts the columns, so the dots pop in again
                onPointerEnter={() => setHover(c)}
                className={`relative flex h-full flex-1 cursor-crosshair flex-col-reverse items-center gap-1 transition-opacity duration-300 ${
                  hover != null && hover !== c ? "opacity-25" : ""
                }`}
              >
                {Array.from({ length: n }, (_, i) => (
                  <span
                    key={i}
                    className={`animate-dot-pop motion-reduce:animate-none size-1.5 transition-transform ${c === highlight ? "bg-accent" : "bg-gold"} ${hover === c ? "scale-140" : ""}`}
                    style={{ animationDelay: `${c * 20 + i * 40}ms` }}
                  />
                ))}
                {compare?.values[c] != null && (
                  <span className="absolute inset-x-px h-0.5 bg-ink" style={{ bottom: `${(compare.values[c]! / max) * rows * PITCH - 3}px` }} />
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex justify-between" aria-hidden="true">
          <span className="axis">{labels[0]}</span>
          <span className="axis text-ink">{labels.at(-1)}</span>
        </div>
      </div>
    </div>
  );
}
