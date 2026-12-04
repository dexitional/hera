import XLSX from 'xlsx-js-style'
import { actorLabel, categoryLabel, describeDevice, type ActivityRow } from '#/lib/activity'
import { excelDate, sheetFrom, type Cell } from './transactions-export'

// Builds the activity log Excel export. No database code, so it can be unit
// tested on its own.

const HEADER = {
  font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
  fill: { fgColor: { rgb: '0A192A' } },
  alignment: { horizontal: 'left', vertical: 'center' },
}
const TITLE = { font: { name: 'Arial', sz: 13, bold: true } }
const LABEL = { font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '4B5563' } } }
const TEXT = { font: { name: 'Arial', sz: 10 } }
const DATE_FORMAT = 'yyyy-mm-dd hh:mm:ss'

const text = (v: string | null | undefined, s: object = TEXT): Cell => ({ v: v ?? '', t: 's', s })
const num = (v: number, z: string, s: object = TEXT): Cell => ({ v, t: 'n', z, s })

export type ActivityExportMeta = { title: string; filters: string; exportedAt: Date; exportedBy: string }

export function buildActivityWorkbook(rows: ActivityRow[], meta: ActivityExportMeta): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new()

  const headers = ['Date (GMT)', 'User', 'Email', 'Category', 'Activity', 'Applies to', 'IP address', 'Device']
  const logRows: Cell[][] = [
    headers.map((h) => text(h, HEADER)),
    ...rows.map((r) => [
      num(excelDate(new Date(r.createdAt)), DATE_FORMAT),
      text(actorLabel(r)),
      text(r.actorEmail),
      text(categoryLabel(r.category)),
      text(r.summary),
      text(r.targetLabel),
      text(r.ipAddress),
      text(describeDevice(r.userAgent)),
    ]),
  ]
  const logSheet = sheetFrom(logRows, [20, 24, 30, 18, 70, 34, 16, 20])
  logSheet['!autofilter'] = { ref: XLSX.utils.encode_range({ r: 0, c: 0 }, { r: Math.max(1, rows.length), c: headers.length - 1 }) }
  logSheet['!views'] = [{ state: 'frozen', ySplit: 1, topLeftCell: 'A2' }] as any

  const byCategory = new Map<string, number>()
  for (const r of rows) byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + 1)
  const summaryRows: (Cell | null)[][] = [
    [text(meta.title, TITLE)],
    [],
    [text('Exported (GMT)', LABEL), num(excelDate(meta.exportedAt), DATE_FORMAT)],
    [text('Exported by', LABEL), text(meta.exportedBy)],
    [text('Filters', LABEL), text(meta.filters)],
    [text('Entries', LABEL), num(rows.length, '#,##0')],
    rows.length ? [text('Period', LABEL), text(`${isoDay(rows[rows.length - 1].createdAt)} to ${isoDay(rows[0].createdAt)}`)] : [],
    [],
    ['Category', 'Entries'].map((h) => text(h, HEADER)),
    ...[...byCategory.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => [text(categoryLabel(c)), num(n, '#,##0')]),
  ]

  XLSX.utils.book_append_sheet(workbook, sheetFrom(summaryRows, [22, 60]), 'Summary')
  XLSX.utils.book_append_sheet(workbook, logSheet, 'Activity')
  return workbook
}

const isoDay = (d: Date | string) => new Date(d).toISOString().slice(0, 10)
