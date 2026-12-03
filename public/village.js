import { THEMES } from './themes.js';
import { paintDrawing } from './art.js';
import { villageCharacter } from './village-characters.js';

const byId = (id) => document.getElementById(id);
const lobby = byId('village-lobby');
const catalog = byId('village-themes');
const stage = byId('village-stage');
const fullscreenButton = byId('village-fullscreen');
const scene = byId('village-scene');
const directions = [...document.querySelectorAll('[data-village-direction]')];
const sitButton = byId('village-sit');
const cheerButton = byId('village-cheer');
const jumpButton = byId('village-jump');
const camera = byId('village-camera');
const mode = byId('village-control-mode');
const retry = byId('village-retry');
const chat = byId('village-chat');
const chatList = byId('village-chat-list');
const olderChat = byId('village-chat-older');
const chatInput = byId('village-chat-input');
const chatButton = byId('village-chat-send');
const chatChannel = byId('village-chat-channel');
const chatRecipient = byId('village-chat-recipient');
const artDialog = byId('village-art-dialog');
const commentInput = byId('village-art-comment-input');
const commentSend = byId('village-art-comment-send');
const giftPlace = byId('village-art-gift');
const giftTypes = [...document.querySelectorAll('[data-village-gift]')];
const room = new URLSearchParams(location.search).get('room');
const roomQuery = '?room=' + encodeURIComponent(room ?? '');
const storageKey = 'classroom-village:' + room;
const deviceKey = 'classroom-village-device-v1';
const maxChatLength = 60;
const sweetGifts = new Set(['chocolate', 'candy']);
const chatDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
const keyDirection = {
  arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right',
  arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down',
};
const vectors = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const pressedKeys = new Map();
const pressedPointers = new Map();
let visit;
let clientId;
let lobbyRequest = 0;
let runtimeRetry = 0;
let composingChat = false;
let composingComment = false;

function put(id, value) {
  const element = byId(id);
  if (element.textContent !== value) element.textContent = value;
}

class VillageError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.penaltyUntil = data?.penaltyUntil;
    this.serverNow = data?.serverNow;
    this.giftsRemaining = data?.giftsRemaining;
  }
}

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function deviceId() {
  const scopes = ['localStorage', 'sessionStorage'];
  for (const name of scopes) {
    try {
      const stored = globalThis[name].getItem(deviceKey);
      if (/^[0-9a-f]{32}$/.test(stored)) return stored;
    } catch { /* Try the next storage scope. */ }
  }
  const id = randomId();
  for (const name of scopes) {
    try { globalThis[name].setItem(deviceKey, id); break; } catch { /* Memory still works for this visit. */ }
  }
  return id;
}

async function request(path, { body, token, theme, signal, browserId, params = {}, timeoutMs = 4500 } = {}) {
  const query = new URLSearchParams({ room: room ?? '', ...params });
  if (theme) query.set('theme', theme);
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, timeoutMs);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  if (browserId) headers['X-Village-Client'] = browserId;
  try {
    const endpoint = path.startsWith('/') ? path : '/api/village/' + path;
    const response = await fetch(endpoint + '?' + query, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new VillageError(response.status, data?.error || '마을 연결을 다시 확인해 주세요.', data);
    if (!data) throw new Error('마을 응답이 없어요.');
    return data;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

function savedSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (saved && Object.hasOwn(THEMES, saved.theme) && typeof saved.token === 'string') return saved;
  } catch { /* Storage can be disabled on school devices. */ }
  return undefined;
}

function saveSession(current) {
  try {
    if (current) sessionStorage.setItem(storageKey, JSON.stringify({ theme: current.theme, token: current.token }));
    else sessionStorage.removeItem(storageKey);
  } catch { /* The active connection still works without browser storage. */ }
}

function releaseSeat(current, suspend) {
  if (!current.token) return Promise.resolve();
  const payload = suspend ? { theme: current.theme, suspend: true } : { theme: current.theme };
  const controller = new AbortController();
  const timeout = suspend ? null : setTimeout(() => controller.abort(), 2500);
  return fetch('/api/village/leave' + roomQuery, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + current.token,
    },
    body: JSON.stringify(payload),
    keepalive: true,
    signal: controller.signal,
  }).catch(() => {}).finally(() => clearTimeout(timeout));
}

function lobbyStatus(text, error = false) {
  put('village-lobby-status', text);
  byId('village-lobby-status').dataset.error = String(error);
}

function renderCatalog(info) {
  const themes = info.cloud ? [THEMES[info.theme]] : Object.values(THEMES);
  const buttons = themes.map((theme) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'village-theme';
    button.dataset.theme = theme.id;
    button.style.setProperty('--village-theme-image', 'url(' + theme.image + ')');
    const title = document.createElement('strong');
    title.textContent = theme.name;
    button.append(title);
    const total = info.counts[theme.id] ?? 0;
    const count = document.createElement('small');
    count.textContent = total + ' / ' + info.capacity + '명' + (total >= info.capacity ? ' · 만석' : '');
    button.append(count);
    if (theme.id === info.theme) {
      const note = document.createElement('span');
      note.className = 'village-theme-note';
      note.textContent = '선생님이 고른 주제';
      button.append(note);
    }
    button.addEventListener('click', () => void enter(theme.id, info));
    return button;
  });
  catalog.replaceChildren(...buttons);
}

