import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { DEFAULT_THEME } from './public/themes.js';
import {
  bodyLimitError, cleanDrawing, HttpError, knownTheme, makeRoomCode, MAX_BODY, MAX_DRAWINGS, parsePayload, ROOM_CODE,
  requireArtworkMessage, validatePost,
} from './lib/gallery.mjs';
import { bearerToken, createVillagePresence } from './lib/village-presence.mjs';
import { requireVillageLan, villageLanAddress } from './lib/village-lan.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = resolve(ROOT, process.env.GALLERY_DATA_FILE || 'data/state.json');
const PORT = Number(process.env.PORT || 4183);
const BIND_ADDRESS = process.env.GALLERY_BIND || '0.0.0.0';
const FILE_TYPES = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  woff2: 'font/woff2',
  glb: 'model/gltf-binary',
  mp3: 'audio/mpeg',
};
const connections = new Set();
const STARTING_GIFTS = 5;
const GIFT_KINDS = ['star', 'flower', 'heart', 'chocolate', 'candy'];
const APPRECIATION_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const EMPTY_GIFTS = { star: 0, flower: 0, heart: 0 };
const EMPTY_APPRECIATION = { giftCount: 0, gifts: EMPTY_GIFTS, comments: [] };
const EMPTY_APPRECIATION_STORE = { wallets: {}, artworks: {} };
const HISTORY_PAGE_SIZE = 30;
const villagePresence = createVillagePresence({ giftBalance, recordChat, artRevision: () => state.revision });

function classroomAddress() {
  if (process.env.LAN_HOST) {
    const value = process.env.LAN_HOST;
    if (isIP(value) === 6) return `[${value}]`;
    if (/^[\w.-]+$/.test(value)) return value;
    throw new Error('LAN_HOST에는 교실망 IP 또는 호스트 이름만 써 주세요.');
  }

  const privateAddress = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  const addresses = Object.entries(networkInterfaces())
    .filter(([name]) => !/^(utun|tun|tap|tailscale|docker|br-)/i.test(name))
    .flatMap(([, list]) => list)
    .filter(({ family, internal }) => !internal && family === 'IPv4')
    .map(({ address }) => address);
  return addresses.find((address) => privateAddress.test(address)) || addresses[0] || 'localhost';
}

function persist(next) {
  mkdirSync(dirname(DATA_FILE), { recursive: true });
  const temporary = `${DATA_FILE}.${process.pid}.next`;
  try {
    writeFileSync(temporary, JSON.stringify(next), { mode: 0o600 });
    renameSync(temporary, DATA_FILE);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // The temporary file may not have been created.
    }
    throw error;
  }
}

function loadState() {
  try {
    const stored = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
    if (!ROOM_CODE.test(stored.room) || !knownTheme(stored.theme) ||
        typeof stored.review !== 'boolean' || !Array.isArray(stored.drawings)) {
      throw new Error('저장된 그림전 상태를 읽을 수 없습니다.');
    }
    const revision = Number.isSafeInteger(stored.revision) && stored.revision >= 0 ? stored.revision : 0;
    return { ...stored, revision };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const fresh = { room: makeRoomCode(randomBytes(8)), theme: DEFAULT_THEME, review: true, drawings: [], revision: 0 };
    persist(fresh);
    return fresh;
  }
}

let state = loadState();
const LAN_HOST = classroomAddress();
const joinUrl = `http://${LAN_HOST}:${PORT}/draw?room=${state.room}`;
const villageHost = villageLanAddress(LAN_HOST, BIND_ADDRESS);
const villageUrl = villageHost ? `http://${villageHost}:${PORT}/village?room=${state.room}` : null;

function giftBalance(clientId) {
  return state.appreciationStore?.wallets[clientId]?.remaining ?? STARTING_GIFTS;
}

function recordChat(entry) {
  const history = state.villageChat ?? [];
  const messageId = history.length + 1;
  const next = { ...state, villageChat: [...history, { ...entry, messageId }] };
  persist(next);
  state = next;
  return messageId;
}

