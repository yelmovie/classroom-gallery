import { THEMES, INKS } from './themes.js';
import { createArtworkCapture, createWall, paintDrawing, isInsideTemplate, sampleDrawings } from './art.js';
import { MAX_POINTS, MAX_STROKES, MIN_PEN_WIDTH, MAX_PEN_WIDTH, hasArtworkMessage } from './drawing-rules.js';

const get = (id) => document.getElementById(id);
const put = (id, value) => { get(id).textContent = value; };
const iconPaths = {
  spark: '<path d="M12 2c0 6 4 10 10 10-6 0-10 4-10 10 0-6-4-10-10-10 6 0 10-4 10-10Z"/><circle cx="12" cy="12" r="2"/>',
  brush: '<path d="m14 6 4-4 4 4-9 9-4-4 5-5ZM9 12c-3 0-4 2-4 4 0 1-1 3-3 3 5 2 9 0 9-4"/>',
  gallery: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  walk: '<circle cx="14" cy="4" r="2"/><path d="m7 21 3-5 2-8m-6 5 3-3 3-2 3 4 4 1m-8 2 4 2 2 4"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  expand: '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>',
  shrink: '<path d="M3 9h6V3m6 0v6h6m-18 6h6v6m6 0v-6h6"/>',
  popup: '<path d="M13 4h7v7m0-7-9 9m6-1v7H5V7h7"/>',
  chat: '<path d="M4 5h16v11h-8l-4 4v-4H4z"/><path d="M8 10h8m-8 3h5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  link: '<path d="m10 13 4-4m-5 7-2 2a3.5 3.5 0 0 1-5-5l5-5a3.5 3.5 0 0 1 5 0m0 7a3.5 3.5 0 0 0 5 0l5-5a3.5 3.5 0 0 0-5-5l-2 2"/>',
  undo: '<path d="M10 7H4m0 0 4-4M4 7l4 4m2-4h5a5 5 0 0 1 0 10h-5"/>',
  reset: '<path d="M4 11a8 8 0 1 1 1 6m-1-6V5m0 6h6"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7Zm0 0L11 13"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
};

function icon(name) {
  return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">' + iconPaths[name] + '</svg>';
}
document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  if (tag === 'button') el.type = 'button';
  return el;
}

function drawingThumb(drawing, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.setAttribute('aria-hidden', 'true');
  paintDrawing(canvas, drawing);
  return canvas;
}