async function loadLobby({ resume = false, text = '', error = false } = {}) {
  const round = ++lobbyRequest;
  retry.hidden = true;
  lobbyStatus(text || '열린 마을을 확인하고 있어요.', error);
  if (!room) {
    lobbyStatus('선생님 화면의 3D 마을 QR을 찍어 들어와 주세요.', true);
    return;
  }
  try {
    clientId ??= deviceId();
    const info = await request('info', { browserId: clientId });
    if (visit || round !== lobbyRequest) return;
    for (const button of giftTypes) button.hidden = info.cloud === true && !sweetGifts.has(button.dataset.villageGift);
    renderCatalog(info);
    lobbyStatus(text, error);
    if (resume) {
      if (info.cloud) void enter(info.theme, info);
      else {
        const saved = savedSession();
        if (saved) void enter(saved.theme);
      }
    }
  } catch (failure) {
    if (visit || round !== lobbyRequest) return;
    lobbyStatus(failure instanceof VillageError ? failure.message : '연결을 확인하고 다시 시도해 주세요.', true);
    retry.hidden = false;
  }
}

function updateChatControls(current = visit) {
  const length = [...chatInput.value].length;
  chatButton.disabled = !canAct(current) || (chatChannel.value === 'direct' && !current.targetId) ||
    composingChat || length > maxChatLength || !chatInput.value.trim();
  put('village-chat-count', length + ' / ' + maxChatLength + '자');
}

function timeAtServer(current) {
  return Number.isFinite(current.serverNow) ? current.serverNow + performance.now() - current.serverReceivedAt : Date.now();
}

function readClock(current, snapshot) {
  if (Number.isFinite(snapshot.serverNow)) {
    current.serverNow = snapshot.serverNow;
    current.serverReceivedAt = performance.now();
  }
  if (Number.isFinite(snapshot.penaltyUntil)) current.penaltyUntil = snapshot.penaltyUntil;
}

function penaltySeconds(current) {
  return Math.max(0, Math.ceil(((current.penaltyUntil ?? 0) - timeAtServer(current)) / 1000));
}

function canAct(current) {
  return Boolean(current?.renderer && current.connected && !current.command && !penaltySeconds(current));
}

function isEditing(target = document.activeElement) {
  return artDialog.open || chat.contains(target) || camera.contains(target) ||
    byId('village-music').contains(target) || Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"]'));
}

function performingPose(current) {
  return current?.action === 'jump' || current?.action === 'place';
}

function inputVector(current = visit) {
  const active = new Set([...pressedKeys.values(), ...pressedPointers.values()]);
  let x = 0, z = 0;
  for (const direction of active) {
    x += vectors[direction][0];
    z += vectors[direction][1];
  }
  const length = Math.max(1, Math.hypot(x, z));
  current?.renderer?.setInput({ x: x / length, z: z / length });
  for (const button of directions) button.dataset.held = String(active.has(button.dataset.villageDirection));
}

function clearInput(current = visit) {
  pressedKeys.clear();
  pressedPointers.clear();
  inputVector(current);
}

function updateMovement(current) {
  const canMove = canAct(current) && !performingPose(current);
  const enabled = canMove && !document.hidden && !isEditing();
  if (enabled !== current.movementEnabled) {
    current.movementEnabled = enabled;
    if (!enabled) clearInput(current);
    current.renderer?.setMovementEnabled(enabled);
  }
  const disabled = !canMove || mode.value === 'tap';
  for (const button of directions) button.setAttribute('aria-disabled', String(disabled));
}

function controls(current) {
  const seconds = penaltySeconds(current);
  byId('village-penalty').hidden = !seconds;
  put('village-penalty-seconds', seconds + '초');
  if (seconds && !current.penaltyTimer) {
    current.penaltyTimer = setInterval(() => { if (visit === current) controls(current); }, 250);
  } else if (!seconds && current.penaltyTimer) {
    clearInterval(current.penaltyTimer);
    current.penaltyTimer = undefined;
  }
  const allowed = canAct(current);
  if (seconds) current.pendingMove = undefined;
  const poseDisabled = !allowed || performingPose(current);
  sitButton.disabled = poseDisabled;
  cheerButton.disabled = poseDisabled;
  jumpButton.disabled = poseDisabled;
  const seated = current.action === 'sit';
  put('village-sit', seated ? '일어서기' : '앉기');
  sitButton.setAttribute('aria-pressed', String(seated));
  updateMovement(current);
  put('village-count', '지금 ' + current.players.length + ' / ' + current.capacity + '명');
  updateChatControls(current);
  updateAppreciationControls(current);
}

function sceneStatus(current) {
  let message = '';
  if (!current.connected) message = '마을과 다시 연결하는 중이에요.';
  else if (!current.renderer) message = '마을 장면을 열고 있어요.';
  else if (current.action === 'place') message = current.poseGift === 'candy' ? '사탕을 놓았어요.' : '초콜릿을 놓았어요.';
  put('village-scene-status', message);
}

function failVisit(current, text) {
  endVisit(current, { text, error: true });
}

function stopRenderer(current) {
  try { current.renderer?.destroy(); } catch (error) { console.warn('마을 렌더러 정리', error); }
  current.container?.remove();
}

function chatStatus(text, error = false) {
  put('village-chat-status', text);
  byId('village-chat-status').dataset.error = String(error);
}

function clearChat() {
  chat.open = false;
  chatChannel.value = 'all';
  chatRecipient.replaceChildren(new Option('친구 선택', ''));
  byId('village-chat-recipient-label').hidden = true;
  chatInput.value = '';
  chatList.replaceChildren();
  olderChat.hidden = true;
  stage.style.removeProperty('--village-live-height');
  byId('village-chat-empty').hidden = false;
  composingChat = false;
  chatStatus('');
  updateChatControls();
}

