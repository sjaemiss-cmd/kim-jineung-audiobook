'use strict';
const el = id => document.getElementById(id);
const audio = el('audio');
const seekBar = el('seekBar');
const playBtn = el('playBtn');
const playIcon = el('playIcon');
const byNumber = new Map(library.map(x => [x.n, x]));
const storageKey = 'kim-llm-audio-position-v1';
const themeKey = 'kim-llm-theme-v1';
const params = new URL(location.href).searchParams;

let saved;
try { saved = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { saved = {}; }
saved.times ||= {};

let lesson, kind, key, restoring = false, offlineReady = false, isScrubbing = false;
let lastWrite = 0, jumpTo = null, localAudioUrl = null, sourceGeneration = 0;

const chapterNames = ['시작하며', '상황 발생', '사고 과정', '원리 학습', '직접 실험', '실제 구현', '의사결정', '개발 현황'];
const format = seconds => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
};

function applyTheme(t) {
  if (t === 'light' || t === 'dark') {
    document.documentElement.dataset.theme = t;
    localStorage.setItem(themeKey, t);
  } else {
    delete document.documentElement.dataset.theme;
  }
  const isLight = getComputedStyle(document.documentElement).colorScheme.includes('light') || document.documentElement.dataset.theme === 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = isLight ? '#f8fafc' : '#090d16';
}
const savedTheme = localStorage.getItem(themeKey);
if (savedTheme) applyTheme(savedTheme);
el('themeToggle').onclick = () => {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  applyTheme(cur === 'light' ? 'dark' : 'light');
};

function updateProgressBars() {
  for (const item of library) {
    const fill = document.getElementById('prog-' + item.n);
    if (!fill) continue;
    const pos = Number(saved.times[item.n + '-main']) || 0;
    const pct = item.main.seconds > 0 ? Math.min(100, (pos / item.main.seconds) * 100) : 0;
    fill.style.width = pct.toFixed(1) + '%';
  }
}

function persist() {
  if (!restoring && audio.readyState && key && Number.isFinite(audio.currentTime)) {
    saved.times[key] = audio.ended ? 0 : audio.currentTime;
    updateProgressBars();
  }
  try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch {}
}

function seekBy(delta) {
  if (Number.isFinite(audio.duration)) {
    audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + delta));
  }
}

function syncPlayUI() {
  const playing = !audio.paused && !audio.ended;
  playIcon.textContent = playing ? '⏸' : '▶';
  playBtn.setAttribute('aria-label', playing ? '일시정지' : '재생');
}

function setRate(rate) {
  const r = Number(rate) || 1;
  audio.playbackRate = r;
  saved.rate = r;
  for (const b of document.querySelectorAll('#speedPills button')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.rate) === r));
  }
  persist();
}

async function offlineState(currentKey, url) {
  if (!offlineReady) return;
  try {
    const exists = await (await caches.open('kim-llm-tracks-v1')).match(url, { ignoreVary: true });
    if (key !== currentKey) return;
    el('save').disabled = Boolean(exists);
    el('save').textContent = exists ? '✓ 오프라인 저장됨' : '오프라인 저장';
  } catch {
    el('status').textContent = '이 브라우저에서는 MP3 받기를 이용해 주세요.';
  }
}

async function openTrack(url) {
  const generation = ++sourceGeneration;
  if (localAudioUrl) { URL.revokeObjectURL(localAudioUrl); localAudioUrl = null; }
  audio.removeAttribute('src');
  audio.load();
  let file;
  if ('caches' in window) {
    try {
      const response = await (await caches.open('kim-llm-tracks-v1')).match(url, { ignoreVary: true });
      if (response) file = await response.blob();
    } catch {}
  }
  if (sourceGeneration !== generation) return;
  if (file) localAudioUrl = URL.createObjectURL(file.slice(0, file.size, 'audio/mpeg'));
  audio.src = localAudioUrl || url;
  audio.load();
}

