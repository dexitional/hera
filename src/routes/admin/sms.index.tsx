import { createFileRoute, redirect } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { BadgeCheck, Ban, Coins, Inbox, Loader2, MessageSquareText, Package, Pencil, Plus, Receipt, Save, Search, Trash2, Wallet } from "lucide-react";
import moment from "moment";
import {
  creditSmsFn, declineSmsRequestFn, deleteSmsBundleFn, getSmsAdminFn, saveSmsBillingFn, saveSmsBundleFn, searchSmsHoldersFn,
} from "#/server/bulk-sms";
import { formatMoney } from "#/lib/money";
import { formatCredits } from "#/lib/bulk-sms";
import { Card, EmptyState, StatTile } from "#/components/admin/ui";
import { errorText } from "#/components/sms/SmsParts";
import { ManageDashboardSkeleton } from "#/components/ui/skeleton";

const adminQuery = () => queryOptions({ queryKey: ["sms-admin"], queryFn: () => getSmsAdminFn() });

export const Route = createFileRoute("/admin/sms/")({
  beforeLoad: ({ context }: any) => {
    if (context?.user?.role !== "super") throw redirect({ to: "/admin" });
  },
  loader: async ({ context }: any) => {
    await context.queryClient.ensureQueryData(adminQuery());
  },
  head: () => ({ meta: [{ title: "SMS Credits | Heravote Admin" }] }),
  pendingComponent: ManageDashboardSkeleton,
  component: SmsAdmin,
});

type Data = Awaited<ReturnType<typeof getSmsAdminFn>>;

const field = "w-full rounded-lg border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-purple-500";
const label = "block text-[11px] font-bold uppercase tracking-wider text-zinc-500";
const primary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50";

/** "Ama Mensah (ama@x.com)" or "Kofi · nominee KOF1". */
const holderLabel = (r: { userName?: string | null; userEmail?: string | null; nomineeName?: string | null; nomineeCode?: string | null }) =>
  r.userName || r.userEmail ? `${r.userName ?? ""}${r.userEmail ? ` (${r.userEmail})` : ""}` : `${r.nomineeName ?? "Nominee"} · nominee ${r.nomineeCode ?? ""}`;

function SmsAdmin() {
  const { data } = useSuspenseQuery(adminQuery());
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["sms-admin"] });
  const pending = data.requests.filter((r) => r.status === "pending").length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="rounded-xl border border-zinc-800 bg-[#0a192a]/50 p-6">
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-white">
          <MessageSquareText className="h-5 w-5 text-purple-400" /> SMS credits
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          Organisers and nominees buy SMS bundles from the platform. When they've paid, credit their request here (or credit anyone by hand).
          {!data.smsReady && <b className="text-amber-300"> No SMS gateway is configured yet, so nobody can send.</b>}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Credits sold" value={data.totals.sold.toLocaleString("en-GH")} icon={Coins} tone="text-amber-300" />
        <StatTile label="Received" value={formatMoney(data.totals.paid)} icon={Wallet} tone="text-emerald-400" />
        <StatTile label="Credits used" value={data.totals.used.toLocaleString("en-GH")} icon={MessageSquareText} tone="text-purple-400" />
        <StatTile label="Requests waiting" value={String(pending)} icon={Inbox} tone={pending ? "text-rose-400" : "text-zinc-400"} />
      </div>

      <Requests data={data} onChange={refresh} />

      <div className="grid gap-6 lg:grid-cols-2">
        <CreditByHand data={data} onChange={refresh} />
        <Bundles data={data} onChange={refresh} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Instructions data={data} onChange={refresh} />
        <Ledger data={data} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

const STATUS_TONE: Record<string, string> = {
  pending: "border-amber-900/50 bg-amber-950/30 text-amber-300",
  credited: "border-emerald-900/50 bg-emerald-950/30 text-emerald-300",
  declined: "border-rose-900/50 bg-rose-950/30 text-rose-300",
  cancelled: "border-zinc-800 bg-zinc-900 text-zinc-500",
};

