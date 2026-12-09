import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookUser, CheckCircle2, ChevronDown, Download, Eye, FileSpreadsheet, Loader2, Mail, MessageSquareText, Pencil, Plus, Search, Trash2, Upload, X,
} from "lucide-react";
import moment from "moment";
import { useEffect, useRef, useState } from "react";
import { Card, EmptyState } from "#/components/admin/ui";
import { errorText } from "#/components/sms/SmsParts";
import { CONTACT_TEMPLATE_CSV } from "#/lib/campaign-contacts";
import {
  deleteContactGroupFn, getContactGroupsFn, getGroupContactsFn, importContactsFn, removeGroupContactFn, renameContactGroupFn,
} from "#/server/campaign-contacts";

const field = "w-full rounded-lg border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-purple-500";
const primary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50";
const n = (v: number) => v.toLocaleString("en-GH");

const groupsQuery = () => queryOptions({ queryKey: ["contact-groups"], queryFn: () => getContactGroupsFn() });
type Group = Awaited<ReturnType<typeof getContactGroupsFn>>[number];

/** Refreshes everything that counts contacts: this list, the composer's picker and audience sizes. */
function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ["contact-groups"] }),
    qc.invalidateQueries({ queryKey: ["campaign-targets"] }),
    qc.invalidateQueries({ queryKey: ["campaign-audience"] }),
    qc.invalidateQueries({ queryKey: ["group-contacts"] }),
  ]);
}

const downloadTemplate = () => {
  const url = URL.createObjectURL(new Blob([CONTACT_TEMPLATE_CSV], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "heravote-contacts-template.csv";
  a.click();
  URL.revokeObjectURL(url);
};

/** "Added 120 contacts · 4 already in the group · 2 repeated · 3 rows skipped" */
function importSummary(r: { added: number; alreadyInGroup: number; duplicates: number; invalid: number }) {
  const parts = [`Added ${n(r.added)} contact${r.added === 1 ? "" : "s"}`];
  if (r.alreadyInGroup) parts.push(`${n(r.alreadyInGroup)} already in the group`);
  if (r.duplicates) parts.push(`${n(r.duplicates)} repeated in the file`);
  if (r.invalid) parts.push(`${n(r.invalid)} row${r.invalid === 1 ? "" : "s"} without a valid phone or email (skipped)`);
  return parts.join(" · ");
}

export default function ContactGroups() {
  const { data: groups, isLoading, isError } = useQuery(groupsQuery());
  const [creating, setCreating] = useState(false);

  return (
    <Card
      title="Contact groups"
      subtitle="People you upload from Excel or CSV. Send to them by ticking Contact groups under “Send to”. Opt-outs still apply."
      padded={false}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-5 py-3">
        <button type="button" onClick={() => setCreating((v) => !v)} className={primary} aria-expanded={creating}>
          <Plus className="h-3.5 w-3.5" /> New group from Excel
        </button>
        <button type="button" onClick={downloadTemplate} className={secondary}>
          <Download className="h-3.5 w-3.5" /> Download template
        </button>
        <span className="text-[11px] text-zinc-500">Columns: Name, Phone, Email. A row needs a phone or an email.</span>
      </div>
      {creating && <UploadForm onDone={() => setCreating(false)} />}

      {isLoading ? (
        <p className="flex items-center gap-1.5 px-5 py-4 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading groups…</p>
      ) : isError ? (
        <p className="px-5 py-4 text-xs text-rose-300">Couldn't load the contact groups. Reload the page to try again.</p>
      ) : !groups?.length ? (
        <EmptyState icon={BookUser} title="No contact groups yet" description="Upload a spreadsheet of names, phones and emails to send campaigns to people outside Heravote." />
      ) : (
        <ul className="divide-y divide-zinc-800">
          {groups.map((g) => <GroupItem key={g.id} g={g} />)}
        </ul>
      )}
    </Card>
  );
}

/** New group (name + file), or more contacts for an existing group (file only). */
function UploadForm({ group, onDone }: { group?: Group; onDone?: () => void }) {
  const refresh = useRefresh();
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setError(null); setResult(null); setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      if (group) fd.set("groupId", group.id);
      else fd.set("name", name);
      const r: any = await importContactsFn({ data: fd } as any);
      setResult(r.created ? `Created "${r.groupName}". ${importSummary(r)}.` : `${importSummary(r)}.`);
      setFile(null); setName("");
      if (input.current) input.current.value = "";
      await refresh();
      if (r.created) setTimeout(() => onDone?.(), 2500);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 border-b border-zinc-800 bg-zinc-900/30 px-5 py-4" aria-label={group ? `Add contacts to ${group.name}` : "New contact group"}>
      {!group && (
        <label className="block space-y-1">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500">Group name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Church youth, Campus reps 2026" className={field} />
        </label>
      )}
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-zinc-700 px-3 py-2.5 text-xs text-zinc-300 hover:border-zinc-500">
        <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-400" />
        <span className="min-w-0 flex-1 truncate">{file ? file.name : "Choose an Excel (.xlsx, .xls) or CSV file"}</span>
        {file && <button type="button" aria-label="Remove file" onClick={(e) => { e.preventDefault(); setFile(null); if (input.current) input.current.value = ""; }} className="text-zinc-500 hover:text-white"><X className="h-3.5 w-3.5" /></button>}
        <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Contacts file" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); setResult(null); }} />
      </label>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      {result && <p role="status" className="flex items-start gap-1.5 text-xs text-emerald-300"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />{result}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy || !file || (!group && !name.trim())} className={primary}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} {group ? `Add to ${group.name}` : "Create group"}
        </button>
        {onDone && <button type="button" onClick={onDone} className={secondary}>Cancel</button>}
      </div>
    </form>
  );
}