function choose(n, track, autoPlay = false) {
  const next = byNumber.get(n);
  if (!next || !['main', 'quiz'].includes(track)) return;
  if (key === n + '-' + track) {
    if (autoPlay && audio.paused) audio.play().catch(() => {});
    return;
  }
  if (key) { persist(); audio.pause(); }
  lesson = next; kind = track; key = n + '-' + track;

  const loc = new URL(location.href);
  loc.searchParams.set('lesson', String(n));
  loc.searchParams.set('track', kind);
  history.replaceState(null, '', loc);
  saved.n = n; saved.track = kind;
  restoring = true;
  jumpTo = null;

  const entry = lesson[kind];
  const label = kind === 'main' ? '본편' : '연습문제';
  const pos = Number(saved.times[key]) || 0;
  audio.preload = pos || autoPlay ? 'metadata' : 'none';
  openTrack(entry.url);

  const rate = Number(saved.rate) || 1;
  audio.playbackRate = rate;

  el('trackLabel').textContent = n + '강 · ' + label + ' · ' + format(entry.seconds);
  el('trackTitle').textContent = lesson.title;
  el('curTime').textContent = format(pos);
  el('durTime').textContent = format(entry.seconds);
  seekBar.value = entry.seconds > 0 ? Math.round((pos / entry.seconds) * 1000) : 0;

  el('chapterRow').hidden = kind !== 'main';
  el('chapters').replaceChildren(new Option('원하는 구간으로 바로 이동…', ''));
  for (const chapter of entry.chapters || []) {
    const title = chapter.section.endsWith('_study') ? '정독 노트' : (chapterNames[Number(chapter.section.slice(0, 2))] || chapter.section);
    el('chapters').add(new Option(format(chapter.start) + ' · ' + title, String(chapter.start)));
  }

  el('mainTrack').setAttribute('aria-pressed', String(kind === 'main'));
  el('quizTrack').setAttribute('aria-pressed', String(kind === 'quiz'));
  el('position').textContent = pos > 2 ? format(pos) + '부터 이어듣기' : '';
  el('bookLink').href = lesson.book;
  el('scriptLink').href = lesson.script + (kind === 'quiz' ? '#quiz' : '');
  el('download').href = entry.url;
  el('download').download = '김지능-' + n + '강-' + label + '.mp3';
  el('status').textContent = '';
  el('save').textContent = '오프라인 저장';
  el('save').disabled = !offlineReady;
  offlineState(key, entry.url);

  for (const card of document.querySelectorAll('.lesson-card')) {
    card.classList.toggle('is-active', Number(card.dataset.n) === n);
  }
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: n + '강 ' + lesson.title + ' · ' + label,
      artist: '김지능의 LLM 개발기 (Sohee)'
    });
  }
  syncPlayUI();
  persist();
  if (autoPlay) audio.play().catch(() => {});
}

audio.addEventListener('loadedmetadata', () => {
  const pos = jumpTo ?? (Number(saved.times[key]) || 0);
  if (pos >= 0 && pos < audio.duration - 1) audio.currentTime = pos;
  jumpTo = null;
  restoring = false;
  audio.playbackRate = Number(saved.rate) || 1;
});
audio.addEventListener('timeupdate', () => {
  if (!isScrubbing && Number.isFinite(audio.duration) && audio.duration > 0) {
    seekBar.value = Math.round((audio.currentTime / audio.duration) * 1000);
    el('curTime').textContent = format(audio.currentTime);
    el('durTime').textContent = format(audio.duration);
  }
  if (Date.now() - lastWrite >= 1000) { persist(); lastWrite = Date.now(); }
});
audio.addEventListener('play', () => { el('position').textContent = ''; syncPlayUI(); });
audio.addEventListener('pause', () => { persist(); syncPlayUI(); });
audio.addEventListener('ended', () => { persist(); syncPlayUI(); });
audio.addEventListener('seeked', persist);
audio.addEventListener('error', () => {
  el('status').textContent = '음원을 열 수 없어요. 네트워크 연결이나 오프라인 저장 여부를 확인해 주세요.';
  syncPlayUI();
});

seekBar.addEventListener('input', () => {
  isScrubbing = true;
  const total = Number.isFinite(audio.duration) ? audio.duration : (lesson ? lesson[kind].seconds : 0);
  el('curTime').textContent = format((Number(seekBar.value) / 1000) * total);
});
seekBar.addEventListener('change', () => {
  const total = Number.isFinite(audio.duration) ? audio.duration : 0;
  if (total > 0) audio.currentTime = (Number(seekBar.value) / 1000) * total;
  isScrubbing = false;
});

