import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { THEMES } from '../public/themes.js';
import { clampToVillage, NAVIGATION, spawnPosition } from '../public/village-navigation.js';
import { HttpError, knownTheme } from './gallery.mjs';

const CAPACITY = 30;
const VARIANTS = Array.from({ length: CAPACITY }, (_, index) => index);
const LEASE_MS = 18_000;
const SUSPEND_MS = 5_000;
const BUBBLE_MS = 9_000;
const CHAT_TTL_MS = 45_000;
const CHAT_INTERVAL_MS = 1_500;
const SHOUT_INTERVAL_MS = 8_000;
const REPEAT_WINDOW_MS = 15_000;
const RAPID_WINDOW_MS = 4_000;
const PENALTY_MS = 60_000;
const TALK_MS = 5_000;
const POSE_MS = { walk: 500, cheer: 1_600, jump: 1_550, place: 1_750 };
const MOVE_SPEED = 4.5;
const MAX_MOVE_CREDIT = 0.95;
const MOVE_EPSILON = 0.0001;
const SPAWN_SPACING = 0.55;
const SPAWN_RADIUS = 0.72;
const CHAT_LENGTH = 60;
const CHAT_LIMIT = 6;
const MAX_THEME_CHAT = CAPACITY * Math.ceil(CHAT_TTL_MS / CHAT_INTERVAL_MS);
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const CLIENT_PATTERN = /^[0-9a-f]{32}$/i;
const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/;
const TUNNEL_DEVICE = /^(utun|tun|tap|tailscale|docker|br-)/i;

const INITIAL = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const MEDIAL = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const FINAL = 'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';

function comparableText(text) {
  const letters = text.normalize('NFKD').toLowerCase().match(/[\p{L}\p{N}]/gu) ?? [];
  return letters.map((letter) => {
    if (letter >= '\u1100' && letter <= '\u1112') return INITIAL[letter.charCodeAt(0) - 0x1100];
    if (letter >= '\u1161' && letter <= '\u1175') return MEDIAL[letter.charCodeAt(0) - 0x1161];
    if (letter >= '\u11a8' && letter <= '\u11c2') return FINAL[letter.charCodeAt(0) - 0x11a8];
    return letter;
  }).join('');
}

const BLOCKED_WORDS = [
  '씨발', '시발', '씨벌', '시벌', '씨팔', '시팔', '씨빨', '시빨', '씨바', '씨파', '씹새끼',
  '좆', '좃', 'ㅈ같', '존나', '졸라', '지랄', '염병', '개새끼', '개쉐끼', '개색끼',
  '새퀴', '새키', '병신', '븅신', '개년', '개놈', '미친놈', '미친년', '쌍놈', '쌍년', '썅', '닥쳐',
  'fuck', 'fck', 'shit', 'bitch', 'asshole', 'stfu', 'bastard', 'dickhead', 'cunt',
].map(comparableText);
const JAMO_BLOCKED = ['ㅅㅂ', 'ㅆㅂ', 'ㅈㄹ', 'ㅈㄴ', 'ㅂㅅ'].map(comparableText);
const SCHOOL_TERMS = ['시발점', '시발역', '시발지'].map(comparableText);

function cleanChat(value) {
  if (typeof value !== 'string' || value.length > CHAT_LENGTH * 4) {
    throw new HttpError(422, '대화는 60자까지 쓸 수 있어요.');
  }
  const text = value.normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}]/gu, (character) => /\s/u.test(character) ? ' ' : character === '\u200d' ? character : '')
    .replace(/\s+/gu, ' ').trim();
  if (!text.replace(/\p{Default_Ignorable_Code_Point}/gu, '')) {
    throw new HttpError(422, '보낼 말을 적어 주세요.');
  }
  if ([...text].length > CHAT_LENGTH) throw new HttpError(422, '대화는 60자까지 쓸 수 있어요.');

  const key = comparableText(text);
  let comparable = key;
  for (const term of SCHOOL_TERMS) comparable = comparable.replaceAll(term, '~');
  // Check abbreviations only in manually typed jamo, so ordinary syllables such as 수업 시작 do not match.
  const standaloneJamo = text.replace(/[^\p{L}\p{N}]/gu, '')
    .match(/[\u1100-\u11ff\u3130-\u318f]+/gu)?.map(comparableText) ?? [];
  const blocked = BLOCKED_WORDS.some((word) => comparable.includes(word)) || comparable === comparableText('씹') ||
    standaloneJamo.some((run) => JAMO_BLOCKED.some((word) => run.includes(word)));
  return { text, blocked, key: key || text.replace(/\s+/gu, '') };
}

