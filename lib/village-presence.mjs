import { THEMES } from '../public/themes.js';
import { clampToVillage, NAVIGATION, spawnPosition } from '../public/village-navigation.js';
import { HttpError, knownTheme } from './gallery.mjs';
import { cleanChat } from './village-text.mjs';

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
const CHAT_LIMIT = 6;
const MAX_THEME_CHAT = CAPACITY * Math.ceil(CHAT_TTL_MS / CHAT_INTERVAL_MS);
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const CLIENT_PATTERN = /^[0-9a-f]{32}$/i;

function noParticipant() {
  return new HttpError(401, '참여 시간이 끝났어요. 마을에 다시 입장해 주세요.');
}

export function bearerToken(header) {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) throw noParticipant();
  return header.slice(7);
}

function validClientId(value, pattern) {
  if (typeof value !== 'string' || !pattern.test(value)) {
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
  const first = Math.floor(Math.random() * points.length);
  const hasSpace = (point) => occupied.every((player) =>
    Math.hypot(player.x - point.x, player.z - point.z) >= SPAWN_SPACING);

  for (let offset = 0; offset < points.length; offset += 1) {
    const start = spawnPosition(theme, (first + offset) % points.length);
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = SPAWN_RADIUS * Math.sqrt(Math.random());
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
  clientPattern = CLIENT_PATTERN,
  recordChat,
  artRevision,
} = {}) {
  const themes = new Map(Object.keys(THEMES).map((theme) => [theme, { players: new Map(), chat: [] }]));
  const clients = new Map();
  let transientMessageId = 0;

  function clearExpired(group, timestamp) {
    for (const [token, player] of group.players) {
      if (player.expires <= timestamp) group.players.delete(token);
    }
    while (group.chat[0]?.expires <= timestamp) group.chat.shift();
  }

  function participants(theme, timestamp) {
    if (!knownTheme(theme)) throw new HttpError(422, '둘러볼 마을을 골라 주세요.');
    const group = themes.get(theme);
    clearExpired(group, timestamp);
    return group;
  }

  function browser(key, timestamp) {
    for (const [oldKey, client] of clients) {
      if (client.expires <= timestamp) clients.delete(oldKey);
    }
    const found = clients.get(key);
    if (found) return found;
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
      ...(artRevision ? { artRevision: artRevision() } : {}),
      giftsRemaining: giftBalance(self.client.key),
      players,
      chat: visibleChat.slice(-CHAT_LIMIT).map(({ id, variant, messageId, senderKey, ...message }) => ({
        id, variant, messageId, mine: senderKey === self.client.key, ...sendableMessage(message),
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
        if (clientId !== undefined && validClientId(clientId, clientPattern) !== player.client.key) throw noParticipant();
        touch(player, timestamp);
        return { ...snapshot(theme, player, group, timestamp), token: resume };
      }

      const key = validClientId(clientId, clientPattern);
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
      const secret = crypto.getRandomValues(new Uint8Array(32));
      const token = btoa(String.fromCharCode(...secret)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
      const player = {
        id: crypto.randomUUID(),
        variant: available[Math.floor(Math.random() * available.length)],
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
      let recipient;
      if (channel === 'direct') {
        recipient = [...group.players.values()].find(({ id }) => id === targetId);
        if (!recipient || recipient === player) throw new HttpError(404, '그 친구는 지금 이 마을에 없어요.');
      } else if (timestamp - player.client.lastShout < SHOUT_INTERVAL_MS) {
        throw new HttpError(429, '모두에게 다시 말하려면 잠시 기다려 주세요.');
      }
      const entry = {
        theme,
        id: player.id,
        variant: player.variant,
        senderKey: player.client.key,
        text: message,
        sentAt: epoch(),
        channel,
        ...(recipient ? { targetId, recipientKey: recipient.client.key } : {}),
      };
      const messageId = recordChat ? recordChat(entry) : ++transientMessageId;
      if (channel === 'all') player.client.lastShout = timestamp;
      player.client.lastChat = timestamp;
      touch(player, timestamp);
      group.chat.push({ ...entry, messageId, at: timestamp, expires: timestamp + CHAT_TTL_MS });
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
