import { Loader2 } from "lucide-react";
import moment from "moment";
import {
  BATCH_SIZE, batchCount, PERCENT_PRESETS, portionLabel, portionRanges, portionSize, type AudiencePortion,
} from "#/lib/campaigns";

const field = "w-full rounded-lg border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-purple-500";
const n = (v: number) => v.toLocaleString("en-GH");

/**
 * Everyone in an audience (or contact group), or a portion of it: chosen
 * batches of up to 500, or a percentage. People are counted oldest first, so
 * a portion means the same people every time. Used by campaigns and bulk SMS.
 */
export default function PortionPicker({ id, label: labelText, people, portion, setPortion, previous }: {
  id: string; label: string; people?: number; portion?: AudiencePortion; setPortion: (p: AudiencePortion | null) => void;
  previous: { portion: AudiencePortion; at: string | Date }[];
}) {
  const batches = people === undefined ? 0 : batchCount(people);
  // Batches already sent (to the same audience and narrowing), with when.
  const sentBatches = new Map<number, string | Date>();
  for (const prev of previous) {
    const total = prev.portion.total ?? people ?? 0;
    for (const [s, e] of portionRanges(prev.portion, total)) {
      for (let b = Math.floor(s / BATCH_SIZE) + 1; b <= Math.ceil(e / BATCH_SIZE); b++) if (!sentBatches.has(b)) sentBatches.set(b, prev.at);
    }
  }
  const preset = portion?.kind === "percent" ? PERCENT_PRESETS.findIndex((p) => p.from === portion.from && p.to === portion.to) : -1;

  return (
    <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3" data-portion-picker={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-zinc-300">
          <b className="font-semibold">{labelText}</b>{" "}
          <span className="text-zinc-500">{people === undefined ? "· counting…" : `· ${n(people)} ${people === 1 ? "person" : "people"}, oldest first · ${n(batches)} batch${batches === 1 ? "" : "es"} of up to ${BATCH_SIZE}`}</span>
        </span>
        <div role="radiogroup" aria-label={`How much of ${labelText}`} className="inline-flex rounded-lg border border-zinc-700 bg-zinc-900 p-0.5 text-xs">
          {([["all", "Everyone"], ["some", "A portion"]] as const).map(([m, text]) => (
            <button key={m} type="button" role="radio" aria-checked={m === "all" ? !portion : !!portion}
              onClick={() => setPortion(m === "all" ? null : portion ?? { kind: "batches", batches: [1] })}
              className={`rounded-md px-3 py-1 font-semibold transition-colors ${(m === "all" ? !portion : !!portion) ? "bg-purple-600 text-white" : "text-zinc-400 hover:text-zinc-200"}`}>
              {text}
            </button>
          ))}
        </div>
      </div>

      {portion && (
        <>
          <div role="tablist" aria-label={`Choose ${labelText} by`} className="flex gap-1 text-[11px]">
            {([["batches", "By batch"], ["percent", "By percentage"]] as const).map(([k, text]) => (
              <button key={k} type="button" role="tab" aria-selected={portion.kind === k}
                onClick={() => portion.kind !== k && setPortion(k === "batches" ? { kind: "batches", batches: [1] } : { kind: "percent", from: 0, to: 10 })}
                className={`rounded-md px-2.5 py-1 font-semibold ${portion.kind === k ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-300"}`}>{text}</button>
            ))}
          </div>

          {portion.kind === "batches" ? (
            people === undefined ? (
              <p className="flex items-center gap-1.5 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Counting…</p>
            ) : batches === 0 ? (
              <p className="text-xs text-zinc-500">Nobody in this audience yet.</p>
            ) : (
              <div className="max-h-44 overflow-y-auto">
                <div className="grid grid-cols-2 gap-1.5 min-[30rem]:grid-cols-3 min-[48rem]:grid-cols-5">
                  {Array.from({ length: batches }, (_, i) => i + 1).map((b) => {
                    const on = portion.batches.includes(b);
                    const from = (b - 1) * BATCH_SIZE + 1;
                    const to = Math.min(b * BATCH_SIZE, people);
                    const sent = sentBatches.get(b);
                    return (
                      <button key={b} type="button" aria-pressed={on} data-batch={b}
                        onClick={() => setPortion({ kind: "batches", batches: on ? portion.batches.filter((x) => x !== b) : [...portion.batches, b].sort((x, y) => x - y) })}
                        title={sent ? `Already sent ${moment.utc(sent).format("D MMM YYYY")}` : undefined}
                        className={`rounded-lg border px-2 py-1.5 text-left text-[11px] transition-colors ${on ? "border-purple-500/60 bg-purple-500/15 text-white" : "border-zinc-800 text-zinc-300 hover:border-zinc-600"}`}>
                        <span className="block font-semibold">Batch {b}</span>
                        <span className="block text-zinc-500">{n(from)}-{n(to)}{sent && <span className="text-amber-300"> · sent {moment.utc(sent).format("D MMM")}</span>}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select aria-label={`${labelText} percentage`} value={preset >= 0 ? String(preset) : "custom"}
                onChange={(e) => { const p = PERCENT_PRESETS[Number(e.target.value)]; if (p) setPortion({ kind: "percent", from: p.from, to: p.to }); }}
                className={`${field} !w-auto max-w-full py-1.5`}>
                {PERCENT_PRESETS.map((p, i) => <option key={p.label} value={i}>{p.label} ({p.from}%-{p.to}%)</option>)}
                <option value="custom" disabled={preset >= 0}>Custom</option>
              </select>
              <span className="inline-flex flex-wrap items-center gap-1.5 whitespace-nowrap text-zinc-400">
                from <input type="number" min={0} max={100} value={portion.from} aria-label={`${labelText} from percent`}
                  onChange={(e) => setPortion({ ...portion, from: Math.min(Math.max(Number(e.target.value) || 0, 0), 100) })} className={`${field} !w-20 py-1.5`} />%
                to <input type="number" min={0} max={100} value={portion.to} aria-label={`${labelText} to percent`}
                  onChange={(e) => setPortion({ ...portion, to: Math.min(Math.max(Number(e.target.value) || 0, 0), 100) })} className={`${field} !w-20 py-1.5`} />%
              </span>
            </div>
          )}

          {people !== undefined && (
            <p className="text-[11px] text-zinc-400" data-portion-summary>
              {portion.kind === "batches" && !portion.batches.length ? "Choose at least one batch." : <>Sends to <b className="text-white">{n(portionSize(portion, people))}</b> of {n(people)}: {portionLabel(portion, people)}</>}
            </p>
          )}
        </>
      )}

      {previous.length > 0 && (
        <p className="text-[11px] text-zinc-500">
          Already sent: {previous.slice(0, 6).map((p, i) => <span key={i}>{i ? "; " : ""}<span className="text-zinc-300">{portionLabel(p.portion)}</span> ({moment.utc(p.at).format("D MMM")})</span>)}
          {previous.length > 6 && ` and ${previous.length - 6} more`}
        </p>
      )}
    </div>
  );
}