playBtn.onclick = () => {
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
};
el('mainTrack').onclick = () => choose(lesson.n, 'main');
el('quizTrack').onclick = () => choose(lesson.n, 'quiz');
el('back').onclick = () => seekBy(-15);
el('forward').onclick = () => seekBy(15);

for (const btn of document.querySelectorAll('#speedPills button')) {
  btn.onclick = () => setRate(btn.dataset.rate);
}

el('chapters').onchange = () => {
  const choice = el('chapters').value;
  if (choice === '') return;
  const target = Number(choice);
  if (audio.readyState >= 1) audio.currentTime = target;
  else { jumpTo = target; audio.preload = 'metadata'; audio.load(); }
  el('position').textContent = format(target) + '부터 듣기';
};

window.addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

// Build Curriculum Shelf
let totalSec = 0;
for (const item of library) {
  totalSec += item.main.seconds + item.quiz.seconds;
  const li = document.createElement('li');
  li.className = 'lesson-card';
  li.dataset.n = String(item.n);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lesson-main-btn';
  btn.innerHTML =
    `<span class="lesson-num">${item.n}강</span>` +
    `<span class="lesson-info"><span class="lesson-title"></span><span class="lesson-meta">본편 ${format(item.main.seconds)} · 퀴즈 ${format(item.quiz.seconds)}</span></span>` +
    `<span class="lesson-play-pill">▶ 듣기</span>`;
  btn.querySelector('.lesson-title').textContent = item.title;
  btn.onclick = () => {
    choose(item.n, 'main', true);
    if (window.innerWidth <= 960) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const prog = document.createElement('div');
  prog.className = 'lesson-progress-track';
  const fill = document.createElement('div');
  fill.className = 'lesson-progress-fill';
  fill.id = 'prog-' + item.n;
  prog.append(fill);

  const sub = document.createElement('div');
  sub.className = 'lesson-sublinks';
  sub.innerHTML =
    `<a href="${item.book}">📖 교재 읽기</a>` +
    `<a href="${item.script}">🎙️ 대본 보기</a>` +
    `<a href="?lesson=${item.n}&amp;track=quiz">🎯 퀴즈만 듣기</a>`;

  li.append(btn, prog, sub);
  el('lessons').append(li);
}
el('totalDuration').textContent = '총 5강 · ' + format(totalSec);
updateProgressBars();

// Init Selection & Rate
const initRate = Number(saved.rate) || 1;
for (const b of document.querySelectorAll('#speedPills button')) {
  b.setAttribute('aria-pressed', String(Number(b.dataset.rate) === initRate));
}
const fromLink = byNumber.has(Number(params.get('lesson')));
const initialLesson = fromLink ? Number(params.get('lesson')) : (byNumber.has(saved.n) ? saved.n : 1);
const lastTrack = saved.n === initialLesson && saved.track === 'quiz' ? 'quiz' : 'main';
const selectedTrack = params.get('track');
choose(initialLesson, ['main', 'quiz'].includes(selectedTrack) ? selectedTrack : lastTrack);

if ('mediaSession' in navigator) {
  for (const [action, handler] of [['seekbackward', () => seekBy(-15)], ['seekforward', () => seekBy(15)]]) {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch {}
  }
}
if ('serviceWorker' in navigator && 'caches' in window) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    offlineReady = true; offlineState(key, lesson[kind].url);
  }).catch(() => { el('status').textContent = '오프라인 청취에는 MP3 받기를 이용해 주세요.'; });
}
el('save').onclick = async () => {
  const target = key, url = lesson[kind].url;
  el('save').disabled = true;
  el('status').textContent = '음원을 저장하는 중…';
  try {
    const cache = await caches.open('kim-llm-tracks-v1');
    await cache.add(new Request(url, { cache: 'reload' }));
    if (key === target) {
      el('save').textContent = '✓ 오프라인 저장됨';
      el('status').textContent = '이제 지하철에서 인터넷 없이도 들을 수 있어요.';
    }
  } catch {
    if (key === target) {
      el('save').disabled = false;
      el('status').textContent = '저장에 실패했어요. 기기 여유 공간과 연결을 확인해 주세요.';
    }
  }
};