function endVisit(current, { suspend = false, text = '', error = false } = {}) {
  if (visit !== current) return;
  visit = undefined;
  clearTimeout(current.pollTimer);
  clearTimeout(current.loadTimer);
  clearTimeout(current.moveTimer);
  clearTimeout(current.buttonTimer);
  clearTimeout(current.artTimer);
  clearTimeout(current.shoutTimer);
  clearInterval(current.penaltyTimer);
  clearInput(current);
  current.controller.abort();
  stopRenderer(current);
  const release = releaseSeat(current, suspend);
  if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {});
  stage.hidden = true;
  lobby.hidden = false;
  byId('village-music').open = false;
  camera.open = false;
  byId('village-shout').hidden = true;
  byId('village-penalty').hidden = true;
  if (artDialog.open) artDialog.close();
  clearChat();
  resetAppreciationComposer();
  window.dispatchEvent(new CustomEvent('gallery-stop-music'));
  if (suspend) return;
  saveSession(undefined);
  byId('village-lobby-title').focus();
  lobbyStatus(text || '마을을 나왔어요.', error);
  void release.then(() => loadLobby({ text, error }));
}

function playerName(theme, variant) {
  return villageCharacter(theme, variant)?.name ?? '마을 친구';
}

function syncTarget(current) {
  const direct = chatChannel.value === 'direct';
  byId('village-chat-recipient-label').hidden = !direct;
  current.renderer?.setSelectedPlayer(direct ? current.targetId : undefined);
  updateChatControls(current);
}

function renderRecipients(current) {
  const peers = current.players.filter((player) => player.id !== current.id);
  const key = peers.map((player) => player.id + ':' + player.variant).join(',');
  if (key === current.recipientsKey) return;
  current.recipientsKey = key;
  if (current.targetId && !peers.some(({ id }) => id === current.targetId)) {
    current.targetId = undefined;
    if (chat.open && chatChannel.value === 'direct') chatStatus('그 친구가 마을을 나갔어요. 다른 친구를 골라 주세요.', true);
  }
  chatRecipient.replaceChildren(new Option('친구 선택', ''),
    ...peers.map((player) => new Option(playerName(current.theme, player.variant), player.id)));
  chatRecipient.value = current.targetId ?? '';
  chatRecipient.disabled = !peers.length;
  syncTarget(current);
}

function selectPlayer(current, id) {
  if (visit !== current || id === current.id || !current.players.some((player) => player.id === id)) return;
  current.targetId = id;
  chatChannel.value = 'direct';
  chatRecipient.value = id;
  chat.open = true;
  chatStatus('');
  syncTarget(current);
  clearInput(current);
  chatRecipient.focus();
}

function renderChat(current, messages, prepend = false) {
  const history = current.history;
  if (!history) return;
  const oldHeight = chatList.scrollHeight;
  const oldTop = chatList.scrollTop;
  const atBottom = oldHeight - chatList.clientHeight - oldTop < 4;
  let added = false;
  for (const message of messages) {
    if (history.ids.has(message.messageId)) continue;
    history.ids.add(message.messageId);
    added = true;
    const item = document.createElement('li');
    item.dataset.message = message.messageId;
    const sender = document.createElement('strong');
    sender.textContent = playerName(current.theme, message.variant) + (message.mine ? ' (나)' : '');
    const channel = document.createElement('small');
    channel.textContent = message.channel === 'all' ? '전체 외치기' : '친구 대화';
    const time = document.createElement('time');
    time.dateTime = new Date(message.sentAt).toISOString();
    time.textContent = chatDate.format(message.sentAt);
    const text = document.createElement('p');
    text.textContent = message.text;
    item.append(sender, channel, time, text);
    const next = [...chatList.children].find((row) => Number(row.dataset.message) > message.messageId);
    chatList.insertBefore(item, next ?? null);
  }
  byId('village-chat-empty').hidden = history.ids.size > 0;
  if (!added) return;
  if (prepend) chatList.scrollTop = oldTop + (chatList.scrollHeight - oldHeight);
  else if (atBottom) chatList.scrollTop = chatList.scrollHeight;
}

async function loadChatHistory(current, before) {
  const history = current.history;
  if (!history || history.loading) return;
  history.loading = true;
  olderChat.disabled = true;
  try {
    const page = await request('history', {
      theme: current.theme, token: current.token, signal: current.controller.signal,
      params: before ? { before } : {},
    });
    if (visit !== current || history !== current.history) return;
    renderChat(current, page.messages, Boolean(before));
    history.before = page.nextBefore;
    olderChat.textContent = '이전 대화 더 보기';
    olderChat.hidden = !page.nextBefore;
  } catch {
    if (visit !== current || history !== current.history) return;
    history.before = before;
    olderChat.textContent = '이전 대화 다시 불러오기';
    olderChat.hidden = false;
  } finally {
    history.loading = false;
    if (visit === current && history === current.history) olderChat.disabled = false;
  }
}

function showShout(current, messages) {
  const latest = messages.filter((row) => row.channel === 'all').sort((a, b) => b.sentAt - a.sentAt)[0];
  if (!latest || latest.sentAt <= (current.shoutAt ?? 0)) return;
  current.shoutAt = latest.sentAt;
  const remaining = Math.min(8000, 8000 + latest.sentAt - timeAtServer(current));
  if (remaining <= 0) return;
  clearTimeout(current.shoutTimer);
  put('village-shout-person', playerName(current.theme, latest.variant) + '의 외침');
  put('village-shout-text', latest.text);
  byId('village-shout').hidden = false;
  current.shoutTimer = setTimeout(() => { if (visit === current) byId('village-shout').hidden = true; }, remaining);
}

