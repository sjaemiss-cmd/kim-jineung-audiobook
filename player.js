'use strict';
const el = id => document.getElementById(id);
const audio = el('audio');
const byNumber = new Map(library.map(x => [x.n, x]));
const storageKey = 'kim-llm-audio-position-v1';
const params = new URL(location.href).searchParams;
let saved;
try { saved = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { saved = {}; }
saved.times ||= {};
let lesson, kind, key, restoring = false, offlineReady = false;
let lastWrite = 0;
let jumpTo = null;
let localAudioUrl = null;
let sourceGeneration = 0;
const chapterNames = ['시작하며','상황 발생','사고 과정','원리 학습','직접 실험','실제 구현','의사결정','개발 현황'];
const format = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
function persist() {
  if (!restoring && audio.readyState && key && Number.isFinite(audio.currentTime)) {
    saved.times[key] = audio.ended ? 0 : audio.currentTime;
  }
  try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch {}
}
function seekBy(delta) {
  if (Number.isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + delta));
}
async function offlineState(currentKey, url) {
  if (!offlineReady) return;
  try {
    const exists = await (await caches.open('kim-llm-tracks-v1')).match(url,{ignoreVary:true});
    if (key !== currentKey) return;
    el('save').disabled = Boolean(exists);
    el('save').textContent = exists ? '오프라인 저장됨' : '오프라인 저장';
  } catch { el('status').textContent = '이 브라우저에서는 MP3 받기를 이용해 주세요.'; }
}
async function openTrack(url) {
  const generation = ++sourceGeneration;
  if (localAudioUrl) { URL.revokeObjectURL(localAudioUrl); localAudioUrl = null; }
  audio.removeAttribute('src');
  audio.load();
  let file;
  if ('caches' in window) {
    try {
      const response = await (await caches.open('kim-llm-tracks-v1')).match(url,{ignoreVary:true});
      if (response) file = await response.blob();
    } catch {}
  }
  if (sourceGeneration !== generation) return;
  if (file) localAudioUrl = URL.createObjectURL(file.slice(0,file.size,'audio/mpeg'));
  audio.src = localAudioUrl || url;
  audio.load();
}
function choose(n, track) {
  const next = byNumber.get(n);
  if (!next || !['main','quiz'].includes(track)) return;
  if (key === n + '-' + track) return;
  if (key) { persist(); audio.pause(); }
  lesson = next; kind = track; key = n + '-' + track;
  const locationForTrack = new URL(location.href);
  locationForTrack.searchParams.set('lesson', String(n));
  locationForTrack.searchParams.set('track', kind);
  history.replaceState(null, '', locationForTrack);
  saved.n = n; saved.track = kind;
  restoring = true;
  jumpTo = null;
  const entry = lesson[kind];
  const label = kind === 'main' ? '본편' : '연습문제';
  const pos = Number(saved.times[key]) || 0;
  audio.preload = pos ? 'metadata' : 'none';
  openTrack(entry.url);
  audio.playbackRate = Number(el('speed').value);
  el('trackLabel').textContent = n + '강 · ' + label + ' · ' + format(entry.seconds);
  el('trackTitle').textContent = lesson.title;
  el('chapterRow').hidden = kind !== 'main';
  el('chapters').replaceChildren(new Option('구간 선택', ''));
  for (const chapter of entry.chapters || []) {
    const title = chapter.section.endsWith('_study') ? '정독 노트' : chapterNames[Number(chapter.section.slice(0,2))];
    el('chapters').add(new Option(format(chapter.start)+' · '+title, String(chapter.start)));
  }
  el('mainTrack').setAttribute('aria-pressed', kind === 'main');
  el('quizTrack').setAttribute('aria-pressed', kind === 'quiz');
  el('position').textContent = pos > 0 ? format(pos) + '에서 이어듣기' : '';
  el('bookLink').href = lesson.book;
  el('scriptLink').href = lesson.script + (kind === 'quiz' ? '#quiz' : '');
  el('download').href = entry.url;
  el('download').download = '김지능-' + n + '강-' + label + '.mp3';
  el('status').textContent = '';
  el('save').textContent = '오프라인 저장';
  el('save').disabled = !offlineReady;
  offlineState(key, entry.url);
  for (const b of document.querySelectorAll('#lessons button')) b.setAttribute('aria-current', Number(b.dataset.n) === n);
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({title:n+'강 '+lesson.title+' · '+label, artist:'김지능의 LLM 개발기'});
  persist();
}
audio.addEventListener('loadedmetadata', () => {
  const pos = jumpTo ?? (Number(saved.times[key]) || 0);
  if (pos >= 0 && pos < audio.duration - 1) audio.currentTime = pos;
  jumpTo = null;
  restoring = false;
  audio.playbackRate = Number(el('speed').value);
});
audio.addEventListener('timeupdate', () => {
  if (Date.now() - lastWrite >= 1000) { persist(); lastWrite = Date.now(); }
});
audio.addEventListener('play', () => el('position').textContent = '');
audio.addEventListener('error', () => el('status').textContent = '음원을 열 수 없어요. 연결 상태나 오프라인 저장 여부를 확인해 주세요.');
for (const event of ['pause','seeked','ended']) audio.addEventListener(event,persist);
window.addEventListener('pagehide',persist);
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
el('mainTrack').onclick = () => choose(lesson.n,'main');
el('quizTrack').onclick = () => choose(lesson.n,'quiz');
el('back').onclick = () => seekBy(-15);
el('forward').onclick = () => seekBy(15);
el('chapters').onchange = () => {
  const choice = el('chapters').value;
  if (choice === '') return;
  const target = Number(choice);
  if (audio.readyState >= 1) audio.currentTime = target;
  else { jumpTo = target; audio.preload = 'metadata'; audio.load(); }
  el('position').textContent = format(target)+'부터 듣기';
};
el('speed').value = [...el('speed').options].some(o => o.value === String(saved.rate)) ? String(saved.rate) : '1';
el('speed').onchange = () => { audio.playbackRate = Number(el('speed').value); saved.rate = audio.playbackRate; persist(); };
for (const item of library) {
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.dataset.n = item.n;
  for (const [style, text] of [['num',item.n+'강'],['title',item.title],['duration','본편 '+format(item.main.seconds)]]) {
    const span = document.createElement('span'); span.className = style; span.textContent = text; b.append(span);
  }
  b.onclick = () => { choose(item.n,'main'); document.querySelector('.deck').scrollIntoView({block:'start'}); };
  li.append(b); el('lessons').append(li);
}
const fromLink = byNumber.has(Number(params.get('lesson')));
const initialLesson = fromLink ? Number(params.get('lesson')) : (byNumber.has(saved.n) ? saved.n : 1);
const lastTrack = saved.n === initialLesson && saved.track === 'quiz' ? 'quiz' : 'main';
const selectedTrack = params.get('track');
choose(initialLesson, ['main','quiz'].includes(selectedTrack) ? selectedTrack : lastTrack);
if ('mediaSession' in navigator) {
  for (const [action,handler] of [['seekbackward',() => seekBy(-15)],['seekforward',() => seekBy(15)]]) {
    try { navigator.mediaSession.setActionHandler(action,handler); } catch {}
  }
}
if ('serviceWorker' in navigator && 'caches' in window) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    offlineReady = true; offlineState(key,lesson[kind].url);
  }).catch(() => { el('status').textContent = '오프라인 청취에는 MP3 받기를 이용해 주세요.'; });
}
el('save').onclick = async () => {
  const target = key, url = lesson[kind].url;
  el('save').disabled = true;
  el('status').textContent = '음원을 저장하는 중입니다.';
  try {
    const cache = await caches.open('kim-llm-tracks-v1');
    await cache.add(new Request(url, {cache:'reload'}));
    if (key === target) { el('save').textContent = '오프라인 저장됨'; el('status').textContent = '이 브라우저에서 연결 없이 들을 수 있어요.'; }
  } catch {
    if (key === target) { el('save').disabled = false; el('status').textContent = '저장에 실패했어요. 기기 여유 공간과 연결을 확인해 주세요.'; }
  }
};