function chatHistory(theme, token, cursor) {
  const { clientId } = villagePresence.appreciationSession(theme, token);
  const history = state.villageChat ?? [];
  const before = cursor === null ? history.length + 1 : Number(cursor);
  if (!Number.isSafeInteger(before) || before < 1 || (cursor !== null && !/^\d+$/.test(cursor))) {
    throw new HttpError(422, '이전 대화 위치를 다시 확인해 주세요.');
  }
  const newestFirst = [];
  for (let index = Math.min(history.length, before - 1) - 1; index >= 0; index--) {
    const entry = history[index];
    if (entry.theme !== theme) continue;
    const { senderKey, recipientKey, theme: savedTheme, ...message } = entry;
    const mine = senderKey === clientId;
    if (message.channel !== 'all' && !mine && recipientKey !== clientId) continue;
    if (newestFirst.length === HISTORY_PAGE_SIZE) {
      return { nextBefore: newestFirst.at(-1).messageId, messages: newestFirst.reverse() };
    }
    newestFirst.push({ ...message, mine });
  }
  return { messages: newestFirst.reverse(), nextBefore: null };
}

function appreciationFor(drawingId) {
  const saved = state.appreciationStore?.artworks[drawingId];
  if (!saved) return EMPTY_APPRECIATION;
  const gifts = { ...EMPTY_GIFTS, ...saved.gifts };
  return {
    giftCount: GIFT_KINDS.reduce((total, kind) => total + (gifts[kind] ?? 0), 0),
    gifts,
    comments: saved.comments.map(({ id, text, sentAt }) => ({ id, text, sentAt })),
  };
}

function hostState() {
  const { appreciationStore, villageChat, ...roomState } = state;
  return {
    ...roomState,
    joinUrl,
    villageUrl,
    drawings: state.drawings.map(({ requestId, ...drawing }) => drawing.status === 'published'
      ? { ...drawing, appreciation: appreciationFor(drawing.id) }
      : drawing),
  };
}

function classroomState() {
  return { theme: state.theme, review: state.review, revision: state.revision, villageUrl };
}