function applyState(current, next) {
  current.id = next.id;
  current.node = next.node;
  current.players = next.players;
  current.capacity = next.capacity;
  if (Number.isInteger(next.giftsRemaining)) current.giftsRemaining = next.giftsRemaining;
  current.connected = true;
  readClock(current, next);
  const self = current.players.find((player) => player.id === current.id);
  current.action = next.action ?? self?.action ?? 'idle';
  current.poseGift = self?.poseGift;
  const profile = villageCharacter(current.theme, self?.variant);
  put('village-character-name', profile?.name ?? '마을 친구');
  put('village-character-role', profile?.role ?? '');
  put('village-character-detail', profile?.detail ?? '');
  renderRecipients(current);
  const messages = next.chat ?? [];
  if (current.history && messages.length && current.liveChat?.length &&
      !messages.some((message) => current.history.ids.has(message.messageId))) {
    // Catch messages beyond the live snapshot when several friends speak between reads.
    void loadChatHistory(current);
  }
  current.liveChat = messages;
  renderChat(current, messages);
  showShout(current, messages);
  current.renderer?.syncPlayers(current.players, current.id);
  if (current.renderer && next.artRevision > (current.artRevision ?? -1)) void refreshArtwork(current);
  controls(current);
  sceneStatus(current);
}

function processConnectionError(current, error) {
  if (error instanceof VillageError && (error.status === 404 || error.status === 409)) {
    failVisit(current, error.message);
    return;
  }
  current.connected = false;
  current.pendingMove = undefined;
  controls(current);
  sceneStatus(current);
  if (error.status === 401 && !current.rejoining) void rejoin(current);
}

async function rejoin(current) {
  current.rejoining = true;
  current.operation += 1;
  try {
    const state = await request('join', {
      body: { theme: current.theme, clientId }, signal: current.controller.signal,
    });
    if (visit !== current) return;
    current.token = state.token;
    saveSession(current);
    applyState(current, state);
    if (chat.open) void loadChatHistory(current);
  } catch (error) {
    if (visit === current && [404, 409, 422].includes(error.status)) failVisit(current, error.message);
  } finally {
    current.rejoining = false;
  }
}

function schedulePoll(current) {
  if (visit !== current) return;
  clearTimeout(current.pollTimer);
  current.pollTimer = setTimeout(() => void poll(current), performingPose(current) ? 300 : 800);
}

async function poll(current) {
  if (visit !== current || current.polling) return;
  if (current.command || current.rejoining) {
    schedulePoll(current);
    return;
  }
  current.polling = true;
  const operation = current.operation;
  try {
    const next = await request('state', {
      token: current.token, theme: current.theme, signal: current.controller.signal,
    });
    if (current === visit && operation === current.operation) applyState(current, next);
  } catch (error) {
    if (current === visit && operation === current.operation) processConnectionError(current, error);
  } finally {
    current.polling = false;
    schedulePoll(current);
  }
}

function applyMutationError(current, error) {
  if (Number.isInteger(error.giftsRemaining)) current.giftsRemaining = error.giftsRemaining;
  if (Number.isFinite(error.penaltyUntil)) {
    readClock(current, error);
    controls(current);
  } else if (!(error instanceof VillageError) || error.status === 401 || error.status >= 500) {
    processConnectionError(current, error);
  }
}

function moveDelay(current) {
  return Math.max(0, 200 - (performance.now() - (current.lastMoveAt ?? -Infinity)));
}

async function transmitMove(current, movement) {
  current.lastMoveAt = performance.now();
  current.operation += 1;
  try {
    const next = await request('move', {
      body: { theme: current.theme, ...movement }, token: current.token, signal: current.controller.signal,
    });
    if (visit === current) applyState(current, next);
  } catch (error) {
    if (visit === current) applyMutationError(current, error);
  }
}

function flushMove(current) {
  if (visit !== current || current.moveRequest || current.command || !current.pendingMove || !canAct(current)) return;
  clearTimeout(current.moveTimer);
  const delay = moveDelay(current);
  if (delay > 0) {
    current.moveTimer = setTimeout(() => flushMove(current), Math.ceil(delay));
    return;
  }
  const movement = current.pendingMove;
  current.pendingMove = undefined;
  current.moveRequest = transmitMove(current, movement).finally(() => {
    current.moveRequest = undefined;
    flushMove(current);
  });
}

function queueMove(current, { x, z, yaw, moving }) {
  if (visit !== current || !current.connected || penaltySeconds(current) || ![x, z, yaw].every(Number.isFinite)) return;
  current.pendingMove = { x, z, yaw, action: moving ? 'walk' : 'idle' };
  flushMove(current);
}

async function command(current, path, body, apply = applyState) {
  if (!canAct(current)) return false;
  current.command = true;
  controls(current);
  try {
    await current.moveRequest;
    if (visit !== current || !current.connected || penaltySeconds(current)) return false;
    if (current.pendingMove) {
      const delay = moveDelay(current);
      if (delay) await new Promise((resolve) => setTimeout(resolve, Math.ceil(delay)));
      if (visit !== current || !current.connected || penaltySeconds(current)) return false;
      if (current.pendingMove) {
        const movement = current.pendingMove;
        current.pendingMove = undefined;
        await transmitMove(current, movement);
      }
    }
    if (visit !== current || !current.connected || penaltySeconds(current)) return false;
    current.operation += 1;
    const next = await request(path, {
      body: { theme: current.theme, ...body }, token: current.token, signal: current.controller.signal,
    });
    if (visit !== current) return false;
    apply(current, next);
    return true;
  } catch (error) {
    if (visit === current) applyMutationError(current, error);
    throw error;
  } finally {
    current.command = false;
    if (visit === current) {
      controls(current);
      flushMove(current);
    }
  }
}

