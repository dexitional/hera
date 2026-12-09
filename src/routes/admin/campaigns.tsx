import { createFileRoute, redirect } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, Ban, CheckCircle2, Copy, FilePen, RefreshCw, Filter, FlaskConical, Loader2, Mail, Megaphone, MessageSquareText, PenLine, Plus, Save, Search, Send, Trash2, Undo2, Users, XCircle,
} from "lucide-react";
import moment from "moment";
import {
  cancelCampaignFn, deleteCampaignDraftFn, getCampaignAudienceFn, getCampaignsFn, getCampaignTargetsFn, quoteCampaignFn, resendCampaignFn, saveCampaignDraftFn,
  sendCampaignFn, sendCampaignTestFn,
} from "#/server/campaigns";
import {
  AUDIENCE_CHANNELS, AUDIENCE_LABELS, BATCH_SIZE, batchCount, CAMPAIGN_AUDIENCES, campaignProblem, campaignSmsText, MAX_CAMPAIGN_TARGETS,
  PERCENT_PRESETS, portionLabel, reusableMessage, portionRanges, portionSize, type AudiencePortion, type CampaignPortions,
  usesContacts, usesElections, usesEvents, type CampaignAudience, type CampaignChannel,
} from "#/lib/campaigns";
import { MAX_SMS_SEGMENTS, smsLength } from "#/lib/bulk-sms";
import { Card, EmptyState } from "#/components/admin/ui";
import { errorText } from "#/components/sms/SmsParts";
import { ManageDashboardSkeleton } from "#/components/ui/skeleton";
import RichTextEditor from "#/components/campaign/RichTextEditor";
import ContactGroups from "#/components/campaign/ContactGroups";
import { emailRichText, isRichText, richTextToPlain } from "#/lib/rich-text";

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
  // A draft opened for editing; the key remounts the composer with its content.
  const [editing, setEditing] = useState<{ draft: ComposerInitial | null; key: number }>({ draft: null, key: 0 });
  // The draft the composer has open (also one it just saved for the first time).
  const [openDraftId, setOpenDraftId] = useState<string | null>(null);
  const open = (draft: ComposerInitial | null) => {
    setEditing((e) => ({ draft, key: e.key + 1 }));
    setOpenDraftId(draft?.id ?? null);
    document.getElementById("campaign-composer")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white"><Megaphone className="h-5 w-5 text-purple-400" /> Campaigns</h1>
          <p className="mt-1 max-w-2xl text-xs text-zinc-500">
            Send announcements and adverts by SMS and email to signed-up users, election voters, event voters, nominees and contact groups you upload.
            Every message carries an opt-out, and people who opted out are always left out.
          </p>
        </div>
      </header>

      <Composer key={editing.key} initial={editing.draft} history={data.campaigns} onNew={() => open(null)} onDraftChange={setOpenDraftId} smsAvailable={data.smsAvailable} emailAvailable={data.emailAvailable} siteHost={data.siteHost} sender={data.sender} />
      {data.drafts.length > 0 && <Drafts drafts={data.drafts} editingId={openDraftId} onEdit={open} />}
      <ContactGroups />
      <History campaigns={data.campaigns} onClone={(c) => open(cloneOf(c))} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

type Draft = Awaited<ReturnType<typeof getCampaignsFn>>["drafts"][number];
/** What the composer opens with: a saved draft, or a copy of a sent campaign (no id yet). */
type ComposerInitial = Omit<Draft, "id" | "updatedAt"> & { id: string | null; clonedFrom?: string };

/** An editable copy of a sent campaign: same message, channels, audiences, narrowing and portions. */
function cloneOf(c: CampaignRow): ComposerInitial {
  const { message, smsOwn } = reusableMessage({ smsMessage: c.smsMessage, emailBody: c.emailBody });
  // Portions without the audience size recorded at the time.
  const portions = Object.fromEntries(Object.entries((c.portions ?? {}) as CampaignPortions).map(([a, p]) => {
    const { total: _total, ...rest } = p as AudiencePortion;
    return [a, rest];
  }));
  return {
    id: null, clonedFrom: c.name, name: `${c.name} (copy)`.slice(0, 120),
    channels: c.channels, audiences: c.audiences, electionIds: c.electionIds, eventIds: c.eventIds, contactGroupIds: c.contactGroupIds,
    portions, message, smsOwn, emailSubject: c.emailSubject ?? "",
  };
}

function Composer({ initial, history, onNew, onDraftChange, smsAvailable, emailAvailable, siteHost, sender }: {
  initial: ComposerInitial | null; history: CampaignRow[]; onNew: () => void; onDraftChange: (id: string | null) => void;
  smsAvailable: boolean; emailAvailable: boolean; siteHost: string; sender: { name: string; address: string };
}) {
  const queryClient = useQueryClient();
  const { user }: any = Route.useRouteContext();
  const { data: sizes } = useQuery(audienceQuery());

  const [draftId, setDraftId] = useState<string | null>(initial?.id ?? null);
  useEffect(() => { onDraftChange(draftId); }, [draftId, onDraftChange]);
  const [name, setName] = useState(initial?.name ?? "");
  const [channels, setChannels] = useState<CampaignChannel[]>(initial ? (initial.channels as CampaignChannel[]) : smsAvailable ? ["sms"] : emailAvailable ? ["email"] : []);
  const [audiences, setAudiences] = useState<CampaignAudience[]>((initial?.audiences as CampaignAudience[]) ?? []);
  // Narrowing: "all" or only the chosen elections / events.
  const [electionMode, setElectionMode] = useState<"all" | "some">(initial?.electionIds.length ? "some" : "all");
  const [electionIds, setElectionIds] = useState<string[]>(initial?.electionIds ?? []);
  const [eventMode, setEventMode] = useState<"all" | "some">(initial?.eventIds.length ? "some" : "all");
  const [eventIds, setEventIds] = useState<string[]>(initial?.eventIds ?? []);
  const [contactMode, setContactMode] = useState<"all" | "some">(initial?.contactGroupIds.length ? "some" : "all");
  const [contactGroupIds, setContactGroupIds] = useState<string[]>(initial?.contactGroupIds ?? []);
  const byElection = usesElections(audiences);
  const byEvent = usesEvents(audiences);
  const byContacts = usesContacts(audiences);
  const { data: targets, isError: targetsFailed } = useQuery({ ...targetsQuery(), enabled: byElection || byEvent || byContacts });
  // One message for every channel: email gets it formatted (HTML), SMS gets
  // its plain text, unless the admin writes a separate (shorter) SMS.
  // Part of an audience only: audience -> batches or a percentage (missing = everyone).
  const [portions, setPortions] = useState<CampaignPortions>((initial?.portions as CampaignPortions) ?? {});
  const [message, setMessage] = useState(initial?.message ?? "");
  const [smsOwn, setSmsOwn] = useState<string | null>(initial?.smsOwn ?? null);
  const [emailSubject, setEmailSubject] = useState(initial?.emailSubject ?? "");
  const smsMessage = useMemo(() => smsOwn ?? richTextToPlain(message), [smsOwn, message]);
  const emailBody = message;
  const [testPhone, setTestPhone] = useState(user?.phone ?? "");
  const [testEmail, setTestEmail] = useState(user?.email ?? "");
  const [busy, setBusy] = useState<null | "test" | "send" | "save">(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const draft = {
    name, channels, audiences, smsMessage, emailSubject, emailBody,
    electionIds: byElection && electionMode === "some" ? electionIds : [],
    eventIds: byEvent && eventMode === "some" ? eventIds : [],
    contactGroupIds: byContacts && contactMode === "some" ? contactGroupIds : [],
    portions: Object.fromEntries(Object.entries(portions).filter(([a]) => audiences.includes(a as CampaignAudience))) as CampaignPortions,
  };
  const pickingNone =
    (byElection && electionMode === "some" && !electionIds.length) ||
    (byEvent && eventMode === "some" && !eventIds.length) ||
    (byContacts && contactMode === "some" && !contactGroupIds.length);
  const problem =
    (byElection && electionMode === "some" && !electionIds.length ? "Choose at least one election, or send to voters of all elections." : null) ??
    (byEvent && eventMode === "some" && !eventIds.length ? "Choose at least one event, or send to all events." : null) ??
    (byContacts && contactMode === "some" && !contactGroupIds.length ? "Choose at least one contact group, or send to all groups." : null) ??
    campaignProblem(draft, siteHost);
  const smsText = campaignSmsText(smsMessage, siteHost);
  const smsLen = smsLength(smsText);

  // Exact reach after merging audiences (debounced).
  const quoteKey = JSON.stringify([channels, audiences, draft.electionIds, draft.eventIds, draft.contactGroupIds, draft.portions, targets?.contactGroups?.length]);
  const [quote, setQuote] = useState<{ sms: number; email: number; optedOut: number; people: Partial<Record<CampaignAudience, number>> } | null>(null);
  const [quoting, setQuoting] = useState(false);
  useEffect(() => {
    if (!channels.length || !audiences.length) { setQuote(null); return; }
    // "Chosen" with nothing chosen yet: nothing to count.
    if (pickingNone) { setQuote(null); setQuoting(false); return; }
    let live = true;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const q = await quoteCampaignFn({ data: { channels, audiences, electionIds: draft.electionIds, eventIds: draft.eventIds, contactGroupIds: draft.contactGroupIds, portions: draft.portions } } as any);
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
    setDraftId(null); setName(""); setAudiences([]); setElectionMode("all"); setElectionIds([]); setEventMode("all"); setEventIds([]); setContactMode("all"); setContactGroupIds([]); setPortions({}); setMessage(""); setSmsOwn(null); setEmailSubject(""); setConfirming(false);
  };

  const sendTest = async () => {
    setError(null); setNotice(null); setBusy("test");
    try {
      const r: any = await sendCampaignTestFn({ data: { ...draft, testPhone, testEmail } } as any);
      setNotice(`Test sent to ${r.sentTo.join(" and ")}.`);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(null); }
  };

  const saveDraft = async () => {
    setError(null); setNotice(null); setBusy("save");
    try {
      const r: any = await saveCampaignDraftFn({ data: { draftId, name, channels, audiences, electionIds: draft.electionIds, eventIds: draft.eventIds, contactGroupIds: draft.contactGroupIds, portions: draft.portions, message, smsOwn, emailSubject } } as any);
      setDraftId(r.id);
      if (!name.trim()) setName(r.name);
      setNotice(`Draft "${r.name}" saved. Find it under Drafts below.`);
      await queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(null); }
  };

  const send = async () => {
    setError(null); setNotice(null); setBusy("send");
    try {
      const r: any = await sendCampaignFn({ data: { ...draft, draftId } } as any);
      const parts = [r.sms ? `${n(r.sms)} phone${r.sms === 1 ? "" : "s"}` : null, r.email ? `${n(r.email)} email${r.email === 1 ? "" : "s"}` : null].filter(Boolean);
      setNotice(`"${r.name}" is sending to ${parts.join(" and ")}. Progress shows below.`);
      reset();
      await queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (e) { setError(errorText(e)); setConfirming(false); }
    finally { setBusy(null); }
  };

  return (
    <Card title={draftId ? "Edit draft" : initial?.clonedFrom ? "Copy of a campaign" : "New campaign"} subtitle="Write once; it goes out by the channels you pick.">
      <div id="campaign-composer" className="scroll-mt-20 space-y-6">
        {!draftId && initial?.clonedFrom && (
          <p className="flex flex-wrap items-center gap-2 rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs text-purple-200">
            <Copy className="h-3.5 w-3.5 shrink-0" /> Copied from "{initial.clonedFrom}". Rename it and change anything you like, then send it or save it as a draft.
            <button type="button" onClick={onNew} className="ml-auto inline-flex items-center gap-1 font-semibold text-purple-300 hover:text-purple-100"><Plus className="h-3.5 w-3.5" /> Start a new campaign</button>
          </p>
        )}
        {draftId && (
          <p className="flex flex-wrap items-center gap-2 rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs text-purple-200">
            <FilePen className="h-3.5 w-3.5 shrink-0" /> Editing a saved draft. Save draft keeps your changes; Send campaign sends it.
            <button type="button" onClick={onNew} className="ml-auto inline-flex items-center gap-1 font-semibold text-purple-300 hover:text-purple-100"><Plus className="h-3.5 w-3.5" /> Start a new campaign</button>
          </p>
        )}
        {/* 1. Name */}
        <label className="block space-y-1.5">
          <span className={label}>1. Campaign name (only admins see it)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. December awards season promo" className={field}
            autoFocus={!!initial?.clonedFrom} onFocus={(e) => { if (initial?.clonedFrom && !draftId) e.currentTarget.select(); }} />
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
          {byContacts && (
            <TargetPicker
              kind="group"
              heading="Contacts from"
              items={targets?.contactGroups} failed={targetsFailed}
              mode={contactMode} setMode={setContactMode}
              selected={contactGroupIds} setSelected={setContactGroupIds}
              note={targets && !targets.contactGroups.length ? "No contact groups yet: upload one under Contact groups below." : undefined}
            />
          )}
          {audiences.map((a) => (
            <PortionPicker
              key={a}
              audience={a}
              people={quote?.people?.[a]}
              portion={portions[a]}
              setPortion={(p) => setPortions((all) => { const next = { ...all }; if (p) next[a] = p; else delete next[a]; return next; })}
              previous={previousPortions(history, a, draft)}
            />
          ))}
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

        {/* 4. Message: one editor; email keeps the formatting, SMS gets plain text */}
        {channels.length > 0 && (
          <div className="space-y-3">
            <span className={label}>4. Message</span>
            {channels.includes("email") && (
              <input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} maxLength={150} aria-label="Email subject" placeholder="Email subject, e.g. Run your next election on Heravote" className={field} />
            )}
            <RichTextEditor
              value={message}
              onChange={setMessage}
              placeholder={channels.includes("sms") && !channels.includes("email")
                ? "e.g. Hosting an awards night or election? Run it on Heravote: secure voting, live results. Start free at heravote.com"
                : "Write your message. Use the toolbar for headings, bold, lists and links."}
            />
            {channels.includes("sms") && channels.includes("email") && (
              <p className="text-[11px] text-zinc-500">The email keeps your formatting. The SMS gets the same words as plain text, shown below.</p>
            )}

            {channels.includes("sms") && (
              <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    <MessageSquareText className="h-3.5 w-3.5" /> SMS preview: what phones receive (plain text)
                  </p>
                  {smsOwn === null ? (
                    <button type="button" onClick={() => setSmsOwn(richTextToPlain(message))} className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300 hover:text-purple-200">
                      <PenLine className="h-3 w-3" /> Write a different SMS
                    </button>
                  ) : (
                    <button type="button" onClick={() => setSmsOwn(null)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300 hover:text-purple-200">
                      <Undo2 className="h-3 w-3" /> Use the message above
                    </button>
                  )}
                </div>
                {smsOwn !== null && (
                  <textarea value={smsOwn} onChange={(e) => setSmsOwn(e.target.value)} rows={4} maxLength={600} aria-label="SMS message" placeholder="The SMS, in plain text" className={`${field} resize-y leading-relaxed`} />
                )}
                {smsMessage.trim()
                  ? <p data-testid="sms-preview" className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-zinc-200">{smsText}</p>
                  : <p className="text-xs text-zinc-500">{smsOwn === null ? "Start writing above to see the SMS." : "Write the SMS."}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                  <span>{smsLen.characters} characters with the opt-out line · {smsLen.segments} SMS page{smsLen.segments === 1 ? "" : "s"} per phone</span>
                  <span className={smsLen.segments > MAX_SMS_SEGMENTS ? "text-rose-400" : ""}>
                    Up to {MAX_SMS_SEGMENTS} pages{smsLen.segments > MAX_SMS_SEGMENTS && smsOwn === null && channels.includes("email") ? ": write a shorter SMS" : ""}
                  </span>
                </div>
              </div>
            )}

            {channels.includes("email") && (emailSubject.trim() || message) && <EmailPreview subject={emailSubject} body={emailBody} sender={sender} />}
            {channels.includes("email") && (
              <p className="flex items-start gap-1.5 text-[11px] text-zinc-500">
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-400" />
                Emails go out one every 2 seconds (about 1,800 an hour). The Gmail account sending them allows roughly 500 (personal) to 2,000 (Workspace) emails a day; anything over that fails and is shown as failed.
              </p>
            )}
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
          {!confirming && (
            <button type="button" onClick={saveDraft} disabled={busy !== null || (!name.trim() && !message && !emailSubject.trim())} className={secondary}>
              {busy === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} {draftId ? "Save draft" : "Save as draft"}
            </button>
          )}
          {!confirming ? (
            <button type="button" onClick={() => { setError(null); setConfirming(true); }} disabled={!!problem || busy !== null || !reach} className={primary}>
              <Send className="h-4 w-4" /> Send campaign
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-purple-500/50 bg-purple-950/40 px-3 py-2" data-send-confirm>
              <span className="text-xs font-semibold text-purple-200">
                Send to {quote ? [channels.includes("sms") ? `${n(quote.sms)} phone${quote.sms === 1 ? "" : "s"}` : null, channels.includes("email") ? `${n(quote.email)} email${quote.email === 1 ? "" : "s"}` : null].filter(Boolean).join(" and ") : "everyone selected"}? This can't be undone.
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

/** Earlier sends to part of this audience, with the same narrowing (from the recent history). */
function previousPortions(history: CampaignRow[], a: CampaignAudience, d: { electionIds: string[]; eventIds: string[]; contactGroupIds: string[] }) {
  const same = (x: string[], y: string[]) => x.length === y.length && [...x].sort().join() === [...y].sort().join();
  return history
    .filter((c) => (c.audiences as string[]).includes(a) && (c.portions as CampaignPortions)?.[a] && c.status !== "failed")
    .filter((c) => a === "election_voters" ? same(c.electionIds, d.electionIds)
      : a === "event_voters" || a === "nominees" ? same(c.eventIds, d.eventIds)
      : a === "contacts" ? same(c.contactGroupIds, d.contactGroupIds) : true)
    .map((c) => ({ portion: (c.portions as CampaignPortions)[a]!, at: c.createdAt, name: c.name }));
}

/** Everyone in an audience, or a portion of it: chosen batches of up to 500, or a percentage. */
function PortionPicker({ audience, people, portion, setPortion, previous }: {
  audience: CampaignAudience; people?: number; portion?: AudiencePortion; setPortion: (p: AudiencePortion | null) => void;
  previous: { portion: AudiencePortion; at: string; name: string }[];
}) {
  const labelText = AUDIENCE_LABELS[audience].label;
  const batches = people === undefined ? 0 : batchCount(people);
  // Batches already sent (to the same audience and narrowing), with when.
  const sentBatches = new Map<number, string>();
  for (const prev of previous) {
    const total = prev.portion.total ?? people ?? 0;
    for (const [s, e] of portionRanges(prev.portion, total)) {
      for (let b = Math.floor(s / BATCH_SIZE) + 1; b <= Math.ceil(e / BATCH_SIZE); b++) if (!sentBatches.has(b)) sentBatches.set(b, prev.at);
    }
  }
  const preset = portion?.kind === "percent" ? PERCENT_PRESETS.findIndex((p) => p.from === portion.from && p.to === portion.to) : -1;

  return (
    <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3" data-portion-picker={audience}>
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

type Target = { id: string; title: string; date: string; count: number };

/** "All elections" or only some: a searchable checklist. */
function TargetPicker({ kind, heading, items, failed, mode, setMode, selected, setSelected, note }: {
  kind: "election" | "event" | "group"; heading: string; items?: Target[]; failed?: boolean;
  mode: "all" | "some"; setMode: (m: "all" | "some") => void;
  selected: string[]; setSelected: (ids: string[] | ((ids: string[]) => string[])) => void;
  note?: string;
}) {
  const [search, setSearch] = useState("");
  const plural = { election: "elections", event: "events", group: "contact groups" }[kind];
  const unit = { election: "voter", event: "nominee", group: "contact" }[kind];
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
                          <span className="block text-[11px] text-zinc-500">{moment.utc(t.date).format("D MMM YYYY")} · {n(t.count)} {unit}{t.count === 1 ? "" : "s"}</span>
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

/** The email body as it is sent (same cleaning and styles), in a light frame. */
function EmailPreview({ subject, body, sender }: { subject: string; body: string; sender: { name: string; address: string } }) {
  const html = useMemo(() => (isRichText(body) ? emailRichText(body, "#6d28d9") : ""), [body]);
  const paragraphs = useMemo(() => (isRichText(body) ? [] : body.replace(/\r\n/g, "\n").trim().split(/\n{2,}/).filter(Boolean)), [body]);
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800">
      <p className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900 px-3 py-1.5 text-[10px] text-zinc-500">
        <span className="font-bold uppercase tracking-wider">Email preview</span>
        <span>From <span className="text-zinc-300">{sender.name} &lt;{sender.address}&gt;</span> · replies go to {sender.address}</span>
      </p>
      <div className="bg-[#ffffff] px-5 py-4 text-[#18181b]" style={{ colorScheme: "light" }}>
        <p className="mb-4 font-[Arial,Helvetica,sans-serif] text-[20px] font-bold text-[#0a192a]">{subject || "Subject"}</p>
        {html
          ? <div data-testid="email-preview-body" dangerouslySetInnerHTML={{ __html: html }} />
          : paragraphs.map((p, i) => <p key={i} className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed">{p}</p>)}
        <p className="mt-4 border-t border-[#e4e4e7] pt-3 text-[11px] text-[#71717a]">You're getting this because you've used Heravote. Don't want these emails? <u>Unsubscribe</u>.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

function Drafts({ drafts, editingId, onEdit }: { drafts: Draft[]; editingId: string | null; onEdit: (d: Draft | null) => void }) {
  return (
    <Card title="Drafts" subtitle="Campaigns saved without sending. Open one to finish and send it." padded={false}>
      <ul className="divide-y divide-zinc-800">
        {drafts.map((d) => <DraftItem key={d.id} d={d} editing={d.id === editingId} onEdit={onEdit} />)}
      </ul>
    </Card>
  );
}

function DraftItem({ d, editing, onEdit }: { d: Draft; editing: boolean; onEdit: (d: Draft | null) => void }) {
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const preview = (richTextToPlain(d.message) || d.smsOwn || "").replace(/\s+/g, " ").slice(0, 140);

  const remove = async () => {
    setErr(null); setBusy(true);
    try {
      await deleteCampaignDraftFn({ data: { draftId: d.id } } as any);
      if (editing) onEdit(null);
      await queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5" data-draft={d.name}>
      <div className="min-w-[min(100%,16rem)] flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
          {d.name}
          {editing && <span className="rounded-full bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-purple-300 ring-1 ring-purple-400/30">Open above</span>}
        </p>
        <p className="mt-0.5 text-[11px] text-zinc-500">
          Saved {moment.utc(d.updatedAt).fromNow()}
          {d.channels.length > 0 && <> · {(d.channels as string[]).map((c) => (c === "sms" ? "SMS" : "Email")).join(" + ")}</>}
          {d.audiences.length > 0 && <> · {(d.audiences as string[]).map((a) => AUDIENCE_LABELS[a as CampaignAudience]?.label ?? a).join(", ")}</>}
        </p>
        {(d.emailSubject || preview) && <p className="mt-1 truncate text-xs text-zinc-400">{d.emailSubject ? <span className="text-zinc-300">{d.emailSubject} · </span> : null}{preview}</p>}
        {err && <p role="alert" className="mt-1 text-xs text-rose-400">{err}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => onEdit(d)} className={secondary}><FilePen className="h-3.5 w-3.5" /> {editing ? "Reopen" : "Edit"}</button>
        {!confirm ? (
          <button type="button" onClick={() => setConfirm(true)} aria-label={`Delete draft ${d.name}`} title="Delete draft" className={`${secondary} hover:!text-rose-300`}><Trash2 className="h-3.5 w-3.5" /></button>
        ) : (
          <span className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-rose-900/50 bg-rose-950/20 px-2 py-1 text-[11px] text-rose-200">
            Delete this draft?
            <button type="button" onClick={remove} disabled={busy} className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50">{busy ? <Loader2 className="h-3 w-3 animate-spin" /> : "Delete"}</button>
            <button type="button" onClick={() => setConfirm(false)} className="text-zinc-400 hover:text-zinc-200">Cancel</button>
          </span>
        )}
      </div>
    </li>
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

function History({ campaigns, onClone }: { campaigns: CampaignRow[]; onClone: (c: CampaignRow) => void }) {
  return (
    <Card title="Sent campaigns" subtitle="The 50 most recent. Progress updates while a campaign is sending." padded={false}>
      {campaigns.length === 0 ? (
        <EmptyState icon={Megaphone} title="No campaigns yet" description="Your first campaign will show here with its delivery progress." />
      ) : (
        <ul className="divide-y divide-zinc-800">
          {campaigns.map((c) => <CampaignItem key={c.id} c={c} onClone={() => onClone(c)} />)}
        </ul>
      )}
    </Card>
  );
}

const scopeText = (titles: string[]) => (titles.length <= 3 ? titles.join(", ") : `${titles.slice(0, 2).join(", ")} and ${titles.length - 2} more`);

function CampaignItem({ c, onClone }: { c: CampaignRow; onClone: () => void }) {
  const queryClient = useQueryClient();
  const [stopping, setStopping] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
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
            {moment.utc(c.createdAt).format("D MMM YYYY, HH:mm [GMT]")} · {(c.audiences as string[]).map((a) => AUDIENCE_LABELS[a as CampaignAudience]?.label ?? a).join(", ")}
            {c.electionTitles.length > 0 && <> · Elections: <span className="text-zinc-300">{scopeText(c.electionTitles)}</span></>}
            {c.eventTitles.length > 0 && <> · Events: <span className="text-zinc-300">{scopeText(c.eventTitles)}</span></>}
            {c.contactGroupTitles.length > 0 && <> · Groups: <span className="text-zinc-300">{scopeText(c.contactGroupTitles)}</span></>}
            {Object.entries((c.portions ?? {}) as CampaignPortions).map(([a, p]) => p && (
              <span key={a}> · {AUDIENCE_LABELS[a as CampaignAudience]?.label ?? a}: <span className="text-zinc-300">{portionLabel(p)}</span></span>
            ))}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {c.status === "sending" ? (
            <button type="button" onClick={stop} disabled={stopping} className={secondary}>
              {stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />} Stop
            </button>
          ) : (
            <button type="button" onClick={() => setResending((v) => !v)} aria-expanded={resending} className={secondary}>
              <RefreshCw className="h-3.5 w-3.5" /> Resend
            </button>
          )}
          <button type="button" onClick={onClone} title="Open an editable copy in the composer" className={secondary}>
            <Copy className="h-3.5 w-3.5" /> Clone
          </button>
        </div>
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
      {resending && c.status !== "sending" && <ResendPanel c={c} onClose={() => setResending(false)} />}
      {err && <p className="text-xs text-rose-400">{err}</p>}
    </li>
  );
}

/** Send a finished campaign again, to the same audience as it is now, under a new name. */
function ResendPanel({ c, onClose }: { c: CampaignRow; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(`${c.name} (resent)`.slice(0, 120));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const settings = {
    channels: c.channels, audiences: c.audiences, electionIds: c.electionIds, eventIds: c.eventIds, contactGroupIds: c.contactGroupIds, portions: c.portions,
  };
  const { data: reach, isLoading, isError } = useQuery({
    queryKey: ["resend-reach", c.id],
    queryFn: () => quoteCampaignFn({ data: settings } as any) as Promise<{ sms: number; email: number; optedOut: number }>,
    staleTime: 30_000,
  });
  const parts = reach ? [(c.channels as string[]).includes("sms") ? `${n(reach.sms)} phone${reach.sms === 1 ? "" : "s"}` : null, (c.channels as string[]).includes("email") ? `${n(reach.email)} email${reach.email === 1 ? "" : "s"}` : null].filter(Boolean) : [];

  const resend = async () => {
    setError(null); setBusy(true);
    try {
      const r: any = await resendCampaignFn({ data: { campaignId: c.id, name } } as any);
      setDone(`"${r.name}" is sending. It shows at the top of this list.`);
      await queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };

  if (done) {
    return <p role="status" className="flex items-start gap-1.5 rounded-lg border border-emerald-900/50 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300"><CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" /> {done}</p>;
  }
  return (
    <div className="space-y-2.5 rounded-xl border border-purple-500/50 bg-purple-950/40 p-3" data-resend={c.name}>
      <p className="text-xs font-semibold text-purple-200">
        Send the same message to the same audience{Object.keys(c.portions ?? {}).length ? " and portion" : ""} again. Who it reaches is counted now: new people are included, anyone who opted out is not.
      </p>
      <label className="block space-y-1">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500">Name for the new campaign</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} aria-label="Resend name" className={field} />
      </label>
      <p className="flex items-center gap-1.5 text-xs text-zinc-300" data-resend-reach>
        <Users className="h-3.5 w-3.5 text-purple-400" />
        {isLoading ? "Counting…" : isError || !reach ? "Couldn't count right now." : <span>Reaches <b className="text-white">{parts.join(" and ") || "nobody"}</b>{reach.optedOut ? ` (${n(reach.optedOut)} opted out)` : ""}</span>}
      </p>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={resend} disabled={busy || !name.trim() || !reach || !(reach.sms + reach.email)} className={primary}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Resend now
        </button>
        <button type="button" onClick={onClose} disabled={busy} className={secondary}>Cancel</button>
      </div>
    </div>
  );
}
