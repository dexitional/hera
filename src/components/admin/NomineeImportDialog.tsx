import { useRef, useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useQueryClient } from '@tanstack/react-query'
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, UploadCloud, X } from 'lucide-react'
import { commitNomineeImportFn, previewNomineeImportFn } from '#/server/nominee-import'

type Staged = {
  row: number
  name: string
  tagline: string
  code: string | null
  categoryName: string | null
  phone: string | null
  order: number | null
  errors: string[]
}
type Preview = { rows: Record<string, string>[]; staged: Staged[]; withCategories: boolean; categories: string[] }

const SAMPLE_ROWS = [
  ['Ama Mensah', 'Soulful voice from Kumasi', '', 'Artist of the Year', '0241234567', '1'],
  ['Kwame Boateng', 'Afrobeats producer', '', 'Artist of the Year', '', '2'],
  ['Esi Owusu', 'Dancer and choreographer', '1500', 'Best Dancer', '0201234567', '1'],
]

/**
 * Stage nominees from an Excel or CSV sheet: download the sample, upload,
 * check every row, then import them all at once. Codes left blank get the
 * next 4-digit numbers.
 */
export function NomineeImportDialog({ eventId, open, onClose }: { eventId: string; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState<'preview' | 'import' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ created: number; nominees: { name: string; code: string }[] } | null>(null)

  const reset = () => {
    setFileName(null); setPreview(null); setError(null); setDone(null)
    if (fileRef.current) fileRef.current.value = ''
  }
  const close = () => { reset(); onClose() }

  const pick = async (file: File | undefined) => {
    if (!file) return
    setFileName(file.name); setError(null); setPreview(null); setBusy('preview')
    try {
      const form = new FormData()
      form.append('eventId', eventId)
      form.append('file', file)
      setPreview((await previewNomineeImportFn({ data: form } as any)) as Preview)
    } catch (e: any) {
      setError(e?.message ?? 'Could not read that file.')
    } finally {
      setBusy(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const runImport = async () => {
    if (!preview) return
    setBusy('import'); setError(null)
    try {
      const result: any = await commitNomineeImportFn({ data: { eventId, rows: preview.rows } } as any)
      setDone(result)
      queryClient.invalidateQueries({ queryKey: ['contestants-admin'] })
      queryClient.invalidateQueries({ queryKey: ['event-overview', eventId] })
    } catch (e: any) {
      setError(e?.message ?? 'Could not import the nominees.')
    } finally {
      setBusy(null)
    }
  }

  const bad = preview?.staged.filter((s) => s.errors.length).length ?? 0
  const good = (preview?.staged.length ?? 0) - bad
  const withCategories = preview?.withCategories ?? true

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100vw-32px)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-zinc-800 bg-[#0b1420] shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-3 border-b border-zinc-800 p-5">
            <div>
              <DialogPrimitive.Title className="flex items-center gap-2 text-sm font-bold text-white">
                <FileSpreadsheet className="h-4 w-4 text-purple-400" /> Import nominees from Excel
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 text-xs text-zinc-400">
                Upload a sheet, check the rows, then import them all at once. Leave the code blank and the next 4-digit code is given automatically.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close aria-label="Close" className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"><X className="h-4 w-4" /></DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs text-zinc-300">
            {done ? (
              <div className="space-y-3 text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
                <p className="text-sm font-semibold text-white">Imported {done.created} nominee{done.created === 1 ? '' : 's'}.</p>
                <div className="mx-auto max-h-60 max-w-md overflow-y-auto rounded-lg border border-zinc-800 text-left">
                  {done.nominees.map((n) => (
                    <div key={n.code} className="flex justify-between border-b border-zinc-800/60 px-3 py-1.5 last:border-0"><span>{n.name}</span><span className="font-mono text-purple-300">{n.code}</span></div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {/* Sample */}
                <section className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-white">Sample layout</p>
                    <div className="flex gap-2">
                      <a href="/samples/nominees-import-sample.xlsx" download className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-medium text-zinc-200 hover:border-zinc-500"><Download className="h-3.5 w-3.5" /> Excel sample</a>
                      <a href="/samples/nominees-import-sample.csv" download className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-medium text-zinc-200 hover:border-zinc-500"><Download className="h-3.5 w-3.5" /> CSV sample</a>
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-zinc-800">
                    <table className="w-full min-w-[560px] text-left">
                      <thead className="bg-zinc-900/60 text-[11px] uppercase tracking-wider text-zinc-400">
                        <tr>{['name', 'tagline', 'code', 'category', 'phone', 'order'].map((h) => <th key={h} className="px-2.5 py-1.5 font-semibold">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {SAMPLE_ROWS.map((r) => (
                          <tr key={r[0]} className="border-t border-zinc-800/60">
                            {r.map((v, i) => <td key={i} className={`px-2.5 py-1.5 ${i === 2 && !v ? 'italic text-zinc-500' : ''}`}>{i === 2 && !v ? 'blank = auto' : v}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ul className="list-disc space-y-0.5 pl-4 text-zinc-400">
                    <li><b className="text-zinc-200">name</b> is required. <b className="text-zinc-200">tagline</b>, <b className="text-zinc-200">phone</b> and <b className="text-zinc-200">order</b> are optional.</li>
                    <li><b className="text-zinc-200">code</b> is optional: blank rows get the next 4-digit code. Only fill it to keep an existing code.</li>
                    <li><b className="text-zinc-200">category</b> (name or code) is required for Dinner / Awards events and ignored for Beauty Pageants and Reality Shows.</li>
                  </ul>
                </section>

                {/* Upload */}
                <label className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-zinc-700 p-5 text-center hover:border-purple-500/60 ${busy ? 'pointer-events-none opacity-60' : ''}`}>
                  {busy === 'preview' ? <Loader2 className="h-6 w-6 animate-spin text-purple-400" /> : <UploadCloud className="h-6 w-6 text-zinc-500" />}
                  <span className="font-medium text-zinc-200">{fileName ? `${fileName} · choose another file` : 'Choose an Excel (.xlsx) or CSV file'}</span>
                  <span className="text-[11px] text-zinc-500">Up to 1,000 nominees, first sheet only.</span>
                  <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
                </label>

                {/* Preview */}
                {preview && (
                  <section className="space-y-2">
                    <p className="font-semibold text-white">
                      {preview.staged.length} row{preview.staged.length === 1 ? '' : 's'}: <span className="text-emerald-400">{good} ready</span>
                      {bad > 0 && <>, <span className="text-red-400">{bad} to fix</span></>}
                    </p>
                    {withCategories && preview.categories.length > 0 && (
                      <p className="text-zinc-500">Categories in this event: {preview.categories.join(', ')}</p>
                    )}
                    <div className="max-h-72 overflow-auto rounded-lg border border-zinc-800">
                      <table className="w-full min-w-[560px] text-left">
                        <thead className="sticky top-0 bg-zinc-900 text-[11px] uppercase tracking-wider text-zinc-400">
                          <tr>
                            <th className="px-2.5 py-1.5">Row</th><th className="px-2.5 py-1.5">Name</th>
                            {withCategories && <th className="px-2.5 py-1.5">Category</th>}
                            <th className="px-2.5 py-1.5">Code</th><th className="px-2.5 py-1.5">Phone</th><th className="px-2.5 py-1.5">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.staged.map((s) => (
                            <tr key={s.row} className={`border-t border-zinc-800/60 align-top ${s.errors.length ? 'bg-red-950/20' : ''}`}>
                              <td className="px-2.5 py-1.5 font-mono text-zinc-500">{s.row}</td>
                              <td className="px-2.5 py-1.5 text-zinc-100">{s.name || '—'}{s.tagline && <span className="block text-[11px] text-zinc-500">{s.tagline}</span>}</td>
                              {withCategories && <td className="px-2.5 py-1.5">{s.categoryName ?? '—'}</td>}
                              <td className="px-2.5 py-1.5 font-mono">{s.code ?? <span className="font-sans italic text-zinc-500">auto</span>}</td>
                              <td className="px-2.5 py-1.5">{s.phone ?? '—'}</td>
                              <td className="px-2.5 py-1.5">
                                {s.errors.length ? (
                                  <ul className="space-y-0.5 text-red-400">{s.errors.map((e) => <li key={e} className="flex gap-1"><AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />{e}</li>)}</ul>
                                ) : <span className="text-emerald-400">Ready</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {bad > 0 && <p className="text-amber-400">Fix the highlighted rows in your sheet and upload it again. Nothing is imported until every row is ready.</p>}
                  </section>
                )}
              </>
            )}

            {error && <div className="rounded-lg border border-red-900/40 bg-red-950/20 px-3 py-2 text-red-400">{error}</div>}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-800 p-4">
            {done ? (
              <button type="button" onClick={close} className="rounded-md bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500">Done</button>
            ) : (
              <>
                <button type="button" onClick={close} className="rounded-md px-4 py-2 text-xs font-medium text-zinc-400 hover:text-white">Cancel</button>
                <button
                  type="button"
                  disabled={!preview || bad > 0 || good === 0 || busy !== null}
                  onClick={runImport}
                  className="inline-flex items-center gap-1.5 rounded-md bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40"
                >
                  {busy === 'import' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Import {good > 0 ? `${good} nominee${good === 1 ? '' : 's'}` : 'nominees'}
                </button>
              </>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