async function setPose(action) {
  const current = visit;
  if (!current || performingPose(current)) return;
  try { await command(current, 'action', { action }); } catch (error) {
    if (visit === current && error instanceof VillageError) put('village-scene-status', error.message);
  }
}

async function sendChat() {
  const current = visit;
  if (!current || chatButton.disabled) return;
  const draft = chatInput.value;
  const channel = chatChannel.value;
  const body = { text: draft.trim(), channel };
  if (channel === 'direct') body.targetId = current.targetId;
  chatStatus('');
  try {
    if (!(await command(current, 'chat', body))) return;
    if (chatInput.value === draft) chatInput.value = '';
    chatStatus('보냈어요.');
  } catch (error) {
    if (visit !== current) return;
    chatStatus(error instanceof VillageError ? error.message : '말을 보내지 못했어요. 연결되면 다시 보내 주세요.', true);
  } finally {
    if (visit === current) updateChatControls(current);
  }
}

function updateArtworkCount(current) {
  byId('village-art-count').hidden = !current.artworks.size;
  put('village-art-count', '본 작품 ' + current.viewed.size);
}

function artStatus(id, text, error = false) {
  put(id, text);
  byId(id).dataset.error = String(error);
}

function updateAppreciationControls(current = visit) {
  const remaining = current?.giftsRemaining;
  put('village-gifts-left', Number.isInteger(remaining) ? '남은 선물 ' + remaining + '개' : '선물 수를 확인하고 있어요.');
  const allowed = canAct(current) && current.artworks.has(current.artId) && !(current.cloud && performingPose(current));
  const length = [...commentInput.value].length;
  giftPlace.disabled = !allowed || !(remaining > 0);
  commentSend.disabled = !allowed || composingComment || length > maxChatLength || !commentInput.value.trim();
  put('village-art-comment-count', length + ' / ' + maxChatLength + '자');
  for (const button of giftTypes) {
    button.setAttribute('aria-pressed', String(button.dataset.villageGift === (current?.giftType ?? 'star')));
    button.disabled = Boolean(current?.command);
  }
}

function resetAppreciationComposer() {
  composingComment = false;
  commentInput.value = '';
  artStatus('village-art-comment-status', '');
  artStatus('village-art-gift-status', '');
  updateAppreciationControls();
}

function renderAppreciation(drawing) {
  const appreciation = drawing.appreciation;
  const gifts = appreciation?.gifts;
  const kinds = giftTypes.flatMap((button) => {
    const gift = button.dataset.villageGift;
    const count = gifts?.[gift] ?? 0;
    const visible = visit?.cloud ? sweetGifts.has(gift) : count > 0;
    return visible ? [button.textContent + ' ' + count + '개'] : [];
  });
  put('village-art-gift-count', '받은 선물 ' + (appreciation?.giftCount ?? 0) + '개' + (kinds.length ? ' (' + kinds.join(', ') + ')' : ''));
  const list = byId('village-art-comments');
  const comments = appreciation?.comments ?? [];
  const key = drawing.id + ':' + comments.map(({ id }) => id).join(',');
  if (list.dataset.commentKey !== key) {
    list.dataset.commentKey = key;
    list.replaceChildren(...comments.map((comment) => {
      const row = document.createElement('li');
      row.textContent = comment.text;
      return row;
    }));
  }
  byId('village-art-comments-empty').hidden = comments.length > 0;
}

function syncArtScene(current, revision) {
  current.renderer?.sync({ room, theme: current.theme, revision, drawings: [...current.artworks.values()], showSamples: false });
}

function applyAppreciation(current, result) {
  if (result.presence) applyState(current, result.presence);
  if (Number.isInteger(result.giftsRemaining)) current.giftsRemaining = result.giftsRemaining;
  current.artMutationRevision = Math.max(current.artMutationRevision ?? 0, result.revision);
  const existing = current.artworks.get(result.drawingId);
  if (existing && result.revision >= (current.artRevision ?? 0)) {
    const drawing = { ...existing, appreciation: result.appreciation };
    current.artworks.set(drawing.id, drawing);
    syncArtScene(current, current.artMutationRevision);
    if (artDialog.open && current.artId === drawing.id) renderAppreciation(drawing);
  }
  updateAppreciationControls(current);
}

async function appreciate(current, path, value, statusId) {
  const drawingId = current.artId;
  if (!drawingId || !current.artworks.has(drawingId)) return false;
  const key = path + ':' + drawingId;
  const previous = current.appreciationAttempts.get(key);
  const requestId = previous?.value === value ? previous.requestId : randomId();
  current.appreciationAttempts.set(key, { value, requestId });
  const body = { drawingId, requestId, [path === 'gift' ? 'gift' : 'text']: value };
  artStatus(statusId, '');
  try {
    if (!(await command(current, path, body, applyAppreciation))) return false;
    current.appreciationAttempts.delete(key);
    const sweet = path === 'gift' && sweetGifts.has(value);
    if (visit === current && current.artId === drawingId) {
      if (sweet) artDialog.close();
      else artStatus(statusId, path === 'gift' ? '선물을 놓았어요.' : '칭찬을 남겼어요.');
    }
    return true;
  } catch (error) {
    if (visit === current && current.artId === drawingId) {
      artStatus(statusId, error instanceof VillageError ? error.message : '연결을 확인하고 다시 시도해 주세요.', true);
    }
    return false;
  }
}

