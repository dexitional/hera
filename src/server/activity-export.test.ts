import { describe, expect, it } from 'vitest'
import XLSX from 'xlsx-js-style'
import { buildActivityWorkbook } from './activity-export'

describe('activity export', () => {
  it('writes a summary and one row per entry', () => {
    const rows = [
      { id: '2', createdAt: new Date('2026-12-04T10:00:00Z'), userId: 'u1', actorName: 'Ama', actorEmail: 'ama@x.com', action: 'event.update', category: 'events', summary: 'Updated event "X"', targetType: 'event', targetId: 'e1', targetLabel: 'X', ipAddress: '1.2.3.4', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36' },
      { id: '1', createdAt: new Date('2026-12-01T09:00:00Z'), userId: null, actorName: null, actorEmail: null, action: 'auth.sign_in_failed', category: 'auth', summary: 'Failed sign-in attempt', targetType: 'user', targetId: 'u1', targetLabel: 'Ama (ama@x.com)', ipAddress: null, userAgent: null },
    ]
    const wb = buildActivityWorkbook(rows, { title: 'Activity log: Ama', filters: 'All', exportedAt: new Date('2026-12-04T12:00:00Z'), exportedBy: 'Boss (b@x.com)' })
    expect(wb.SheetNames).toEqual(['Summary', 'Activity'])
    const log = XLSX.utils.sheet_to_json<any>(wb.Sheets.Activity)
    expect(log).toHaveLength(2)
    expect(log[0]).toMatchObject({ User: 'Ama', Category: 'Events', Activity: 'Updated event "X"', 'IP address': '1.2.3.4', Device: 'Chrome on Windows' })
    expect(log[1]).toMatchObject({ User: 'Not signed in', Category: 'Sign-in', 'Applies to': 'Ama (ama@x.com)' })
    const summary = XLSX.utils.sheet_to_json<any>(wb.Sheets.Summary, { header: 1 }) as any[][]
    expect(summary.flat()).toEqual(expect.arrayContaining(['Activity log: Ama', 'Boss (b@x.com)', '2026-12-01 to 2026-12-04']))
  })
})