function Requests({ data, onChange }: { data: Data; onChange: () => Promise<unknown> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id); setError(null);
    try { await fn(); await onChange(); } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };

  return (
    <Card title="Bundle requests" subtitle="Check the payment came in, then credit the request. Waiting requests come first." padded={false}>
      {error && <p role="alert" className="px-5 pb-2 text-xs text-rose-400">{error}</p>}
      {data.requests.length === 0 ? (
        <EmptyState icon={Inbox} title="No requests yet" description="Requests from organisers and nominees appear here." />
      ) : (
        <ul className="divide-y divide-zinc-800/70 border-t border-zinc-800/70">
          {data.requests.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white wrap-break-word">{holderLabel(r)}</p>
                <p className="text-xs text-zinc-400">
                  {r.bundleName}: {formatCredits(r.credits)} for <b className="text-zinc-200">{formatMoney(r.price)}</b>
                  {r.eventTitle && <> · {r.eventTitle}</>}
                </p>
                <p className="text-[11px] text-zinc-500">
                  {moment.utc(r.createdAt).format("D MMM YYYY, HH:mm [GMT]")}
                  {r.note && <> · Payment ref: <span className="text-zinc-300">{r.note}</span></>}
                  {r.adminNote && <> · {r.adminNote}</>}
                  {r.userId == null && r.contestantId && <> · balance {r.balance.toLocaleString("en-GH")}</>}
                </p>
              </div>
              {r.status === "pending" ? (
                <div className="flex shrink-0 gap-2">
                  <button type="button" disabled={busy === r.id} className={primary} onClick={() => act(r.id, () => creditSmsFn({ data: { requestId: r.id } } as any))}>
                    {busy === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BadgeCheck className="h-3.5 w-3.5" />} Paid: credit {r.credits.toLocaleString("en-GH")}
                  </button>
                  <button
                    type="button"
                    disabled={busy === r.id}
                    className={secondary}
                    onClick={() => {
                      const reason = window.prompt("Why is this request declined? (shown to the buyer)", "Payment not received");
                      if (reason !== null) void act(r.id, () => declineSmsRequestFn({ data: { id: r.id, reason } } as any));
                    }}
                  >
                    <Ban className="h-3.5 w-3.5" /> Decline
                  </button>
                </div>
              ) : (
                <span className={`self-start rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize sm:self-center ${STATUS_TONE[r.status] ?? ""}`}>{r.status}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

type Holder = { kind: "organiser"; id: string; name: string; detail: string; balance: number } | { kind: "nominee"; id: string; name: string; detail: string; balance: number };

function CreditByHand({ data, onChange }: { data: Data; onChange: () => Promise<unknown> }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const { data: found, isFetching } = useQuery({
    queryKey: ["sms-holders", debounced],
    queryFn: () => searchSmsHoldersFn({ data: { q: debounced } } as any),
    enabled: debounced.length >= 2,
  });
  const [holder, setHolder] = useState<Holder | null>(null);
  const [bundleId, setBundleId] = useState("");
  const [credits, setCredits] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const holders: Holder[] = [
    ...(found?.organisers ?? []).map((o: any) => ({ kind: "organiser" as const, id: o.id, name: o.name, detail: o.email, balance: o.balance })),
    ...(found?.nominees ?? []).map((n: any) => ({ kind: "nominee" as const, id: n.id, name: n.name, detail: `Nominee ${n.code} · ${n.eventTitle}`, balance: n.balance })),
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holder) return;
    setBusy(true); setError(null); setDone(null);
    try {
      const r: any = await creditSmsFn({
        data: {
          ...(holder.kind === "organiser" ? { userId: holder.id } : { contestantId: holder.id }),
          bundleId: bundleId || undefined,
          credits: bundleId ? undefined : credits,
          amountPaid: amount,
          note,
        },
      } as any);
      setDone(`${r.credits >= 0 ? "Credited" : "Took back"} ${Math.abs(r.credits).toLocaleString("en-GH")} credits. ${holder.name} now has ${r.balance.toLocaleString("en-GH")}.`);
      setHolder({ ...holder, balance: r.balance });
      setCredits(""); setAmount(""); setNote(""); setBundleId("");
      await onChange();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Credit an account by hand" subtitle="For payments made without a request, gifts or corrections (a negative number takes credits back).">
      <div className="space-y-4">
        <span className="relative block">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Organiser name or email, or nominee name or code" className={`${field} !pl-8`} />
          {isFetching && <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-zinc-500" />}
        </span>
        {debounced.length >= 2 && !holder && (
          <ul className="max-h-60 divide-y divide-zinc-800/70 overflow-y-auto rounded-lg border border-zinc-800">
            {holders.map((h) => (
              <li key={`${h.kind}-${h.id}`}>
                <button type="button" onClick={() => setHolder(h)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-zinc-800/60">
                  <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${h.kind === "organiser" ? "bg-sky-950 text-sky-300" : "bg-purple-950 text-purple-300"}`}>{h.kind}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-white">{h.name}</span>
                    <span className="block truncate text-[11px] text-zinc-500">{h.detail}</span>
                  </span>
                  <span className="text-[11px] tabular-nums text-zinc-400">{h.balance.toLocaleString("en-GH")} cr</span>
                </button>
              </li>
            ))}
            {found && holders.length === 0 && <li className="px-3 py-3 text-center text-xs text-zinc-500">Nobody matches.</li>}
          </ul>
        )}
        {holder && (
          <form onSubmit={submit} className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-white">{holder.name}</p>
                <p className="text-[11px] text-zinc-500">{holder.detail} · balance {holder.balance.toLocaleString("en-GH")}</p>
              </div>
              <button type="button" onClick={() => { setHolder(null); setDone(null); }} className="text-[11px] text-zinc-400 hover:text-white">Change</button>
            </div>
            <label className="block space-y-1">
              <span className={label}>Bundle</span>
              <select value={bundleId} onChange={(e) => setBundleId(e.target.value)} className={field}>
                <option value="">Custom number of credits</option>
                {data.bundles.map((b) => <option key={b.id} value={b.id}>{b.name}: {b.credits.toLocaleString("en-GH")} credits ({formatMoney(b.price)})</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              {!bundleId && (
                <label className="block space-y-1">
                  <span className={label}>Credits</span>
                  <input type="number" value={credits} onChange={(e) => setCredits(e.target.value)} placeholder="e.g. 500" className={field} required />
                </label>
              )}
              <label className="block space-y-1">
                <span className={label}>Amount paid (GH₵)</span>
                <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={bundleId ? "Bundle price" : "Optional"} className={field} />
              </label>
            </div>
            <label className="block space-y-1">
              <span className={label}>Note</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. MoMo ref 12345678" className={field} />
            </label>
            {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
            <button type="submit" disabled={busy} className={primary}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Coins className="h-3.5 w-3.5" />} Credit account
            </button>
          </form>
        )}
        {done && <p role="status" className="text-xs text-emerald-300">{done}</p>}
      </div>
    </Card>
  );
}

function Bundles({ data, onChange }: { data: Data; onChange: () => Promise<unknown> }) {
  const empty = { id: "", name: "", credits: "", price: "", active: true, sortOrder: "0" };
  const [form, setForm] = useState<typeof empty | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true); setError(null);
    try {
      await saveSmsBundleFn({ data: { ...form, id: form.id || undefined } } as any);
      setForm(null);
      await onChange();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Bundles"
      subtitle="What organisers and nominees can buy. Turned-off bundles stay in past records."
      actions={!form && <button type="button" onClick={() => setForm(empty)} className={secondary}><Plus className="h-3.5 w-3.5" /> New bundle</button>}
    >
      <div className="space-y-3">
        {data.bundles.length === 0 && !form && <EmptyState icon={Package} title="No bundles yet" description="Add one, e.g. Starter: 500 SMS for GH₵20." />}
        <ul className="space-y-2">
          {data.bundles.map((b) => (
            <li key={b.id} className={`flex items-center gap-3 rounded-lg border border-zinc-800 px-3 py-2 ${b.active ? "" : "opacity-60"}`}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-white">{b.name}{!b.active && <span className="ml-2 text-[10px] font-normal text-zinc-500">(off)</span>}</p>
                <p className="text-[11px] text-zinc-500">
                  {b.credits.toLocaleString("en-GH")} credits · {formatMoney(b.price)} · {formatMoney(b.price / b.credits)} per SMS
                </p>
              </div>
              <button type="button" title="Edit" onClick={() => setForm({ id: b.id, name: b.name, credits: String(b.credits), price: String(b.price), active: b.active, sortOrder: String(b.sortOrder) })} className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"><Pencil className="h-3.5 w-3.5" /></button>
              <button
                type="button"
                title="Delete"
                onClick={async () => {
                  if (!window.confirm(`Delete the "${b.name}" bundle? Past requests and credits keep their record.`)) return;
                  try { await deleteSmsBundleFn({ data: { id: b.id } } as any); await onChange(); } catch (err) { setError(errorText(err)); }
                }}
                className="rounded p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
        {form && (
          <form onSubmit={save} className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 block space-y-1">
                <span className={label}>Name</span>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} placeholder="e.g. Starter" className={field} required />
              </label>
              <label className="block space-y-1">
                <span className={label}>SMS credits</span>
                <input type="number" min={1} value={form.credits} onChange={(e) => setForm({ ...form, credits: e.target.value })} className={field} required />
              </label>
              <label className="block space-y-1">
                <span className={label}>Price (GH₵)</span>
                <input type="number" min={0} step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className={field} required />
              </label>
              <label className="block space-y-1">
                <span className={label}>Order</span>
                <input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} className={field} />
              </label>
              <label className="flex items-center gap-2 self-end pb-2 text-xs text-zinc-300">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4 accent-purple-500" /> On sale
              </label>
            </div>
            {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className={primary}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save bundle</button>
              <button type="button" onClick={() => setForm(null)} className={secondary}>Cancel</button>
            </div>
          </form>
        )}
        {!form && error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      </div>
    </Card>
  );
}

function Instructions({ data, onChange }: { data: Data; onChange: () => Promise<unknown> }) {
  const [text, setText] = useState(data.instructions);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card title="How to pay" subtitle="Shown to organisers and nominees when they pick a bundle.">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setError(null); setSaved(false);
          try { await saveSmsBillingFn({ data: { instructions: text } } as any); setSaved(true); await onChange(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
        }}
      >
        <textarea
          value={text}
          onChange={(e) => { setText(e.target.value); setSaved(false); }}
          rows={5}
          maxLength={1000}
          placeholder={"e.g. Send the bundle price by MoMo to 024 000 0000 (Heravote Ltd).\nUse your email or nominee code as the reference, then press \"I've paid\"."}
          className={field}
        />
        {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy} className={primary}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save</button>
          {saved && <span className="text-xs text-emerald-300">Saved</span>}
        </div>
      </form>
    </Card>
  );
}

function Ledger({ data }: { data: Data }) {
  return (
    <Card title="Recent credits" subtitle="Purchases and corrections, newest first." padded={false}>
      {data.ledger.length === 0 ? (
        <EmptyState icon={Receipt} title="Nothing credited yet" />
      ) : (
        <ul className="max-h-96 divide-y divide-zinc-800/70 overflow-y-auto border-t border-zinc-800/70">
          {data.ledger.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-5 py-2.5 text-xs">
              <span className={`w-16 shrink-0 text-right font-bold tabular-nums ${l.change >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{l.change >= 0 ? "+" : ""}{l.change.toLocaleString("en-GH")}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-zinc-200">{holderLabel(l)}</span>
                <span className="block truncate text-[11px] text-zinc-500">
                  {moment.utc(l.createdAt).format("D MMM YYYY, HH:mm [GMT]")} · {l.kind === "purchase" ? "Purchase" : "Correction"}
                  {l.amountPaid != null && ` · ${formatMoney(l.amountPaid)}`}
                  {l.note && ` · ${l.note}`}
                </span>
              </span>
              <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">= {l.balanceAfter.toLocaleString("en-GH")}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