function sendRoomExhibition(req, res, url) {
  const exhibition = url.pathname === '/api/exhibition';
  const theme = exhibition ? state.theme : url.searchParams.get('theme') ?? state.theme;
  if (!knownTheme(theme)) throw new HttpError(422, '작품을 볼 마을을 골라 주세요.');
  const etag = exhibition
    ? `"exhibition-${state.room}-${state.revision}-${theme}"`
    : `"room-${state.revision}-${theme}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { 'Cache-Control': 'no-store', ETag: etag });
    return res.end();
  }
  const drawings = state.drawings
    .filter((drawing) => drawing.theme === theme && drawing.status === 'published')
    .map(({ id, theme, template, color, strokes, message, artistName, status }) => ({
      id, theme, template, color, strokes, message, artistName, status, appreciation: appreciationFor(id),
    }));
  res.setHeader('ETag', etag);
  const context = exhibition ? { room: state.room, theme, revision: state.revision, cloud: false } : classroomState();
  return sendJson(res, { ...context, drawings });
}

function appreciationResponse(drawingId, clientId) {
  return {
    drawingId,
    revision: state.revision,
    giftsRemaining: giftBalance(clientId),
    appreciation: appreciationFor(drawingId),
  };
}

function addAppreciation(kind, body, token) {
  const { theme, drawingId, requestId } = body;
  const session = villagePresence.appreciationSession(theme, token);
  const { clientId } = session;
  const drawing = state.drawings.find(({ id, theme: artworkTheme, status }) =>
    id === drawingId && artworkTheme === theme && status === 'published');
  if (!drawing) throw new HttpError(404, '이 마을에 전시 중인 작품을 골라 주세요.');
  if (typeof requestId !== 'string' || !APPRECIATION_REQUEST_ID.test(requestId)) {
    throw new HttpError(422, '작품 반응을 보내는 정보를 다시 확인해 주세요.');
  }

  const value = kind === 'gift' ? body.gift : body.text;
  if (kind === 'gift' && !GIFT_KINDS.includes(value)) throw new HttpError(422, '보낼 선물을 골라 주세요.');
  if (kind === 'comment' && typeof value !== 'string') throw new HttpError(422, '칭찬할 말을 적어 주세요.');
  const signature = createHash('sha256').update(JSON.stringify([kind, drawing.id, value])).digest('base64url');
  const store = state.appreciationStore ?? EMPTY_APPRECIATION_STORE;
  const wallet = store.wallets[clientId] ?? { remaining: STARTING_GIFTS, receipts: {} };
  if (Object.hasOwn(wallet.receipts, requestId)) {
    if (wallet.receipts[requestId] !== signature) {
      throw new HttpError(409, '이미 처리된 요청이에요. 보내기 버튼을 다시 눌러 주세요.');
    }
    return appreciationResponse(drawing.id, clientId);
  }

  session.requireWrite();
  const artwork = store.artworks[drawing.id] ?? EMPTY_APPRECIATION;
  const nextArtwork = { gifts: artwork.gifts, comments: artwork.comments };
  const nextWallet = { remaining: wallet.remaining, receipts: { ...wallet.receipts, [requestId]: signature } };
  if (kind === 'gift') {
    if (wallet.remaining <= 0) throw new HttpError(409, '남은 선물이 없어요. 작품에는 칭찬 댓글을 남길 수 있어요.');
    nextWallet.remaining -= 1;
    nextArtwork.gifts = { ...artwork.gifts, [value]: (artwork.gifts?.[value] ?? 0) + 1 };
  } else {
    const text = session.checkComment(value);
    nextArtwork.comments = [...artwork.comments, { id: randomUUID(), text, sentAt: Date.now() }];
  }

  save({
    ...state,
    appreciationStore: {
      wallets: { ...store.wallets, [clientId]: nextWallet },
      artworks: { ...store.artworks, [drawing.id]: nextArtwork },
    },
  });
  if (kind === 'comment') session.commitComment();
  if (kind === 'gift' && (value === 'chocolate' || value === 'candy')) {
    return { ...appreciationResponse(drawing.id, clientId), presence: session.placeGift(value) };
  }
  return appreciationResponse(drawing.id, clientId);
}

function isHost(req) {
  const localAddress = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  return localAddress && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || '');
}

function requireHost(req) {
  if (!isHost(req)) throw new HttpError(403, '교사용 화면은 서버가 실행 중인 컴퓨터에서 열어 주세요.');
}

function requireRoom(url) {
  if (url.searchParams.get('room') !== state.room) {
    throw new HttpError(404, '참여 링크가 달라요. 전시 화면의 QR을 다시 찍어 주세요.');
  }
}

function sendJson(res, body, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const { origin, host, 'content-type': contentType } = req.headers;
  try {
    validatePost({
      origin,
      expectedOrigin: `http://${host}`,
      fetchSite: req.headers['sec-fetch-site'],
      contentType,
      contentLength: req.headers['content-length'],
    });
  } catch (error) {
    req.resume();
    throw error;
  }

  // Keep the request open long enough to reply even when a chunked body exceeds the limit.
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > MAX_BODY) {
      req.resume();
      throw bodyLimitError();
    }
    chunks.push(chunk);
  }
  return parsePayload(Buffer.concat(chunks).toString('utf8'));
}

function sendEvent(connection, event) {
  if (connection.blocked) {
    // Room events are full snapshots. Keep only the newest snapshot during backpressure.
    if (event.startsWith('data:')) connection.latest = event;
    return;
  }
  if (!connection.res.write(event)) connection.blocked = true;
}

function openEvents(res, host) {
  if (connections.size >= 140 || (host && [...connections].filter((client) => client.host).length >= 12)) {
    throw new HttpError(503, '현재 접속이 많아요. 잠시 뒤 다시 시도해 주세요.');
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });

  const connection = { host, res, blocked: false, latest: null };
  connections.add(connection);
  res.on('close', () => connections.delete(connection));
  res.on('drain', () => {
    connection.blocked = false;
    if (connection.latest) {
      const latest = connection.latest;
      connection.latest = null;
      sendEvent(connection, latest);
    }
  });
  sendEvent(connection, `data: ${JSON.stringify(host ? hostState() : classroomState())}\n\n`);
}

function save(next) {
  next.revision = state.revision + 1;
  persist(next);
  state = next;
  const teacherEvent = `data: ${JSON.stringify(hostState())}\n\n`;
  const studentEvent = `data: ${JSON.stringify(classroomState())}\n\n`;
  for (const connection of connections) {
    sendEvent(connection, connection.host ? teacherEvent : studentEvent);
  }
}

