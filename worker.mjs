import { DurableObject } from 'cloudflare:workers';
import QRCode from 'qrcode/lib/browser.js';
import { DEFAULT_THEME } from './public/themes.js';
import {
  bodyLimitError, cleanDrawing, HttpError, knownTheme, makeRoomCode, MAX_BODY, MAX_DRAWINGS,
  parsePayload, ROOM_CODE, validatePost,
} from './lib/gallery.mjs';

const OWNER_COOKIE = '__Host-gallery-owner';
const OWNER_MAX_AGE = 365 * 24 * 60 * 60;
const OWNER_PATTERN = /^([A-Z2-9]{8})\.([0-9a-f]{64})$/;
const ENCODER = new TextEncoder();
const CSP = "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:";

function renderJson(data, status = 200, headers) {
  const response = Response.json(data, { status, headers });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

function matchesETag(etag, tag) {
  return etag === tag || etag === 'W/' + tag;
}

function roomNotFound() {
  return new HttpError(404, '참여 링크가 달라요. 전시 화면의 QR을 다시 찍어 주세요.');
}

function needsClass() {
  return new HttpError(401, '수업을 시작하고 참여 QR을 열어 주세요.');
}

function errorResponse(error) {
  if (error instanceof HttpError) return renderJson({ error: error.message }, error.status);
  console.error({ event: 'gallery_request_failed', kind: error?.name });
  return renderJson({ error: '그림전 서버에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.' }, 500);
}

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function digest(secret) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', ENCODER.encode(secret))));
}

function compareDigest(stored, supplied) {
  return typeof supplied === 'string' && supplied.length === stored.length &&
    crypto.subtle.timingSafeEqual(ENCODER.encode(stored), ENCODER.encode(supplied));
}

function sessionCookie(request) {
  const raw = request.headers.get('Cookie')?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${OWNER_COOKIE}=`))
    ?.slice(OWNER_COOKIE.length + 1);
  const match = raw?.match(OWNER_PATTERN);
  return match ? { room: match[1], secret: match[2] } : null;
}

async function readJson(request, url) {
  validatePost({
    origin: request.headers.get('Origin'),
    expectedOrigin: url.origin,
    fetchSite: request.headers.get('Sec-Fetch-Site'),
    contentType: request.headers.get('Content-Type'),
    contentLength: request.headers.get('Content-Length'),
  });
  if (!request.body) throw new HttpError(400, '보낸 데이터를 읽지 못했어요.');

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > MAX_BODY) {
        await reader.cancel();
        throw bodyLimitError();
      }
      text += decoder.decode(next.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  return parsePayload(text + decoder.decode());
}

function joinUrl(origin, room) {
  return `${origin}/draw?room=${room}`;
}

function villageUrl(origin, room) {
  return `${origin}/village?room=${room}`;
}

function roomCall(ctx, room, origin, pathname, options = {}) {
  const headers = new Headers({
    'X-Gallery-Room': room,
    'X-Gallery-Origin': origin,
  });
  if (options.ownerHash) headers.set('X-Gallery-Owner', options.ownerHash);
  if (options.etag) headers.set('If-None-Match', options.etag);
  if (options.body) headers.set('Content-Type', 'application/json');

  const request = new Request(`https://gallery-object.internal${pathname}`, {
    method: options.body ? 'POST' : 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return ctx.exports.GalleryRoom.getByName(room).fetch(request);
}

async function startClass(request, env, ctx, url) {
  const body = await readJson(request, url);
  if (Object.hasOwn(body, 'newRoom') && typeof body.newRoom !== 'boolean') {
    throw new HttpError(422, '보낸 내용을 확인해 주세요.');
  }

  const current = sessionCookie(request);
  if (current && !body.newRoom) {
    const result = await roomCall(ctx, current.room, url.origin, '/host', {
      ownerHash: await digest(current.secret),
    });
    if (result.status !== 401) return result;
  }

  const client = request.headers.get('CF-Connecting-IP') || 'local';
  const { success } = await env.ROOM_CREATION_LIMIT.limit({ key: client });
  if (!success) throw new HttpError(429, '수업을 여러 번 열었어요. 잠시 뒤 다시 시도해 주세요.');

  const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
  const ownerHash = await digest(secret);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const room = makeRoomCode(crypto.getRandomValues(new Uint8Array(8)));
    const result = await roomCall(ctx, room, url.origin, '/start', { ownerHash, body: {} });
    if (result.status === 409) continue;
    const response = new Response(result.body, result);
    if (result.ok) {
      response.headers.set('Set-Cookie',
        `${OWNER_COOKIE}=${room}.${secret}; Path=/; Max-Age=${OWNER_MAX_AGE}; HttpOnly; Secure; SameSite=Strict`);
    }
    return response;
  }
  throw new HttpError(503, '수업 방을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.');
}