function ipv4(address) {
  const plain = address?.replace(/^::ffff:/i, '');
  return plain && isIP(plain) === 4 ? plain : null;
}

function ipv4Number(address) {
  return address.split('.').reduce((total, component) => (total << 8) | Number(component), 0);
}

function currentLanNetworks() {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !TUNNEL_DEVICE.test(name))
    .flatMap(([, networks]) => networks ?? [])
    .filter(({ address, family, internal }) => family === 'IPv4' && !internal && PRIVATE_IPV4.test(address));
}

export function villageLanAddress(preferred, bind) {
  const candidates = currentLanNetworks()
    .map(({ address }) => address)
    .filter((address) => ['0.0.0.0', '::', address].includes(bind));
  return candidates.includes(preferred) ? preferred : candidates[0] ?? null;
}

export function requireVillageLan(req) {
  const localAddress = ipv4(req.socket.localAddress);
  const remoteAddress = ipv4(req.socket.remoteAddress);
  const lan = currentLanNetworks().find(({ address }) => address === localAddress);
  const host = req.headers.host;
  const sameDestination = host === `${localAddress}:${req.socket.localPort}` ||
    (req.socket.localPort === 80 && host === localAddress);
  if (lan && remoteAddress && PRIVATE_IPV4.test(remoteAddress) && sameDestination) {
    const mask = ipv4Number(lan.netmask);
    if ((ipv4Number(localAddress) & mask) === (ipv4Number(remoteAddress) & mask)) return;
  }
  throw new HttpError(403, '선생님과 같은 Wi-Fi에 연결하고 3D 마을 QR을 다시 찍어 주세요.');
}

function noParticipant() {
  return new HttpError(401, '참여 시간이 끝났어요. 마을에 다시 입장해 주세요.');
}

export function bearerToken(header) {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) throw noParticipant();
  return header.slice(7);
}

function validClientId(value) {
  if (typeof value !== 'string' || !CLIENT_PATTERN.test(value)) {
    throw new HttpError(422, '브라우저 참가 정보를 다시 불러와 주세요.');
  }
  return value.toLowerCase();
}

function poseAt(player, action, timestamp, gift) {
  player.pose = action;
  player.poseAt = timestamp;
  player.poseGift = gift;
  player.poseSequence += 1;
}

function isInPlace(action) {
  return action === 'jump' || action === 'place';
}

function isPlayingInPlace(player, timestamp) {
  return isInPlace(player.pose) && timestamp - player.poseAt < POSE_MS[player.pose];
}

function activePose(player, message, timestamp) {
  if (player.client.penaltyEnd > timestamp) return 'idle';
  if (isPlayingInPlace(player, timestamp)) return player.pose;
  if (message && message.at >= player.poseAt && timestamp - message.at < TALK_MS) return 'talk';
  const duration = POSE_MS[player.pose];
  if (duration && timestamp - player.poseAt >= duration) return 'idle';
  return player.pose;
}

function normalizeYaw(yaw) {
  return Math.atan2(Math.sin(yaw), Math.cos(yaw));
}

function chooseSpawn(theme, occupied) {
  const { points } = NAVIGATION[theme];
  const first = randomInt(points.length);
  const hasSpace = (point) => occupied.every((player) =>
    Math.hypot(player.x - point.x, player.z - point.z) >= SPAWN_SPACING);

  for (let offset = 0; offset < points.length; offset += 1) {
    const start = spawnPosition(theme, (first + offset) % points.length);
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const angle = randomInt(1_000_000) * Math.PI * 2 / 1_000_000;
      const radius = SPAWN_RADIUS * Math.sqrt(randomInt(1_000_000) / 1_000_000);
      const candidate = clampToVillage(theme, start.x + Math.cos(angle) * radius, start.z + Math.sin(angle) * radius);
      if (hasSpace(candidate)) return candidate;
    }
  }

  // If friends gather at the route stops, use an open spot along the walking corridor.
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const next = points[index];
    const dx = next.x - previous.x;
    const dz = next.z - previous.z;
    const length = Math.hypot(dx, dz);
    for (let distance = 0; distance <= length; distance += 0.24) {
      for (const offset of [0, -SPAWN_RADIUS, SPAWN_RADIUS]) {
        const candidate = clampToVillage(theme, previous.x + (distance * dx - offset * dz) / length,
          previous.z + (distance * dz + offset * dx) / length);
        if (hasSpace(candidate)) return candidate;
      }
    }
  }
  throw new HttpError(409, '친구들이 입구에 모여 있어요. 잠시 뒤 다시 입장해 주세요.');
}

