import { DurableObject } from 'cloudflare:workers';
import QRCode from 'qrcode/lib/browser.js';
import { DEFAULT_THEME } from './public/themes.js';
import {
  bodyLimitError, cleanDrawing, HttpError, knownTheme, makeRoomCode, MAX_BODY, MAX_DRAWINGS,
  parsePayload, requireArtworkMessage, ROOM_CODE, validatePost,
} from './lib/gallery.mjs';
import { cleanChat } from './lib/village-text.mjs';
import { bearerToken, createVillagePresence } from './lib/village-presence.mjs';

const OWNER_COOKIE = '__Host-gallery-owner';
const OWNER_MAX_AGE = 365 * 24 * 60 * 60;
const OWNER_PATTERN = /^([A-Z2-9]{8})\.([0-9a-f]{64})$/;
const VILLAGE_CLIENT_PATTERN = /^[0-9a-f]{32}$/;
const VILLAGE_READS = new Set(['info', 'state', 'history', 'changes']);
const VILLAGE_WRITES = new Set(['join', 'move', 'action', 'chat', 'leave', 'gift', 'comment']);
const HISTORY_PAGE_SIZE = 30;
const REACTION_REQUEST_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const VILLAGE_GIFTS = ['chocolate', 'candy'];
const COMMENT_INTERVAL_MS = 1_500;
const STARTING_GIFTS = 5;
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
  if (error instanceof HttpError) {
    return renderJson({ error: error.message, penaltyUntil: error.penaltyUntil, serverNow: error.serverNow }, error.status);
  }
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
  if (options.guestHash) headers.set('X-Gallery-Guest', options.guestHash);
  if (options.token) headers.set('Authorization', 'Bearer ' + options.token);
  if (options.etag) headers.set('If-None-Match', options.etag);
  if (options.body) headers.set('Content-Type', 'application/json');

  const request = new Request(`https://gallery-object.internal${pathname}`, {
    method: options.body ? 'POST' : 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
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

async function villageApi(request, env, ctx, url) {
  const room = url.searchParams.get('room');
  if (!room || !ROOM_CODE.test(room)) throw roomNotFound();
  const operation = url.pathname.slice('/api/village/'.length);
  const read = request.method === 'GET' && VILLAGE_READS.has(operation);
  if (!read && !(request.method === 'POST' && VILLAGE_WRITES.has(operation))) {
    throw new HttpError(404, '마을 화면을 찾을 수 없어요.');
  }

  const reaction = operation === 'gift' || operation === 'comment';
  const options = {};
  if (!read) options.body = await readJson(request, url);
  const legacyReaction = reaction && !request.headers.has('Authorization');
  if (operation === 'join' || operation === 'info' || legacyReaction) {
    const client = operation === 'join' ? options.body.clientId : request.headers.get('X-Village-Client');
    if (client != null || operation !== 'info') {
      if (typeof client !== 'string' || !VILLAGE_CLIENT_PATTERN.test(client)) {
        throw new HttpError(422, '브라우저 참가 정보를 다시 불러와 주세요.');
      }
      options.guestHash = await digest(client);
      if (operation === 'join') options.body.clientId = options.guestHash;
    }
  } else {
    options.token = bearerToken(request.headers.get('Authorization'));
  }
  if (reaction || operation === 'chat' || operation === 'join') {
    const address = request.headers.get('CF-Connecting-IP') || 'local';
    const { success } = await env.VILLAGE_REACTION_LIMIT.limit({ key: room + ':' + operation + ':' + address });
    if (!success) throw new HttpError(429, '요청이 많아요. 잠시 뒤 다시 시도해 주세요.');
  }

  const query = new URLSearchParams();
  for (const key of ['theme', 'before', 'since']) {
    if (url.searchParams.has(key)) query.set(key, url.searchParams.get(key));
  }
  if (operation === 'changes') options.signal = request.signal;
  return roomCall(ctx, room, url.origin, '/village/' + operation + '?' + query, options);
}

async function api(request, env, ctx, url) {
  const { method } = request;
  const { pathname, searchParams, origin } = url;
  if (method === 'POST' && pathname === '/api/host/start') return startClass(request, env, ctx, url);

  if (pathname.startsWith('/api/village/')) return villageApi(request, env, ctx, url);

  if ((method === 'GET' && ['/api/room', '/api/exhibition'].includes(pathname)) ||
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
  #artWaiters = new Map();

  constructor(ctx, env) {
    super(ctx, env);
    this.presence = createVillagePresence({
      clientPattern: /^[0-9a-f]{64}$/,
      now: Date.now,
      giftBalance: (key) => this.#giftsRemaining(key),
      artRevision: () => this.meta.version,
      recordChat: (message) => this.#recordChat(message),
    });
    const { storage } = ctx;
    if (!storage.kv.get('room')) return;
    if (!storage.kv.get('drawingsSchema')) {
      storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE drawings ADD COLUMN artistName TEXT NOT NULL DEFAULT ''");
        storage.kv.put('drawingsSchema', 1);
      });
    }
    if (!storage.kv.get('villageReactionSchema')) storage.transactionSync(() => this.#createReactionTable());
    if (!storage.kv.get('villageChatSchema')) storage.transactionSync(() => this.#createChatTable());
  }

  get sql() {
    return this.ctx.storage.sql;
  }

  get meta() {
    return this.ctx.storage.kv.get('room');
  }

  #createReactionTable() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS village_reactions (
        ordinal INTEGER PRIMARY KEY,
        guestHash TEXT NOT NULL,
        requestId TEXT NOT NULL,
        drawingId TEXT,
        kind TEXT NOT NULL CHECK (kind IN ('chocolate', 'candy', 'comment')),
        commentId TEXT,
        text TEXT,
        sentAt INTEGER,
        UNIQUE (guestHash, requestId)
      );
      CREATE INDEX IF NOT EXISTS village_reactions_drawing ON village_reactions(drawingId);
      CREATE INDEX IF NOT EXISTS village_reactions_guest_kind ON village_reactions(guestHash, kind, sentAt);
    `);
    this.ctx.storage.kv.put('villageReactionSchema', 1);
  }

  #createChatTable() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS village_chat (
        messageId INTEGER PRIMARY KEY,
        theme TEXT NOT NULL,
        id TEXT NOT NULL,
        variant INTEGER NOT NULL,
        senderKey TEXT NOT NULL,
        recipientKey TEXT,
        targetId TEXT,
        channel TEXT NOT NULL CHECK (channel IN ('direct', 'all')),
        text TEXT NOT NULL,
        sentAt INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS village_chat_public ON village_chat(theme, messageId) WHERE channel = 'all';
      CREATE INDEX IF NOT EXISTS village_chat_sender ON village_chat(theme, senderKey, messageId);
      CREATE INDEX IF NOT EXISTS village_chat_recipient ON village_chat(theme, recipientKey, messageId);
    `);
    this.ctx.storage.kv.put('villageChatSchema', 1);
  }

  #recordChat({ theme, id, variant, senderKey, recipientKey, targetId, channel, text, sentAt }) {
    return this.sql.exec(
      `INSERT INTO village_chat (theme, id, variant, senderKey, recipientKey, targetId, channel, text, sentAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING messageId`,
      theme, id, variant, senderKey, recipientKey ?? null, targetId ?? null, channel, text, sentAt,
    ).one().messageId;
  }

  #history(theme, key, before) {
    const cursor = before === null ? Number.MAX_SAFE_INTEGER : Number(before);
    if (!Number.isSafeInteger(cursor) || cursor <= 0) throw new HttpError(422, '이전 대화 위치를 다시 확인해 주세요.');
    const rows = this.sql.exec(
      `SELECT messageId, id, variant, targetId, channel, text, sentAt, senderKey = ? AS mine
       FROM village_chat WHERE theme = ? AND messageId < ? AND (channel = 'all' OR senderKey = ? OR recipientKey = ?)
       ORDER BY messageId DESC LIMIT ?`, key, theme, cursor, key, key, HISTORY_PAGE_SIZE + 1,
    ).toArray();
    const more = rows.length > HISTORY_PAGE_SIZE;
    if (more) rows.pop();
    const messages = rows.reverse().map(({ targetId, mine, ...row }) => ({
      ...row, mine: Boolean(mine), ...(targetId ? { targetId } : {}),
    }));
    return renderJson({ messages, nextBefore: more ? messages[0].messageId : null });
  }

  async #waitForArtwork(token, since, revision, signal) {
    const previous = Number(since);
    if (since === null || !Number.isSafeInteger(previous) || previous < 0) {
      throw new HttpError(422, '전시 상태를 다시 확인해 주세요.');
    }
    if (previous !== revision || signal.aborted) return renderJson({ revision });
    // One outstanding wait per seat. Reading the version and registering happen in the same turn.
    if (this.#artWaiters.has(token)) throw new HttpError(429, '작품 변화를 기다리고 있어요.');
    const next = await new Promise((resolve) => {
      const finish = (version) => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        this.#artWaiters.delete(token);
        resolve(version);
      };
      const cancel = () => finish(revision);
      const timeout = setTimeout(cancel, 12_000);
      this.#artWaiters.set(token, finish);
      signal.addEventListener('abort', cancel, { once: true });
    });
    return renderJson({ revision: next });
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
      this.#createReactionTable();
      this.#createChatTable();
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
    const appreciationByDrawing = this.#appreciations(theme);
    const drawings = this.sql.exec(`
      SELECT id, theme, template, color, strokes, message, artistName, status FROM drawings
      WHERE theme = ? AND status = 'published' ORDER BY ordinal
    `, theme).toArray().map((row) => {
      const drawing = { ...row, strokes: JSON.parse(row.strokes) };
      const appreciation = appreciationByDrawing.get(row.id);
      if (appreciation) drawing.appreciation = appreciation;
      return drawing;
    });
    return renderJson({ room, theme, revision, drawings, cloud: true }, 200, { ETag: tag });
  }

  #appreciations(theme, drawingId = null) {
    const results = new Map();
    const rows = this.sql.exec(`
      SELECT drawingId, kind, commentId, text, sentAt FROM village_reactions
      JOIN drawings ON drawings.id = village_reactions.drawingId
      WHERE theme = ? AND status = 'published' AND (? IS NULL OR drawingId = ?) ORDER BY village_reactions.ordinal
    `, theme, drawingId, drawingId);
    for (const row of rows) {
      if (!results.has(row.drawingId)) results.set(row.drawingId, { giftCount: 0, gifts: {}, comments: [] });
      const result = results.get(row.drawingId);
      if (row.kind === 'comment') result.comments.push({ id: row.commentId, text: row.text, sentAt: row.sentAt });
      else {
        result.gifts[row.kind] = (result.gifts[row.kind] ?? 0) + 1;
        result.giftCount += 1;
      }
    }
    return results;
  }

  #giftsRemaining(guestHash) {
    const { spent } = this.sql.exec(
      "SELECT COUNT(*) AS spent FROM village_reactions WHERE guestHash = ? AND kind <> 'comment'", guestHash,
    ).one();
    return STARTING_GIFTS - spent;
  }

  #react(meta, guestHash, body, isComment, session) {
    const { theme, drawingId, requestId } = body;
    const kind = isComment ? 'comment' : body.gift;
    if (!isComment && !VILLAGE_GIFTS.includes(kind)) throw new HttpError(422, '보낼 선물을 골라 주세요.');
    if (typeof drawingId !== 'string' || drawingId.length > 36 ||
        typeof requestId !== 'string' || !REACTION_REQUEST_PATTERN.test(requestId)) {
      throw new HttpError(422, '작품 반응을 보내는 정보를 다시 확인해 주세요.');
    }
    if (theme !== meta.theme) throw new HttpError(409, '전시 장면이 바뀌었어요. 마을에 다시 들어와 주세요.');
    const [drawing] = this.sql.exec(
      "SELECT id FROM drawings WHERE id = ? AND theme = ? AND status = 'published'", drawingId, theme,
    ).toArray();
    if (!drawing) throw new HttpError(404, '이 마을에 전시 중인 작품을 골라 주세요.');

    const comment = isComment ? cleanChat(body.text) : null;
    if (comment?.blocked && !session) throw new HttpError(422, '친구에게 전할 따뜻한 말로 다시 써 주세요.');
    const text = comment?.text ?? null;
    const [receipt] = this.sql.exec(
      'SELECT drawingId, kind, text FROM village_reactions WHERE guestHash = ? AND requestId = ?', guestHash, requestId,
    ).toArray();
    let remaining = this.#giftsRemaining(guestHash);
    let presence;
    if (receipt) {
      if (receipt.drawingId !== drawingId || receipt.kind !== kind || receipt.text !== text) {
        throw new HttpError(409, '이미 처리된 요청이에요. 보내기 버튼을 다시 눌러 주세요.');
      }
    } else {
      session?.requireWrite();
      if (!isComment && remaining <= 0) return renderJson({ error: '남은 선물이 없어요.', giftsRemaining: 0 }, 409);
      const now = Date.now();
      if (isComment) {
        session?.checkComment(body.text);
        const [last] = this.sql.exec(
          "SELECT sentAt FROM village_reactions WHERE guestHash = ? AND kind = 'comment' ORDER BY sentAt DESC LIMIT 1", guestHash,
        ).toArray();
        if (last && now - last.sentAt < COMMENT_INTERVAL_MS) throw new HttpError(429, '잠시 뒤에 다음 댓글을 써 주세요.');
      }
      meta = this.#update(meta, () => this.sql.exec(
        `INSERT INTO village_reactions (guestHash, requestId, drawingId, kind, commentId, text, sentAt)
         VALUES (?, ?, ?, ?, ?, ?, ?)`, guestHash, requestId, drawingId, kind,
        isComment ? crypto.randomUUID() : null, text, isComment ? now : null,
      ));
      if (isComment) session?.commitComment();
      else {
        remaining -= 1;
        presence = session?.placeGift(kind);
      }
    }
    const appreciation = this.#appreciations(theme, drawingId).get(drawingId);
    return renderJson({ drawingId, revision: meta.version, giftsRemaining: remaining, appreciation, presence });
  }

  #update(meta, change) {
    const next = { ...meta, version: meta.version + 1 };
    this.ctx.storage.transactionSync(() => {
      change(next);
      this.ctx.storage.kv.put('room', next);
    });
    for (const notify of this.#artWaiters.values()) notify(next.version);
    return next;
  }

  #submit(meta, drawing) {
    const { theme, template, color, strokes, message, artistName, requestId } = drawing;
    if (requestId) {
      const [duplicate] = this.sql.exec('SELECT id, status FROM drawings WHERE requestId = ?', requestId).toArray();
      if (duplicate) return renderJson(duplicate);
    }
    requireArtworkMessage(message);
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
    if (typeof id !== 'string' || !['publish', 'unpublish', 'remove'].includes(action)) {
      throw new HttpError(422, '보낸 내용을 확인해 주세요.');
    }
    const [entry] = this.sql.exec('SELECT status FROM drawings WHERE id = ?', id).toArray();
    if (!entry) throw new HttpError(404, '작품을 찾을 수 없습니다.');
    if (action !== 'remove') {
      const status = action === 'publish' ? 'published' : 'pending';
      if (entry.status === status) return meta;
      return this.#update(meta, () => this.sql.exec('UPDATE drawings SET status = ? WHERE id = ?', status, id));
    }
    return this.#update(meta, () => {
      this.sql.exec("DELETE FROM village_reactions WHERE drawingId = ? AND kind = 'comment'", id);
      this.sql.exec('UPDATE village_reactions SET drawingId = NULL WHERE drawingId = ?', id);
      this.sql.exec('DELETE FROM drawings WHERE id = ?', id);
    });
  }

  #village(request, url, meta, body, guestHash) {
    const operation = url.pathname.slice('/village/'.length);
    if (operation === 'info') {
      const info = this.presence.info(meta.theme);
      if (guestHash) info.giftsRemaining = this.#giftsRemaining(guestHash);
      return renderJson({ ...info, cloud: true });
    }
    const theme = body?.theme ?? url.searchParams.get('theme');
    const reaction = operation === 'gift' || operation === 'comment';
    if (theme !== meta.theme && operation !== 'leave') {
      throw new HttpError(reaction || operation === 'join' ? 409 : 404, '전시 주제가 바뀌었어요. 마을에 다시 들어와 주세요.');
    }
    if (operation === 'join') return renderJson(this.presence.join(body));
    if (reaction && guestHash) return this.#react(meta, guestHash, body, operation === 'comment');
    const token = bearerToken(request.headers.get('Authorization'));
    switch (operation) {
      case 'gift':
      case 'comment': {
        const session = this.presence.appreciationSession(theme, token);
        return this.#react(meta, session.clientId, body, operation === 'comment', session);
      }
      case 'history': {
        const session = this.presence.appreciationSession(theme, token);
        return this.#history(theme, session.clientId, url.searchParams.get('before'));
      }
      case 'changes':
        this.presence.appreciationSession(theme, token);
        return this.#waitForArtwork(token, url.searchParams.get('since'), meta.version, request.signal);
      case 'state': return renderJson(this.presence.state(theme, token));
      case 'move': return renderJson(this.presence.move(body, token));
      case 'action': return renderJson(this.presence.action(body, token));
      case 'chat': return renderJson(this.presence.chat(body, token));
      case 'leave':
        this.presence.leave(body, token);
        this.#artWaiters.get(token)?.(meta.version);
        return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
      default: throw new HttpError(404, '마을 화면을 찾을 수 없어요.');
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const { pathname } = url;
    const room = request.headers.get('X-Gallery-Room');
    const origin = request.headers.get('X-Gallery-Origin');
    const ownerHash = request.headers.get('X-Gallery-Owner');
    const guestHash = request.headers.get('X-Gallery-Guest');
    try {
      // Read metadata after the last await so requests cannot share a stale revision.
      const body = request.method === 'POST' ? await request.json() : undefined;
      let meta = this.meta;

      if (pathname === '/start') {
        if (meta) throw new HttpError(409, '다른 수업 번호로 다시 시도해 주세요.');
        this.#initialize(ownerHash);
        return this.#hostSnapshot(this.meta, room, origin, undefined, 201);
      }
      if (pathname.startsWith('/village/')) {
        if (!meta) throw roomNotFound();
        return await this.#village(request, url, meta, body, guestHash);
      }
      if (['/room', '/exhibition', '/draw'].includes(pathname)) {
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