async function api(request, env, ctx, url) {
  const { method } = request;
  const { pathname, searchParams, origin } = url;
  if (method === 'POST' && pathname === '/api/host/start') return startClass(request, env, ctx, url);

  if ((method === 'GET' && ['/api/room', '/api/exhibition', '/api/village/info'].includes(pathname)) ||
      (method === 'POST' && pathname === '/api/draw')) {
    const room = searchParams.get('room');
    if (!room || !ROOM_CODE.test(room)) throw roomNotFound();
    if (method === 'GET') {
      return roomCall(ctx, room, origin, pathname.slice('/api'.length), { etag: request.headers.get('If-None-Match') });
    }
    const body = cleanDrawing(await readJson(request, url));
    return roomCall(ctx, room, origin, '/draw', { body });
  }

  if ((method === 'GET' && ['/api/host', '/api/qr'].includes(pathname)) ||
      (method === 'POST' && ['/api/host/theme', '/api/host/review', '/api/host/drawing'].includes(pathname))) {
    const owner = sessionCookie(request);
    if (!owner) throw needsClass();
    const ownerHash = await digest(owner.secret);
    if (pathname === '/api/qr') {
      const permission = await roomCall(ctx, owner.room, origin, '/owner', { ownerHash });
      if (!permission.ok) return permission;
      const target = searchParams.get('kind') === 'village' ? villageUrl(origin, owner.room) : joinUrl(origin, owner.room);
      const svg = await QRCode.toString(target, { errorCorrectionLevel: 'M', margin: 3 });
      return new Response(svg, {
        headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' },
      });
    }
    const etag = method === 'GET' ? request.headers.get('If-None-Match') : undefined;
    const body = method === 'POST' ? await readJson(request, url) : undefined;
    return roomCall(ctx, owner.room, origin, pathname.slice('/api'.length), { ownerHash, etag, body });
  }

  throw new HttpError(404, '화면을 찾을 수 없어요.');
}

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) return await api(request, env, ctx, url);
      if (['/draw', '/draw/'].includes(url.pathname) &&
          url.searchParams.get('view') === 'gallery' && url.searchParams.get('mode') === '3d') {
        const room = url.searchParams.get('room');
        if (room && ROOM_CODE.test(room)) return Response.redirect(villageUrl(url.origin, room));
      }
      const villagePage = ['/village', '/village/', '/village.html'].includes(url.pathname);
      if (villagePage || ['/', '/draw', '/draw/', '/index.html'].includes(url.pathname)) {
        url.pathname = villagePage ? '/village.html' : '/index.html';
        url.search = '';
        const asset = await env.ASSETS.fetch(new Request(url, request));
        const page = new Response(asset.body, asset);
        page.headers.set('Content-Security-Policy', CSP);
        page.headers.set('Referrer-Policy', 'no-referrer');
        page.headers.set('X-Content-Type-Options', 'nosniff');
        return page;
      }
      return env.ASSETS.fetch(request);
    } catch (error) {
      return errorResponse(error);
    }
  },
};

