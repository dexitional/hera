import { createServerFn } from '@tanstack/react-start';
import XLSX from 'xlsx-js-style';
import { db } from '../db';
import { contestants } from '../db/schema';
import { authMiddleware } from '#/middleware/authMiddleware';
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware';
import { assertEventAccess } from './access-control';
import { loadImportContext, loadSequentialCodes } from './event-structure';
import { allocateCodes, normalizeNomineeCode } from '#/lib/contestant-codes';
import { IMPORT_MAX_ROWS, mapColumns, stageNominees } from '#/lib/nominee-import';

// Staging nominees from an Excel / CSV sheet: preview (nothing saved), then
// import. The import re-checks the rows on the server, so what is saved is
// exactly what the preview showed as valid.

const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** FormData: eventId, file (.xlsx, .xls or .csv). Returns the checked rows. */
export const previewNomineeImportFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const form = data as FormData;
    const eventId = String(form.get('eventId') ?? '');
    await assertEventAccess(context?.user, eventId);

    const file = form.get('file') as File | null;
    if (!file || file.size === 0) throw new Error('Choose an Excel or CSV file.');
    if (file.size > MAX_FILE_BYTES) throw new Error('That file is larger than 2MB. Split it into smaller sheets.');
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error('Upload an Excel (.xlsx, .xls) or CSV file.');

    let sheetRows: Record<string, unknown>[];
    try {
      const book = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' });
      const first = book.Sheets[book.SheetNames[0]];
      sheetRows = first ? XLSX.utils.sheet_to_json(first, { defval: '', raw: false }) : [];
    } catch {
      throw new Error("We couldn't read that file. Save it as .xlsx or .csv and try again.");
    }
    const rows = mapColumns(sheetRows);
    if (!rows.some((r) => r.name !== undefined)) throw new Error('The sheet needs a "name" column. Download the sample file to see the layout.');
    if (rows.length > IMPORT_MAX_ROWS) throw new Error(`A sheet can have at most ${IMPORT_MAX_ROWS} nominees.`);

    const ctx = await loadImportContext(db, eventId, rows.map((r) => normalizeNomineeCode(r.code) ?? ''));
    const staged = stageNominees(rows, ctx);
    return { rows, staged, withCategories: ctx.withCategories, categories: ctx.categories.map((c: { name: string }) => c.name) };
  });

/** data: { eventId, rows } with the rows the preview returned. Saves them all or nothing. */
export const commitNomineeImportFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const eventId = String(data?.eventId ?? '');
    await assertEventAccess(context?.user, eventId);
    const rows = Array.isArray(data?.rows) ? data.rows.slice(0, IMPORT_MAX_ROWS + 1) : [];
    if (rows.length === 0) throw new Error('There are no nominees to import.');
    if (rows.length > IMPORT_MAX_ROWS) throw new Error(`A sheet can have at most ${IMPORT_MAX_ROWS} nominees.`);
    // Keep only the known text columns.
    const clean = rows.map((r: any) => Object.fromEntries(['name', 'tagline', 'code', 'category', 'phone', 'order'].map((k) => [k, String(r?.[k] ?? '')])));

    // Two imports (or an import and a single add) at once can pick the same
    // next codes; the loser retries with fresh ones.
    for (let attempt = 0; ; attempt++) {
      try {
        return await db.transaction(async (tx) => {
          const ctx = await loadImportContext(tx, eventId, clean.map((r: any) => normalizeNomineeCode(r.code) ?? ''));
          const staged = stageNominees(clean, ctx);
          const bad = staged.filter((s) => s.errors.length);
          if (bad.length) throw new Error(`Fix ${bad.length} row${bad.length === 1 ? '' : 's'} before importing (first: row ${bad[0].row}, ${bad[0].errors[0]})`);
          if (staged.length === 0) throw new Error('There are no nominees to import.');

          const typed = staged.map((s) => s.code).filter(Boolean) as string[];
          const fresh = allocateCodes([...(await loadSequentialCodes(tx)), ...typed], staged.filter((s) => !s.code).length);
          let next = 0;
          const values = staged.map((s) => ({
            categoryId: s.categoryId!,
            name: s.name,
            tagline: s.tagline,
            code: s.code ?? fresh[next++],
            phone: s.phone,
            order: s.order,
          }));
          const created = await tx.insert(contestants).values(values).returning({ id: contestants.id, name: contestants.name, code: contestants.code });
          return { created: created.length, nominees: created };
        });
      } catch (error: any) {
        if (error?.code === '23505' && attempt < 3) continue;
        if (error?.code === '23505') throw new Error('Some codes were taken while importing. Preview the sheet again and retry.');
        throw error;
      }
    }
  });
