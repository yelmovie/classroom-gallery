const RECEIPT = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const PUBLIC_ID = /^[a-f0-9]{12}-[a-f0-9]{32}$/;
const PAGE_SIZE = 12;
const MAX_REQUEST_BYTES = 32 * 1024;

class FormError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function json(value, status = 200, extraHeaders = {}) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders },
  });
}

async function readForm(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new FormError('올바른 방명록 입력 형식으로 보내 주세요.', 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new FormError('보낼 내용을 확인해 주세요.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new FormError('입력 내용이 너무 길어요.', 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(body + decoder.decode());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch (error) {
    if (error instanceof FormError) throw error;
  } finally {
    reader.releaseLock();
  }
  throw new FormError('보낼 내용을 확인해 주세요.');
}

function textField(value, label, limit, required = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || (required && !value.trim())) {
    throw new FormError(label + ' 항목을 입력해 주세요.');
  }
  const trimmed = value.trim();
  if (trimmed.length > limit) throw new FormError(label + ' 항목은 ' + limit + '자까지 입력할 수 있어요.');
  return trimmed;
}

function receipt(data) {
  if (typeof data.submissionId !== 'string' || !RECEIPT.test(data.submissionId)) {
    throw new FormError('엽서 접수 번호를 확인해 주세요.');
  }
  return data.submissionId.toLowerCase();
}

function checked(value) {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw new FormError('선택 항목을 확인해 주세요.');
  return value;
}

function normalizeEntry(data, appTitles) {
  const affiliation = textField(data.affiliation, '소속', 200, true);
  const name = textField(data.name, '성명', 100, true);
  const phone = textField(data.phone, '전화번호', 80);
  const email = textField(data.email, '이메일', 254);
  const comment = textField(data.comment, '엽서 글', 4000);
  const interested = checked(data.interested);
  const display = checked(data.display);
  if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) throw new FormError('이메일 주소를 확인해 주세요.');
  if (interested && !phone && !email) throw new FormError('연구회 소식을 받을 전화번호나 이메일을 남겨 주세요.');
  if (display && !comment) throw new FormError('전시할 엽서에 글을 적어 주세요.');
  const chosen = data.selectedApps === undefined ? [] : data.selectedApps;
  if (!Array.isArray(chosen) || chosen.length > appTitles.length || chosen.some(app => !appTitles.includes(app))) {
    throw new FormError('사용하고 싶은 앱을 목록에서 선택해 주세요.');
  }
  const selectedApps = appTitles.filter(title => chosen.includes(title));
  return { affiliation, name, phone, email, selectedApps, interested, comment, display };
}

async function storeEntry(db, submissionId, entry) {
  const bytes = new TextEncoder().encode(JSON.stringify(entry));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const digest = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  const publicId = entry.display
    ? Date.now().toString(16).padStart(12, '0') + '-' + crypto.randomUUID().replaceAll('-', '')
    : null;
  const result = await db.prepare(`
    INSERT INTO guestbook_entries (
      submission_id, request_digest, affiliation, name, phone, email,
      selected_apps, interested, comment, public_id
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM withdrawn_receipts WHERE submission_id = ?)
    ON CONFLICT(submission_id) DO UPDATE SET request_digest = excluded.request_digest
    WHERE guestbook_entries.request_digest = excluded.request_digest
    RETURNING 1 AS accepted
  `).bind(
    submissionId, digest, entry.affiliation, entry.name, entry.phone, entry.email,
    JSON.stringify(entry.selectedApps), Number(entry.interested), entry.comment, publicId, submissionId
  ).first();
  if (!result) throw new FormError('이미 사용한 접수 번호예요. 새 엽서로 작성해 주세요.', 409);
  return json({ success: true });
}

async function withdrawEntry(db, submissionId) {
  // D1 batches are transactional. A delayed retry of a deleted entry must never restore it.
  await db.batch([
    db.prepare(`INSERT INTO withdrawn_receipts (submission_id)
      SELECT submission_id FROM guestbook_entries WHERE submission_id = ?
      ON CONFLICT(submission_id) DO NOTHING`).bind(submissionId),
    db.prepare('DELETE FROM guestbook_entries WHERE submission_id = ?').bind(submissionId),
  ]);
  return json({ success: true });
}

async function listPostcards(db, url) {
  const cursor = url.searchParams.get('cursor');
  if (cursor !== null && !PUBLIC_ID.test(cursor)) throw new FormError('엽서 목록 위치를 확인해 주세요.');
  const query = cursor
    ? db.prepare('SELECT id, comment FROM public_postcards WHERE id < ? ORDER BY id DESC LIMIT ?').bind(cursor, PAGE_SIZE + 1)
    : db.prepare('SELECT id, comment FROM public_postcards ORDER BY id DESC LIMIT ?').bind(PAGE_SIZE + 1);
  const { results } = await query.all();
  const cards = results.slice(0, PAGE_SIZE);
  return json({ cards, nextCursor: results.length > PAGE_SIZE ? cards.at(-1).id : null });
}

export function createApi(catalog) {
  const appTitles = catalog.flatMap(category => category.apps.map(app => '[' + category.badge + '] ' + app.title));
  return async function handleApi(request, env) {
    const url = new URL(request.url);
    const allowed = { '/api/guestbook': 'POST', '/api/withdraw': 'POST', '/api/postcards': 'GET' }[url.pathname];
    if (!allowed) return json({ error: '요청한 페이지를 찾을 수 없어요.' }, 404);
    if (request.method !== allowed) return json({ error: '사용할 수 없는 요청 방식이에요.' }, 405, { Allow: allowed });
    try {
      if (allowed === 'GET') return await listPostcards(env.DB, url);
      const data = await readForm(request);
      const submissionId = receipt(data);
      if (url.pathname === '/api/withdraw') return await withdrawEntry(env.DB, submissionId);
      return await storeEntry(env.DB, submissionId, normalizeEntry(data, appTitles));
    } catch (error) {
      if (error instanceof FormError) return json({ error: error.message }, error.status);
      return json({ error: '방명록에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.' }, 503);
    }
  };
}
