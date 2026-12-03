import { THEMES } from '../public/themes.js';
import { hasArtworkMessage, MAX_POINTS, MAX_STROKES, MAX_PEN_WIDTH, MIN_PEN_WIDTH } from '../public/drawing-rules.js';

export const MAX_BODY = 128 * 1024;
export const MAX_DRAWINGS = 80;
export const ROOM_CODE = /^[A-Z2-9]{8}$/;

const MAX_MESSAGE = 160;
const MAX_ARTIST_NAME = 16;
const REQUEST_ID = /^[a-zA-Z0-9-]{8,64}$/;
const INK_COLOR = /^#[0-9a-f]{6}$/i;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function knownTheme(id) {
  return typeof id === 'string' && Object.hasOwn(THEMES, id);
}

export function makeRoomCode(random) {
  return Array.from(random, (byte) => ROOM_ALPHABET[byte % ROOM_ALPHABET.length]).join('');
}

export function validatePost({ origin, expectedOrigin, fetchSite, contentType, contentLength }) {
  if ((origin && origin !== expectedOrigin) || fetchSite === 'cross-site') {
    throw new HttpError(403, '그림전 화면에서 다시 시도해 주세요.');
  }
  if (!/^application\/json(?:\s*;|$)/i.test(contentType || '')) {
    throw new HttpError(415, '그림전 화면에서 다시 시도해 주세요.');
  }
  if (Number(contentLength) > MAX_BODY) throw bodyLimitError();
}

export function bodyLimitError() {
  return new HttpError(413, '그림이 너무 커요. 획을 조금 줄여 주세요.');
}

export function parsePayload(text) {
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Every malformed JSON body gets the same client error.
  }
  throw new HttpError(400, '보낸 데이터를 읽지 못했어요.');
}

function coordinate(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

export function requireArtworkMessage(message) {
  if (!hasArtworkMessage(message)) throw new HttpError(422, '작품을 보내려면 글을 써 주세요.');
}

export function cleanDrawing({ theme, template, color, strokes, message, artistName, requestId }) {
  const error = () => new HttpError(422, '도안과 색을 확인하고 그림을 다시 보내 주세요.');
  if (!knownTheme(theme) || !THEMES[theme].templates.some(({ id }) => id === template) ||
      !THEMES[theme].colors.includes(color) || !Array.isArray(strokes) ||
      strokes.length > MAX_STROKES ||
      (requestId !== undefined && (typeof requestId !== 'string' || !REQUEST_ID.test(requestId)))) {
    throw error();
  }

  if (message !== undefined && typeof message !== 'string') {
    throw new HttpError(422, '그림과 함께 보낼 글을 확인해 주세요.');
  }
  const cleanMessage = (message ?? '').replace(/\r\n?/g, '\n').trim();
  if ([...cleanMessage].length > MAX_MESSAGE) {
    throw new HttpError(422, '글은 160자까지 쓸 수 있어요.');
  }
  const nameError = () => new HttpError(422, '이름표에는 16자 이내의 별명이나 번호를 써 주세요.');
  if (artistName !== undefined && typeof artistName !== 'string') throw nameError();
  const cleanName = (artistName ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ');
  if ([...cleanName].length > MAX_ARTIST_NAME || /[\p{Cc}\p{Cf}]/u.test(cleanName)) throw nameError();

  let pointCount = 0;
  const cleanStrokes = strokes.map((stroke) => {
    if (!stroke || typeof stroke.color !== 'string' || !INK_COLOR.test(stroke.color) || !Number.isFinite(stroke.width) ||
        stroke.width < MIN_PEN_WIDTH || stroke.width > MAX_PEN_WIDTH || !Array.isArray(stroke.points) || !stroke.points.length) {
      throw error();
    }
    pointCount += stroke.points.length;
    if (pointCount > MAX_POINTS) throw new HttpError(422, '그림이 너무 복잡해요. 획을 조금 줄여 주세요.');
    return {
      color: stroke.color,
      width: stroke.width,
      points: stroke.points.map((point) => {
        if (!Array.isArray(point) || point.length !== 2 || !point.every(coordinate)) throw error();
        return point.map((value) => Math.round(value * 100_000) / 100_000);
      }),
    };
  });
  return { theme, template, color, strokes: cleanStrokes, message: cleanMessage, artistName: cleanName, requestId };
}
