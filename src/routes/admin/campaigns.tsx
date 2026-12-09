import { createFileRoute, redirect } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, Ban, CheckCircle2, Filter, FlaskConical, Loader2, Mail, Megaphone, MessageSquareText, Search, Send, Users, XCircle,
} from "lucide-react";
import moment from "moment";
import {
  cancelCampaignFn, getCampaignAudienceFn, getCampaignsFn, getCampaignTargetsFn, quoteCampaignFn, sendCampaignFn, sendCampaignTestFn,
} from "#/server/campaigns";
import {
  AUDIENCE_CHANNELS, AUDIENCE_LABELS, CAMPAIGN_AUDIENCES, campaignProblem, campaignSmsText, MAX_CAMPAIGN_TARGETS,
  usesElections, usesEvents, type CampaignAudience, type CampaignChannel,
} from "#/lib/campaigns";
import { MAX_SMS_SEGMENTS, smsLength } from "#/lib/bulk-sms";
import { Card, EmptyState } from "#/components/admin/ui";
import { errorText } from "#/components/sms/SmsParts";
import { ManageDashboardSkeleton } from "#/components/ui/skeleton";

const listQuery = () => queryOptions({ queryKey: ["campaigns"], queryFn: () => getCampaignsFn() });
const audienceQuery = () => queryOptions({ queryKey: ["campaign-audience"], queryFn: () => getCampaignAudienceFn(), staleTime: 60_000 });
const targetsQuery = () => queryOptions({ queryKey: ["campaign-targets"], queryFn: () => getCampaignTargetsFn(), staleTime: 60_000 });

export const Route = createFileRoute("/admin/campaigns")({
  beforeLoad: ({ context }: any) => {
    if (context?.user?.role !== "super") throw redirect({ to: "/admin" });
  },
  loader: async ({ context }: any) => {
    await context.queryClient.ensureQueryData(listQuery());
  },
  head: () => ({ meta: [{ title: "Campaigns | Heravote Admin" }] }),
  pendingComponent: ManageDashboardSkeleton,
  component: CampaignsPage,
});

const field = "w-full rounded-lg border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-purple-500";
const label = "block text-[11px] font-bold uppercase tracking-wider text-zinc-500";
const primary = "inline-flex items-center justify-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-500 disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50";
const n = (v: number) => v.toLocaleString("en-GH");

