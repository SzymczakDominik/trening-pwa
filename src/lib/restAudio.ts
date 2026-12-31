import { useStore } from './store';
import { nextUp, restLeft, type Flow, type RestTimer } from './flow';
import { nameOf, setLine } from './format';

/**
 * Dźwięk przerwy. Dwie drogi:
 *
 * 1. Web Audio – krótkie sygnały, gdy aplikacja jest na ekranie. Grają razem z muzyką z innych aplikacji
 *    (sesja „ambient”), ale iOS usypia je po zablokowaniu telefonu.
 * 2. Odtwarzacz (<audio> + Media Session) – ścieżka z ciszą i sygnałem na końcu. iOS pozwala jej grać przy
 *    zablokowanym ekranie i pokazuje ją na ekranie blokady z odliczaniem. Wymaga sesji „playback”, a ta zawsze
 *    zatrzymuje Spotify i inną muzykę, bo Safari nie daje jej opcji mieszania. Dlatego działa tylko na życzenie.
 */

/* ───────── 1. sygnały w aplikacji ───────── */
let ctx: AudioContext | null = null;
export function unlockAudio() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!ctx) ctx = new AC();
    // po zablokowaniu telefonu lub rozmowie iOS ustawia stan „interrupted”, a nie „suspended”
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch { /* brak audio */ }
}
/** Krótkie tony jeden po drugim; `vol` 0–1, bo sygnał musi się przebić przez muzykę. */
function beep(tones: number[], ms: number, vol: number) {
  if (!ctx || !useStore.getState().data.profile.sound) return;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  for (const [i, freq] of tones.entries()) {
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
    const t = ctx.currentTime + i * (ms / 1000 + 0.08);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.start(t); o.stop(t + ms / 1000 + 0.02);
  }
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* iOS nie obsługuje */ }
}

/* ───────── 2. ścieżka na ekran blokady ───────── */
const RATE = 8000;
const TAIL = 1.4; // długość sygnału końcowego
/** Najkrótsza ścieżka: mieści typowe przerwy i dokładanie czasu bez podmiany pliku w tle. */
export const MIN_TRACK = 300;

/** WAV: `len` sekund ciszy, 3‑2‑1 przed końcem i wyraźny sygnał w chwili `len`. */
export function buildTrack(len: number, sound: boolean): ArrayBuffer {
  const n = Math.round((len + TAIL) * RATE);
  const buf = new ArrayBuffer(44 + n * 2); const v = new DataView(buf); const pcm = new Int16Array(buf, 44);
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  // niesłyszalny szum zamiast idealnej ciszy, żeby system nie uznał ścieżki za „nic nie gra”
  for (let i = 0; i < n; i++) pcm[i] = i % 7 === 0 ? 1 : i % 11 === 0 ? -1 : 0;
  const tone = (at: number, freq: number, dur: number, vol: number) => {
    const a = Math.max(0, Math.round(at * RATE)); const m = Math.min(n - a, Math.round(dur * RATE));
    for (let i = 0; i < m; i++) {
      const env = Math.min(1, i / 80, (m - i) / 240);
      pcm[a + i] = Math.round(Math.sin((2 * Math.PI * freq * i) / RATE) * env * vol * 32767);
    }
  };
  if (sound) {
    for (const s of [3, 2, 1]) if (len >= s) tone(len - s, 660, 0.1, 0.45);
    for (const k of [0, 1, 2]) tone(len + k * 0.42, k === 2 ? 1320 : 990, 0.3, 0.75);
  }
  return buf;
}

let el: HTMLAudioElement | null = null;
let track: { len: number; sound: boolean; url: string } | null = null;
let playing: number | null = null; // `endsAt` przerwy, którą teraz gramy

const ms = () => ('mediaSession' in navigator ? navigator.mediaSession : null);
/** „ambient” miesza się z muzyką z innych aplikacji, „playback” ją zatrzymuje, ale gra przy zablokowanym ekranie. */
const setSession = (type: 'playback' | 'ambient') => { try { const a = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (a && a.type !== type) a.type = type; } catch { /* starszy iOS */ } };

/** Czy sygnał końca przerwy zagra odtwarzacz (wtedy Web Audio milczy, żeby nie było go słychać podwójnie)? */
export const lockAudioOn = () => !!el && playing != null && !el.paused;

function load(len: number, sound: boolean) {
  if (!el) {
    el = new Audio(); el.preload = 'auto'; el.setAttribute('playsinline', '');
    el.addEventListener('loadedmetadata', () => sync());
    el.addEventListener('ended', () => { const m = ms(); if (m) m.playbackState = 'paused'; });
    el.addEventListener('timeupdate', () => { if (el && track && !el.paused && el.currentTime >= track.len) describe(true); });
  }
  if (track && track.sound === sound && track.len >= len) return;
  if (track) URL.revokeObjectURL(track.url);
  const size = Math.max(MIN_TRACK, Math.ceil(len + 60));
  track = { len: size, sound, url: URL.createObjectURL(new Blob([buildTrack(size, sound)], { type: 'audio/wav' })) };
  el.src = track.url;
}

/** Dwie linie w odtwarzaczu. iPhone mieści w każdej ok. 26 znaków, dlatego nazwa ćwiczenia i seria są osobno. */
export function lockText(f: Pick<Flow, 'active' | 'cursor'>, over = false): { title: string; artist: string } {
  const n = nextUp(f);
  if (!n) return { title: over ? 'Koniec przerwy' : f.active.workoutName, artist: over ? f.active.workoutName : 'Przerwa' };
  return over ? { title: 'Koniec przerwy, zaczynaj!', artist: nameOf(n.entry) } : { title: nameOf(n.entry), artist: setLine(n.entry, n.set) };
}

