import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft, CheckCircle2, ChevronDown, Eye, FileSpreadsheet, Loader2, MessageSquareText, Pencil, Plus, Search, ShieldCheck, Trash2, Upload, Users, X,
} from "lucide-react";
import {
  addSmsContactsFn, cancelSmsRequestFn, createSmsGroupFn, deleteSmsGroupFn, getEventSmsFn, getSmsGroupContactsFn, quoteEventSmsFn,
  removeSmsContactFn, renameSmsGroupFn, requestSmsBundleFn, sendEventSmsFn, setSmsGroupNomineeAccessFn,
} from "#/server/bulk-sms";
import { CONTACT_SOURCE_LABELS, nomineeGroupTemplates, organiserTemplates, type ContactSource } from "#/lib/bulk-sms";
import { BroadcastList, CreditsPanel, errorText, SmsComposer, type SmsQuote } from "#/components/sms/SmsParts";
import { ManageDashboardSkeleton } from "#/components/ui/skeleton";

const smsQuery = (eventId: string) => queryOptions({
  queryKey: ["event-sms", eventId],
  queryFn: () => getEventSmsFn({ data: eventId } as any),
  // Follow a send while it is going out.
  refetchInterval: (q) => ((q.state.data as any)?.broadcasts?.some((b: any) => b.status === "sending") ? 3000 : false),
});

export const Route = createFileRoute("/admin/events/$eventId/sms")({
  loader: async ({ context, params }: any) => {
    await context.queryClient.ensureQueryData(smsQuery(params.eventId));
  },
  head: () => ({ meta: [{ title: "Bulk SMS | Heravote Admin" }] }),
  pendingComponent: ManageDashboardSkeleton,
  component: EventSms,
});

type Data = Awaited<ReturnType<typeof getEventSmsFn>>;
type Group = Data["groups"][number];

const PANEL = "rounded-xl border border-zinc-800 bg-[#0a192a]/50";
const field = "w-full rounded-lg border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-purple-500";
const smallBtn = "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-50";