function GroupItem({ g }: { g: Group }) {
  const refresh = useRefresh();
  const [panel, setPanel] = useState<null | "add" | "view">(null);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(g.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rename = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      await renameContactGroupFn({ data: { groupId: g.id, name: newName } } as any);
      setRenaming(false);
      await refresh();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    setError(null); setBusy(true);
    try {
      await deleteContactGroupFn({ data: { groupId: g.id } } as any);
      await refresh();
    } catch (err) { setError(errorText(err)); setBusy(false); }
  };

  const toggle = (p: "add" | "view") => setPanel((cur) => (cur === p ? null : p));

  return (
    <li data-group={g.name}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
        <div className="min-w-[min(100%,16rem)] flex-1">
          {renaming ? (
            <form onSubmit={rename} className="flex flex-wrap items-center gap-2">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} aria-label="Group name" className={`${field} max-w-xs py-1.5`} autoFocus />
              <button type="submit" disabled={busy || !newName.trim()} className={primary}>Save</button>
              <button type="button" onClick={() => { setRenaming(false); setNewName(g.name); }} className={secondary}>Cancel</button>
            </form>
          ) : (
            <p className="truncate text-sm font-semibold text-white">{g.name}</p>
          )}
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
            <span className="text-zinc-300">{n(g.contacts)} contact{g.contacts === 1 ? "" : "s"}</span>
            <span className="inline-flex items-center gap-1"><MessageSquareText className="h-3 w-3" /> {n(g.phones)} phone{g.phones === 1 ? "" : "s"}</span>
            <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {n(g.emails)} email{g.emails === 1 ? "" : "s"}</span>
            <span>Updated {moment.utc(g.updatedAt).fromNow()}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => toggle("add")} aria-expanded={panel === "add"} className={secondary}><Upload className="h-3.5 w-3.5" /> Add contacts</button>
          <button type="button" onClick={() => toggle("view")} aria-expanded={panel === "view"} className={secondary}>
            <Eye className="h-3.5 w-3.5" /> View <ChevronDown className={`h-3 w-3 transition-transform ${panel === "view" ? "rotate-180" : ""}`} />
          </button>
          <button type="button" onClick={() => { setRenaming(true); setNewName(g.name); }} title="Rename" aria-label={`Rename ${g.name}`} className={secondary}><Pencil className="h-3.5 w-3.5" /></button>
          {!confirmDelete ? (
            <button type="button" onClick={() => setConfirmDelete(true)} title="Delete group" aria-label={`Delete ${g.name}`} className={`${secondary} hover:!text-rose-300`}><Trash2 className="h-3.5 w-3.5" /></button>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-rose-900/50 bg-rose-950/20 px-2 py-1 text-[11px] text-rose-200">
              Delete {n(g.contacts)} contact{g.contacts === 1 ? "" : "s"}?
              <button type="button" onClick={remove} disabled={busy} className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50">
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : "Delete"}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="text-zinc-400 hover:text-zinc-200">Cancel</button>
            </span>
          )}
        </div>
        {error && <p role="alert" className="w-full text-xs text-rose-400">{error}</p>}
      </div>
      {panel === "add" && <UploadForm group={g} />}
      {panel === "view" && <ContactList group={g} />}
    </li>
  );
}