async function sendArtworkComment() {
  const current = visit;
  if (!current || commentSend.disabled) return;
  const draft = commentInput.value;
  const drawingId = current.artId;
  if (await appreciate(current, 'comment', draft.trim(), 'village-art-comment-status')) {
    if (visit === current && current.artId === drawingId && commentInput.value === draft) commentInput.value = '';
    if (visit === current) updateAppreciationControls(current);
  }
}

function showArtGallery(current) {
  current.artId = undefined;
  put('village-art-title', '전시 작품');
  byId('village-art-detail').hidden = true;
  byId('village-art-gallery').hidden = false;
  const empty = byId('village-art-empty');
  empty.hidden = current.artworks.size > 0;
  empty.textContent = current.artRevision === undefined ? '전시 작품을 확인하고 있어요.' : '아직 전시된 작품이 없어요.';
  const entries = document.createDocumentFragment();
  let index = 0;
  for (const drawing of current.artworks.values()) {
    const button = document.createElement('button');
    button.type = 'button';
    const label = '작품 ' + (++index);
    button.setAttribute('aria-label', (drawing.artistName ? drawing.artistName + '의 ' + label : label) + ' 열기');
    const thumbnail = document.createElement('canvas');
    thumbnail.width = thumbnail.height = 96;
    thumbnail.setAttribute('aria-hidden', 'true');
    paintDrawing(thumbnail, drawing);
    const title = document.createElement('span');
    title.textContent = drawing.message || label;
    button.append(thumbnail, title);
    if (drawing.artistName) {
      const credit = document.createElement('small');
      credit.textContent = drawing.artistName;
      button.append(credit);
    }
    button.addEventListener('click', () => openArtwork(current, drawing.id));
    entries.append(button);
  }
  byId('village-art-choices').replaceChildren(entries);
  updateAppreciationControls(current);
}

function openArtwork(current, id) {
  if (visit !== current) return;
  const drawing = id === undefined ? undefined : current.artworks.get(id);
  if (id !== undefined && !drawing) return;
  if (!artDialog.open) {
    current.artFocus = document.activeElement;
    artDialog.showModal();
  }
  clearInput(current);
  updateMovement(current);
  if (!drawing) {
    showArtGallery(current);
    return;
  }
  current.artId = drawing.id;
  if (current.commentArtId !== drawing.id) {
    current.commentArtId = drawing.id;
    resetAppreciationComposer();
  }
  current.viewed.add(drawing.id);
  updateArtworkCount(current);
  put('village-art-title', drawing.artistName ? drawing.artistName + '의 작품' : '친구의 작품');
  byId('village-art-gallery').hidden = true;
  byId('village-art-detail').hidden = false;
  const canvas = byId('village-art-canvas');
  const hasDrawing = drawing.strokes?.length > 0;
  canvas.hidden = !hasDrawing;
  if (hasDrawing) paintDrawing(canvas, { ...drawing, message: '' });
  byId('village-art-message').hidden = !drawing.message;
  put('village-art-message', drawing.message ?? '');
  renderAppreciation(drawing);
  updateAppreciationControls(current);
  artDialog.scrollTop = 0;
  byId('village-art-close').focus({ preventScroll: true });
}

function refreshArtwork(current) {
  if (current.artRequest) return current.artRequest;
  current.artRequest = request(current.cloud ? '/api/exhibition' : '/api/room', {
    theme: current.theme, signal: current.controller.signal,
  }).then((result) => {
    if (visit !== current || result.revision <= (current.artRevision ?? -1) ||
        result.revision < (current.artMutationRevision ?? 0)) return;
    const drawings = result.drawings.filter((drawing) => drawing.theme === current.theme && drawing.status === 'published');
    current.artRevision = result.revision;
    current.artworks = new Map(drawings.map((drawing) => [drawing.id, drawing]));
    syncArtScene(current, result.revision);
    updateArtworkCount(current);
    if (artDialog.open) {
      const viewed = current.artworks.get(current.artId);
      if (viewed) renderAppreciation(viewed);
      else showArtGallery(current);
      updateAppreciationControls(current);
    }
  }).catch(() => { /* Retry on the next revision check. */ })
    .finally(() => { current.artRequest = undefined; });
  return current.artRequest;
}

async function watchArtwork(current) {
  let delay = current.cloud ? 2000 : 5000;
  try {
    if (!current.cloud || current.artRevision === undefined) await refreshArtwork(current);
    if (visit !== current || !current.cloud || current.artRevision === undefined) return;
    const { revision } = await request('changes', {
      theme: current.theme, token: current.token, signal: current.controller.signal,
      params: { since: current.artRevision }, timeoutMs: 20000,
    });
    if (visit !== current) return;
    if (revision > current.artRevision) await refreshArtwork(current);
    if (current.artRevision >= revision) delay = 0;
  } catch { /* State snapshots also carry the artwork revision while the watch reconnects. */ }
  finally {
    if (visit === current) current.artTimer = setTimeout(() => void watchArtwork(current), delay);
  }
}