function sendStatic(req, res, pathname) {
  if (pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (pathname === '/' && !isHost(req)) {
    res.writeHead(302, { Location: '/draw', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  const villagePage = pathname === '/village' || pathname === '/village/';
  const villageAsset = pathname === '/village.js' || pathname === '/village.css';
  if (villagePage || villageAsset) requireVillageLan(req);
  const page = pathname === '/' || pathname === '/draw' || villagePage;
  const asset = /^(?:\/(?:style\.css|music\.css|app\.js|music\.js|music-library\.js|art\.js|drawing-rules\.js|themes\.js|village-characters\.js|village-navigation\.js|favicon\.png)|\/(?:art|fonts)\/[a-z0-9_-]+\.(?:png|jpg|webp|woff2))$/;
  const exhibitAsset = /^\/exhibit-3d\/(?:runtime\/exhibit\.js|assets\/(?:christmas-v[12]|halloween-v1|chuseok-v1|hangeul-v1)\.glb|characters\/(?:christmas|halloween|chuseok|hangeul)-v1\.glb)$/.test(pathname);
  const musicAsset = /^\/music\/(?:christmas|halloween|chuseok|hangeul)-0[1-4]\.mp3$/.test(pathname);
  if (!page && !exhibitAsset && !villageAsset && !musicAsset && !asset.test(pathname)) {
    throw new HttpError(404, '화면을 찾을 수 없어요.');
  }
  const filename = resolve(ROOT, 'public', villagePage ? 'village.html' : page ? 'index.html' : pathname.slice(1));
  let info;
  try {
    info = statSync(filename);
  } catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, '화면을 찾을 수 없어요.');
    throw error;
  }
  if (!info.isFile()) throw new HttpError(404, '화면을 찾을 수 없어요.');

  res.writeHead(200, {
    'Content-Type': FILE_TYPES[filename.split('.').pop()],
    'Content-Length': info.size,
    'Cache-Control': page ? 'no-store' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(filename);
  stream.once('error', () => res.destroy());
  res.once('close', () => stream.destroy());
  stream.pipe(res);
}

async function handleVillage(req, res, url) {
  requireVillageLan(req);
  requireRoom(url);
  const { pathname, searchParams } = url;

  if (req.method === 'GET' && pathname === '/api/village/info') {
    return sendJson(res, villagePresence.info(state.theme));
  }
  if (req.method === 'GET' && pathname === '/api/village/state') {
    return sendJson(res, villagePresence.state(searchParams.get('theme'), bearerToken(req.headers.authorization)));
  }
  if (req.method === 'GET' && pathname === '/api/village/history') {
    return sendJson(res, chatHistory(searchParams.get('theme'), bearerToken(req.headers.authorization), searchParams.get('before')));
  }
  if (req.method === 'POST' && pathname === '/api/village/join') {
    return sendJson(res, villagePresence.join(await readJson(req)));
  }
  if (req.method === 'POST' && ['/api/village/comment', '/api/village/gift'].includes(pathname)) {
    const token = bearerToken(req.headers.authorization);
    const body = await readJson(req);
    return sendJson(res, addAppreciation(pathname.endsWith('/gift') ? 'gift' : 'comment', body, token));
  }
  if (req.method === 'POST' && ['/api/village/move', '/api/village/action', '/api/village/chat', '/api/village/leave'].includes(pathname)) {
    const token = bearerToken(req.headers.authorization);
    const body = await readJson(req);
    if (pathname === '/api/village/move') {
      return sendJson(res, villagePresence.move(body, token));
    }
    if (pathname === '/api/village/action') {
      return sendJson(res, villagePresence.action(body, token));
    }
    if (pathname === '/api/village/chat') {
      return sendJson(res, villagePresence.chat(body, token));
    }
    villagePresence.leave(body, token);
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    return res.end();
  }
  throw new HttpError(404, '마을 화면을 찾을 수 없어요.');
}

async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;
  if (pathname.startsWith('/api/village/')) return handleVillage(req, res, url);

  if (req.method === 'GET') {
    if (pathname === '/api/host') {
      requireHost(req);
      return sendJson(res, hostState());
    }
    if (pathname === '/api/room' || pathname === '/api/exhibition') {
      requireRoom(url);
      return sendRoomExhibition(req, res, url);
    }
    if (pathname === '/api/events') {
      const host = !url.searchParams.has('room');
      if (host) requireHost(req);
      else requireRoom(url);
      return openEvents(res, host);
    }
    if (pathname === '/api/qr') {
      requireHost(req);
      const qrUrl = url.searchParams.get('kind') === 'village' ? villageUrl : joinUrl;
      if (!qrUrl) throw new HttpError(503, '교실 Wi-Fi에 연결한 뒤 서버를 다시 열어 주세요.');
      const svg = await QRCode.toString(qrUrl, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 3,
      });
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
      return res.end(svg);
    }
  }

  if (req.method === 'POST') {
    if (pathname === '/api/draw') {
      requireRoom(url);
      const drawing = cleanDrawing(await readJson(req));
      const duplicate = drawing.requestId && state.drawings.find(({ requestId }) => requestId === drawing.requestId);
      if (duplicate) return sendJson(res, { id: duplicate.id, status: duplicate.status });
      requireArtworkMessage(drawing.message);
      if (drawing.theme !== state.theme) {
        throw new HttpError(409, '전시 장면이 바뀌었어요. 새 장면에서 그림을 보내 주세요.');
      }
      if (state.drawings.filter(({ theme }) => theme === drawing.theme).length >= MAX_DRAWINGS) {
        throw new HttpError(429, '이 장면에 그림이 가득 찼어요. 선생님께 알려 주세요.');
      }

      const entry = {
        ...drawing,
        id: randomUUID(),
        status: state.review ? 'pending' : 'published',
      };
      save({ ...state, drawings: [...state.drawings, entry] });
      return sendJson(res, { id: entry.id, status: entry.status }, 201);
    }
    if (pathname.startsWith('/api/host/')) {
      requireHost(req);
      const body = await readJson(req);
      if (pathname === '/api/host/theme' && knownTheme(body.theme)) {
        if (state.theme !== body.theme) save({ ...state, theme: body.theme });
        return sendJson(res, hostState());
      }
      if (pathname === '/api/host/review' && typeof body.review === 'boolean') {
        if (state.review !== body.review) save({ ...state, review: body.review });
        return sendJson(res, hostState());
      }
      if (pathname === '/api/host/drawing' && ['publish', 'unpublish', 'remove'].includes(body.action)) {
        const index = state.drawings.findIndex(({ id }) => id === body.id);
        if (index === -1) throw new HttpError(404, '작품을 찾을 수 없습니다.');
        const drawings = state.drawings.slice();
        const next = { ...state, drawings };
        if (body.action === 'remove') {
          drawings.splice(index, 1);
          if (Object.hasOwn(state.appreciationStore?.artworks ?? {}, body.id)) {
            const artworks = { ...state.appreciationStore.artworks };
            delete artworks[body.id];
            next.appreciationStore = { ...state.appreciationStore, artworks };
          }
        } else {
          const status = body.action === 'publish' ? 'published' : 'pending';
          if (drawings[index].status === status) return sendJson(res, hostState());
          drawings[index] = { ...drawings[index], status };
        }
        save(next);
        return sendJson(res, hostState());
      }
      throw new HttpError(422, '보낸 내용을 확인해 주세요.');
    }
  }

  if (['GET', 'HEAD'].includes(req.method)) return sendStatic(req, res, pathname);
  throw new HttpError(405, '이 요청은 사용할 수 없어요.');
}

const server = createServer({
  requestTimeout: 15_000,
  headersTimeout: 10_000,
}, async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:");
  try {
    await handleRequest(req, res);
  } catch (error) {
    if (res.headersSent || res.destroyed) return res.destroy();
    if (error instanceof HttpError) {
      const penalty = Number.isFinite(error.penaltyUntil) && { penaltyUntil: error.penaltyUntil, serverNow: error.serverNow };
      return sendJson(res, { error: error.message, ...penalty }, error.status);
    }
    console.error(error);
    sendJson(res, { error: '그림전 서버에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.' }, 500);
  }
});

const heartbeat = setInterval(() => {
  for (const connection of connections) sendEvent(connection, ': heartbeat\n\n');
}, 15_000);
heartbeat.unref();

server.listen(PORT, BIND_ADDRESS, () => {
  console.log(`교사용 화면 http://localhost:${PORT}`);
  console.log(`학생 참여 ${joinUrl}`);
  if (villageUrl) console.log(`교실 3D 마을 ${villageUrl}`);
});