function sendableMessage({ text, sentAt, channel, targetId }) {
  return channel === 'direct' ? { text, sentAt, channel, targetId } : { text, sentAt, channel };
}

function desiredPosition(theme, request, player) {
  const { x, z, yaw, node, action } = request;
  if (![undefined, 'walk', 'idle'].includes(action)) {
    throw new HttpError(422, '이동하려는 동작을 다시 골라 주세요.');
  }
  if (x === undefined && z === undefined && Number.isInteger(node) && NAVIGATION[theme]?.points[node]) {
    return { ...spawnPosition(theme, node), yaw: player.yaw };
  }
  if (![x, z, yaw].every(Number.isFinite) || Math.abs(x) > 1_000 || Math.abs(z) > 1_000) {
    throw new HttpError(422, '산책길에서 이동할 자리를 다시 골라 주세요.');
  }
  return { ...clampToVillage(theme, x, z), yaw: normalizeYaw(yaw) };
}

function applyMovement(theme, player, desired, timestamp) {
  const elapsed = Math.max(0, timestamp - player.lastMoveAt) / 1_000;
  const credit = Math.min(MAX_MOVE_CREDIT, player.moveCredit + elapsed * MOVE_SPEED);
  player.lastMoveAt = timestamp;
  player.moveCredit = credit;
  player.yaw = desired.yaw;
  const dx = desired.x - player.x;
  const dz = desired.z - player.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= MOVE_EPSILON || credit <= MOVE_EPSILON) return false;

  const step = Math.min(1, credit / distance);
  const next = clampToVillage(theme, player.x + dx * step, player.z + dz * step);
  const moved = Math.hypot(next.x - player.x, next.z - player.z);
  if (moved > credit + MOVE_EPSILON || moved <= MOVE_EPSILON) return false;

  Object.assign(player, next);
  player.moveCredit = Math.max(0, credit - moved);
  return true;
}