export class GalleryRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const { storage } = ctx;
    if (storage.kv.get('room') && !storage.kv.get('drawingsSchema')) {
      storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE drawings ADD COLUMN artistName TEXT NOT NULL DEFAULT ''");
        storage.kv.put('drawingsSchema', 1);
      });
    }
  }

  get sql() {
    return this.ctx.storage.sql;
  }

  get meta() {
    return this.ctx.storage.kv.get('room');
  }

  #initialize(ownerHash) {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS drawings (
          ordinal INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          requestId TEXT UNIQUE,
          theme TEXT NOT NULL,
          template TEXT NOT NULL,
          color TEXT NOT NULL,
          strokes TEXT NOT NULL,
          message TEXT NOT NULL,
          artistName TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS drawings_theme ON drawings(theme);
      `);
      this.ctx.storage.kv.put('drawingsSchema', 1);
      this.ctx.storage.kv.put('room', {
        ownerHash,
        theme: DEFAULT_THEME,
        review: true,
        version: 1,
      });
    });
  }

  #hostSnapshot(meta, room, origin, etag, status = 200) {
    const tag = `"${room}-${meta.version}"`;
    if (matchesETag(etag, tag)) {
      return new Response(null, { status: 304, headers: { ETag: tag, 'Cache-Control': 'no-store' } });
    }
    const drawings = this.sql.exec(`
      SELECT id, theme, template, color, strokes, message, artistName, status FROM drawings ORDER BY ordinal
    `).toArray().map((row) => ({ ...row, strokes: JSON.parse(row.strokes) }));
    return renderJson({
      room,
      joinUrl: joinUrl(origin, room),
      theme: meta.theme,
      review: meta.review,
      drawings,
      revision: meta.version,
      cloud: true,
    }, status, { ETag: tag });
  }

  #exhibitionSnapshot(meta, room, etag) {
    const { theme, version: revision } = meta;
    const tag = `"exhibition-${room}-${revision}"`;
    if (matchesETag(etag, tag)) {
      return new Response(null, { status: 304, headers: { ETag: tag, 'Cache-Control': 'no-store' } });
    }
    const drawings = this.sql.exec(`
      SELECT id, theme, template, color, strokes, message, artistName, status FROM drawings
      WHERE theme = ? AND status = 'published' ORDER BY ordinal
    `, theme).toArray().map((row) => ({ ...row, strokes: JSON.parse(row.strokes) }));
    return renderJson({ room, theme, revision, drawings, cloud: true }, 200, { ETag: tag });
  }

  #update(meta, change) {
    const next = { ...meta, version: meta.version + 1 };
    this.ctx.storage.transactionSync(() => {
      change(next);
      this.ctx.storage.kv.put('room', next);
    });
    return next;
  }

  #submit(meta, drawing) {
    const { theme, template, color, strokes, message, artistName, requestId } = drawing;
    if (requestId) {
      const [duplicate] = this.sql.exec('SELECT id, status FROM drawings WHERE requestId = ?', requestId).toArray();
      if (duplicate) return renderJson(duplicate);
    }
    if (theme !== meta.theme) {
      throw new HttpError(409, '전시 장면이 바뀌었어요. 새 장면에서 작품을 보내 주세요.');
    }
    const { total } = this.sql.exec('SELECT COUNT(*) AS total FROM drawings WHERE theme = ?', theme).one();
    if (total >= MAX_DRAWINGS) {
      throw new HttpError(429, '이 장면에 작품이 가득 찼어요. 선생님께 알려 주세요.');
    }

    const id = crypto.randomUUID();
    const status = meta.review ? 'pending' : 'published';
    this.#update(meta, () => {
      this.sql.exec(
        `INSERT INTO drawings (id, requestId, theme, template, color, strokes, message, artistName, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, requestId ?? null, theme, template, color, JSON.stringify(strokes), message, artistName, status,
      );
    });
    return renderJson({ id, status }, 201);
  }

  #moderate(meta, { id, action }) {
    if (typeof id !== 'string' || !['publish', 'remove'].includes(action)) {
      throw new HttpError(422, '보낸 내용을 확인해 주세요.');
    }
    const [entry] = this.sql.exec('SELECT status FROM drawings WHERE id = ?', id).toArray();
    if (!entry) throw new HttpError(404, '작품을 찾을 수 없습니다.');
    if (action === 'publish' && entry.status === 'published') return meta;
    return this.#update(meta, () => {
      if (action === 'publish') this.sql.exec("UPDATE drawings SET status = 'published' WHERE id = ?", id);
      else this.sql.exec('DELETE FROM drawings WHERE id = ?', id);
    });
  }

  async fetch(request) {
    const pathname = new URL(request.url).pathname;
    const room = request.headers.get('X-Gallery-Room');
    const origin = request.headers.get('X-Gallery-Origin');
    const ownerHash = request.headers.get('X-Gallery-Owner');
    try {
      // Read metadata after the last await so requests cannot share a stale revision.
      const body = request.method === 'POST' ? await request.json() : undefined;
      let meta = this.meta;

      if (pathname === '/start') {
        if (meta) throw new HttpError(409, '다른 수업 번호로 다시 시도해 주세요.');
        this.#initialize(ownerHash);
        return this.#hostSnapshot(this.meta, room, origin, undefined, 201);
      }
      if (['/room', '/exhibition', '/village/info', '/draw'].includes(pathname)) {
        if (!meta) throw roomNotFound();
        if (pathname === '/room') {
          return renderJson({
            theme: meta.theme, review: meta.review, revision: meta.version, cloud: true,
            villageUrl: villageUrl(origin, room),
          });
        }
        if (pathname === '/exhibition') {
          return this.#exhibitionSnapshot(meta, room, request.headers.get('If-None-Match'));
        }
        if (pathname === '/village/info') return renderJson({ theme: meta.theme, solo: true });
        return this.#submit(meta, body);
      }

      if (!meta || !compareDigest(meta.ownerHash, ownerHash)) throw needsClass();
      if (pathname === '/owner') return new Response(null, { status: 204 });
      if (pathname === '/host') {
        return this.#hostSnapshot(meta, room, origin, request.headers.get('If-None-Match'));
      }
      if (pathname === '/host/theme' && knownTheme(body.theme)) {
        if (meta.theme !== body.theme) meta = this.#update(meta, (next) => { next.theme = body.theme; });
      } else if (pathname === '/host/review' && typeof body.review === 'boolean') {
        if (meta.review !== body.review) meta = this.#update(meta, (next) => { next.review = body.review; });
      } else if (pathname === '/host/drawing') {
        meta = this.#moderate(meta, body);
      } else {
        throw new HttpError(422, '보낸 내용을 확인해 주세요.');
      }
      return this.#hostSnapshot(meta, room, origin);
    } catch (error) {
      return errorResponse(error);
    }
  }
}