async function showVillage(current) {
  const theme = THEMES[current.theme];
  put('village-topic', theme.name);
  put('village-stage-title', theme.title);
  scene.style.setProperty('--village-scene-image', 'url(' + theme.image + ')');
  lobby.hidden = true;
  stage.hidden = false;
  byId('village-stage-title').focus({ preventScroll: true });
  window.dispatchEvent(new CustomEvent('gallery-theme', { detail: current.theme }));
  controls(current);
  sceneStatus(current);

  const container = document.createElement('div');
  container.className = 'village-stage-canvas';
  current.container = container;
  scene.append(container);
  let imported = false;
  current.loadTimer = setTimeout(() => {
    if (!imported) runtimeRetry += 1;
    failVisit(current, '마을 장면을 여는 데 시간이 오래 걸려요. 연결을 확인하고 다시 들어와 주세요.');
  }, 15000);

  try {
    const path = '/exhibit-3d/runtime/exhibit.js';
    const { mountExhibit } = await import(runtimeRetry ? path + '?village-retry=' + runtimeRetry : path);
    imported = true;
    if (visit !== current) return;
    const renderer = await mountExhibit({
      theme: current.theme, container, paintDrawing, signal: current.controller.signal,
      gameplay: true,
      onPick: (id) => openArtwork(current, id),
      onPlayerPick: (id) => selectPlayer(current, id),
      onMove: (position) => queueMove(current, position),
      onFailure: () => failVisit(current, '지금 이 기기에서 3D 마을을 열 수 없어요. 선생님께 알려 주세요.'),
      showExhibition: true,
    });
    if (visit !== current) {
      renderer.destroy();
      return;
    }
    current.renderer = renderer;
    current.movementEnabled = undefined;
    renderer.syncPlayers(current.players, current.id);
    renderer.setControlMode(mode.value);
    renderer.setPaused(document.hidden);
    controls(current);
    sceneStatus(current);
    void watchArtwork(current);
  } catch (error) {
    if (visit === current) {
      if (!imported) runtimeRetry += 1;
      failVisit(current, '3D 마을을 열 수 없어요. 연결을 확인하고 다시 들어와 주세요.');
    }
  } finally {
    clearTimeout(current.loadTimer);
  }
}

async function enter(theme, { cloud = false } = {}) {
  if (visit || !Object.hasOwn(THEMES, theme)) return;
  const current = {
    theme, cloud, controller: new AbortController(), operation: 0, artworks: new Map(), viewed: new Set(),
    appreciationAttempts: new Map(), giftType: cloud ? 'chocolate' : 'star',
  };
  visit = current;
  for (const button of catalog.querySelectorAll('button')) button.disabled = true;
  lobbyStatus(THEMES[theme].name + ' 마을에 들어가고 있어요.');
  const saved = savedSession();
  const resume = saved?.theme === theme ? saved.token : undefined;
  const join = (token) => request('join', {
    body: token ? { theme, clientId, resume: token } : { theme, clientId },
    signal: current.controller.signal,
  });

  try {
    let state;
    try {
      state = await join(resume);
    } catch (error) {
      if (visit !== current || !resume || error.status !== 401) throw error;
      saveSession(undefined);
      state = await join();
    }
    if (visit !== current) return;
    current.token = state.token;
    saveSession(current);
    applyState(current, state);
    schedulePoll(current);
    void showVillage(current);
  } catch (error) {
    if (visit !== current) return;
    visit = undefined;
    for (const button of catalog.querySelectorAll('button')) button.disabled = false;
    const message = error instanceof VillageError ? error.message : '마을 연결을 확인하고 다시 들어와 주세요.';
    void loadLobby({ text: message, error: true });
  }
}

retry.addEventListener('click', () => void loadLobby());
for (const button of directions) {
  const direction = button.dataset.villageDirection;
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !visit?.movementEnabled || mode.value === 'tap') return;
    event.preventDefault();
    button.focus({ preventScroll: true });
    button.setPointerCapture?.(event.pointerId);
    pressedPointers.set(event.pointerId, direction);
    inputVector();
  });
  const release = (event) => {
    if (pressedPointers.delete(event.pointerId)) inputVector();
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener('click', (event) => {
    if (event.detail || !visit?.movementEnabled || mode.value === 'tap' || isEditing()) return;
    const key = 'direction-button';
    pressedKeys.set(key, direction);
    inputVector();
    const current = visit;
    clearTimeout(current.buttonTimer);
    current.buttonTimer = setTimeout(() => {
      if (visit === current && pressedKeys.delete(key)) inputVector();
    }, 170);
  });
}
sitButton.addEventListener('click', () => void setPose(visit?.action === 'sit' ? 'idle' : 'sit'));
cheerButton.addEventListener('click', () => void setPose('cheer'));
jumpButton.addEventListener('click', () => void setPose('jump'));
byId('village-rotate-left').addEventListener('click', () => visit?.renderer?.rotateCamera(-1));
byId('village-rotate-right').addEventListener('click', () => visit?.renderer?.rotateCamera(1));
byId('village-camera-height').addEventListener('click', () => visit?.renderer?.cycleCameraHeight());
byId('village-zoom-in').addEventListener('click', () => visit?.renderer?.zoomCamera?.(1));
byId('village-zoom-out').addEventListener('click', () => visit?.renderer?.zoomCamera?.(-1));
byId('village-camera-reset').addEventListener('click', () => visit?.renderer?.resetCamera?.());
mode.addEventListener('change', () => {
  if (!visit) return;
  clearInput();
  visit.renderer?.setControlMode(mode.value);
  updateMovement(visit);
});