async function api(path, body) {
  const response = await fetch(path, body === undefined ? { cache: 'no-store' } : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readResponse(response);
}

async function readResponse(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error || '연결을 다시 확인해 주세요.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function watchState({ polling, statePath, eventPath, interval, stateHandler, onOpen, onError }) {
  let stream;
  let timer;
  let request;
  let etag;
  let suspended = false;

  async function poll() {
    if (suspended || request || document.hidden) return;
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const headers = etag ? { 'If-None-Match': etag } : {};
      const response = await fetch(statePath, { cache: 'no-store', headers, signal: controller.signal });
      if (response.status !== 304) {
        const next = await readResponse(response);
        if (request === controller) {
          etag = response.headers.get('ETag');
          stateHandler(next);
        }
      }
      if (request === controller) onOpen();
    } catch (error) {
      if (request === controller) onError(error);
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = null;
        if (!suspended && !document.hidden) timer = setTimeout(poll, interval);
      }
    }
  }

  function onVisibility() {
    clearTimeout(timer);
    if (!document.hidden) void poll();
  }

  function start() {
    suspended = false;
    if (polling) {
      void poll();
      return;
    }
    stream = new EventSource(eventPath);
    stream.addEventListener('message', (event) => stateHandler(JSON.parse(event.data)));
    stream.addEventListener('open', onOpen);
    stream.addEventListener('error', onError);
  }

  function suspend() {
    suspended = true;
    clearTimeout(timer);
    request?.abort();
    request = null;
    stream?.close();
  }

  function restore(event) {
    if (event.persisted) start();
  }

  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', restore);
  if (polling) document.addEventListener('visibilitychange', onVisibility);
  start();
  return () => {
    suspend();
    window.removeEventListener('pagehide', suspend);
    window.removeEventListener('pageshow', restore);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

function showLoadingError(message, link) {
  put('loading', message);
  if (link) {
    get('loading').append(document.createElement('br'), link);
  }
}

function showDisplayError(error) {
  const back = element('a', '', '교사 화면으로 돌아가기');
  back.href = '/';
  const expired = [401, 403].includes(error.status);
  showLoadingError(expired ? '교사 화면에서 참여할 수업을 먼저 열어 주세요.' : '화면을 불러올 수 없어요. 연결을 확인해 주세요.', back);
}

function showStudentConnectionError(error) {
  if (error.status === 404) {
    showLoadingError(error.message);
    return;
  }
  const retry = element('a', '', '다시 연결하기');
  retry.href = location.href;
  showLoadingError('수업에 연결할 수 없어요. 네트워크를 확인해 주세요.', retry);
}

function openDisplayWindow(view, options, size) {
  const url = new URL('/', location.origin);
  url.search = new URLSearchParams({ view, ...options });
  return window.open(url, 'classroom-gallery-' + view, 'popup,resizable,scrollbars,' + size);
}

function closeDisplayWindow() {
  if (window.opener) window.close();
  else location.assign('/');
}

function joinQrSource(state, kind) {
  const query = new URLSearchParams({ room: state.room });
  if (kind === 'village') {
    if (!state.cloud && !state.villageUrl) return '';
    query.set('kind', 'village');
  }
  return '/api/qr?' + query;
}

function joinQrTitle(kind) {
  return kind === 'village' ? '3D 마을 입장 QR' : '학생 참여 QR';
}

async function startQrWindow(kind) {
  document.body.classList.add('display-window');
  const title = joinQrTitle(kind);
  document.title = title + ' · 우리 반 그림전';
  put('qr-window-title', title);
  get('qr-window-close').addEventListener('click', closeDisplayWindow);
  const image = get('qr-window-image');
  let currentState;

  function render(state) {
    currentState = state;
    const source = joinQrSource(state, kind);
    if (source && image.getAttribute('src') !== source) image.src = source;
    image.hidden = !source;
    put('qr-window-status', source ? '' : '이 수업에서는 3D 마을 입장 QR을 사용할 수 없어요.');
  }

  try {
    const state = await api('/api/host');
    render(state);
    get('qr-window').hidden = false;
    get('loading').hidden = true;
    watchState({
      polling: state.cloud, statePath: '/api/host', eventPath: '/api/events', interval: 1500,
      stateHandler: render, onOpen: () => render(currentState), onError: () => {
        image.removeAttribute('src');
        image.hidden = true;
        put('qr-window-status', '수업 연결을 확인하고 있어요.');
      },
    });
  } catch (error) {
    showDisplayError(error);
  }
}

function createTeacherExhibit(wall, canvasWall, onRead) {
  const flatButton = get('exhibit-mode-2d');
  const depthButton = get('exhibit-mode-3d');
  const zoneControls = get('exhibit-zone-controls');
  const zoneButtons = [...zoneControls.querySelectorAll('[data-exhibit-zone]')];
  const walkStart = get('exhibit-walk-start');
  const walkControls = get('exhibit-walk-controls');
  const walkBack = get('exhibit-walk-back');
  const walkNext = get('exhibit-walk-next');
  const lastWalkNode = 8;
  const layer = get('wall-exhibit-3d');
  const overview = { type: 'overview' };
  let view = overview;
  let snapshot;
  let attempt;
  let pendingModule;
  let importRetries = 0;
  let selection = 0;
  let wants3D = false;
  let reading = false;
  let suspended = false;

  function updateMode(phase, message = '') {
    const active = phase === '3d';
    const blocked = phase === 'loading';
    const moveFocus = !active && zoneControls.contains(document.activeElement) && !suspended;
    wall.dataset.exhibit = active ? '3d' : '2d';
    flatButton.setAttribute('aria-pressed', String(!active));
    depthButton.setAttribute('aria-pressed', String(active));
    depthButton.setAttribute('aria-disabled', String(blocked));
    depthButton.textContent = phase === 'error' ? '3D 다시 시도' : '3D 전시';
    zoneControls.hidden = !active;
    put('exhibit-status', message);
    canvasWall.setActive(!active && !suspended);
    if (moveFocus) flatButton.focus();
  }

  function detach() {
    const previous = attempt;
    attempt = undefined;
    selection += 1;
    if (!previous) return;
    clearTimeout(previous.timer);
    previous.controller.abort();
    previous.container.remove();
    try { previous.renderer?.destroy(); } catch (error) { console.warn('3D 전시 정리', error); }
  }

  function failed(candidate, error, message = '3D 전시를 열 수 없어 같은 수업을 2D로 표시해요.') {
    if (candidate !== attempt) return;
    console.warn('3D 전시', error);
    if (candidate.module && candidate.module === pendingModule) {
      pendingModule = undefined;
      importRetries += 1;
    }
    wants3D = false;
    detach();
    updateMode('error', message);
  }

  function resolveModule() {
    if (!pendingModule) {
      const path = '/exhibit-3d/runtime/exhibit.js';
      const requested = import(importRetries ? path + '?retry=' + importRetries : path).catch((error) => {
        if (pendingModule === requested) {
          importRetries += 1;
          pendingModule = undefined;
        }
        throw error;
      });
      pendingModule = requested;
    }
    return pendingModule;
  }

  async function load() {
    const theme = THEMES[snapshot?.theme];
    if (!theme || suspended || attempt) return;
    const container = element('div', 'exhibit-3d-surface');
    const controller = new AbortController();
    const candidate = { container, controller };
    attempt = candidate;
    layer.append(container);
    updateMode('loading', '3D 전시를 준비하고 있어요.');
    candidate.timer = setTimeout(() => failed(candidate, new Error('3D load timeout'),
      '3D 준비가 길어져 2D 전시를 이어가요. 연결을 확인하고 다시 시도할 수 있어요.'), 10000);
    try {
      candidate.module = resolveModule();
      const { mountExhibit } = await candidate.module;
      candidate.module = undefined;
      if (candidate !== attempt) return;
      const renderer = await mountExhibit({
        container, theme: theme.id, paintDrawing, signal: controller.signal,
        onPick: (id) => { void pick(id, candidate); },
        onFailure: (error) => failed(candidate, error),
        samples: sampleDrawings(theme),
      });
      if (candidate !== attempt) {
        renderer.destroy();
        return;
      }
      candidate.renderer = renderer;
      renderer.sync(snapshot);
      renderer.setView(view);
      renderer.setPaused(reading || document.hidden);
      clearTimeout(candidate.timer);
      if (candidate === attempt) updateMode('3d');
    } catch (error) {
      failed(candidate, error);
    }
  }

  function withRenderer(action) {
    const candidate = attempt;
    if (!candidate?.renderer) return;
    try { action(candidate.renderer); } catch (error) { failed(candidate, error); }
  }

  async function pick(id, candidate) {
    const renderer = candidate.renderer;
    const isCurrentDrawing = () => snapshot.drawings.some((drawing) => drawing.id === id);
    if (attempt !== candidate || !renderer || reading || document.hidden || !isCurrentDrawing()) return;
    const turn = ++selection;
    try {
      const focused = await renderer.focusDrawing(id);
      if (attempt !== candidate || selection !== turn || reading || !focused) return;
      if (isCurrentDrawing()) onRead(id);
      else renderer.setView(view);
    } catch (error) {
      failed(candidate, error);
    }
  }

  function resetView() {
    selection += 1;
    withRenderer((renderer) => renderer.setView(view));
  }

  function updateViewControls() {
    const walking = view.type === 'walk';
    const zoneId = view.type === 'overview' ? 'overview' : view.zoneId;
    for (const button of zoneButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.exhibitZone === zoneId));
    }
    walkStart.hidden = walking;
    walkControls.hidden = !walking;
    if (!walking) return;
    const start = view.node === 0;
    const end = view.node === lastWalkNode;
    walkBack.setAttribute('aria-disabled', String(start));
    walkNext.setAttribute('aria-disabled', String(end));
    put('exhibit-walk-status', (start ? '입구' : end ? '도착' : '산책') + ' ' + (view.node + 1) + ' / ' + (lastWalkNode + 1));
  }

  function goToView(next) {
    view = next;
    updateViewControls();
    resetView();
  }

  function walkBy(amount) {
    if (view.type !== 'walk' || wall.dataset.exhibit !== '3d' || reading || get('gallery-dialog').open) return;
    const node = view.node + amount;
    if (node >= 0 && node <= lastWalkNode) goToView({ type: 'walk', node });
  }

  function resetContext() {
    detach();
    view = overview;
    updateMode('2d');
    updateViewControls();
  }

  flatButton.addEventListener('click', () => {
    wants3D = false;
    resetContext();
  });
  function open3D(startAtEntrance = false) {
    if (depthButton.getAttribute('aria-disabled') === 'true' || attempt) return;
    if (startAtEntrance) goToView({ type: 'walk', node: 0 });
    wants3D = true;
    void load();
  }
  depthButton.addEventListener('click', () => open3D());
  for (const button of zoneButtons) {
    button.addEventListener('click', () => {
      const zoneId = button.dataset.exhibitZone;
      goToView(zoneId === 'overview' ? overview : { type: 'zone', zoneId });
    });
  }
  walkStart.addEventListener('click', () => {
    goToView({ type: 'walk', node: 0 });
    walkNext.focus();
  });
  walkBack.addEventListener('click', () => walkBy(-1));
  walkNext.addEventListener('click', () => walkBy(1));
  walkControls.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (!event.repeat) walkBy(event.key === 'ArrowLeft' ? -1 : 1);
  });
  document.addEventListener('visibilitychange', () => {
    selection += 1;
    withRenderer((renderer) => {
      renderer.setPaused(reading || document.hidden);
      if (!reading && !document.hidden) renderer.setView(view);
    });
  });
  window.addEventListener('pagehide', () => {
    suspended = true;
    detach();
    updateMode('2d');
  });
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    suspended = false;
    updateMode('2d');
    if (wants3D) void load();
  });

  return {
    open3D,
    sync(next) {
      const roomChanged = snapshot && snapshot.room !== next.room;
      const contextChanged = !snapshot || roomChanged || snapshot.theme !== next.theme;
      snapshot = next;
      if (contextChanged) {
        if (roomChanged) wants3D = false;
        resetContext();
        const labels = THEMES[next.theme].exhibitZones;
        for (const button of zoneButtons) {
          const label = labels[button.dataset.exhibitZone];
          if (label) button.textContent = label;
        }
        if (wants3D) void load();
      }
      withRenderer((renderer) => renderer.sync(next));
    },
    setReading(next) {
      if (reading === next) return;
      reading = next;
      selection += 1;
      withRenderer((renderer) => {
        renderer.setPaused(reading || document.hidden);
        if (!reading) renderer.setView(view);
      });
    },
    resetView,
  };
}