let described = '';
function describe(over = false) {
  const m = ms(); const { active, cursor, rest } = useStore.getState();
  if (!m || !active || typeof MediaMetadata === 'undefined') return;
  const { title, artist } = lockText({ active, cursor }, over);
  if (described !== title + artist) {
    described = title + artist;
    // pełny kwadrat bez przezroczystości: rogi zaokrągla system, a przezroczyste wypełniłby bielą
    const icon = new URL(`${import.meta.env.BASE_URL}icons/icon-full-512.png`, location.href).href;
    m.metadata = new MediaMetadata({ title, artist, album: 'FORMA', artwork: [{ src: icon, sizes: '512x512', type: 'image/png' }] });
  }
  if (rest && !over) {
    const left = Math.max(0, restLeft(rest, Date.now()));
    // na ekranie blokady widać długość tej przerwy, a nie całej ścieżki
    try { m.setPositionState({ duration: rest.total, position: Math.max(0, Math.min(rest.total, rest.total - left)), playbackRate: 1 }); } catch { /* starszy system */ }
  }
}

function controls(on: boolean) {
  const m = ms(); if (!m) return;
  const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => { try { m.setActionHandler(a, on ? h : null); } catch { /* nieobsługiwane */ } };
  const adjust = (d: number) => useStore.getState().adjustRest(d);
  set('play', () => sync(true));
  set('pause', () => { el?.pause(); m.playbackState = 'paused'; });
  // iPhone rysuje na tych przyciskach „10”, więc przesuwają przerwę dokładnie o tyle; cofnięcie = więcej odpoczynku
  set('seekbackward', (d) => adjust(d.seekOffset || 10));
  set('seekforward', (d) => adjust(-(d.seekOffset || 10)));
  set('seekto', (d) => { const r = useStore.getState().rest; if (r && d.seekTime != null) adjust(Math.round(r.total - d.seekTime - restLeft(r, Date.now()))); });
}

function stop() {
  if (playing == null) return;
  playing = null; described = '';
  el?.pause();
  const m = ms(); if (m) { m.playbackState = 'none'; m.metadata = null; controls(false); }
  setSession('ambient');
}

/** Zwalnia odtwarzacz: dopóki istnieje, iPhone może trzymać dla niego miejsce na ekranie blokady zamiast dla muzyki. */
function release() {
  if (!el) return;
  el.removeAttribute('src'); el.load(); el = null;
  if (track) URL.revokeObjectURL(track.url);
  track = null;
}

/** Dopasowuje odtwarzacz do stanu przerwy: start, przesunięcie po „±15 s”, zatrzymanie. */
function sync(resume = false) {
  const { rest, data: { profile }, active } = useStore.getState();
  const left = rest ? restLeft(rest, Date.now()) : 0;
  if (!rest || !active || !profile.lockPlayer) { stop(); return; }
  if (left <= 0.3) {
    if (playing == null || !el || !track) return;
    if (left < -TAIL) stop(); // dawno po czasie
    else if (el.currentTime < track.len - 0.5) {
      // przerwa skrócona do zera: z ekranu blokady słychać sygnał końca, w aplikacji wystarczy sam ekran
      if (document.visibilityState === 'visible') stop(); else el.currentTime = track.len;
    }
    return;
  }
  load(left, profile.sound);
  const want = track!.len - left; const fresh = playing !== rest.endsAt;
  if (Math.abs(el!.currentTime - want) > 0.4) try { el!.currentTime = want; } catch { /* ustawimy po wczytaniu */ }
  if (playing == null) { setSession('playback'); controls(true); }
  playing = rest.endsAt;
  if (el!.paused && (fresh || resume)) el!.play().then(() => { const m = ms(); if (m) m.playbackState = 'playing'; }, () => { playing = null; });
  describe();
}

/* ───────── spięcie z aplikacją ───────── */
let ready = false;
export function initRestAudio() {
  if (ready) return; ready = true;
  setSession('ambient');
  let said = -1; let timer: number | undefined; let last: RestTimer | undefined = useStore.getState().rest;

  const tick = () => {
    const { rest } = useStore.getState(); if (!rest) return;
    const left = restLeft(rest, Date.now()); const s = Math.max(0, Math.ceil(left));
    if (s > 3) { said = -1; return; }
    if (s === said) return;
    said = s;
    if (lockAudioOn() || document.visibilityState !== 'visible') return;
    if (s >= 1) beep([660], 90, 0.45);
    else if (left > -2) beep([990, 990, 1320], 260, 0.8); // po powrocie do aplikacji długo po czasie nie piszczymy
  };
  const watch = (on: boolean) => { window.clearInterval(timer); timer = on ? window.setInterval(tick, 200) : undefined; if (!on) said = -1; };
  watch(!!last);

  // subskrypcja działa synchronicznie, jeszcze w trakcie dotknięcia – tego wymaga iOS, żeby pozwolić na dźwięk
  useStore.subscribe((s, p) => {
    if (s.rest !== p.rest) { if (!!s.rest !== !!last) watch(!!s.rest); last = s.rest; sync(); }
    else if (s.data.profile.lockPlayer !== p.data.profile.lockPlayer || s.data.profile.sound !== p.data.profile.sound) { stop(); if (!s.data.profile.lockPlayer) release(); sync(); }
    else if (playing != null && (s.active !== p.active || s.cursor !== p.cursor)) describe();
  });
  // po ponownym otwarciu aplikacji dźwięk odblokowuje pierwsze dowolne dotknięcie
  document.addEventListener('click', () => {
    const { active, rest } = useStore.getState(); if (!active) return;
    unlockAudio();
    if (rest && playing == null) sync(true);
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
    sync(true);
  });
}
