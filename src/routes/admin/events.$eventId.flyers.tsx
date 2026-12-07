import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, Download, ExternalLink, ImageOff, ImagePlus, LayoutTemplate, Library, Loader2, Lock, LockOpen, Palette,
  Plus, RefreshCw, Search, ShieldCheck, Sparkles, Timer, Trash2, Upload, UserRound, WandSparkles, X,
} from "lucide-react";
import {
  FLYER_ENGINES, FLYER_FORMATS, FLYER_FORMAT_KEYS, INSPIRATION_KINDS, INSPIRATION_KIND_LABELS, MAX_ORGANIZERS, MAX_SPONSORS,
  countdownLabel, isFlyerPending, type FlyerEngine, type FlyerFormat, type InspirationKind,
} from "#/lib/flyers";
import {
  addFlyerInspirationFn, deleteFlyerFn, deleteFlyerInspirationFn, generateFlyerFn, getEventFlyersFn, getFlyerStudioFn,
  lockFlyerTemplateFn, regenerateFlyerFn, saveFlyerKitFn, setNomineeFlyerFn, unlockFlyerTemplateFn,
} from "#/server/flyers";
import { ManageDashboardSkeleton } from "#/components/ui/skeleton";
import { Card, EmptyState } from "#/components/admin/ui";

const studioQuery = (eventId: string) => queryOptions({
  queryKey: ["flyer-studio", eventId],
  queryFn: () => getFlyerStudioFn({ data: eventId } as any),
});

export const Route = createFileRoute("/admin/events/$eventId/flyers")({
  validateSearch: (s: Record<string, unknown>): { nominee?: string } => (typeof s.nominee === "string" && s.nominee ? { nominee: s.nominee } : {}),
  loader: async ({ context, params }: any) => {
    await context.queryClient.ensureQueryData(studioQuery(params.eventId));
  },
  head: () => ({ meta: [{ title: "Flyer Studio | Heravote Admin" }] }),
  pendingComponent: ManageDashboardSkeleton,
  component: FlyerStudio,
});

type Studio = Awaited<ReturnType<typeof getFlyerStudioFn>>;
type Flyer = Awaited<ReturnType<typeof getEventFlyersFn>>[number];

const input = "w-full rounded-lg border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-purple-500";
const label = "block text-[11px] font-bold uppercase tracking-wider text-zinc-500";
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

/** datetime-local value (local time) for a date. */
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function FlyerStudio() {
  const { eventId } = Route.useParams();
  const { nominee } = Route.useSearch();
  const { data: studio } = useSuspenseQuery(studioQuery(eventId));
  const anyEngine = studio.engines.some((e) => e.available);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link to="/admin/events/$eventId/manage" params={{ eventId }} className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to event
      </Link>

      <div className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-[#0a192a]/50 p-6 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-white">
            <WandSparkles className="h-5 w-5 shrink-0 text-purple-400" /> <span className="truncate">Flyer Studio</span>
          </h1>
          <p className="text-xs text-zinc-400">
            AI-designed nominee and countdown flyers for <b className="text-zinc-200">{studio.event.title}</b>, styled on the designs you choose.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
          <StatusChip on={studio.claude} label={studio.claude ? "Claude art director" : "Claude not set up"} />
          {studio.engines.map((e) => <StatusChip key={e.id} on={e.available} label={e.label} />)}
        </div>
      </div>

      {!anyEngine && <SetupNotice studio={studio} />}

      <BrandKitCard eventId={eventId} studio={studio} />

      <TemplateSection eventId={eventId} studio={studio} disabled={!anyEngine} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <Generator eventId={eventId} studio={studio} initialNominee={nominee} disabled={!anyEngine} />
        <Gallery eventId={eventId} studio={studio} />
      </div>
    </div>
  );
}