async function startExhibition(options, visitor = false) {
  const separate = visitor || options.get('view') === 'exhibit';
  const room = options.get('room');
  if (visitor && !room) {
    showLoadingError('교실 화면에 있는 QR 코드를 다시 찍어 들어와 주세요.');
    return;
  }
  const studentSuffix = '?room=' + encodeURIComponent(room);
  const statePath = visitor ? '/api/exhibition' + studentSuffix : '/api/host';
  if (separate) {
    document.body.classList.add('display-window', 'exhibit-window');
    document.title = visitor ? '우리 반 전시관' : '전시 화면 · 우리 반 그림전';
  }
  if (visitor) document.body.classList.add('student-exhibit');
  let state;
  try {
    state = await api(statePath);
  } catch (error) {
    if (visitor) {
      showStudentConnectionError(error);
      return;
    }
    if (separate) {
      showDisplayError(error);
      return;
    }
    if (error.status !== 401) {
      const reload = element('a', '', '다시 불러오기');
      reload.href = '/';
      showLoadingError('교사용 화면을 열 수 없어요. 네트워크 연결을 확인해 주세요.', reload);
      return;
    }
    state = await openClass();
  }

  const wall = get('wall');
  const canvasWall = createWall(get('wall-canvas'), openPreview);
  const exhibit = createTeacherExhibit(wall, canvasWall, (id) => {
    const drawing = publishedDrawings().find((item) => item.id === id);
    if (drawing) openPreview(drawing);
  });
  const reviewMode = get('review-mode');
  const previewDialog = get('preview-dialog');
  const galleryDialog = get('gallery-dialog');
  const qrDialog = get('qr-dialog');
  const exitProjectButton = get('exit-project');
  const exhibitFullscreen = get('exhibit-fullscreen');
  const themeButtons = new Map();
  let renderedRoom;
  let renderedVillageJoin;
  let renderedTheme;
  let renderedReview;
  let pendingMutation = false;
  let previewId;
  let previewOrigin;
  let stopWatching;
  let qrKind;
  let visitorDisconnected = false;

  for (const theme of visitor ? [] : Object.values(THEMES)) {
    const button = element('button', 'theme-button');
    button.setAttribute('aria-pressed', 'false');
    const thumb = element('span', 'theme-thumb');
    thumb.style.backgroundImage = 'url(' + theme.image + ')';
    thumb.append(drawingThumb({ template: theme.symbol, color: theme.colors[0], strokes: [] }, 72));
    const label = element('span', 'theme-label');
    label.append(element('strong', '', theme.name), element('small', '', theme.topic));
    const check = element('span', 'theme-check');
    check.innerHTML = icon('check');
    button.append(thumb, label, check);
    button.addEventListener('click', () => {
      if (state.theme !== theme.id) mutate('/api/host/theme', { theme: theme.id });
    });
    themeButtons.set(theme.id, button);
    get('theme-list').append(button);
  }

  function publishedDrawings() {
    return state.drawings.filter((drawing) => drawing.theme === state.theme && drawing.status === 'published').reverse();
  }

  function drawingLabel(drawing) {
    const templateLabel = THEMES[drawing.theme].templates.find(({ id }) => id === drawing.template)?.label;
    if (!drawing.strokes.length) return '글 작품';
    return drawing.message ? templateLabel + ' 그림과 글' : templateLabel + ' 그림';
  }

  function drawingDetailsLabel(drawing) {
    return [drawing.artistName, drawingLabel(drawing), '자세히 보기'].filter(Boolean).join(' ');
  }

  function openPreview(drawing, origin = {}) {
    const current = state.drawings.find(({ id, theme }) => id === drawing.id && theme === state.theme);
    if (!current) return;
    const opening = !previewDialog.open;
    if (opening) {
      previewOrigin = { room: state.room, theme: state.theme, mode: wall.dataset.exhibit, drawingId: drawing.id, ...origin };
      if (galleryDialog.open) galleryDialog.close();
    }
    previewId = current.id;
    const hasDrawing = current.strokes.length > 0;
    const hasWriting = Boolean(current.message);
    const canvas = get('preview-canvas');
    const writing = get('preview-message');
    const content = get('preview-content');
    content.dataset.kind = hasWriting ? hasDrawing ? 'combined' : 'writing' : 'drawing';
    canvas.hidden = !hasDrawing;
    writing.hidden = !hasWriting;
    put('preview-title', drawingLabel(current));
    put('preview-artist', current.artistName ?? '');
    get('preview-artist').hidden = !current.artistName;
    writing.textContent = current.message || '';
    if (hasDrawing) paintDrawing(canvas, { ...current, message: '' });
    syncPreviewNavigation();
    if (opening) {
      previewDialog.showModal();
      exhibit.setReading(true);
      window.dispatchEvent(new CustomEvent('gallery-preview', { detail: true }));
    }
    content.scrollTop = 0;
  }

  function syncPreviewNavigation() {
    const published = publishedDrawings();
    const index = published.findIndex(({ id }) => id === previewId);
    get('preview-navigation').hidden = index === -1 || published.length < 2;
    get('preview-previous').disabled = index < 1;
    get('preview-next').disabled = index === -1 || index >= published.length - 1;
    put('preview-position', index === -1 ? '' : (index + 1) + ' / ' + published.length);
    const moderation = get('preview-moderation');
    moderation.hidden = visitor || index === -1;
    if (!moderation.hidden && moderation.dataset.drawingId !== previewId) {
      moderation.dataset.drawingId = previewId;
      get('preview-action-error').hidden = true;
      get('preview-actions').replaceChildren(...moderationButtons(published[index]));
    }
  }

  function movePreview(offset) {
    const published = publishedDrawings();
    const index = published.findIndex(({ id }) => id === previewId);
    const target = published[index + offset];
    if (index !== -1 && target) openPreview(target);
  }

  function renderGallery(published = publishedDrawings()) {
    const entries = published.map((drawing, index) => {
      const item = element('button', 'gallery-item');
      item.dataset.drawingId = drawing.id;
      const words = drawing.message;
      item.append(drawingThumb(drawing, 96), element('strong', '', drawingLabel(drawing)));
      if (drawing.artistName) item.append(element('span', 'artist-tag', drawing.artistName));
      if (words) item.append(element('span', 'gallery-excerpt', words));
      item.setAttribute('aria-label', (index + 1) + '번째 ' + drawingDetailsLabel(drawing));
      item.addEventListener('click', () => openPreview(drawing, { gallery: true }));
      return item;
    });
    if (!entries.length) entries.push(element('p', 'small-message', '아직 전시 중인 작품이 없어요.'));
    get('gallery-list').replaceChildren(...entries);
  }

  function moderationButtons(drawing) {
    const published = drawing.status === 'published';
    const visibility = element('button', published ? 'button button-secondary' : 'button button-primary',
      published ? '전시 내리기' : '전시하기');
    const remove = element('button', 'button button-secondary', '삭제');
    visibility.addEventListener('click', () => moderate(published ? 'unpublish' : 'publish'));
    remove.addEventListener('click', () => {
      if (window.confirm('이 작품의 그림과 글, 받은 선물과 댓글을 삭제할까요? 삭제한 작품은 되돌릴 수 없어요.')) {
        void moderate('remove');
      }
    });
    async function moderate(action) {
      if (!await mutate('/api/host/drawing', { id: drawing.id, action })) return;
      if (previewDialog.open && previewId === drawing.id) previewDialog.close();
      const feedback = { publish: '작품을 전시했어요.', unpublish: '전시를 내렸어요. 작품 검토에서 다시 전시할 수 있어요.', remove: '작품을 삭제했어요.' };
      put('review-status', feedback[action]);
    }
    return [visibility, remove];
  }

  function renderDrawingList(list, id, pending) {
    const block = get(id);
    const rows = document.createDocumentFragment();
    for (const drawing of list) {
      const row = element('div', 'review-item');
      const label = drawingLabel(drawing);
      const preview = element('button', 'review-preview');
      const caption = element('span', 'review-caption');
      preview.setAttribute('aria-label', drawingDetailsLabel(drawing));
      caption.append(element('strong', '', label));
      if (drawing.artistName) caption.append(element('span', 'artist-tag', drawing.artistName));
      if (drawing.message) caption.append(element('span', 'review-excerpt', drawing.message));
      preview.append(drawingThumb(drawing, 72), caption);
      preview.addEventListener('click', () => openPreview(drawing, { trigger: preview }));
      row.append(preview);
      const buttons = element('div', 'review-buttons');
      buttons.append(...moderationButtons(drawing));
      row.append(buttons);
      rows.append(row);
    }
    if (pending && !list.length) rows.append(element('p', 'small-message', '기다리는 작품이 없어요.'));
    block.replaceChildren(rows);
  }

  function renderVillageJoin() {
    const url = state.cloud ? '' : state.villageUrl || '';
    const qr = joinQrSource(state, 'village');
    if (renderedVillageJoin?.url === url && renderedVillageJoin.qr === qr) return;
    renderedVillageJoin = { url, qr };
    get('village-join-section').hidden = !url;
    const projectCard = get('project-village-card');
    projectCard.hidden = !qr;
    projectCard.classList.toggle('project-village-3d-only', state.cloud);
    if (qr) get('project-village-qr').src = qr;
    else get('project-village-qr').removeAttribute('src');
    get('village-join-fallback').value = url;
    get('village-join-fallback').hidden = true;
    put('village-copy-status', '');
    const link = get('open-village-link');
    if (url) {
      link.href = url;
      get('host-village-qr').src = qr;
    } else {
      link.removeAttribute('href');
      get('host-village-qr').removeAttribute('src');
    }
  }

  function render(next = state) {
    if (next.room === state.room && next.revision < state.revision) return;
    state = next;
    const theme = THEMES[state.theme];
    const drawings = state.drawings.filter((drawing) => drawing.theme === theme.id);
    const published = drawings.filter((drawing) => drawing.status === 'published');
    const showSamples = get('samples').checked;
    if (renderedRoom !== state.room) {
      renderedRoom = state.room;
      if (!visitor) {
        for (const id of ['host-qr', 'project-qr']) get(id).src = joinQrSource(state, 'student');
        get('try-link').href = state.joinUrl;
        get('join-fallback').value = state.joinUrl;
        get('join-fallback').hidden = true;
        get('new-class').hidden = !state.cloud;
        put('copy-status', '');
        put('join-instructions', state.cloud ? '인터넷에 연결하고 QR을 찍어 참여해요.' : '같은 Wi-Fi에서 QR을 찍어 참여해요.');
      }
      if (previewDialog.open) previewDialog.close();
      if (galleryDialog.open) galleryDialog.close();
      if (qrDialog.open) qrDialog.close();
    }
    if (!visitor) renderVillageJoin();
    if (renderedTheme !== theme.id) {
      renderedTheme = theme.id;
      get('wall-backdrop').style.setProperty('--scene-image', 'url(' + theme.image + ')');
      put('wall-occasion', theme.name);
      put('wall-title', theme.title);
      put('wall-question', theme.question);
      put('lesson-topic', theme.date + ' / ' + theme.topic);
      put('lesson-context', theme.context);
      put('lesson-discussion', theme.discussion);
      for (const [id, button] of themeButtons) button.setAttribute('aria-pressed', String(id === theme.id));
      window.dispatchEvent(new CustomEvent('gallery-theme', { detail: theme.id }));
    }
    canvasWall.set(theme.id, published, showSamples);
    put('wall-count', published.length ? '함께 만든 작품 ' + published.length + '점' : showSamples ? '예시 작품' : '첫 작품을 기다리고 있어요');
    get('open-gallery').hidden = !published.length;
    exhibit.sync({ room: state.room, theme: theme.id, revision: state.revision, drawings: published, showSamples });
    const reviewKey = theme.id + ':' + drawings.map((drawing) => drawing.id + drawing.status).join(',');
    if (reviewKey !== renderedReview) {
      renderedReview = reviewKey;
      if (!visitor) {
        const pending = drawings.filter((drawing) => drawing.status === 'pending').reverse();
        put('pending-count', pending.length);
        put('published-count', published.length);
        renderDrawingList(pending, 'review-list', true);
        renderDrawingList(published.slice().reverse(), 'published-list', false);
      }
      if (galleryDialog.open) renderGallery(published.slice().reverse());
      if (previewDialog.open) {
        if (!drawings.some(({ id }) => id === previewId)) previewDialog.close();
        else syncPreviewNavigation();
      }
    }
    if (!visitor) reviewMode.checked = state.review;
  }

  async function mutate(path, payload) {
    if (pendingMutation) return;
    pendingMutation = true;
    reviewMode.disabled = true;
    for (const button of themeButtons.values()) button.disabled = true;
    put('review-status', '');
    get('preview-action-error').hidden = true;
    try {
      const next = await api(path, payload);
      if (next.drawings) {
        if (next.room !== state.room) {
          stopWatching();
          render(next);
          stopWatching = observeHost();
        } else render(next);
      }
      return true;
    } catch (error) {
      reviewMode.checked = state.review;
      put('review-status', error.message);
      if (previewDialog.open) {
        put('preview-action-error', error.message);
        get('preview-action-error').hidden = false;
      }
      return false;
    } finally {
      pendingMutation = false;
      reviewMode.disabled = false;
      for (const button of themeButtons.values()) button.disabled = false;
    }
  }

  function finishProject() {
    wall.classList.remove('is-projecting');
    document.documentElement.classList.remove('projecting');
    if (!previewDialog.open && !galleryDialog.open && !qrDialog.open) get('project-button').focus();
  }

  function enterProject() {
    wall.classList.add('is-projecting');
    document.documentElement.classList.add('projecting');
  }

  get('project-button').addEventListener('click', async () => {
    enterProject();
    exitProjectButton.focus();
    if (wall.requestFullscreen) {
      try { await wall.requestFullscreen(); } catch { /* Use the fixed-size presentation view. */ }
    }
  });

  async function leaveProject() {
    if (document.fullscreenElement === wall) await document.exitFullscreen().catch(finishProject);
    else finishProject();
  }

  async function detachProject() {
    const popup = openDisplayWindow('exhibit', {
      mode: wall.dataset.exhibit,
      samples: get('samples').checked ? 'on' : 'off',
    }, 'width=1180,height=760');
    put('project-window-status', popup ? '' : '팝업을 허용하고 전시 창을 다시 열어 주세요.');
    if (!popup) return;
    if (wall.classList.contains('is-projecting')) await leaveProject();
    popup.focus();
  }

  get('open-exhibit-window').addEventListener('click', detachProject);
  get('open-exhibit-from-stage').addEventListener('click', detachProject);
  exitProjectButton.addEventListener('click', () => {
    if (visitor) location.assign('/draw' + studentSuffix);
    else if (separate) closeDisplayWindow();
    else void leaveProject();
  });
  exhibitFullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === wall) await document.exitFullscreen();
      else await wall.requestFullscreen();
      put('project-window-status', '');
    } catch {
      put('project-window-status', '이 브라우저에서 전체 화면을 열 수 없어요.');
    }
  });
  document.addEventListener('fullscreenchange', () => {
    if (separate) {
      put('exhibit-fullscreen-label', document.fullscreenElement === wall ? '전체 화면 종료' : '전체 화면');
      return;
    }
    if (!document.fullscreenElement && wall.classList.contains('is-projecting')) finishProject();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !separate && !previewDialog.open && !galleryDialog.open && !qrDialog.open && !document.fullscreenElement && wall.classList.contains('is-projecting')) finishProject();
  });
  for (const trigger of document.querySelectorAll('[data-join-qr]')) {
    trigger.addEventListener('click', () => {
      qrKind = trigger.dataset.joinQr;
      const source = joinQrSource(state, qrKind);
      if (!source) return;
      put('qr-title', joinQrTitle(qrKind));
      put('qr-dialog-status', '');
      get('qr-enlarged').src = source;
      qrDialog.showModal();
    });
  }
  get('open-qr-window').addEventListener('click', () => {
    const popup = openDisplayWindow('qr', { kind: qrKind }, 'width=620,height=680');
    if (popup) {
      qrDialog.close();
      popup.focus();
    } else put('qr-dialog-status', '팝업을 허용하고 QR 창을 다시 열어 주세요.');
  });
  get('open-gallery').addEventListener('click', () => {
    exhibit.resetView();
    renderGallery();
    galleryDialog.showModal();
  });
  previewDialog.addEventListener('close', () => {
    if (previewDialog.open) return;
    const origin = previewOrigin;
    previewOrigin = undefined;
    previewId = undefined;
    exhibit.setReading(false);
    window.dispatchEvent(new CustomEvent('gallery-preview', { detail: false }));
    if (!origin || origin.room !== state.room || origin.theme !== state.theme || document.hidden) return;
    const galleryButton = get('open-gallery');
    if (!galleryButton.hidden && origin.gallery && origin.mode === '3d' && wall.dataset.exhibit === '3d') {
      renderGallery();
      galleryDialog.showModal();
      const item = [...get('gallery-list').querySelectorAll('[data-drawing-id]')]
        .find((entry) => entry.dataset.drawingId === origin.drawingId);
      item?.focus();
    } else if (origin.trigger?.isConnected) origin.trigger.focus();
    else if (!galleryButton.hidden) galleryButton.focus();
    else get(wall.dataset.exhibit === '3d' ? 'exhibit-mode-3d' : 'exhibit-mode-2d').focus();
  });
  get('preview-previous').addEventListener('click', () => movePreview(-1));
  get('preview-next').addEventListener('click', () => movePreview(1));
  get('new-class').addEventListener('click', () => {
    if (window.confirm('새 수업을 열면 참여 QR이 바뀌고 이 브라우저에서 이전 전시로 돌아갈 수 없어요. 새 수업을 열까요?')) {
      mutate('/api/host/start', { newRoom: true });
    }
  });
  get('samples').addEventListener('change', () => render());
  reviewMode.addEventListener('change', () => mutate('/api/host/review', { review: reviewMode.checked }));
  async function copyJoinUrl(url, fallbackId, statusId, success) {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      put(statusId, success);
    } catch {
      const field = get(fallbackId);
      field.hidden = false;
      field.focus();
      field.select();
      put(statusId, '아래 주소를 복사해 주세요.');
    }
  }
  get('copy-link').addEventListener('click', () => copyJoinUrl(state.joinUrl,
    'join-fallback', 'copy-status', '학생 참여 링크를 복사했어요.'));
  get('copy-village-link').addEventListener('click', () => copyJoinUrl(state.cloud ? '' : state.villageUrl,
    'village-join-fallback', 'village-copy-status', '3D 마을 입장 링크를 복사했어요.'));

  get('host').hidden = false;
  get('host-actions').hidden = separate;
  get('loading').hidden = true;
  if (separate) {
    enterProject();
    get('open-exhibit-from-stage').hidden = true;
    exhibitFullscreen.hidden = !document.fullscreenEnabled;
    put('exit-project-label', visitor ? '작품 만들기' : '전시 창 닫기');
    get('samples').checked = !visitor && options.get('samples') !== 'off';
  }
  render();
  if (separate && options.get('mode') === '3d') exhibit.open3D(visitor);
  stopWatching = observeHost();

  function observeHost() {
    return watchState({
      polling: visitor || state.cloud, statePath, eventPath: '/api/events', interval: 1500,
      stateHandler: (next) => {
        if (!state.cloud || next.room !== state.room || next.revision !== state.revision) render(next);
      },
      onOpen: () => {
        if (visitorDisconnected) {
          visitorDisconnected = false;
          put('project-window-status', '');
        }
        if (!visitor && get('host-connection').textContent !== '연결됨') put('host-connection', '연결됨');
      },
      onError: () => {
        if (visitor && !visitorDisconnected) {
          visitorDisconnected = true;
          put('project-window-status', '전시관에 다시 연결하고 있어요.');
        }
        if (!visitor && get('host-connection').textContent !== '다시 연결 중…') put('host-connection', '다시 연결 중…');
      },
    });
  }
}

