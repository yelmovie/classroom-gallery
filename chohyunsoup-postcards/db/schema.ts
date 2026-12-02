import { isNotNull, sql } from 'drizzle-orm';
import { integer, sqliteTable, sqliteView, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const guestbookEntries = sqliteTable('guestbook_entries', {
  submissionId: text('submission_id').primaryKey(),
  requestDigest: text('request_digest').notNull(),
  submittedAt: text('submitted_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  affiliation: text('affiliation').notNull(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  selectedApps: text('selected_apps').notNull(),
  interested: integer('interested', { mode: 'boolean' }).notNull(),
  comment: text('comment').notNull(),
  publicId: text('public_id'),
}, (row) => [
  uniqueIndex('guestbook_public_id').on(row.publicId).where(isNotNull(row.publicId)),
]);

// Only submissions with explicit exhibition consent receive a public ID.
export const publicPostcards = sqliteView('public_postcards').as((db) =>
  db.select({ id: sql<string>`${guestbookEntries.publicId}`.as('id'), comment: guestbookEntries.comment })
    .from(guestbookEntries)
    .where(isNotNull(guestbookEntries.publicId))
);

// Retain only the random receipt after withdrawal so retries cannot restore the response.
export const withdrawnReceipts = sqliteTable('withdrawn_receipts', {
  submissionId: text('submission_id').primaryKey(),
});