function StatusChip({ on, label: text }: { on: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${on ? "border-emerald-800 bg-emerald-950/40 text-emerald-300" : "border-zinc-800 bg-zinc-900 text-zinc-500"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-emerald-400" : "bg-zinc-600"}`} /> {text}
    </span>
  );
}

function SetupNotice({ studio }: { studio: Studio }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-amber-900/40 bg-amber-950/20 p-4 text-xs text-amber-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
      {studio.setupHelp ? (
        <div className="space-y-1">
          <p className="font-semibold">No image AI is switched on yet.</p>
          <p>
            Add at least one key to the server's environment and restart it: <code>{studio.setupHelp.openai}</code> (ChatGPT Images),{" "}
            <code>{studio.setupHelp.gemini}</code> (Nano Banana Pro) or <code>{studio.setupHelp.higgsfield}</code> (Higgsfield).
            Add <code>{studio.setupHelp.claude}</code> too, so Claude writes each design brief and proofreads the result.
          </p>
        </div>
      ) : (
        <p>AI flyer design isn't switched on for the platform yet. You can set up your brand kit and inspirations now; contact support to turn it on.</p>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------
// Brand kit
// --------------------------------------------------------------------------

type BrandRow = { name: string; logoUrl: string | null; file?: File | null; preview?: string };

function BrandKitCard({ eventId, studio }: { eventId: string; studio: Studio }) {
  const queryClient = useQueryClient();
  const kit = studio.kit;
  const filled = Boolean(kit.logoUrl || kit.theme || kit.sponsors.length || kit.organizers.length);
  const [open, setOpen] = useState(!filled);
  const [theme, setTheme] = useState(kit.theme);
  const [colors, setColors] = useState(kit.colors);
  const [logo, setLogo] = useState<{ url: string | null; file: File | null; preview?: string; remove: boolean }>({ url: kit.logoUrl, file: null, remove: false });
  const [sponsors, setSponsors] = useState<BrandRow[]>(kit.sponsors.map((s: any) => ({ name: s.name, logoUrl: s.logoUrl ?? null })));
  const [organizers, setOrganizers] = useState<BrandRow[]>(kit.organizers.map((s: any) => ({ name: s.name, logoUrl: s.logoUrl ?? null })));
  const [saved, setSaved] = useState(false);

  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append("eventId", eventId);
      fd.append("theme", theme);
      fd.append("colors", colors);
      if (logo.file) fd.append("logo", logo.file);
      if (logo.remove) fd.append("removeLogo", "true");
      const pack = (rows: BrandRow[], prefix: string) => JSON.stringify(rows.map((r, i) => {
        if (r.file) fd.append(`${prefix}_${i}`, r.file);
        return { name: r.name, logoUrl: r.logoUrl, file: r.file ? `${prefix}_${i}` : undefined };
      }));
      fd.append("sponsors", pack(sponsors, "sponsor"));
      fd.append("organizers", pack(organizers, "organizer"));
      return saveFlyerKitFn({ data: fd } as any);
    },
    onSuccess: async (row: any) => {
      setLogo({ url: row.logoUrl, file: null, remove: false });
      setSponsors((row.sponsors ?? []).map((s: any) => ({ name: s.name, logoUrl: s.logoUrl ?? null })));
      setOrganizers((row.organizers ?? []).map((s: any) => ({ name: s.name, logoUrl: s.logoUrl ?? null })));
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
      await queryClient.invalidateQueries({ queryKey: ["flyer-studio", eventId] });
    },
  });

  const logoShown = logo.preview ?? (logo.remove ? null : logo.url);

  return (
    <Card padded={false}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-bold text-white"><Palette className="h-4 w-4 text-purple-400" /> Brand kit</span>
          <span className="mt-0.5 block text-[11px] text-zinc-500">
            {filled ? `Logo, theme${kit.sponsors.length ? `, ${kit.sponsors.length} sponsor${kit.sponsors.length === 1 ? "" : "s"}` : ""}${kit.organizers.length ? `, ${kit.organizers.length} organiser${kit.organizers.length === 1 ? "" : "s"}` : ""}. Used on every flyer.` : "Add the event logo, theme, sponsors and organisers. Countdown flyers need these."}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-5 border-t border-zinc-800 p-5">
          <div className="grid gap-5 md:grid-cols-[160px_minmax(0,1fr)]">
            <div className="space-y-2">
              <span className={label}>Event logo</span>
              <LogoPicker
                url={logoShown}
                onPick={(file) => setLogo({ url: logo.url, file, preview: URL.createObjectURL(file), remove: false })}
                onRemove={() => setLogo({ url: logo.url, file: null, remove: true })}
                size="lg"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 sm:col-span-2">
                <span className={label}>Theme</span>
                <input value={theme} onChange={(e) => setTheme(e.target.value)} maxLength={140} placeholder='e.g. "Celebrating Excellence in Campus Life"' className={input} />
              </label>
              <label className="space-y-1.5 sm:col-span-2">
                <span className={label}>Brand colours (optional)</span>
                <input value={colors} onChange={(e) => setColors(e.target.value)} maxLength={120} placeholder="e.g. gold and deep purple, or #6d28d9, #f5c542" className={input} />
              </label>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <BrandList title="Organisers" rows={organizers} setRows={setOrganizers} max={MAX_ORGANIZERS} placeholder="Organiser name" />
            <BrandList title="Sponsors" rows={sponsors} setRows={setSponsors} max={MAX_SPONSORS} placeholder="Sponsor name" />
          </div>

          {save.isError && <p className="rounded-lg border border-red-900/40 bg-red-950/20 px-3 py-2 text-xs text-red-400">{errorText(save.error)}</p>}
          <div className="flex items-center justify-end gap-3">
            {saved && <span className="inline-flex items-center gap-1 text-xs text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Saved</span>}
            <button type="button" onClick={() => save.mutate()} disabled={save.isPending} className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50">
              {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save brand kit
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}

function LogoPicker({ url, onPick, onRemove, size = "sm" }: { url: string | null | undefined; onPick: (f: File) => void; onRemove: () => void; size?: "sm" | "lg" }) {
  const box = size === "lg" ? "h-32 w-32" : "h-11 w-11";
  return (
    <div className="flex items-center gap-2">
      <label className={`relative flex ${box} shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed border-zinc-700 bg-zinc-900 hover:border-purple-500`} title={url ? "Replace logo" : "Upload logo"}>
        {url ? <img src={url} alt="" className="h-full w-full object-contain p-1" /> : <Upload className="h-4 w-4 text-zinc-500" />}
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
      </label>
      {url && size === "lg" && (
        <button type="button" onClick={onRemove} className="text-[11px] text-zinc-500 hover:text-red-400">Remove</button>
      )}
    </div>
  );
}

function BrandList({ title, rows, setRows, max, placeholder }: { title: string; rows: BrandRow[]; setRows: (r: BrandRow[]) => void; max: number; placeholder: string }) {
  const update = (i: number, patch: Partial<BrandRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className={label}>{title}</span>
        <span className="text-[11px] text-zinc-500">{rows.length}/{max}</span>
      </div>
      {rows.length === 0 && <p className="text-xs text-zinc-500">None yet. Logos look best as PNGs with a transparent background.</p>}
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <LogoPicker url={r.preview ?? r.logoUrl} onPick={(file) => update(i, { file, preview: URL.createObjectURL(file) })} onRemove={() => update(i, { logoUrl: null, file: null, preview: undefined })} />
          <input value={r.name} onChange={(e) => update(i, { name: e.target.value })} maxLength={80} placeholder={placeholder} className={input} />
          {(r.logoUrl || r.preview) && (
            <button type="button" onClick={() => update(i, { logoUrl: null, file: null, preview: undefined })} className="shrink-0 rounded-md p-1.5 text-[10px] text-zinc-500 hover:text-white" title="Remove the logo, keep the name">
              <ImageOff className="h-4 w-4" />
            </button>
          )}
          <button type="button" aria-label={`Remove ${r.name || "row"}`} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="shrink-0 rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-red-400">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      {rows.length < max && (
        <button type="button" onClick={() => setRows([...rows, { name: "", logoUrl: null }])} className="inline-flex items-center gap-1 text-xs font-semibold text-purple-300 hover:text-purple-200">
          <Plus className="h-3.5 w-3.5" /> Add {title.toLowerCase().replace(/s$/, "")}
        </button>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------
// Generator
// --------------------------------------------------------------------------

function useEventFlyers(eventId: string) {
  return useQuery({
    queryKey: ["event-flyers", eventId],
    queryFn: () => getEventFlyersFn({ data: eventId } as any),
    refetchInterval: (q) => ((q.state.data as Flyer[] | undefined)?.some((f) => isFlyerPending(f.status)) ? 3000 : false),
  });
}

function useRefreshStudio(eventId: string) {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["event-flyers", eventId] });
    queryClient.invalidateQueries({ queryKey: ["flyer-studio", eventId] });
  };
}

function StepTitle({ n, text, done }: { n: number; text: string; done?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${done ? "bg-emerald-600 text-white" : "bg-purple-600 text-white"}`}>
        {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : n}
      </span>
      {text}
    </span>
  );
}

function FormatPicker({ value, onChange }: { value: FlyerFormat; onChange: (f: FlyerFormat) => void }) {
  return (
    <div className="space-y-2">
      <span className={label}>Size</span>
      <div className="grid grid-cols-3 gap-2">
        {FLYER_FORMAT_KEYS.map((f) => (
          <button key={f} type="button" aria-pressed={value === f} onClick={() => onChange(f)}
            className={`rounded-lg border px-2 py-2 text-center ${value === f ? "border-purple-500 bg-purple-950/30" : "border-zinc-800 hover:bg-zinc-900"}`}>
            <span className="block text-xs font-bold text-white">{FLYER_FORMATS[f].label}</span>
            <span className="block text-[10px] text-zinc-500">{FLYER_FORMATS[f].hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function EnginePicker({ studio, value, onChange, name }: { studio: Studio; value: FlyerEngine | undefined; onChange: (e: FlyerEngine) => void; name: string }) {
  return (
    <div className="space-y-2">
      <span className={label}>AI designer</span>
      <div className="space-y-1.5">
        {studio.engines.map((e) => (
          <label key={e.id} className={`flex items-start gap-2.5 rounded-lg border p-2.5 ${!e.available ? "cursor-not-allowed opacity-50" : "cursor-pointer"} ${value === e.id ? "border-purple-500 bg-purple-950/30" : "border-zinc-800 hover:bg-zinc-900"}`}>
            <input type="radio" name={name} disabled={!e.available} checked={value === e.id} onChange={() => onChange(e.id as FlyerEngine)} className="mt-0.5 accent-purple-500" />
            <span className="min-w-0">
              <span className="block text-xs font-bold text-white">{e.label} <span className="font-normal text-zinc-500">· {e.maker}</span></span>
              <span className="block text-[11px] text-zinc-500">{e.available ? e.blurb : "Not set up"}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="flex items-start gap-1.5 text-[11px] text-zinc-500">
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-400" />
        {studio.claude ? "Claude studies the images, writes the design brief, then proofreads the finished flyer." : "Claude isn't set up, so flyers use a standard brief and aren't proofread."}
      </p>
    </div>
  );
}

const defaultEngine = (studio: Studio, prefer?: string | null) =>
  (studio.engines.find((e) => e.id === prefer && e.available) ?? studio.engines.find((e) => e.id === "gemini" && e.available) ?? studio.engines.find((e) => e.available))?.id as FlyerEngine | undefined;

function UsageLine({ studio }: { studio: Studio }) {
  return <span className="text-[11px] text-zinc-500">{studio.usage.limit !== null ? `${studio.usage.today} of ${studio.usage.limit} flyers today` : `${studio.usage.today} today`}</span>;
}

// --------------------------------------------------------------------------
// Step 1: the event template
// --------------------------------------------------------------------------

function TemplateSection({ eventId, studio, disabled }: { eventId: string; studio: Studio; disabled: boolean }) {
  const refresh = useRefreshStudio(eventId);
  const { data: flyers = [] } = useEventFlyers(eventId);
  const t = studio.template;
  const unlock = useMutation({
    mutationFn: () => unlockFlyerTemplateFn({ data: { eventId } } as any),
    onSuccess: refresh,
    onError: (e) => window.alert(errorText(e)),
  });

  if (t?.imageUrl) {
    const fmt = FLYER_FORMATS[t.format as FlyerFormat] ?? FLYER_FORMATS.post;
    return (
      <Card title={<StepTitle n={1} text="Event template" done />} subtitle="Every nominee and countdown flyer is made from this design, so they all look like one series.">
        <div className="flex flex-col gap-5 sm:flex-row">
          <a href={t.imageUrl} target="_blank" rel="noopener noreferrer" title="Open full size" className="block w-full max-w-[200px] shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900" style={{ aspectRatio: `${fmt.w} / ${fmt.h}` }}>
            <img src={t.imageUrl} alt="Locked event template" className="h-full w-full object-cover" />
          </a>
          <div className="min-w-0 space-y-2 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-emerald-400"><Lock className="h-3.5 w-3.5" /> Approved and locked</p>
            <p className="text-zinc-400">
              By {t.lockedBy ?? "an admin"}{t.lockedAt ? ` on ${new Date(t.lockedAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}` : ""}.
            </p>
            <p className="text-zinc-500">
              {FLYER_ENGINES[t.engine as FlyerEngine]?.label ?? t.engine} · {fmt.label} · {t.exactStrip ? "exact voting strip on every flyer" : "voting details drawn by the AI"}
            </p>
            <p className="text-zinc-500">To change the design, unlock it and approve a new one. Flyers already made are kept.</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => downloadImage(t.imageUrl!, "event-template.jpg")} className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800">
                <Download className="h-3.5 w-3.5" /> Download
              </button>
              <button type="button" disabled={unlock.isPending}
                onClick={() => { if (window.confirm("Unlock the event template? New flyers are paused until you approve and lock a template again. Flyers already made stay as they are.")) unlock.mutate(); }}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-50">
                {unlock.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LockOpen className="h-3.5 w-3.5" />} Unlock template
              </button>
            </div>
          </div>
        </div>
      </Card>
    );
  }

  const candidates = flyers.filter((f) => f.kind === "template");
  return (
    <Card title={<StepTitle n={1} text="Design the event template" />} subtitle="Generate a few designs, then approve and lock the one you like. Every nominee and countdown flyer is made from it.">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <TemplateDesigner eventId={eventId} studio={studio} disabled={disabled} />
        <div className="space-y-3">
          <span className={label}>Candidates</span>
          {candidates.length === 0 ? (
            <EmptyState icon={LayoutTemplate} title="No templates yet" description="Pick an inspiration and press Generate template. Make a few and approve your favourite." />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {candidates.map((f) => <FlyerCard key={f.id} eventId={eventId} flyer={f} studio={studio} />)}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

function TemplateDesigner({ eventId, studio, disabled }: { eventId: string; studio: Studio; disabled: boolean }) {
  const refresh = useRefreshStudio(eventId);
  const [inspirationId, setInspirationId] = useState<string | null>(null);
  const [format, setFormat] = useState<FlyerFormat>("post");
  const [engine, setEngine] = useState<FlyerEngine | undefined>(defaultEngine(studio));
  const [exactStrip, setExactStrip] = useState(true);
  const [notes, setNotes] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const limitReached = studio.usage.limit !== null && studio.usage.today >= studio.usage.limit;

  const generate = useMutation({
    mutationFn: () => generateFlyerFn({ data: { eventId, kind: "template", format, engine, exactStrip, notes, inspirationId } } as any),
    onSuccess: refresh,
  });

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className={label}>Inspiration</span>
          <button type="button" onClick={() => setAddOpen(true)} className="inline-flex items-center gap-1 text-xs font-semibold text-purple-300 hover:text-purple-200"><ImagePlus className="h-3.5 w-3.5" /> Add design</button>
        </div>
        <InspirationGrid eventId={eventId} items={studio.inspirations} selected={inspirationId} onSelect={setInspirationId} />
        <p className="text-[11px] text-zinc-500">The AI follows the chosen design's layout, type and colours, but never copies its words, people or logos. The template uses the logo, theme and colours from the brand kit.</p>
      </div>
      <FormatPicker value={format} onChange={setFormat} />
      <EnginePicker studio={studio} value={engine} onChange={setEngine} name="template-engine" />
      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-zinc-800 p-3">
        <input type="checkbox" checked={exactStrip} onChange={(e) => setExactStrip(e.target.checked)} className="mt-0.5 accent-purple-500" />
        <span>
          <span className="block text-xs font-bold text-white">Stamp exact voting details (recommended)</span>
          <span className="block text-[11px] text-zinc-500">Each flyer gets the nominee code, USSD dial code, voting link and a QR code added at the bottom by us, so they're always right. The template shows sample details. Untick to let the AI draw them.</span>
        </span>
      </label>
      <label className="block space-y-1.5">
        <span className={label}>Notes for the designer (optional)</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={600} rows={3} placeholder="e.g. Red-carpet feel with a gold stage backdrop." className={input} />
      </label>
      {generate.isError && <p className="rounded-lg border border-red-900/40 bg-red-950/20 px-3 py-2 text-xs text-red-400">{errorText(generate.error)}</p>}
      {generate.isSuccess && <p className="flex items-center gap-1.5 text-xs text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Started. The candidate appears in a minute or two.</p>}
      <div className="flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
        <UsageLine studio={studio} />
        <button type="button" disabled={disabled || limitReached || !engine || generate.isPending} onClick={() => generate.mutate()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-purple-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40">
          {generate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <LayoutTemplate className="h-4 w-4" />}
          {limitReached ? "Daily limit reached" : "Generate template"}
        </button>
      </div>
      <InspirationDialog eventId={eventId} open={addOpen} onClose={() => setAddOpen(false)} isSuper={studio.isSuper} defaultKind="any" onAdded={(id) => setInspirationId(id)} />
    </div>
  );
}

// --------------------------------------------------------------------------
// Step 2: flyers from the template
// --------------------------------------------------------------------------

function Generator({ eventId, studio, initialNominee, disabled }: { eventId: string; studio: Studio; initialNominee?: string; disabled: boolean }) {
  const refresh = useRefreshStudio(eventId);
  const template = studio.template;
  const [kind, setKind] = useState<"nominee" | "countdown">("nominee");
  const [nomineeId, setNomineeId] = useState<string | null>(initialNominee && studio.nominees.some((n) => n.id === initialNominee) ? initialNominee : null);
  const [search, setSearch] = useState("");
  const defaultTarget = studio.event.endAt ? new Date(studio.event.endAt) : studio.event.startAt ? new Date(studio.event.startAt) : null;
  const [target, setTarget] = useState(defaultTarget && defaultTarget > new Date() ? toLocalInput(defaultTarget) : "");
  const [cdLabel, setCdLabel] = useState("");
  const [format, setFormat] = useState<FlyerFormat>((template?.format as FlyerFormat) ?? "post");
  const [engine, setEngine] = useState<FlyerEngine | undefined>(defaultEngine(studio, template?.engine));
  const [notes, setNotes] = useState("");
  // Follow the template when one is locked or replaced.
  useEffect(() => {
    if (!template) return;
    setFormat((template.format as FlyerFormat) ?? "post");
    setEngine(defaultEngine(studio, template.engine));
  }, [template?.id]);

  const nominee = studio.nominees.find((n) => n.id === nomineeId) ?? null;
  const autoLabel = target ? countdownLabel(new Date(target)) : null;
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return studio.nominees.filter((n) => !q || n.name.toLowerCase().includes(q) || n.code.toLowerCase().includes(q) || (n.category ?? "").toLowerCase().includes(q)).slice(0, 50);
  }, [search, studio.nominees]);
  const limitReached = studio.usage.limit !== null && studio.usage.today >= studio.usage.limit;

  const generate = useMutation({
    mutationFn: () => generateFlyerFn({
      data: {
        eventId, kind, format, engine, notes,
        contestantId: kind === "nominee" ? nomineeId : null,
        countdownTarget: kind === "countdown" && target ? new Date(target).toISOString() : null,
        countdownLabel: kind === "countdown" ? cdLabel : null,
      },
    } as any),
    onSuccess: refresh,
  });

  if (!template?.imageUrl) {
    return (
      <Card title={<StepTitle n={2} text="Make flyers" />}>
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <Lock className="h-6 w-6 text-zinc-500" />
          <p className="text-sm font-semibold text-white">Approve a template first</p>
          <p className="max-w-xs text-xs text-zinc-500">Nominee and countdown flyers are made from the event's locked template, so every flyer matches. Design and approve one above.</p>
        </div>
      </Card>
    );
  }

  const ready = !disabled && !limitReached && engine && (kind === "nominee" ? Boolean(nominee) : Boolean(target && (cdLabel.trim() || autoLabel)));

  return (
    <Card title={<StepTitle n={2} text="Make flyers" />} subtitle="Made from the locked template, with each nominee's photo, name and voting details.">
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Flyer type">
          {([["nominee", UserRound, "Nominee flyer", "Photo, code and how to vote"], ["countdown", Timer, "Countdown flyer", "Logo, theme, sponsors"]] as const).map(([k, Icon, title, hint]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={`rounded-lg border p-3 text-left transition-colors ${kind === k ? "border-purple-500 bg-purple-950/30" : "border-zinc-800 hover:bg-zinc-900"}`}>
              <Icon className={`h-4 w-4 ${kind === k ? "text-purple-300" : "text-zinc-500"}`} />
              <span className="mt-1.5 block text-xs font-bold text-white">{title}</span>
              <span className="block text-[11px] text-zinc-500">{hint}</span>
            </button>
          ))}
        </div>

        {kind === "nominee" ? (
          <div className="space-y-2">
            <span className={label}>Nominee</span>
            {studio.nominees.length === 0 ? (
              <p className="text-xs text-zinc-500">This event has no nominees yet. <Link to="/admin/events/$eventId/contestants/new" params={{ eventId }} className="text-purple-300 hover:underline">Add one</Link>.</p>
            ) : (
              <>
                <span className="relative block">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, code or category" className="w-full rounded-lg border border-zinc-700 bg-[#0a192a]/50 py-2 pl-8 pr-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-purple-500" />
                </span>
                <div role="listbox" aria-label="Nominees" className="max-h-56 space-y-1 overflow-y-auto pr-1">
                  {matches.map((n) => (
                    <button key={n.id} type="button" role="option" aria-selected={nomineeId === n.id} onClick={() => setNomineeId(n.id)}
                      className={`flex w-full items-center gap-3 rounded-lg border px-2.5 py-2 text-left ${nomineeId === n.id ? "border-purple-500 bg-purple-950/30" : "border-zinc-800 hover:bg-zinc-900"}`}>
                      {n.imageUrl ? <img src={n.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" /> : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-zinc-800"><UserRound className="h-4 w-4 text-zinc-500" /></span>}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-white">{n.name}</span>
                        <span className="block truncate text-[11px] text-zinc-500">{n.code}{n.category ? ` · ${n.category}` : ""}</span>
                      </span>
                    </button>
                  ))}
                  {matches.length === 0 && <p className="py-4 text-center text-xs text-zinc-500">No nominee matches.</p>}
                </div>
                {nominee && !nominee.imageUrl && (
                  <p className="flex items-start gap-1.5 text-[11px] text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {nominee.name} has no photo, so the photo area gets their initials. Add a photo on their nominee page for a portrait flyer.</p>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className={label}>Counting down to</span>
                <input type="datetime-local" value={target} onChange={(e) => setTarget(e.target.value)} className={input} />
              </label>
              <label className="space-y-1.5">
                <span className={label}>Big line</span>
                <input value={cdLabel} onChange={(e) => setCdLabel(e.target.value)} maxLength={40} placeholder={autoLabel ?? "e.g. 5 DAYS TO GO"} className={input} />
              </label>
            </div>
            <p className="text-[11px] text-zinc-500">
              {target && !autoLabel ? "That date has passed. Choose a future date." : `Leave the big line empty to use "${autoLabel ?? "N DAYS TO GO"}". `}
              {studio.kit.sponsors.length || studio.kit.organizers.length ? "Adds the sponsors and organisers from the brand kit." : "Tip: add sponsors and organisers in the brand kit."}
            </p>
          </div>
        )}

        <FormatPicker value={format} onChange={setFormat} />
        <EnginePicker studio={studio} value={engine} onChange={setEngine} name="flyer-engine" />
        {engine && engine !== template.engine && (
          <p className="flex items-start gap-1.5 text-[11px] text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> The template was made with {FLYER_ENGINES[template.engine as FlyerEngine]?.label ?? template.engine}. Using the same AI keeps flyers closest to it.</p>
        )}

        <label className="block space-y-1.5">
          <span className={label}>Notes for the designer (optional)</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={600} rows={2} placeholder="e.g. Use a softer smile crop for this photo." className={input} />
        </label>

        {generate.isError && <p className="rounded-lg border border-red-900/40 bg-red-950/20 px-3 py-2 text-xs text-red-400">{errorText(generate.error)}</p>}
        {generate.isSuccess && <p className="flex items-center gap-1.5 text-xs text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Started. It appears on the right in a minute or two.</p>}

        <div className="flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
          <UsageLine studio={studio} />
          <button type="button" disabled={!ready || generate.isPending} onClick={() => generate.mutate()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-purple-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40">
            {generate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <WandSparkles className="h-4 w-4" />}
            {limitReached ? "Daily limit reached" : "Generate flyer"}
          </button>
        </div>
      </div>
    </Card>
  );
}

function InspirationGrid({ eventId, items, selected, onSelect }: { eventId: string; items: Studio["inspirations"]; selected: string | null; onSelect: (id: string | null) => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => deleteFlyerInspirationFn({ data: { id } } as any),
    onSuccess: (_r, id) => {
      if (selected === id) onSelect(null);
      queryClient.invalidateQueries({ queryKey: ["flyer-studio", eventId] });
    },
    onError: (e) => window.alert(errorText(e)),
  });
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      <button type="button" aria-pressed={selected === null} onClick={() => onSelect(null)}
        className={`flex aspect-[4/5] flex-col items-center justify-center gap-1 rounded-lg border text-center text-[11px] ${selected === null ? "border-purple-500 bg-purple-950/30 text-white" : "border-zinc-800 text-zinc-500 hover:bg-zinc-900"}`}>
        <Sparkles className="h-4 w-4" /> AI's choice
      </button>
      {items.map((i) => (
        <div key={i.id} className="group relative">
          <button type="button" aria-pressed={selected === i.id} onClick={() => onSelect(i.id)} title={i.title}
            className={`block aspect-[4/5] w-full overflow-hidden rounded-lg border-2 ${selected === i.id ? "border-purple-500" : "border-transparent hover:border-zinc-600"}`}>
            <img src={i.imageUrl} alt={i.title} className="h-full w-full object-cover" loading="lazy" />
            <span className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-1.5 py-1 text-left text-[10px] font-semibold text-white">
              {i.library && <Library className="mr-1 inline h-3 w-3" />}{i.title}
            </span>
          </button>
          {i.canDelete && (
            <button type="button" aria-label={`Delete ${i.title}`} disabled={remove.isPending}
              onClick={() => { if (window.confirm(`Delete the inspiration "${i.title}"${i.library ? " from the shared library for every admin" : ""}?`)) remove.mutate(i.id); }}
              className="absolute right-1 top-1 rounded-md bg-black/70 p-1 text-white opacity-0 transition-opacity hover:text-red-300 focus:opacity-100 group-hover:opacity-100">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function InspirationDialog({ eventId, open, onClose, isSuper, defaultKind, onAdded }: {
  eventId: string; open: boolean; onClose: () => void; isSuper: boolean; defaultKind: InspirationKind; onAdded: (id: string) => void
}) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<InspirationKind>(defaultKind);
  const [library, setLibrary] = useState(false);
  useEffect(() => { if (open) setKind(defaultKind); }, [open, defaultKind]);

  const reset = () => { setFile(null); setPreview(null); setTitle(""); setLibrary(false); add.reset(); };
  const close = () => { reset(); onClose(); };
  const add = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append("eventId", eventId);
      fd.append("title", title);
      fd.append("kind", kind);
      if (library) fd.append("library", "true");
      if (file) fd.append("image", file);
      return addFlyerInspirationFn({ data: fd } as any);
    },
    onSuccess: async (row: any) => {
      await queryClient.invalidateQueries({ queryKey: ["flyer-studio", eventId] });
      onAdded(row.id);
      close();
    },
  });

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-32px)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-zinc-800 bg-[#0b1420] p-5 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogPrimitive.Title className="flex items-center gap-2 text-sm font-bold text-white"><ImagePlus className="h-4 w-4 text-purple-400" /> Add an inspiration</DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 text-xs text-zinc-400">A flyer or poster whose look you'd like the AI to follow.</DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close aria-label="Close" className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"><X className="h-4 w-4" /></DialogPrimitive.Close>
          </div>
          <div className="mt-4 space-y-4 text-xs">
            <label className="flex aspect-[4/3] cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed border-zinc-700 bg-zinc-900 hover:border-purple-500">
              {preview ? <img src={preview} alt="" className="h-full w-full object-contain" /> : <span className="flex flex-col items-center gap-1 text-zinc-500"><Upload className="h-5 w-5" /> Choose an image (up to 10MB)</span>}
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setFile(f);
                setPreview(URL.createObjectURL(f));
                if (!title) setTitle(f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 80));
              }} />
            </label>
            <label className="block space-y-1.5">
              <span className={label}>Name</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Gold awards night" className={input} />
            </label>
            <label className="block space-y-1.5">
              <span className={label}>Use for</span>
              <select value={kind} onChange={(e) => setKind(e.target.value as InspirationKind)} className={input}>
                {INSPIRATION_KINDS.map((k) => <option key={k} value={k}>{INSPIRATION_KIND_LABELS[k]}</option>)}
              </select>
            </label>
            {isSuper && (
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-800 p-3 text-zinc-300">
                <input type="checkbox" checked={library} onChange={(e) => setLibrary(e.target.checked)} className="mt-0.5 accent-purple-500" />
                <span><span className="block font-semibold text-white">Add to the shared library</span><span className="block text-zinc-400">Every admin can then choose it. Otherwise only you see it.</span></span>
              </label>
            )}
            {add.isError && <p className="rounded-lg border border-red-900/40 bg-red-950/20 px-3 py-2 text-red-400">{errorText(add.error)}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={close} className="rounded-md px-4 py-2 font-medium text-zinc-400 hover:text-white">Cancel</button>
              <button type="button" disabled={!file || !title.trim() || add.isPending} onClick={() => add.mutate()} className="inline-flex items-center gap-1.5 rounded-md bg-purple-600 px-4 py-2 font-semibold text-white hover:bg-purple-500 disabled:opacity-40">
                {add.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Add inspiration
              </button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// --------------------------------------------------------------------------
// Gallery
// --------------------------------------------------------------------------

const STAGE: Record<string, string> = {
  queued: "Waiting in line…",
  designing: "Claude is writing the design brief…",
  rendering: "Drawing the flyer…",
};

function Gallery({ eventId, studio }: { eventId: string; studio: Studio }) {
  const { data: all = [], isLoading } = useEventFlyers(eventId);
  const flyers = all.filter((f) => f.kind !== "template");
  return (
    <Card title="Flyers" subtitle="Newest first. Download, put a nominee's flyer on their page, or make another version.">
      {isLoading ? (
        <p className="py-10 text-center text-xs text-zinc-500">Loading…</p>
      ) : flyers.length === 0 ? (
        <EmptyState icon={WandSparkles} title="No flyers yet" description={studio.template ? "Choose a nominee or a countdown on the left and press Generate flyer." : "Approve and lock an event template first; flyers are made from it."} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {flyers.map((f) => <FlyerCard key={f.id} eventId={eventId} flyer={f} studio={studio} />)}
        </div>
      )}
    </Card>
  );
}

async function downloadImage(url: string, name: string) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error();
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  } catch {
    window.open(url, "_blank", "noopener"); // storage without CORS: open it to save from there
  }
}

function FlyerCard({ eventId, flyer: f, studio }: { eventId: string; flyer: Flyer; studio: Studio }) {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["event-flyers", eventId] });
    queryClient.invalidateQueries({ queryKey: ["flyer-studio", eventId] });
  };
  const onError = (e: unknown) => window.alert(errorText(e));
  const regenerate = useMutation({ mutationFn: () => regenerateFlyerFn({ data: { id: f.id } } as any), onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: () => deleteFlyerFn({ data: { id: f.id } } as any), onSuccess: refresh, onError });
  const useOnPage = useMutation({ mutationFn: () => setNomineeFlyerFn({ data: { id: f.id } } as any), onSuccess: refresh, onError });
  const approve = useMutation({ mutationFn: () => lockFlyerTemplateFn({ data: { id: f.id } } as any), onSuccess: refresh, onError });

  const fmt = FLYER_FORMATS[f.format as FlyerFormat] ?? FLYER_FORMATS.post;
  const pending = isFlyerPending(f.status);
  const proof = f.proof;
  const missed = proof?.checks.filter((c) => !c.found) ?? [];
  const title = f.kind === "template" ? "Template candidate" : f.kind === "nominee" ? (f.nomineeName ?? "Removed nominee") : (f.countdownLabel ?? "Countdown");
  const isOnPage = Boolean(f.imageUrl && f.nomineeFlyerUrl === f.imageUrl);
  const engineLabel = FLYER_ENGINES[f.engine as FlyerEngine]?.label ?? f.engine;
  const fileName = `${title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${f.format}.jpg`;

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/40">
      <div className="relative w-full bg-zinc-900" style={{ aspectRatio: `${fmt.w} / ${fmt.h}` }}>
        {f.status === "done" && f.imageUrl ? (
          <a href={f.imageUrl} target="_blank" rel="noopener noreferrer" title="Open full size">
            <img src={f.imageUrl} alt={`${title} flyer`} className="h-full w-full object-cover" loading="lazy" />
          </a>
        ) : pending ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-purple-400" />
            <p className="text-xs font-semibold text-white">{STAGE[f.status] ?? "Working…"}</p>
            <p className="text-[11px] text-zinc-500">{engineLabel} · usually 1 to 3 minutes</p>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
            <AlertTriangle className="h-6 w-6 text-red-400" />
            <p className="text-xs text-red-300">{f.error ?? "This flyer couldn't be made."}</p>
          </div>
        )}
        {isOnPage && <span className="absolute left-2 top-2 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">On nominee page</span>}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-white">{title}</p>
          <p className="truncate text-[11px] text-zinc-500">
            {f.kind === "template" ? "Template" : f.kind === "nominee" ? "Nominee" : "Countdown"} · {fmt.label} · {engineLabel} · {new Date(f.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>

        {f.status === "done" && proof && (
          proof.ok ? (
            <p className="flex items-center gap-1.5 text-[11px] text-emerald-400"><ShieldCheck className="h-3.5 w-3.5" /> Claude checked the text: all correct.</p>
          ) : (
            <div className="rounded-lg border border-amber-900/40 bg-amber-950/20 p-2 text-[11px] text-amber-200">
              <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-3.5 w-3.5" /> Check before posting</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {missed.map((c) => <li key={c.text}>"{c.text}" {c.seen ? `reads "${c.seen}"` : "is missing"}</li>)}
                {proof.issues.map((i) => <li key={i}>{i}</li>)}
              </ul>
            </div>
          )
        )}
        {f.status === "done" && !proof && studio.claude && <p className="text-[11px] text-zinc-500">Not proofread. Check the spelling before posting.</p>}

        {f.prompt && (
          <details className="text-[11px] text-zinc-400">
            <summary className="cursor-pointer select-none text-zinc-500 hover:text-zinc-300">Design brief</summary>
            <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md bg-zinc-900 p-2">{f.prompt}</p>
          </details>
        )}

        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          {f.kind === "template" && f.status === "done" && f.imageUrl && (
            <button type="button" disabled={approve.isPending}
              onClick={() => { if (window.confirm("Approve this design and lock it as the event template? Every nominee and countdown flyer will be made from it.")) approve.mutate(); }}
              className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">
              {approve.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />} Approve &amp; lock as template
            </button>
          )}
          {f.status === "done" && f.imageUrl && f.kind !== "template" && (
            <>
              <button type="button" onClick={() => downloadImage(f.imageUrl!, fileName)} className="inline-flex items-center gap-1 rounded-md bg-purple-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-purple-500">
                <Download className="h-3.5 w-3.5" /> Download
              </button>
              <a href={f.imageUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800">
                <ExternalLink className="h-3.5 w-3.5" /> Open
              </a>
              {f.kind === "nominee" && f.contestantId && !isOnPage && (
                <button type="button" disabled={useOnPage.isPending} onClick={() => { if (window.confirm(`Show this flyer on ${f.nomineeName}'s public page? It replaces their current flyer there.`)) useOnPage.mutate(); }}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-50">
                  {useOnPage.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserRound className="h-3.5 w-3.5" />} Use on nominee page
                </button>
              )}
            </>
          )}
          {!pending && (
            <button type="button" disabled={regenerate.isPending} onClick={() => regenerate.mutate()} title="Make another version with the same settings"
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-50">
              {regenerate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Regenerate
            </button>
          )}
          <button type="button" aria-label="Delete flyer" disabled={remove.isPending} onClick={() => { if (window.confirm("Delete this flyer?")) remove.mutate(); }}
            className="ml-auto inline-flex items-center rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-red-400 disabled:opacity-50">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
