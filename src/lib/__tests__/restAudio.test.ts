import { describe, expect, it } from 'vitest';
import { buildTrack, MIN_TRACK } from '../restAudio';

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
