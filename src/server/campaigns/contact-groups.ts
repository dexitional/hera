import { desc, inArray, sql } from 'drizzle-orm'
import { db } from '../../db'
import { campaignContactGroups } from '../../db/schema'

// Campaign contact groups, for the campaign composer and history. Server only.

/** Group names by id (for campaign history), and per-group reach for the composer picker. */
export async function contactGroupTargets() {
  const rows = await db
    .select({
      id: campaignContactGroups.id, title: campaignContactGroups.name, createdAt: campaignContactGroups.createdAt,
      count: sql<number>`(select count(*)::int from campaign_contacts c where c.group_id = "campaign_contact_groups"."id")`,
    })
    .from(campaignContactGroups)
    .orderBy(desc(campaignContactGroups.createdAt))
  return rows.map((r) => ({ id: r.id, title: r.title, date: r.createdAt.toISOString(), count: r.count }))
}

export async function contactGroupNames(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!ids.length) return out
  for (const r of await db.select({ id: campaignContactGroups.id, name: campaignContactGroups.name }).from(campaignContactGroups)
    .where(inArray(campaignContactGroups.id, ids))) out.set(r.id, r.name)
  return out
}