export function createVillagePresence({
  now = () => performance.now(),
  epoch = () => Date.now(),
  giftBalance = () => 5,
} = {}) {
  const themes = new Map(Object.keys(THEMES).map((theme) => [theme, { players: new Map(), chat: [] }]));
  const clients = new Map();

  function clearExpired(group, timestamp) {
    for (const [token, player] of group.players) {
      if (player.expires <= timestamp) group.players.delete(token);
    }
    while (group.chat[0]?.expires <= timestamp) group.chat.shift();
  }

  const cleanup = setInterval(() => {
    const timestamp = now();
    for (const group of themes.values()) clearExpired(group, timestamp);
    for (const [key, client] of clients) if (client.expires <= timestamp) clients.delete(key);
  }, 2_000);
  cleanup.unref();

  function participants(theme, timestamp) {
    if (!knownTheme(theme)) throw new HttpError(422, '둘러볼 마을을 골라 주세요.');
    const group = themes.get(theme);
    clearExpired(group, timestamp);
    return group;
  }

  function browser(key, timestamp) {
    const found = clients.get(key);
    if (found && found.expires > timestamp) return found;
    const entry = {
      key,
      expires: timestamp + LEASE_MS,
      penaltyEnd: -Infinity,
      penaltyUntil: 0,
      attempts: [],
      repeated: [],
      lastChat: -Infinity,
      lastShout: -Infinity,
    };
    clients.set(key, entry);
    return entry;
  }

  function requireParticipant(group, token) {
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) throw noParticipant();
    const player = group.players.get(token);
    if (!player) throw noParticipant();
    return player;
  }

  function touch(player, timestamp) {
    player.expires = Math.max(timestamp + LEASE_MS, player.client.penaltyEnd + SUSPEND_MS);
    player.client.expires = Math.max(player.client.expires, player.expires);
  }

  function snapshot(theme, self, group, timestamp) {
    const visibleChat = group.chat.filter((message) => message.channel === 'all' ||
      message.id === self.id || message.targetId === self.id);
    const bubbles = new Map();
    for (const message of visibleChat) {
      if (timestamp - message.at < BUBBLE_MS) bubbles.set(message.id, message);
    }
    const players = [...group.players.values()].map((player) => {
      const bubble = bubbles.get(player.id);
      const action = activePose(player, bubble, timestamp);
      return {
        id: player.id,
        variant: player.variant,
        node: player.node,
        x: player.x,
        z: player.z,
        yaw: player.yaw,
        action,
        ...(isInPlace(action) ? { poseSequence: player.poseSequence, poseGift: player.poseGift } : {}),
        penaltyUntil: player.client.penaltyEnd > timestamp ? player.client.penaltyUntil : 0,
        ...(bubble ? { bubble: sendableMessage(bubble) } : {}),
      };
    });
    const { id, node, x, z, yaw, action, penaltyUntil } = players.find(({ id }) => id === self.id);
    return {
      id, node, x, z, yaw, action, penaltyUntil,
      theme,
      serverNow: epoch(),
      capacity: CAPACITY,
      giftsRemaining: giftBalance(self.client.key),
      players,
      chat: visibleChat.slice(-CHAT_LIMIT).map(({ id, variant, ...message }) => ({
        id, variant, ...sendableMessage(message),
      })),
    };
  }

  function penalty(client, message) {
    const error = new HttpError(429, message);
    error.penaltyUntil = client.penaltyUntil;
    error.serverNow = epoch();
    return error;
  }

  function requireMutable(player, timestamp) {
    if (player.client.penaltyEnd > timestamp) {
      throw penalty(player.client, '말하기와 이동을 잠시 쉬고 있어요.');
    }
  }

  function freeze(client, timestamp, message) {
    client.penaltyEnd = timestamp + PENALTY_MS;
    client.penaltyUntil = epoch() + PENALTY_MS;
    client.expires = Math.max(client.expires, client.penaltyEnd + SUSPEND_MS);
    client.attempts = [];
    client.repeated = [];
    for (const { players } of themes.values()) {
      for (const player of players.values()) {
        if (player.client !== client) continue;
        player.expires = Math.max(player.expires, client.penaltyEnd + SUSPEND_MS);
        player.lastMoveAt = client.penaltyEnd;
        player.moveCredit = 0;
        poseAt(player, 'idle', timestamp);
      }
    }
    throw penalty(client, message);
  }

  function moderateChat(client, rawText, timestamp) {
    client.attempts = client.attempts.filter((at) => timestamp - at < RAPID_WINDOW_MS);
    client.attempts.push(timestamp);
    if (client.attempts.length >= 5) {
      freeze(client, timestamp, '말을 너무 빠르게 보내서 60초 동안 말하기와 이동을 쉬어요.');
    }

    const { text, key, blocked } = cleanChat(rawText);
    if (blocked) freeze(client, timestamp, '욕설이 감지되어 60초 동안 말하기와 이동을 쉬어요.');
    client.repeated = client.repeated.filter(({ at }) => timestamp - at < REPEAT_WINDOW_MS);
    client.repeated.push({ at: timestamp, key });
    if (client.repeated.filter((message) => message.key === key).length >= 3) {
      freeze(client, timestamp, '같은 말을 반복해서 60초 동안 말하기와 이동을 쉬어요.');
    }
    if (timestamp - client.lastChat < CHAT_INTERVAL_MS) {
      throw new HttpError(429, '잠시 기다렸다가 다음 말을 보내 주세요.');
    }
    return text;
  }

  return {
    info(theme) {
      const timestamp = now();
      const counts = Object.fromEntries([...themes.keys()].map((id) => [id, participants(id, timestamp).players.size]));
      return { capacity: CAPACITY, theme, counts };
    },

    join({ theme, resume, clientId }) {
      const timestamp = now();
      const group = participants(theme, timestamp);
      if (resume !== undefined) {
        const player = requireParticipant(group, resume);
        if (clientId !== undefined && validClientId(clientId) !== player.client.key) throw noParticipant();
        touch(player, timestamp);
        return { ...snapshot(theme, player, group, timestamp), token: resume };
      }

      const key = validClientId(clientId);
      if (group.players.size === CAPACITY) {
        throw new HttpError(409, '이 마을은 지금 30명이 둘러보고 있어요. 다른 마을을 골라 주세요.');
      }
      const taken = new Set([...group.players.values()].map((player) => player.variant));
      const available = VARIANTS.filter((variant) => !taken.has(variant));
      const points = NAVIGATION[theme].points;
      const spawn = chooseSpawn(theme, [...group.players.values()]);
      const direction = Math.min(spawn.node, points.length - 2);
      const from = points[direction];
      const to = points[direction + 1];
      const client = browser(key, timestamp);
      const token = randomBytes(32).toString('base64url');
      const player = {
        id: randomUUID(),
        variant: available[randomInt(available.length)],
        ...spawn,
        yaw: Math.atan2(to.x - from.x, to.z - from.z),
        pose: 'idle',
        poseAt: timestamp,
        poseSequence: 0,
        lastMoveAt: Math.max(timestamp, client.penaltyEnd),
        moveCredit: 0,
        client,
      };
      touch(player, timestamp);
      group.players.set(token, player);
      return { ...snapshot(theme, player, group, timestamp), token };
    },

    state(theme, token) {
      const timestamp = now();
      const group = participants(theme, timestamp);
      const player = requireParticipant(group, token);
      touch(player, timestamp);
      return snapshot(theme, player, group, timestamp);
    },

    appreciationSession(theme, token) {
      const timestamp = now();
      const group = participants(theme, timestamp);
      const player = requireParticipant(group, token);
      touch(player, timestamp);
      return {
        clientId: player.client.key,
        requireWrite() { requireMutable(player, timestamp); },
        checkComment(text) { return moderateChat(player.client, text, timestamp); },
        commitComment() { player.client.lastChat = timestamp; },
        placeGift(gift) {
          poseAt(player, 'place', timestamp, gift);
          return snapshot(theme, player, group, timestamp);
        },
      };
    },

    move(request, token) {
      const timestamp = now();
      const { theme } = request;
      const group = participants(theme, timestamp);
      const player = requireParticipant(group, token);
      requireMutable(player, timestamp);
      const desired = desiredPosition(theme, request, player);
      if (isPlayingInPlace(player, timestamp)) {
        touch(player, timestamp);
        return snapshot(theme, player, group, timestamp);
      }
      const moving = applyMovement(theme, player, desired, timestamp);
      if (moving) poseAt(player, request.action === 'idle' ? 'idle' : 'walk', timestamp);
      else if (request.action === 'idle') poseAt(player, 'idle', timestamp);
      touch(player, timestamp);
      return snapshot(theme, player, group, timestamp);
    },

    action({ theme, action }, token) {
      const timestamp = now();
      const group = participants(theme, timestamp);
      const player = requireParticipant(group, token);
      requireMutable(player, timestamp);
      if (!['idle', 'sit', 'cheer', 'jump'].includes(action)) {
        throw new HttpError(422, '앉기, 일어서기, 만세, 점프 중 하나를 골라 주세요.');
      }
      if (!isPlayingInPlace(player, timestamp)) poseAt(player, action, timestamp);
      touch(player, timestamp);
      return snapshot(theme, player, group, timestamp);
    },

    chat({ theme, text, channel = 'all', targetId }, token) {
      const timestamp = now();
      const group = participants(theme, timestamp);
      const player = requireParticipant(group, token);
      requireMutable(player, timestamp);
      const message = moderateChat(player.client, text, timestamp);
      if (!['all', 'direct'].includes(channel)) {
        throw new HttpError(422, '대화를 받을 사람을 골라 주세요.');
      }
      if (channel === 'direct') {
        const sameThemeRecipient = typeof targetId === 'string' && targetId !== player.id &&
          [...group.players.values()].some(({ id }) => id === targetId);
        if (!sameThemeRecipient) throw new HttpError(404, '그 친구는 지금 이 마을에 없어요.');
      }
      if (channel === 'all') {
        if (timestamp - player.client.lastShout < SHOUT_INTERVAL_MS) {
          throw new HttpError(429, '모두에게 다시 말하려면 잠시 기다려 주세요.');
        }
        player.client.lastShout = timestamp;
      }
      player.client.lastChat = timestamp;
      touch(player, timestamp);
      group.chat.push({
        id: player.id,
        variant: player.variant,
        text: message,
        sentAt: epoch(),
        at: timestamp,
        expires: timestamp + CHAT_TTL_MS,
        channel,
        ...(channel === 'direct' ? { targetId } : {}),
      });
      if (group.chat.length > MAX_THEME_CHAT) group.chat.shift();
      return snapshot(theme, player, group, timestamp);
    },

    leave({ theme, suspend }, token) {
      if (suspend !== undefined && typeof suspend !== 'boolean') {
        throw new HttpError(422, '마을 참가 상태를 다시 확인해 주세요.');
      }
      const timestamp = now();
      const group = participants(theme, timestamp);
      const player = requireParticipant(group, token);
      if (player.client.penaltyEnd > timestamp) player.expires = player.client.penaltyEnd + SUSPEND_MS;
      else if (suspend) player.expires = Math.min(player.expires, timestamp + SUSPEND_MS);
      else group.players.delete(token);
    },
  };
}