chatChannel.addEventListener('change', () => {
  if (!visit) return;
  chatStatus('');
  syncTarget(visit);
});
chatRecipient.addEventListener('change', () => {
  if (!visit) return;
  visit.targetId = chatRecipient.value || undefined;
  chatStatus('');
  syncTarget(visit);
});
byId('village-chat-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void sendChat();
});
chatInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || composingChat || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) void sendChat();
});
function limitMessage(field) {
  const characters = [...field.value];
  if (characters.length > maxChatLength) field.value = characters.slice(0, maxChatLength).join('');
}
chatInput.addEventListener('compositionstart', () => {
  composingChat = true;
  updateChatControls();
});
chatInput.addEventListener('compositionend', () => {
  composingChat = false;
  limitMessage(chatInput);
  updateChatControls();
});
chatInput.addEventListener('input', (event) => {
  if (!composingChat && !event.isComposing) limitMessage(chatInput);
  chatStatus('');
  updateChatControls();
});
function fitComposerViewport() {
  if ((document.activeElement === chatInput || document.activeElement === commentInput) && window.visualViewport) {
    stage.style.setProperty('--village-live-height', window.visualViewport.height + 'px');
  }
}
for (const input of [chatInput, commentInput]) {
  input.addEventListener('focus', fitComposerViewport);
  input.addEventListener('blur', () => stage.style.removeProperty('--village-live-height'));
}
chat.addEventListener('toggle', () => {
  const current = visit;
  if (!chat.open) {
    stage.style.removeProperty('--village-live-height');
    if (current) current.history = undefined;
    return;
  }
  if (!current?.token) return;
  chatList.replaceChildren();
  olderChat.hidden = true;
  current.history = { ids: new Set() };
  renderChat(current, current.liveChat ?? []);
  void loadChatHistory(current);
});
olderChat.addEventListener('click', () => {
  if (visit?.history) void loadChatHistory(visit, visit.history.before);
});
window.visualViewport?.addEventListener('resize', fitComposerViewport);
byId('village-art-open').addEventListener('click', () => { if (visit) openArtwork(visit); });
byId('village-art-back').addEventListener('click', () => { if (visit) showArtGallery(visit); });
byId('village-art-close').addEventListener('click', () => artDialog.close());
artDialog.addEventListener('close', () => {
  const current = visit;
  if (!current) return;
  current.artId = undefined;
  const focus = current.artFocus;
  if (focus?.isConnected && focus !== document.body) focus.focus({ preventScroll: true });
  else byId('village-art-open').focus({ preventScroll: true });
  current.artFocus = undefined;
  stage.style.removeProperty('--village-live-height');
  updateMovement(current);
  updateAppreciationControls(current);
});
for (const button of giftTypes) {
  button.addEventListener('click', () => {
    if (!visit || button.hidden || button.disabled) return;
    visit.giftType = button.dataset.villageGift;
    artStatus('village-art-gift-status', '');
    updateAppreciationControls(visit);
  });
}
giftPlace.addEventListener('click', () => {
  const current = visit;
  if (current && !giftPlace.disabled) void appreciate(current, 'gift', current.giftType, 'village-art-gift-status');
});
byId('village-art-comment-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void sendArtworkComment();
});
commentInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || composingComment || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) void sendArtworkComment();
});
commentInput.addEventListener('compositionstart', () => {
  composingComment = true;
  updateAppreciationControls();
});
commentInput.addEventListener('compositionend', () => {
  composingComment = false;
  limitMessage(commentInput);
  updateAppreciationControls();
});
commentInput.addEventListener('input', (event) => {
  if (!composingComment && !event.isComposing) limitMessage(commentInput);
  artStatus('village-art-comment-status', '');
  updateAppreciationControls();
});

fullscreenButton.hidden = !document.fullscreenEnabled;
fullscreenButton.addEventListener('click', async () => {
  const current = visit;
  if (!current || fullscreenButton.disabled) return;
  fullscreenButton.disabled = true;
  sceneStatus(current);
  try {
    if (document.fullscreenElement === stage) await document.exitFullscreen();
    else {
      await stage.requestFullscreen();
      if (visit !== current && document.fullscreenElement === stage) await document.exitFullscreen();
    }
  } catch {
    if (visit === current) put('village-scene-status', '전체 화면으로 전환할 수 없어요.');
  } finally {
    fullscreenButton.disabled = false;
  }
});
document.addEventListener('fullscreenchange', () => {
  put('village-fullscreen', document.fullscreenElement === stage ? '전체 화면 종료' : '전체 화면');
});
byId('village-leave').addEventListener('click', () => {
  if (visit) endVisit(visit);
});
document.addEventListener('keydown', (event) => {
  if (!visit?.renderer || isEditing(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
  const key = event.key.toLowerCase();
  if (key === ' ' && !event.target?.closest?.('button, a, summary')) {
    event.preventDefault();
    if (!event.repeat && !jumpButton.disabled) void setPose('jump');
    return;
  }
  if ((key === 'q' || key === 'e') && !event.repeat) {
    event.preventDefault();
    visit.renderer.rotateCamera(key === 'q' ? -1 : 1);
    return;
  }
  const direction = keyDirection[key];
  if (!direction || !visit.movementEnabled || mode.value === 'tap') return;
  event.preventDefault();
  if (pressedKeys.has(key)) return;
  pressedKeys.set(key, direction);
  inputVector();
});
document.addEventListener('keyup', (event) => {
  if (pressedKeys.delete(event.key.toLowerCase())) inputVector();
});
document.addEventListener('focusin', () => { if (visit) updateMovement(visit); });
document.addEventListener('focusout', () => queueMicrotask(() => { if (visit) updateMovement(visit); }));
window.addEventListener('blur', () => clearInput());
document.addEventListener('visibilitychange', () => {
  const current = visit;
  if (!current) return;
  if (document.hidden) clearInput(current);
  updateMovement(current);
  current.renderer?.setPaused(document.hidden);
  if (!document.hidden && current.token) {
    clearTimeout(current.pollTimer);
    void poll(current);
  }
});
window.addEventListener('pagehide', () => {
  lobbyRequest += 1;
  if (visit) endVisit(visit, { suspend: true });
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) void loadLobby({ resume: true });
});
void loadLobby({ resume: true });
