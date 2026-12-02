const tracks = [
  ['눈길의 첫 발자국', '/music/christmas-01.mp3'],
  ['전나무에 불이 켜질 때', '/music/christmas-02.mp3'],
  ['창가의 코코아', '/music/christmas-03.mp3'],
  ['마지막 별빛', '/music/christmas-04.mp3']
];

const player = document.querySelector('#music-player');
if (player) mountPlayer(player);

function mountPlayer(root) {
  root.innerHTML = `
    <div class="post-music" role="group" aria-label="크리스마스 배경음악">
      <button type="button" class="music-toggle" aria-label="음악 재생" title="음악 재생"></button>
      <div class="music-labels">
        <span class="music-state" role="status">크리스마스 음악</span>
        <select class="music-track" aria-label="크리스마스 음악 곡 선택"></select>
      </div>
      <button type="button" class="music-next" aria-label="다음 곡 재생" title="다음 곡 재생"></button>
    </div>`;
  const toggle = root.querySelector('.music-toggle');
  const selector = root.querySelector('.music-track');
  const next = root.querySelector('.music-next');
  const state = root.querySelector('.music-state');
  const audio = new Audio();
  audio.volume = 0.24;
  audio.preload = 'none';
  for (const [index, [name]] of tracks.entries()) selector.add(new Option(name, String(index)));

  const preference = 'chohyunsoup.musicPaused';
  let stopped = false;
  try { stopped = sessionStorage.getItem(preference) === 'yes'; } catch {}
  let blocked = false;
  let attempt = 0;

  function setStopped(value) {
    stopped = value;
    try {
      if (value) sessionStorage.setItem(preference, 'yes');
      else sessionStorage.removeItem(preference);
    } catch {}
  }

  function render(playing, message) {
    toggle.classList.toggle('is-playing', playing);
    toggle.title = playing ? '음악 일시정지' : '음악 재생';
    toggle.setAttribute('aria-label', toggle.title);
    state.textContent = message;
  }

  async function play() {
    const currentAttempt = ++attempt;
    blocked = false;
    if (audio.error) audio.load();
    try {
      await audio.play();
    } catch (error) {
      if (currentAttempt !== attempt || stopped || error.name === 'AbortError') return;
      blocked = error.name === 'NotAllowedError';
      render(false, blocked ? '눌러서 음악 듣기' : '재생 실패 · 다시 듣기');
    }
  }

  function selectTrack(index) {
    selector.selectedIndex = index;
    audio.src = tracks[index][1];
  }

  function advance() {
    selectTrack((selector.selectedIndex + 1) % tracks.length);
    play();
  }

  toggle.addEventListener('click', () => {
    if (!audio.paused && !audio.ended) {
      ++attempt;
      blocked = false;
      setStopped(true);
      audio.pause();
      render(false, '음악 일시정지');
    } else {
      setStopped(false);
      play();
    }
  });
  selector.addEventListener('change', () => {
    setStopped(false);
    selectTrack(selector.selectedIndex);
    play();
  });
  next.addEventListener('click', () => {
    setStopped(false);
    advance();
  });

  audio.addEventListener('playing', () => render(true, '크리스마스 음악 · 재생 중'));
  audio.addEventListener('pause', () => {
    if (audio.paused && !audio.ended && !blocked) render(false, '음악 일시정지');
  });
  audio.addEventListener('ended', () => {
    if (!stopped) advance();
  });
  audio.addEventListener('error', () => {
    if (audio.error) render(false, '재생 실패 · 다시 듣기');
  });

  function startOnGesture(event) {
    if (!blocked || stopped || !event.isTrusted || root.contains(event.target)) return;
    if (event.type === 'keydown' && (event.repeat || event.ctrlKey || event.metaKey || event.altKey || ['Alt', 'Control', 'Meta', 'Shift', 'Escape'].includes(event.key))) return;
    play();
  }
  document.addEventListener('click', startOnGesture, true);
  document.addEventListener('keydown', startOnGesture, true);
  selectTrack(0);
  if (stopped) render(false, '음악 일시정지');
  else play();
}