function openClass() {
  const screen = get('host-start');
  const button = get('start-class');
  get('loading').hidden = true;
  screen.hidden = false;
  return new Promise((resolve) => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      put('start-status', '수업을 열고 있어요…');
      try {
        const state = await api('/api/host/start', {});
        screen.hidden = true;
        resolve(state);
      } catch (error) {
        put('start-status', error.message);
        button.disabled = false;
      }
    });
  });
}

const inkNames = ['아이보리', '남색', '분홍', '노랑', '민트', '파랑', '보라'];
const maxMessageLength = 160;
const maxDrawingZoom = 6;
const writingExamples = {
  christmas: '예: 혼자 있는 친구에게 같이 놀자고 말해 줄래요.',
  halloween: '예: 사람들이 호박을 파서 등불을 만드는 모습이 재미있었어요.',
  chuseok: '예: 쌀을 길러 주신 농부에게 고맙다고 말하고 싶어요.',
  hangeul: '예: 저는 “도란도란”을 좋아해요. 친구와 이야기하는 모습이 떠올라요.',
};

function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function startStudent() {
  document.body.classList.add('student-page');
  get('draw-eyeline').hidden = false;
  const room = new URLSearchParams(location.search).get('room');
  if (!room) {
    showLoadingError('교실 화면에 있는 QR 코드를 다시 찍어 들어와 주세요.');
    return;
  }

  const suffix = '?room=' + encodeURIComponent(room);
  let state;
  try {
    state = await api('/api/room' + suffix);
  } catch (error) {
    showStudentConnectionError(error);
    return;
  }
  const galleryUrl = '/draw' + suffix + '&view=gallery';
  get('student-exhibit-link').href = galleryUrl;
  get('student-village-link').href = state.villageUrl || galleryUrl + '&mode=3d';
  if (state.villageUrl) put('student-village-hint', state.cloud ? '캐릭터로 자유롭게 걷기' : '친구들과 함께 걷기');

  const canvas = get('drawing');
  const colorPicker = get('ink-color');
  const penSize = get('pen-size');
  penSize.min = MIN_PEN_WIDTH;
  penSize.max = MAX_PEN_WIDTH;
  const writing = get('student-message');
  const artistName = get('artist-name');
  const send = get('send-drawing');
  const saveArtwork = get('save-artwork');
  const templateButtons = new Map();
  const inkButtons = new Map();
  const drafts = new Map();
  const writings = new Map();
  const selections = new Map();
  let theme;
  let template;
  let ink = INKS[0];
  let draft;
  let active = null;
  const pointers = new Map();
  const view = { zoom: 1, x: 0.5, y: 0.5 };
  let pan = false;
  let gesture = null;
  let frame = 0;
  let sending = false;
  let saving = false;
  let lastSubmittedArtwork;
  let composing = false;
  let mode = 'drawing';

  function message(text, error = false) {
    put('student-status', text);
    get('student-status').dataset.error = String(error);
  }

  function refresh() {
    const hasDrawing = draft.strokes.length > 0;
    const hasWriting = hasArtworkMessage(writing.value);
    const length = [...writing.value].length;
    send.disabled = sending || composing || length > maxMessageLength || !hasWriting;
    saveArtwork.disabled = saving || composing || !(hasDrawing || hasWriting || lastSubmittedArtwork);
    writing.disabled = sending;
    artistName.disabled = sending;
    get('undo').disabled = sending || !hasDrawing;
    get('reset').disabled = sending || !hasDrawing;
    put('writing-count', length + ' / ' + maxMessageLength + '자');
    get('writing-count').dataset.overLimit = String(length > maxMessageLength);
    put('student-contents', hasWriting ? (hasDrawing ? '그림과 글을 함께 보내요.' : '글 작품을 보내요.') : '작품을 보내려면 글을 적어 주세요.');
    get('add-writing').hidden = hasWriting || mode === 'writing';
    for (const [id, button] of templateButtons) {
      button.disabled = sending;
      button.setAttribute('aria-pressed', String(id === template.id));
    }
    for (const [color, button] of inkButtons) button.setAttribute('aria-pressed', String(color === ink));
  }

  function chooseMode(next) {
    if (mode === next) return;
    clearPointers();
    mode = next;
    for (const id of ['drawing', 'writing']) {
      get(id + '-mode').setAttribute('aria-pressed', String(id === mode));
      get(id + '-panel').hidden = id !== mode;
    }
    refresh();
    if (mode === 'writing') writing.focus();
    else paintSoon();
    message('');
  }

  function saveWriting() {
    const characters = [...writing.value];
    if (characters.length > maxMessageLength) writing.value = characters.slice(0, maxMessageLength).join('');
    writings.set(theme.id, writing.value);
    refresh();
  }

  get('drawing-mode').addEventListener('click', () => chooseMode('drawing'));
  get('writing-mode').addEventListener('click', () => chooseMode('writing'));
  get('add-writing').addEventListener('click', () => chooseMode('writing'));
  writing.addEventListener('compositionstart', () => { composing = true; refresh(); });
  writing.addEventListener('compositionend', () => {
    composing = false;
    saveWriting();
  });
  writing.addEventListener('input', (event) => {
    if (composing || event.isComposing) refresh();
    else saveWriting();
  });

  function paintSoon() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const side = canvas.getBoundingClientRect().width;
      if (!side || !draft) return;
      const pixels = Math.max(1, Math.round(side * Math.min(devicePixelRatio || 1, 3)));
      if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
      paintDrawing(canvas, { template: template.id, color: template.color, strokes: draft.strokes }, view);
    });
  }

  function pointCount(strokes) {
    return strokes.reduce((total, stroke) => total + stroke.points.length, 0);
  }

  function chooseTemplate(item, announce = true) {
    clearPointers();
    setView(1);
    template = item;
    selections.set(theme.id, item.id);
    const key = theme.id + ':' + template.id;
    if (!drafts.has(key)) drafts.set(key, { strokes: [], requestId: null });
    draft = drafts.get(key);
    refresh();
    paintSoon();
    if (announce) message('도안 안쪽을 꾸며 보세요.');
  }

  function setTheme(next) {
    if (next.revision < state.revision) return;
    state = next;
    if (theme?.id === state.theme) return;
    const exists = Boolean(theme);
    if (composing) {
      composing = false;
      if (document.activeElement === writing) writing.blur();
    }
    theme = THEMES[state.theme];
    put('student-occasion', theme.name);
    put('student-theme', theme.title);
    put('student-question', theme.question);
    writing.value = writings.get(theme.id) || '';
    writing.placeholder = writingExamples[theme.id];
    templateButtons.clear();
    get('templates').replaceChildren();
    for (const item of theme.templates) {
      const button = element('button', 'template-button');
      button.append(drawingThumb({ template: item.id, color: item.color, strokes: [] }, 56), element('span', '', item.label));
      button.addEventListener('click', () => chooseTemplate(item));
      templateButtons.set(item.id, button);
      get('templates').append(button);
    }
    chooseTemplate(theme.templates.find((item) => item.id === selections.get(theme.id)) || theme.templates[0], false);
    message(exists ? '전시 주제가 바뀌었어요.' : '');
  }

  INKS.forEach((color, index) => {
    const button = element('button', 'ink-button');
    button.setAttribute('aria-label', inkNames[index]);
    const swatch = element('span');
    swatch.style.setProperty('--ink-swatch', color);
    button.append(swatch);
    button.addEventListener('click', () => { ink = color; colorPicker.value = ink; refresh(); });
    inkButtons.set(color, button);
    get('inks').append(button);
  });
  colorPicker.addEventListener('input', () => { ink = colorPicker.value; refresh(); });
  penSize.addEventListener('input', () => put('pen-label', penSize.value));

  function updateDraft() {
    draft.requestId = null;
    refresh();
    paintSoon();
  }

  get('undo').addEventListener('click', () => {
    clearPointers();
    draft.strokes.pop();
    updateDraft();
    message('마지막 획을 지웠어요.');
  });
  get('reset').addEventListener('click', () => {
    clearPointers();
    draft.strokes.length = 0;
    updateDraft();
    message('이 도안을 처음부터 다시 꾸밀 수 있어요.');
  });

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  function screenPoint(event, bounds) {
    return [(event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height];
  }
  function paperPoint([x, y]) {
    return [view.x + (x - 0.5) / view.zoom, view.y + (y - 0.5) / view.zoom];
  }
  function setView(zoom, anchor = [view.x, view.y], screen = [0.5, 0.5]) {
    view.zoom = clamp(zoom, 1, maxDrawingZoom);
    const half = 0.5 / view.zoom;
    view.x = clamp(anchor[0] - (screen[0] - 0.5) / view.zoom, half, 1 - half);
    view.y = clamp(anchor[1] - (screen[1] - 0.5) / view.zoom, half, 1 - half);
    if (view.zoom === 1) pan = false;
    const full = view.zoom === 1;
    get('drawing-zoom-out').disabled = full;
    get('drawing-zoom-reset').disabled = full;
    get('drawing-zoom-in').disabled = view.zoom === maxDrawingZoom;
    get('drawing-pan').disabled = full;
    get('drawing-pan').setAttribute('aria-pressed', String(pan));
    canvas.dataset.pan = String(pan);
    put('drawing-zoom-value', Math.round(view.zoom * 100) + '%');
    paintSoon();
  }
  function clearPointers() {
    active = null;
    gesture = null;
    for (const id of pointers.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    pointers.clear();
  }
  function changeZoom(zoom) {
    clearPointers();
    setView(zoom);
  }
  get('drawing-zoom-in').addEventListener('click', () => changeZoom(view.zoom * 2));
  get('drawing-zoom-out').addEventListener('click', () => changeZoom(view.zoom / 2));
  get('drawing-zoom-reset').addEventListener('click', () => changeZoom(1));
  get('drawing-pan').addEventListener('click', () => {
    pan = !pan;
    changeZoom(view.zoom);
  });
  canvas.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (pointers.size) return;
    const point = screenPoint(event, canvas.getBoundingClientRect());
    setView(view.zoom * Math.exp(-event.deltaY * 0.01), paperPoint(point), point);
  }, { passive: false });
  new ResizeObserver(paintSoon).observe(canvas);

  function gesturePosition() {
    const [a, b] = pointers.values();
    if (!b) return { center: a, distance: 1 };
    return {
      center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      distance: Math.max(0.001, Math.hypot(a[0] - b[0], a[1] - b[1])),
    };
  }
  function startGesture() {
    const { center, distance } = gesturePosition();
    gesture = { anchor: paperPoint(center), distance, zoom: view.zoom };
  }
  function eventPoint(event, bounds) {
    const [x, y] = paperPoint(screenPoint(event, bounds));
    return [
      Math.round(clamp(x, 0, 1) * 100000) / 100000,
      Math.round(clamp(y, 0, 1) * 100000) / 100000,
    ];
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (sending || event.button !== 0 || pointers.size >= 2) return;
    if (pointers.size && (event.pointerType !== 'touch' || active?.type === 'pen')) return;
    const bounds = canvas.getBoundingClientRect();
    pointers.set(event.pointerId, screenPoint(event, bounds));
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size === 2 || pan) {
      if (active) {
        // A second finger can start a pinch either before drawing or halfway through a line.
        if (active.stroke.points.length === 1) draft.strokes.pop();
        active = null;
        updateDraft();
      }
      startGesture();
      message('');
      return;
    }
    const count = pointCount(draft.strokes);
    if (draft.strokes.length >= MAX_STROKES || count >= MAX_POINTS) {
      message('그림판이 가득 찼어요. 마지막 획을 지우거나 글을 적어 작품을 보내 주세요.');
      return;
    }
    const point = eventPoint(event, bounds);
    if (!isInsideTemplate(template.id, ...point)) {
      message('색이 있는 도안 안쪽에서 그리기 시작해 보세요.');
      return;
    }
    const stroke = { color: ink, width: penSize.valueAsNumber, points: [point] };
    active = { pointerId: event.pointerId, type: event.pointerType, stroke, count: count + 1 };
    draft.strokes.push(stroke);
    message('');
    updateDraft();
  });
  function extendStroke(event, bounds) {
    if (event.pointerId !== active?.pointerId || active.count >= MAX_POINTS) return;
    const events = event.getCoalescedEvents?.();
    const points = active.stroke.points;
    const minDistance = 0.75 / (bounds.width * view.zoom);
    for (const sample of events?.length ? events : [event]) {
      const point = eventPoint(sample, bounds);
      const previous = points.at(-1);
      if (Math.hypot(point[0] - previous[0], point[1] - previous[1]) < minDistance) continue;
      points.push(point);
      active.count += 1;
      if (active.count >= MAX_POINTS) break;
    }
    paintSoon();
  }
  canvas.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    const bounds = canvas.getBoundingClientRect();
    pointers.set(event.pointerId, screenPoint(event, bounds));
    if (gesture) {
      const { center, distance } = gesturePosition();
      setView(gesture.zoom * distance / gesture.distance, gesture.anchor, center);
    } else extendStroke(event, bounds);
  });
  function endStroke(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (event.pointerId === active?.pointerId) {
      if (event.type === 'pointerup') extendStroke(event, canvas.getBoundingClientRect());
      active = null;
    }
    if (pointers.size && gesture) startGesture();
    else gesture = null;
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, endStroke);

  function currentArtwork() {
    return {
      theme: theme.id, template: template.id, color: template.color,
      strokes: [...draft.strokes], message: hasArtworkMessage(writing.value) ? writing.value.trim() : '',
      artistName: artistName.value.trim(),
    };
  }

  saveArtwork.addEventListener('click', async () => {
    if (saveArtwork.disabled) return;
    const current = currentArtwork();
    const artwork = current.strokes.length || current.message ? current : lastSubmittedArtwork;
    saving = true;
    refresh();
    try {
      const capture = createArtworkCapture(artwork);
      const image = await new Promise((resolve) => capture.toBlob(resolve, 'image/png'));
      if (!image) throw new Error('PNG capture failed');
      const url = URL.createObjectURL(image);
      const download = element('a');
      download.href = url;
      download.download = '우리-반-그림전-내-작품.png';
      document.body.append(download);
      download.click();
      download.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      message('작품 PNG 저장을 시작했어요.');
    } catch {
      message('작품을 저장하지 못했어요. 다시 눌러 주세요.', true);
    } finally {
      saving = false;
      refresh();
    }
  });

  send.addEventListener('click', async () => {
    if (send.disabled) return;
    clearPointers();
    sending = true;
    const submitted = draft;
    const artwork = currentArtwork();
    if (submitted.sentMessage !== artwork.message || submitted.sentArtistName !== artwork.artistName) {
      submitted.sentMessage = artwork.message;
      submitted.sentArtistName = artwork.artistName;
      submitted.requestId = null;
    }
    submitted.requestId ??= newRequestId();
    refresh();
    message('작품을 보내고 있어요…');
    try {
      const result = await api('/api/draw' + suffix, { ...artwork, requestId: submitted.requestId });
      lastSubmittedArtwork = artwork;
      submitted.strokes.length = 0;
      submitted.requestId = null;
      writings.delete(artwork.theme);
      if (theme.id === artwork.theme) writing.value = '';
      paintSoon();
      message(result.status === 'pending' ? '작품을 보냈어요! 선생님이 확인하면 전시에 올라가요.' : '작품이 전시 화면에 올라갔어요!');
    } catch (error) {
      message(error.message, true);
      if (error.status === 409) {
        try { setTheme(await api('/api/room' + suffix)); } catch { /* State tracking retries independently. */ }
      }
    } finally {
      sending = false;
      refresh();
    }
  });

  get('student').hidden = false;
  get('loading').hidden = true;
  setTheme(state);
  let disconnected = false;
  watchState({
    polling: state.cloud, statePath: '/api/room' + suffix, eventPath: '/api/events' + suffix, interval: 7000,
    stateHandler: setTheme,
    onOpen: () => {
      if (disconnected) message('다시 연결됐어요.');
      disconnected = false;
    },
    onError: () => {
      if (!disconnected) message('교실 화면과 다시 연결하고 있어요. 만들던 작품은 이 화면에 남아요.', true);
      disconnected = true;
    },
  });
}

const viewOptions = new URLSearchParams(location.search);
if (/^\/draw\/?$/.test(location.pathname)) {
  if (viewOptions.get('view') === 'gallery') startExhibition(viewOptions, true);
  else startStudent();
}
else if (viewOptions.get('view') === 'qr') startQrWindow(viewOptions.get('kind'));
else startExhibition(viewOptions);