function CampaignsPage() {
  const { data } = useSuspenseQuery(listQuery());
  const sending = data.campaigns.some((c) => c.status === "sending");
  // Poll while anything is sending.
  useQuery({ ...listQuery(), refetchInterval: sending ? 4000 : false });

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white"><Megaphone className="h-5 w-5 text-purple-400" /> Campaigns</h1>
          <p className="mt-1 max-w-2xl text-xs text-zinc-500">
            Send announcements and adverts by SMS and email to signed-up users, election voters, event voters and nominees.
            Every message carries an opt-out, and people who opted out are always left out.
          </p>
        </div>
      </header>

      <Composer smsAvailable={data.smsAvailable} emailAvailable={data.emailAvailable} siteHost={data.siteHost} sender={data.sender} />
      <History campaigns={data.campaigns} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

function Composer({ smsAvailable, emailAvailable, siteHost, sender }: { smsAvailable: boolean; emailAvailable: boolean; siteHost: string; sender: { name: string; address: string } }) {
  const queryClient = useQueryClient();
  const { user }: any = Route.useRouteContext();
  const { data: sizes } = useQuery(audienceQuery());

  const [name, setName] = useState("");
  const [channels, setChannels] = useState<CampaignChannel[]>(smsAvailable ? ["sms"] : emailAvailable ? ["email"] : []);
  const [audiences, setAudiences] = useState<CampaignAudience[]>([]);
  // Narrowing: "all" or only the chosen elections / events.
  const [electionMode, setElectionMode] = useState<"all" | "some">("all");
  const [electionIds, setElectionIds] = useState<string[]>([]);
  const [eventMode, setEventMode] = useState<"all" | "some">("all");
  const [eventIds, setEventIds] = useState<string[]>([]);
  const byElection = usesElections(audiences);
  const byEvent = usesEvents(audiences);
  const { data: targets, isError: targetsFailed } = useQuery({ ...targetsQuery(), enabled: byElection || byEvent });
  const [smsMessage, setSmsMessage] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [testPhone, setTestPhone] = useState(user?.phone ?? "");
  const [testEmail, setTestEmail] = useState(user?.email ?? "");
  const [busy, setBusy] = useState<null | "test" | "send">(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const draft = {
    name, channels, audiences, smsMessage, emailSubject, emailBody,
    electionIds: byElection && electionMode === "some" ? electionIds : [],
    eventIds: byEvent && eventMode === "some" ? eventIds : [],
  };
  const problem =
    (byElection && electionMode === "some" && !electionIds.length ? "Choose at least one election, or send to voters of all elections." : null) ??
    (byEvent && eventMode === "some" && !eventIds.length ? "Choose at least one event, or send to all events." : null) ??
    campaignProblem(draft, siteHost);
  const smsText = campaignSmsText(smsMessage, siteHost);
  const smsLen = smsLength(smsText);

  // Exact reach after merging audiences (debounced).
  const quoteKey = JSON.stringify([channels, audiences, draft.electionIds, draft.eventIds]);
  const [quote, setQuote] = useState<{ sms: number; email: number; optedOut: number } | null>(null);
  const [quoting, setQuoting] = useState(false);
  useEffect(() => {
    if (!channels.length || !audiences.length) { setQuote(null); return; }
    // "Chosen" with nothing chosen yet: nothing to count.
    if ((byElection && electionMode === "some" && !electionIds.length) || (byEvent && eventMode === "some" && !eventIds.length)) { setQuote(null); setQuoting(false); return; }
    let live = true;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const q = await quoteCampaignFn({ data: { channels, audiences, electionIds: draft.electionIds, eventIds: draft.eventIds } } as any);
        if (live) setQuote(q);
      } catch { if (live) setQuote(null); }
      finally { if (live) setQuoting(false); }
    }, 350);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteKey]);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const reach = quote ? quote.sms + quote.email : 0;

  const reset = () => {
    setName(""); setAudiences([]); setElectionMode("all"); setElectionIds([]); setEventMode("all"); setEventIds([]); setSmsMessage(""); setEmailSubject(""); setEmailBody(""); setConfirming(false);
  };

  const sendTest = async () => {
    setError(null); setNotice(null); setBusy("test");
    try {
      const r: any = await sendCampaignTestFn({ data: { ...draft, testPhone, testEmail } } as any);
      setNotice(`Test sent to ${r.sentTo.join(" and ")}.`);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(null); }
  };

  const send = async () => {
    setError(null); setNotice(null); setBusy("send");
    try {
      const r: any = await sendCampaignFn({ data: draft } as any);
      const parts = [r.sms ? `${n(r.sms)} phone${r.sms === 1 ? "" : "s"}` : null, r.email ? `${n(r.email)} email${r.email === 1 ? "" : "s"}` : null].filter(Boolean);
      setNotice(`"${r.name}" is sending to ${parts.join(" and ")}. Progress shows below.`);
      reset();
      await queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (e) { setError(errorText(e)); setConfirming(false); }
    finally { setBusy(null); }
  };

  return (
    <Card title="New campaign" subtitle="Write once; it goes out by the channels you pick.">
      <div className="space-y-6">
        {/* 1. Name */}
        <label className="block space-y-1.5">
          <span className={label}>1. Campaign name (only admins see it)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. December awards season promo" className={field} />
        </label>

        {/* 2. Channels */}
        <div className="space-y-1.5">
          <span className={label}>2. Send by</span>
          <div className="grid gap-3 min-[40rem]:grid-cols-2">
            <ChannelOption icon={MessageSquareText} title="SMS" active={channels.includes("sms")} disabled={!smsAvailable}
              note={smsAvailable ? "Plain text, with an opt-out line added." : "SMS isn't set up on this server."}
              onClick={() => setChannels((c) => toggle(c, "sms"))} />
            <ChannelOption icon={Mail} title="Email" active={channels.includes("email")} disabled={!emailAvailable}
              note={emailAvailable ? "Branded email with an unsubscribe link." : "Email isn't set up (GMAIL_USER / GMAIL_APP_PASSWORD)."}
              onClick={() => setChannels((c) => toggle(c, "email"))} />
          </div>
        </div>

        {/* 3. Audiences */}
        <div className="space-y-1.5">
          <span className={label}>3. Send to</span>
          <div className="grid gap-2 min-[40rem]:grid-cols-2">
            {CAMPAIGN_AUDIENCES.map((a) => {
              const on = audiences.includes(a);
              const s = sizes?.[a];
              const reachable = AUDIENCE_CHANNELS[a].some((c) => channels.includes(c));
              return (
                <label key={a} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${on ? "border-purple-500/60 bg-purple-500/10" : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"} ${!reachable && channels.length ? "opacity-60" : ""}`}>
                  <input type="checkbox" checked={on} onChange={() => setAudiences((l) => toggle(l, a))} className="mt-0.5 h-4 w-4 accent-purple-500" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-white">{AUDIENCE_LABELS[a].label}</span>
                    <span className="block text-[11px] text-zinc-500">{AUDIENCE_LABELS[a].hint}</span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                      {AUDIENCE_CHANNELS[a].map((c) => (
                        <span key={c} className="inline-flex items-center gap-1 rounded-full bg-zinc-800/80 px-2 py-0.5 text-zinc-300">
                          {c === "sms" ? <MessageSquareText className="h-3 w-3" /> : <Mail className="h-3 w-3" />}
                          {s ? n(s[c] ?? 0) : "…"} {c === "sms" ? "phones" : "emails"}
                        </span>
                      ))}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          {byElection && (
            <TargetPicker
              kind="election"
              heading="Election voters from"
              items={targets?.elections} failed={targetsFailed}
              mode={electionMode} setMode={setElectionMode}
              selected={electionIds} setSelected={setElectionIds}
              note={audiences.includes("users") ? "Signed-up users still go to everyone with an account." : undefined}
            />
          )}
          {byEvent && (
            <TargetPicker
              kind="event"
              heading={audiences.includes("event_voters") && audiences.includes("nominees") ? "Event voters and nominees from" : audiences.includes("nominees") ? "Nominees from" : "Event voters from"}
              items={targets?.events} failed={targetsFailed}
              mode={eventMode} setMode={setEventMode}
              selected={eventIds} setSelected={setEventIds}
              note={audiences.includes("users") && !byElection ? "Signed-up users still go to everyone with an account." : undefined}
            />
          )}
          <p className="flex items-center gap-1.5 text-xs text-zinc-400">
            <Users className="h-3.5 w-3.5 text-purple-400" />
            {!audiences.length || !channels.length ? "Choose channels and audiences to see the reach." : !quote && !quoting && problem?.startsWith("Choose at least one") ? "Choose who to narrow to, to see the reach." : quoting && !quote ? "Counting…" : quote ? (
              <span>
                Reaches {channels.includes("sms") && <b className="text-white">{n(quote.sms)} phone{quote.sms === 1 ? "" : "s"}</b>}
                {channels.includes("sms") && channels.includes("email") && " and "}
                {channels.includes("email") && <b className="text-white">{n(quote.email)} email{quote.email === 1 ? "" : "s"}</b>}
                {" "}(duplicates merged{quote.optedOut ? `, ${n(quote.optedOut)} opted out` : ""}){quoting && " …"}
              </span>
            ) : "Couldn't count right now."}
          </p>
        </div>

        {/* 4. SMS */}
        {channels.includes("sms") && (
          <div className="space-y-1.5">
            <span className={label}>4. SMS message</span>
            <textarea value={smsMessage} onChange={(e) => setSmsMessage(e.target.value)} rows={4} maxLength={600} placeholder="e.g. Hosting an awards night or election? Run it on Heravote: secure voting, live results. Start free at heravote.com" className={`${field} resize-y leading-relaxed`} />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
              <span>{smsLen.characters} characters with the opt-out line · {smsLen.segments} SMS page{smsLen.segments === 1 ? "" : "s"} per phone</span>
              <span className={smsLen.segments > MAX_SMS_SEGMENTS ? "text-rose-400" : ""}>Up to {MAX_SMS_SEGMENTS} pages</span>
            </div>
            {smsMessage.trim() && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">What phones receive (plain text)</p>
                <p className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-zinc-200">{smsText}</p>
              </div>
            )}
          </div>
        )}

        {/* 5. Email */}
        {channels.includes("email") && (
          <div className="space-y-3">
            <span className={label}>{channels.includes("sms") ? "5." : "4."} Email</span>
            <input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} maxLength={150} placeholder="Subject, e.g. Run your next election on Heravote" className={field} />
            <textarea value={emailBody} onChange={(e) => setEmailBody(e.target.value)} rows={8} placeholder={"Write the email. Leave a blank line between paragraphs; links like https://heravote.com become clickable."} className={`${field} resize-y leading-relaxed`} />
            {(emailSubject.trim() || emailBody.trim()) && <EmailPreview subject={emailSubject} body={emailBody} sender={sender} />}
            <p className="flex items-start gap-1.5 text-[11px] text-zinc-500">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-400" />
              Emails go out one every 2 seconds (about 1,800 an hour). The Gmail account sending them allows roughly 500 (personal) to 2,000 (Workspace) emails a day; anything over that fails and is shown as failed.
            </p>
          </div>
        )}

        {/* Test + send */}
        {channels.length > 0 && (
          <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300"><FlaskConical className="h-3.5 w-3.5 text-purple-400" /> Send yourself a test first</p>
            <div className="grid gap-2 min-[40rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              {channels.includes("sms") && <input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="Your phone, e.g. 0241234567" className={field} />}
              {channels.includes("email") && <input value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="Your email" className={field} />}
              <button type="button" onClick={sendTest} disabled={busy !== null} className={secondary}>
                {busy === "test" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />} Send test
              </button>
            </div>
          </div>
        )}

        {error && <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-rose-900/50 bg-rose-950/30 px-3 py-2 text-xs text-rose-300"><XCircle className="mt-px h-3.5 w-3.5 shrink-0" /> {error}</p>}
        {notice && <p role="status" className="flex items-start gap-1.5 rounded-lg border border-emerald-900/50 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300"><CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" /> {notice}</p>}

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-zinc-800 pt-4">
          {problem && <span className="mr-auto text-xs text-zinc-500">{problem}</span>}
          {!confirming ? (
            <button type="button" onClick={() => { setError(null); setConfirming(true); }} disabled={!!problem || busy !== null || !reach} className={primary}>
              <Send className="h-4 w-4" /> Send campaign
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-900/50 bg-amber-950/20 px-3 py-2">
              <span className="text-xs text-amber-100">
                Send to {quote ? [channels.includes("sms") ? `${n(quote.sms)} phones` : null, channels.includes("email") ? `${n(quote.email)} emails` : null].filter(Boolean).join(" and ") : "everyone selected"}? This can't be undone.
              </span>
              <button type="button" onClick={() => setConfirming(false)} disabled={busy !== null} className={secondary}>Cancel</button>
              <button type="button" onClick={send} disabled={busy !== null} className={primary}>
                {busy === "send" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Yes, send now
              </button>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

type Target = { id: string; title: string; date: string; count: number };

/** "All elections" or only some: a searchable checklist. */
function TargetPicker({ kind, heading, items, failed, mode, setMode, selected, setSelected, note }: {
  kind: "election" | "event"; heading: string; items?: Target[]; failed?: boolean;
  mode: "all" | "some"; setMode: (m: "all" | "some") => void;
  selected: string[]; setSelected: (ids: string[] | ((ids: string[]) => string[])) => void;
  note?: string;
}) {
  const [search, setSearch] = useState("");
  const plural = kind === "election" ? "elections" : "events";
  const unit = kind === "election" ? "voter" : "nominee";
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items ?? []).filter((t) => !q || t.title.toLowerCase().includes(q));
  }, [items, search]);
  const full = selected.length >= MAX_CAMPAIGN_TARGETS;
  const titleOf = (id: string) => items?.find((t) => t.id === id)?.title ?? "…";

  return (
    <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3" data-target-picker={kind}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300"><Filter className="h-3.5 w-3.5 text-purple-400" /> {heading}</span>
        <div role="radiogroup" aria-label={heading} className="inline-flex rounded-lg border border-zinc-700 bg-zinc-900 p-0.5 text-xs">
          {(["all", "some"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
              className={`rounded-md px-3 py-1 font-semibold transition-colors ${mode === m ? "bg-purple-600 text-white" : "text-zinc-400 hover:text-zinc-200"}`}>
              {m === "all" ? `All ${plural}` : `Chosen ${plural}`}
            </button>
          ))}
        </div>
      </div>

      {mode === "some" && (
        <>
          {selected.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {selected.map((id) => (
                <button key={id} type="button" onClick={() => setSelected((l) => l.filter((x) => x !== id))} title="Remove"
                  className="inline-flex max-w-full items-center gap-1 rounded-full bg-purple-500/15 px-2.5 py-0.5 text-[11px] text-purple-200 ring-1 ring-purple-400/30 hover:bg-purple-500/25">
                  <span className="truncate">{titleOf(id)}</span> <XCircle className="h-3 w-3 shrink-0" />
                </button>
              ))}
              <button type="button" onClick={() => setSelected([])} className="text-[11px] text-zinc-500 underline hover:text-zinc-300">Clear</button>
            </div>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${plural}`} aria-label={`Search ${plural}`} className={`${field} !pl-8`} />
          </div>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-zinc-800">
            {!items && failed ? (
              <p className="px-3 py-3 text-xs text-rose-300">Couldn't load the {plural}. Reload the page to try again.</p>
            ) : !items ? (
              <p className="flex items-center gap-1.5 px-3 py-3 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading {plural}…</p>
            ) : shown.length === 0 ? (
              <p className="px-3 py-3 text-xs text-zinc-500">{items.length ? `No ${plural} match "${search}".` : `No ${plural} yet.`}</p>
            ) : (
              <ul className="divide-y divide-zinc-800/70">
                {shown.map((t) => {
                  const on = selected.includes(t.id);
                  return (
                    <li key={t.id}>
                      <label className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${on ? "bg-purple-500/10" : "hover:bg-zinc-800/40"} ${!on && full ? "cursor-not-allowed opacity-50" : ""}`}>
                        <input type="checkbox" checked={on} disabled={!on && full}
                          onChange={() => setSelected((l) => (l.includes(t.id) ? l.filter((x) => x !== t.id) : [...l, t.id]))}
                          className="h-4 w-4 shrink-0 accent-purple-500" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-white">{t.title}</span>
                          <span className="block text-[11px] text-zinc-500">{moment(t.date).format("D MMM YYYY")} · {n(t.count)} {unit}{t.count === 1 ? "" : "s"}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {full && <p className="text-[11px] text-amber-300">Up to {MAX_CAMPAIGN_TARGETS} {plural} per campaign.</p>}
        </>
      )}
      {note && <p className="text-[11px] text-zinc-500">{note}</p>}
    </div>
  );
}

function ChannelOption({ icon: Icon, title, note, active, disabled, onClick }: { icon: any; title: string; note: string; active: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={active}
      className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${active ? "border-purple-500/60 bg-purple-500/10" : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"}`}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${active ? "bg-purple-500/20 text-purple-300" : "bg-zinc-800 text-zinc-400"}`}><Icon className="h-4 w-4" /></span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-sm font-semibold text-white">{title} {active && <CheckCircle2 className="h-3.5 w-3.5 text-purple-300" />}</span>
        <span className="block text-[11px] text-zinc-500">{note}</span>
      </span>
    </button>
  );
}

/** A light preview of the email (the real one uses the branded layout). */
function EmailPreview({ subject, body, sender }: { subject: string; body: string; sender: { name: string; address: string } }) {
  const paragraphs = useMemo(() => body.replace(/\r\n/g, "\n").trim().split(/\n{2,}/).filter(Boolean), [body]);
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800">
      <p className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900 px-3 py-1.5 text-[10px] text-zinc-500">
        <span className="font-bold uppercase tracking-wider">Email preview</span>
        <span>From <span className="text-zinc-300">{sender.name} &lt;{sender.address}&gt;</span> · replies go to {sender.address}</span>
      </p>
      <div className="bg-white px-5 py-4 text-zinc-900">
        <p className="text-lg font-bold text-[#6d28d9]">{subject || "Subject"}</p>
        {paragraphs.map((p, i) => <p key={i} className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed">{p}</p>)}
        <p className="mt-4 border-t border-zinc-200 pt-3 text-[11px] text-zinc-500">You're getting this because you've used Heravote. Don't want these emails? <u>Unsubscribe</u>.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

type CampaignRow = Awaited<ReturnType<typeof getCampaignsFn>>["campaigns"][number];

const STATUS: Record<string, { label: string; cls: string }> = {
  sending: { label: "Sending", cls: "bg-sky-500/15 text-sky-300 ring-sky-400/30" },
  done: { label: "Done", cls: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/30" },
  failed: { label: "Failed", cls: "bg-rose-500/15 text-rose-300 ring-rose-400/30" },
  cancelled: { label: "Stopped", cls: "bg-zinc-500/20 text-zinc-300 ring-zinc-400/30" },
};

function History({ campaigns }: { campaigns: CampaignRow[] }) {
  return (
    <Card title="Sent campaigns" subtitle="The 50 most recent. Progress updates while a campaign is sending." padded={false}>
      {campaigns.length === 0 ? (
        <EmptyState icon={Megaphone} title="No campaigns yet" description="Your first campaign will show here with its delivery progress." />
      ) : (
        <ul className="divide-y divide-zinc-800">
          {campaigns.map((c) => <CampaignItem key={c.id} c={c} />)}
        </ul>
      )}
    </Card>
  );
}

const scopeText = (titles: string[]) => (titles.length <= 3 ? titles.join(", ") : `${titles.slice(0, 2).join(", ")} and ${titles.length - 2} more`);

function CampaignItem({ c }: { c: CampaignRow }) {
  const queryClient = useQueryClient();
  const [stopping, setStopping] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const done = c.sent + c.failed + c.skipped;
  const pct = c.recipients ? Math.round((done / c.recipients) * 100) : 0;
  const st = STATUS[c.status] ?? STATUS.done;

  const stop = async () => {
    setErr(null); setStopping(true);
    try {
      await cancelCampaignFn({ data: { campaignId: c.id } } as any);
      await queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (e) { setErr(errorText(e)); }
    finally { setStopping(false); }
  };

  return (
    <li className="space-y-2.5 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
            {c.name}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1 ${st.cls}`}>{st.label}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            {moment(c.createdAt).format("D MMM YYYY, HH:mm")} · {(c.audiences as string[]).map((a) => AUDIENCE_LABELS[a as CampaignAudience]?.label ?? a).join(", ")}
            {c.electionTitles.length > 0 && <> · Elections: <span className="text-zinc-300">{scopeText(c.electionTitles)}</span></>}
            {c.eventTitles.length > 0 && <> · Events: <span className="text-zinc-300">{scopeText(c.eventTitles)}</span></>}
          </p>
        </div>
        {c.status === "sending" && (
          <button type="button" onClick={stop} disabled={stopping} className={secondary}>
            {stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />} Stop
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400">
        {c.smsCount > 0 && <span className="inline-flex items-center gap-1"><MessageSquareText className="h-3 w-3" /> {n(c.smsCount)} phones</span>}
        {c.emailCount > 0 && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {n(c.emailCount)} emails</span>}
        <span className="text-emerald-300">{n(c.sent)} sent</span>
        {c.failed > 0 && <span className="text-rose-300">{n(c.failed)} failed</span>}
        {c.skipped > 0 && <span>{n(c.skipped)} not sent (stopped)</span>}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${c.name} progress`}>
        <div className={`h-full rounded-full ${c.status === "sending" ? "bg-sky-400" : c.failed && !c.sent ? "bg-rose-400" : "bg-emerald-400"}`} style={{ width: `${pct}%` }} />
      </div>
      {(c.smsMessage || c.emailSubject) && (
        <details className="text-[11px] text-zinc-400">
          <summary className="cursor-pointer select-none text-zinc-500 hover:text-zinc-300">Message</summary>
          {c.smsMessage && <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-zinc-900/60 p-2 font-mono">{c.smsMessage}</p>}
          {c.emailSubject && <p className="mt-1.5">Email subject: <span className="text-zinc-200">{c.emailSubject}</span></p>}
        </details>
      )}
      {err && <p className="text-xs text-rose-400">{err}</p>}
    </li>
  );
}