function EventSms() {
  const { eventId } = Route.useParams();
  const { data } = useSuspenseQuery(smsQuery(eventId));
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["event-sms", eventId] });

  // Links are built on the client (the page is served from the site's own address).
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.host), []);
  const templates = useMemo(() => {
    const ctx = { eventTitle: data.event.title, eventUrl: `${origin}/events/${data.event.id}`, endAt: data.event.endAt, isActive: data.event.isActive };
    return [
      ...organiserTemplates(ctx).map((t) => ({ ...t, group: "For voters and the public" })),
      ...nomineeGroupTemplates({ ...ctx, portalUrl: `${origin}/nominee-portal` }).map((t) => ({ ...t, id: `n-${t.id}`, group: "For your nominees" })),
    ];
  }, [data.event, origin]);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link to="/admin/events/$eventId/manage" params={{ eventId }} className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to event
      </Link>

      <div className={`${PANEL} p-6`}>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-white">
          <MessageSquareText className="h-5 w-5 shrink-0 text-purple-400" /> Bulk SMS
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          Text reminders and announcements for <b className="text-zinc-200">{data.event.title}</b> to its voters, nominees and your own contact lists.
          You can also let nominees text the groups you choose: they see each group's name and size, never the numbers.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="space-y-6">
          <CreditsPanel
            panel={PANEL}
            balance={data.account.balance}
            bundles={data.bundles}
            instructions={data.instructions}
            requests={data.requests as any}
            note={data.account.isOwner ? "Your credits work across all your events." : <>Messages are paid from the organiser's account ({data.account.ownerName ?? "event owner"}).</>}
            onRequest={async (bundleId, note) => { await requestSmsBundleFn({ data: { eventId, bundleId, note } } as any); await refresh(); }}
            onCancel={async (id) => { await cancelSmsRequestFn({ data: { eventId, id } } as any); await refresh(); }}
          />
          <ContactGroups eventId={eventId} groups={data.groups} onChange={refresh} />
        </div>
        <div className="space-y-6">
          <SmsComposer
            panel={PANEL}
            groups={data.groups}
            templates={templates}
            balance={data.account.balance}
            smsReady={data.smsReady}
            history={data.broadcasts as any}
            emptyGroups="No contact groups yet."
            onQuote={(groupIds, message, portions) => quoteEventSmsFn({ data: { eventId, groupIds, message, portions } } as any) as Promise<SmsQuote>}
            onSend={(groupIds, message, portions) => sendEventSmsFn({ data: { eventId, groupIds, message, portions } } as any) as Promise<SmsQuote>}
            onSent={refresh}
          />
          <BroadcastList panel={PANEL} broadcasts={data.broadcasts as any} showSender />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Contact groups
// ---------------------------------------------------------------------------

function ContactGroups({ eventId, groups, onChange }: { eventId: string; groups: Group[]; onChange: () => Promise<unknown> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await createSmsGroupFn({ data: { eventId, groupName: name } } as any);
      setName("");
      await onChange();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${PANEL} space-y-4 p-5`}>
      <div>
        <h2 className="flex items-center gap-2 text-sm font-bold text-white"><Users className="h-4 w-4 text-purple-400" /> Contact groups</h2>
        <p className="mt-0.5 text-[11px] text-zinc-500">
          Event voters and Event nominees fill themselves from the event. Make your own lists for anyone else, e.g. "Campus reps".
        </p>
      </div>
      <ul className="space-y-2">
        {groups.map((g) => <GroupRow key={g.id} group={g} onChange={onChange} />)}
      </ul>
      <form onSubmit={create} className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="New list name, e.g. Campus reps" className={field} />
        <button type="submit" disabled={busy || !name.trim()} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add list
        </button>
      </form>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
    </section>
  );
}

function GroupRow({ group: g, onChange }: { group: Group; onChange: () => Promise<unknown> }) {
  const [panel, setPanel] = useState<null | "add" | "view" | "rename">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isList = g.source === "list";

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); await onChange(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <li className="rounded-xl border border-zinc-800 bg-zinc-900/40">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">{g.name}</p>
          <p className="text-[11px] text-zinc-500">
            {CONTACT_SOURCE_LABELS[g.source as ContactSource] ?? "Contact list"} · {g.size.toLocaleString("en-GH")} phone{g.size === 1 ? "" : "s"}
            {g.source === "voters" && " (paid votes)"}
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-zinc-300" title="Let this event's nominees send SMS to this group (they never see the numbers)">
          <input
            type="checkbox"
            checked={g.nomineesCanSend}
            disabled={busy}
            onChange={(e) => run(() => setSmsGroupNomineeAccessFn({ data: { id: g.id, allowed: e.target.checked } } as any))}
            className="h-4 w-4 accent-purple-500"
          />
          <ShieldCheck className={`h-3.5 w-3.5 ${g.nomineesCanSend ? "text-emerald-400" : "text-zinc-600"}`} /> Nominees can text
        </label>
      </div>
      {isList && (
        <div className="flex flex-wrap gap-1 border-t border-zinc-800/70 px-2 py-1.5">
          <button type="button" className={smallBtn} onClick={() => setPanel(panel === "add" ? null : "add")}><Upload className="h-3 w-3" /> Add numbers</button>
          <button type="button" className={smallBtn} onClick={() => setPanel(panel === "view" ? null : "view")} disabled={g.size === 0}><Eye className="h-3 w-3" /> View</button>
          <button type="button" className={smallBtn} onClick={() => setPanel(panel === "rename" ? null : "rename")}><Pencil className="h-3 w-3" /> Rename</button>
          <button
            type="button"
            className={`${smallBtn} ml-auto hover:text-rose-300!`}
            disabled={busy}
            onClick={() => { if (window.confirm(`Delete "${g.name}" and its ${g.size} number${g.size === 1 ? "" : "s"}?`)) void run(() => deleteSmsGroupFn({ data: { id: g.id } } as any)); }}
          >
            <Trash2 className="h-3 w-3" /> Delete
          </button>
        </div>
      )}
      {error && <p role="alert" className="px-3 pb-2 text-xs text-rose-400">{error}</p>}
      {panel === "add" && <AddNumbers group={g} onDone={onChange} />}
      {panel === "view" && <ViewNumbers group={g} onChange={onChange} />}
      {panel === "rename" && <RenameGroup group={g} onDone={async () => { setPanel(null); await onChange(); }} />}
    </li>
  );
}

function RenameGroup({ group, onDone }: { group: Group; onDone: () => Promise<unknown> }) {
  const [name, setName] = useState(group.name);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex gap-2 border-t border-zinc-800/70 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        try { await renameSmsGroupFn({ data: { id: group.id, groupName: name } } as any); await onDone(); } catch (err) { setError(errorText(err)); }
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={field} aria-label="Group name" />
      <button type="submit" className="shrink-0 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500">Save</button>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
    </form>
  );
}

function AddNumbers({ group, onDone }: { group: Group; onDone: () => Promise<unknown> }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setResult(null);
    try {
      const fd = new FormData();
      fd.append("groupId", group.id);
      if (text.trim()) fd.append("text", text);
      if (file) fd.append("file", file);
      const r: any = await addSmsContactsFn({ data: fd } as any);
      const parts = [`${r.added.toLocaleString("en-GH")} added`];
      if (r.alreadyInGroup) parts.push(`${r.alreadyInGroup.toLocaleString("en-GH")} already in the list`);
      if (r.duplicates) parts.push(`${r.duplicates.toLocaleString("en-GH")} repeated`);
      if (r.invalid) parts.push(`${r.invalid.toLocaleString("en-GH")} not phone numbers (skipped)`);
      setResult(parts.join(" · "));
      setText(""); setFile(null);
      await onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-zinc-800/70 p-3">
      <label className="block space-y-1">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500">Paste numbers</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder={"One per line, with an optional name:\n0241234567\nAma Mensah, 0201234567"}
          className={`${field} font-mono text-xs`}
        />
      </label>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:border-zinc-500">
        <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
        <span className="min-w-0 flex-1 truncate">{file ? file.name : "Or choose an Excel or CSV file (a column headed Phone, and optionally Name)"}</span>
        {file && <button type="button" onClick={(e) => { e.preventDefault(); setFile(null); }} className="text-zinc-500 hover:text-white"><X className="h-3.5 w-3.5" /></button>}
        <input type="file" accept=".xlsx,.xls,.csv,.txt" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      {result && <p role="status" className="flex items-start gap-1.5 text-xs text-emerald-300"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />{result}</p>}
      <button type="submit" disabled={busy || (!text.trim() && !file)} className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Add to {group.name}
      </button>
    </form>
  );
}

function ViewNumbers({ group, onChange }: { group: Group; onChange: () => Promise<unknown> }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => setPage(1), [debounced]);
  const qc = useQueryClient();
  const key = ["sms-contacts", group.id, page, debounced];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => getSmsGroupContactsFn({ data: { groupId: group.id, page, search: debounced } } as any) as Promise<any> });

  const remove = async (id: string) => {
    await removeSmsContactFn({ data: { groupId: group.id, id } } as any);
    await qc.invalidateQueries({ queryKey: ["sms-contacts", group.id] });
    await onChange();
  };

  return (
    <div className="space-y-2 border-t border-zinc-800/70 p-3">
      <span className="relative block">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a number or name" className={`${field} !pl-8 text-xs`} />
      </span>
      {isLoading ? (
        <Loader2 className="mx-auto h-4 w-4 animate-spin text-zinc-500" />
      ) : (
        <ul className="max-h-72 divide-y divide-zinc-800/70 overflow-y-auto rounded-lg border border-zinc-800">
          {(data?.contacts ?? []).map((c: any) => (
            <li key={c.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
              <span className="font-mono text-zinc-200">{c.phone}</span>
              <span className="min-w-0 flex-1 truncate text-zinc-500">{c.name}</span>
              <button type="button" onClick={() => void remove(c.id)} title="Remove from the list" className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"><X className="h-3.5 w-3.5" /></button>
            </li>
          ))}
          {data && data.contacts.length === 0 && <li className="px-3 py-3 text-center text-xs text-zinc-500">No numbers match.</li>}
        </ul>
      )}
      {data && data.pages > 1 && (
        <div className="flex items-center justify-between text-[11px] text-zinc-500">
          <span>{data.total.toLocaleString("en-GH")} numbers · page {page} of {data.pages}</span>
          <span className="flex gap-1">
            <button type="button" className={smallBtn} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronDown className="h-3 w-3 rotate-90" /> Prev</button>
            <button type="button" className={smallBtn} disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Next <ChevronDown className="h-3 w-3 -rotate-90" /></button>
          </span>
        </div>
      )}
    </div>
  );
}