function ContactList({ group }: { group: Group }) {
  const refresh = useRefresh();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => setPage(1), [term]);
  const { data, isLoading } = useQuery({
    queryKey: ["group-contacts", group.id, page, term],
    queryFn: () => getGroupContactsFn({ data: { groupId: group.id, page, search: term } } as any) as Promise<any>,
  });

  const removeOne = async (id: string) => {
    setError(null);
    try {
      await removeGroupContactFn({ data: { groupId: group.id, id } } as any);
      await refresh();
    } catch (err) { setError(errorText(err)); }
  };

  return (
    <div className="space-y-2 border-t border-zinc-800/70 bg-zinc-900/30 px-5 py-3">
      <span className="relative block max-w-sm">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a name, phone or email" aria-label={`Search ${group.name}`} className={`${field} !pl-8 py-1.5 text-xs`} />
      </span>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      {isLoading || !data ? (
        <p className="flex items-center gap-1.5 py-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…</p>
      ) : data.contacts.length === 0 ? (
        <p className="py-2 text-xs text-zinc-500">{term ? `No contacts match "${term}".` : "No contacts in this group."}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full min-w-[30rem] text-left text-xs">
            <thead className="bg-zinc-900/60 text-[10px] uppercase tracking-wider text-zinc-500">
              <tr><th className="px-3 py-2 font-semibold">Name</th><th className="px-3 py-2 font-semibold">Phone</th><th className="px-3 py-2 font-semibold">Email</th><th className="w-8 px-3 py-2"><span className="sr-only">Remove</span></th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {data.contacts.map((c: any) => (
                <tr key={c.id}>
                  <td className="px-3 py-1.5 text-zinc-200">{c.name || <span className="text-zinc-600">-</span>}</td>
                  <td className="px-3 py-1.5 font-mono text-zinc-300">{c.phone || <span className="text-zinc-600">-</span>}</td>
                  <td className="px-3 py-1.5 text-zinc-300">{c.email || <span className="text-zinc-600">-</span>}</td>
                  <td className="px-3 py-1.5 text-right">
                    <button type="button" onClick={() => removeOne(c.id)} title="Remove from group" aria-label={`Remove ${c.name || c.phone || c.email}`} className="text-zinc-500 hover:text-rose-300"><X className="h-3.5 w-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.pages > 1 && (
        <div className="flex items-center justify-between text-[11px] text-zinc-500">
          <span>{n(data.total)} contacts · page {data.page} of {data.pages}</span>
          <span className="flex gap-1.5">
            <button type="button" onClick={() => setPage((p) => p - 1)} disabled={page <= 1} className={secondary}>Previous</button>
            <button type="button" onClick={() => setPage((p) => p + 1)} disabled={page >= data.pages} className={secondary}>Next</button>
          </span>
        </div>
      )}
    </div>
  );
}
