"use client";

import * as React from "react";
import { DotGraphCard } from "@/components/ui/DotGraphCard";
import type { Range } from "@/lib/daily";

export type Series = {
  data: number[];
  labels: string[];
  total: number;
  best: { label: string; kwh: number };
  /** Expected kWh per period from the weather, where the forecast reaches back that far. */
  expected?: (number | null)[];
};

const LABEL: Record<Range, string> = { day: "30 days", month: "12 months", year: "Years" };
const BY_LABEL = Object.fromEntries(Object.entries(LABEL).map(([r, l]) => [l, r as Range]));
const kwh = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const fmt = (v: number) => kwh.format(v);

/** History as dot columns, one per period, with the same periods as a table for screen readers and exact figures. */
export function HistoryCard({ series, initial, synced }: { series: Record<Range, Series>; initial: Range; synced: string }) {
  const [range, setRange] = React.useState(initial);

  const pick = (label: string) => {
    const r = BY_LABEL[label];
    setRange(r);
    // keeps the choice in the URL without asking the server for the page again
    window.history.replaceState(null, "", r === "day" ? "/" : `/?range=${r}`);
  };

  const s = series[range];
  const pairs = s.expected?.flatMap((e, i) => (e == null ? [] : [[s.data[i], e]])) ?? [];
  const vsExpected = pairs.length
    ? ` Ink ticks: expected from the weather; ${Math.round((pairs.reduce((a, [d]) => a + d, 0) / pairs.reduce((a, [, e]) => a + e, 0)) * 100)}% of it made.`
    : "";
  return (
    <>
      <DotGraphCard
        title="Produced"
        value={Math.round(s.total)}
        unit="kWh"
        caption={`Best ${s.best.label}: ${kwh.format(s.best.kwh)} kWh. Synced to ${synced}.${vsExpected}`}
        data={s.data}
        expected={s.expected}
        labels={s.labels}
        highlight={s.labels.indexOf(s.best.label)}
        tabs={Object.values(LABEL)}
        tab={LABEL[range]}
        onTabChange={pick}
        format={fmt}
      />
      <details className="text-sm">
        <summary className="small w-fit cursor-pointer hover:text-ink active:text-accent">Show {LABEL[range]} as a table</summary>
        <div className="mt-2 max-h-48 overflow-y-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-ink text-left">
                <th className="py-1 font-medium">Period</th>
                <th className="py-1 text-right font-medium">kWh</th>
                {s.expected && <th className="py-1 text-right font-medium">Expected</th>}
              </tr>
            </thead>
            <tbody>
              {s.labels.map((l, i) => (
                <tr key={l} className="border-b border-rule">
                  <td className="py-1">{l}</td>
                  <td className="py-1 text-right tabular-nums">{kwh.format(s.data[i])}</td>
                  {s.expected && <td className="py-1 text-right tabular-nums">{s.expected[i] == null ? "" : kwh.format(s.expected[i]!)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
