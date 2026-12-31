import { describe, expect, it } from 'vitest';
import { buildTrack, lockText, MIN_TRACK } from '../restAudio';
import type { EntryLog, Session } from '../../types';

const RATE = 8000;
const peak = (pcm: Int16Array, from: number, to: number) => pcm.subarray(Math.round(from * RATE), Math.round(to * RATE)).reduce((a, x) => Math.max(a, Math.abs(x)), 0);

describe('ścieżka timera na ekran blokady', () => {
  it('to poprawny plik WAV o długości przerwy z krótkim ogonem na sygnał', () => {
    const b = buildTrack(90, true); const v = new DataView(b); const txt = (o: number, n: number) => String.fromCharCode(...new Uint8Array(b, o, n));
    expect([txt(0, 4), txt(8, 4), txt(36, 4)]).toEqual(['RIFF', 'WAVE', 'data']);
    expect(v.getUint32(4, true)).toBe(b.byteLength - 8); expect(v.getUint32(40, true)).toBe(b.byteLength - 44);
    expect([v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true)]).toEqual([1, RATE, 16]);
    const sec = (b.byteLength - 44) / 2 / RATE; expect(sec).toBeGreaterThan(90.9); expect(sec).toBeLessThan(92);
  });
  it('w trakcie przerwy jest cisza, sygnały wypadają na 3-2-1 i na koniec', () => {
    const pcm = new Int16Array(buildTrack(MIN_TRACK, true), 44);
    expect(peak(pcm, 0, MIN_TRACK - 3.05)).toBeLessThanOrEqual(1);
    for (const s of [3, 2, 1]) { expect(peak(pcm, MIN_TRACK - s, MIN_TRACK - s + 0.1)).toBeGreaterThan(8000); expect(peak(pcm, MIN_TRACK - s + 0.2, MIN_TRACK - s + 0.9)).toBeLessThanOrEqual(1); }
    expect(peak(pcm, MIN_TRACK, MIN_TRACK + 1.2)).toBeGreaterThan(20000);
  });
  it('przy wyłączonym dźwięku ścieżka jest cicha do końca', () => {
    expect(peak(new Int16Array(buildTrack(60, false), 44), 0, 61.4)).toBeLessThanOrEqual(1);
  });
});

describe('napisy na ekranie blokady', () => {
  const entry = (uid: string, exId: string, kg: number, reps: number, done: number, sets = 4): EntryLog => ({
    uid, exId, restSec: 120, plan: { sets, repMin: 6, repMax: 10, rir: 2, restSec: 120 },
    sets: Array.from({ length: sets }, (_, i) => ({ kg, reps, done: i < done, at: i < done ? 1000 + i : undefined })),
  });
  const workout = (...entries: EntryLog[]): Session => ({ id: 's', date: '2026-12-31', workoutName: 'Dzień A', startedAt: 0, updatedAt: 0, entries } as Session);

  it('nazwa ćwiczenia i seria są w osobnych liniach, więc numer serii nie zostaje ucięty', () => {
    const t = lockText({ active: workout(entry('a', 'bench', 102.5, 12, 2)) });
    expect(t).toEqual({ title: 'Wyciskanie sztangi na ławce płaskiej', artist: 'Seria 3 z 4 · 102,5 kg × 12' });
    expect(t.artist.length).toBeLessThanOrEqual(27);
  });
  it('bez wpisanego ciężaru pokazuje zakres powtórzeń z planu', () => {
    expect(lockText({ active: workout(entry('a', 'bench', 0, 8, 1)) }).artist).toBe('Seria 2 z 4 · 6–10 powt.');
  });
  it('po ostatniej serii ćwiczenia zapowiada następne, a po czasie wzywa do startu', () => {
    const f = { active: workout(entry('a', 'bench', 60, 8, 4), entry('b', 'db_fly', 12, 10, 0, 3)) };
    expect(lockText(f)).toEqual({ title: 'Rozpiętki z hantlami', artist: 'Seria 1 z 3 · 12 kg × 10' });
    expect(lockText(f, true)).toEqual({ title: 'Koniec przerwy, zaczynaj!', artist: 'Rozpiętki z hantlami' });
  });
  it('gdy wszystko jest zrobione, zostaje nazwa treningu', () => {
    expect(lockText({ active: workout(entry('a', 'bench', 60, 8, 4)) })).toEqual({ title: 'Dzień A', artist: 'Przerwa' });
  });
});
