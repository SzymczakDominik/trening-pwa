import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Atrapa iPhone'a: rodzaj sesji audio decyduje, czy muzyka z innej aplikacji (Spotify) gra dalej. */
const session = { type: 'auto' }; const types: string[] = []; const players: FakeAudio[] = []; const tones: { freq: number; peak: number }[] = [];
class FakeAudio { src = ''; paused = true; currentTime = 0; preload = ''; constructor() { players.push(this); } setAttribute() {} removeAttribute() { this.src = ''; } load() {} addEventListener() {} pause() { this.paused = true; } play() { this.paused = false; return Promise.resolve(); } }
class FakeContext { state = 'running'; currentTime = 0; destination = {}; resume() { return Promise.resolve(); }
  createOscillator() { const o = { type: '', frequency: { value: 0 }, connect() {}, start() { tones.push({ freq: o.frequency.value, peak: vol }); }, stop() {} }; let vol = 0; (this as { last?: (v: number) => void }).last = (v) => { vol = Math.max(vol, v); }; return o; }
  createGain() { const set = (v: number) => (this as { last?: (v: number) => void }).last?.(v); return { gain: { setValueAtTime: set, exponentialRampToValueAtTime: set }, connect() {} }; } }
vi.useFakeTimers();
vi.stubGlobal('navigator', { get audioSession() { return { get type() { return session.type; }, set type(t: string) { session.type = t; types.push(t); } }; } });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {} });
vi.stubGlobal('window', { AudioContext: FakeContext, setInterval: (f: () => void, t: number) => setInterval(f, t), clearInterval: (i: number) => clearInterval(i) });
vi.stubGlobal('Audio', FakeAudio);
const { useStore, emptyData } = await import('../store'); const { getPlan } = await import('../../data/plans'); const { completeSet } = await import('../flow');
const { initRestAudio, unlockAudio } = await import('../restAudio');

const S = () => useStore.getState();
const rest = () => { const e = S().active!.entries[0]; S().act((f, t) => completeSet(f, e.uid, f.active.entries[0].sets.findIndex((x) => !x.done), t)); };
initRestAudio();
beforeEach(() => {
  S().discardActive(); S().replaceData(emptyData()); types.length = players.length = tones.length = 0;
  S().startProgram(getPlan('fbw3-beg')!, [0, 1, 2, 3, 4, 5, 6]); S().startSession(S().data.program!.blocks[0].workouts[0], 0);
});

describe('muzyka z innych aplikacji', () => {
  it('przerwa z sygnałami gra razem z muzyką: bez odtwarzacza i bez sesji na wyłączność', () => {
    unlockAudio(); rest(); vi.advanceTimersByTime(S().rest!.total * 1000 + 500);
    expect(session.type).toBe('ambient'); expect(types).not.toContain('playback'); expect(players).toHaveLength(0);
    expect(tones.map((t) => t.freq)).toEqual([660, 660, 660, 990, 990, 1320]); expect(Math.min(...tones.slice(3).map((t) => t.peak))).toBeGreaterThan(0.7);
  });
  it('timer na ekranie blokady włączony w poprzedniej wersji nie zatrzymuje już muzyki', () => {
    const d = emptyData(); S().replaceData({ ...S().data, profile: { ...d.profile, lockTimer: true } as typeof d.profile });
    rest(); expect(session.type).toBe('ambient'); expect(players).toHaveLength(0);
  });
  it('po wyłączeniu odtwarzacza sesja znów miesza się z muzyką, a plik zostaje zwolniony', () => {
    S().setProfile({ lockPlayer: true }); rest(); expect(session.type).toBe('playback'); expect(players).toHaveLength(1);
    S().setProfile({ lockPlayer: false }); expect(session.type).toBe('ambient'); expect(players[0]).toMatchObject({ paused: true, src: '' });
  });
});
