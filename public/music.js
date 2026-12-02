import { DEFAULT_THEME, THEMES } from './themes.js';
import { BUILTIN_MUSIC } from './music-library.js';

const panel = document.getElementById('music-tools');
const projector = document.getElementById('project-music');

if (panel && projector && !/^\/draw\/?$/.test(location.pathname) && new URLSearchParams(location.search).get('view') !== 'qr') {
  setupMusic(panel, projector);
}

function openSavedLibrary() {
  if (!window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open('classroom-doodle-wall-music');
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('playlists')) {
        db.close();
        resolve(null);
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

async function readSavedTracks(library, theme) {
  const db = await library;
  if (!db) return [];
  return new Promise((resolve) => {
    const transaction = db.transaction('playlists', 'readonly');
    const request = transaction.objectStore('playlists').get(theme);
    transaction.oncomplete = () => {
      const files = Array.isArray(request.result) ? request.result : [];
      resolve(files
        .filter((file) => file instanceof Blob && file.size > 0)
        .map((file, index) => ({ key: 'saved:' + index, title: file.name || '저장한 곡 ' + (index + 1), file })));
    };
    transaction.onabort = () => resolve([]);
  });
}

function setupMusic(panel, projector) {
  panel.classList.add('rail-section', 'music-panel');
  panel.innerHTML = `
    <h2>전시 음악</h2>
    <div class="music-player" hidden>
      <label>곡 선택<select data-track></select></label>
      <button type="button" class="button button-primary" data-play>재생</button>
      <label class="music-volume">음량 <input type="range" min="0" max="100" value="20"></label>
      <label>반복 재생<select data-repeat>
        <option value="one">한 곡 반복</option>
        <option value="all">전체 반복</option>
        <option value="off">반복 안 함</option>
      </select></label>
    </div>
    <p class="small-message" role="status">이 테마에 등록된 곡이 없어요.</p>`;
  projector.classList.add('project-music');
  const projectPlay = document.createElement('button');
  projectPlay.type = 'button';
  projectPlay.className = 'button button-secondary';
  projectPlay.hidden = true;

  const find = (selector) => panel.querySelector(selector);
  const trackList = find('[data-track]');
  const playButton = find('[data-play]');
  const player = find('.music-player');
  const status = find('[role=status]');
  const volume = find('input[type=range]');
  const repeat = find('[data-repeat]');
  const projectRepeat = repeat.cloneNode(true);
  projectRepeat.setAttribute('aria-label', '반복 재생');
  projectRepeat.hidden = true;
  projector.append(projectPlay, projectRepeat);

  const audio = new Audio();
  audio.preload = 'none';
  audio.volume = 0.2;
  audio.loop = repeat.value === 'one';
  const library = openSavedLibrary().catch(() => null);
  const savedByTheme = new Map();
  let currentTheme;
  let tracks = [];
  let currentTrack;
  let source;
  let objectURL;
  let ducking = false;
  let previewOpen = false;

  function applyVolume() {
    audio.volume = Number(volume.value) / 100 * (ducking ? 0.35 : 1);
  }

  function setDucking(next) {
    if (ducking === next) return;
    ducking = next;
    applyVolume();
  }

  function syncPlayback() {
    const playing = !audio.paused && !audio.ended;
    playButton.textContent = playing ? '일시정지' : '재생';
    projectPlay.textContent = playing ? '음악 일시정지' : '음악 재생';
  }

  function clearAudio() {
    setDucking(false);
    audio.pause();
    if (source) {
      audio.removeAttribute('src');
      source = undefined;
      audio.load();
    }
    if (objectURL) {
      URL.revokeObjectURL(objectURL);
      objectURL = undefined;
    }
    syncPlayback();
  }

  function selectTrack(track) {
    if (track?.key !== currentTrack?.key) clearAudio();
    currentTrack = track;
    trackList.value = track?.key ?? '';
    player.hidden = !track;
    projectPlay.hidden = !track;
    projectRepeat.hidden = !track;
  }

  function trackGroup(label, songs) {
    const group = document.createElement('optgroup');
    group.label = label;
    group.append(...songs.map((song) => new Option(song.title, song.key)));
    return group;
  }

  function showTrackCount() {
    status.textContent = tracks.length ? THEMES[currentTheme].name + ' 음악 ' + tracks.length + '곡' : '이 테마에 등록된 곡이 없어요.';
  }

  function renderPlaylist(builtin, saved) {
    const groups = [];
    if (builtin.length) groups.push(trackGroup('기본 제공곡', builtin));
    if (saved.length) groups.push(trackGroup('내가 저장한 곡', saved));
    tracks = [...builtin, ...saved];
    trackList.replaceChildren(...groups);
    selectTrack(tracks.find((track) => track.key === currentTrack?.key) ?? tracks[0]);
    showTrackCount();
  }

  async function switchTheme(theme) {
    if (!Object.hasOwn(THEMES, theme) || theme === currentTheme) return;
    currentTheme = theme;
    selectTrack(undefined);
    const builtin = (BUILTIN_MUSIC[theme] ?? []).map((track) => ({ ...track, key: 'builtin:' + track.id }));
    renderPlaylist(builtin, []);

    if (!savedByTheme.has(theme)) savedByTheme.set(theme, readSavedTracks(library, theme).catch(() => []));
    const saved = await savedByTheme.get(theme);
    if (theme === currentTheme && saved.length) renderPlaylist(builtin, saved);
  }

  function reportPlaybackError() {
    clearAudio();
    status.textContent = '이 곡을 재생할 수 없어요. 연결을 확인한 뒤 다시 시도해 주세요.';
  }

  async function playCurrent() {
    if (!currentTrack) return;
    if (!source) {
      if (currentTrack.file) objectURL = URL.createObjectURL(currentTrack.file);
      source = objectURL ?? currentTrack.src;
      audio.src = source;
    }
    const playingSource = source;
    try {
      await audio.play();
      if (source === playingSource) {
        setDucking(previewOpen && !audio.paused);
        showTrackCount();
      }
    } catch (error) {
      if (source === playingSource && error.name !== 'AbortError') reportPlaybackError();
    }
  }

  function togglePlayback() {
    if (audio.paused || audio.ended) void playCurrent();
    else audio.pause();
  }

  function setRepeat(mode) {
    repeat.value = projectRepeat.value = mode;
    audio.loop = mode === 'one';
  }

  trackList.addEventListener('change', () => {
    selectTrack(tracks.find((track) => track.key === trackList.value));
    showTrackCount();
  });
  playButton.addEventListener('click', togglePlayback);
  projectPlay.addEventListener('click', togglePlayback);
  volume.addEventListener('input', () => {
    ducking = false;
    applyVolume();
  });
  repeat.addEventListener('change', () => setRepeat(repeat.value));
  projectRepeat.addEventListener('change', () => setRepeat(projectRepeat.value));
  for (const type of ['play', 'pause', 'ended']) audio.addEventListener(type, () => {
    if (audio.paused || audio.ended) setDucking(false);
    syncPlayback();
  });
  audio.addEventListener('ended', () => {
    if (!audio.ended || repeat.value !== 'all' || !tracks.length) return;
    const index = tracks.indexOf(currentTrack);
    selectTrack(tracks[(index + 1) % tracks.length]);
    void playCurrent();
  });
  audio.addEventListener('error', () => {
    if (source && audio.error) reportPlaybackError();
  });
  window.addEventListener('gallery-theme', (event) => { void switchTheme(event.detail); });
  window.addEventListener('gallery-preview', (event) => {
    previewOpen = event.detail;
    setDucking(previewOpen && !audio.paused && !audio.ended);
  });
  window.addEventListener('gallery-stop-music', () => audio.pause());
  window.addEventListener('pagehide', () => audio.pause());
  void switchTheme(DEFAULT_THEME);
}
