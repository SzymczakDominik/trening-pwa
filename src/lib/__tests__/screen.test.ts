import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DIM_AFTER, dimsRest, staysAwake, watchDim } from '../screen';

/** Atrapa strony: zdarzenia dotyku, pole z klawiaturą i powrót do aplikacji. */
class FakeDocument extends EventTarget { visibilityState = 'visible'; activeElement: { tagName: string } | null = null; }
let doc: FakeDocument; let dim: boolean; let stop: () => void;
const S = 1000;
const start = (rest: number, auto = true) => { stop = watchDim(Date.now() + rest * S, auto, (on) => { dim = on; }); };
const pass = (s: number) => vi.advanceTimersByTime(s * S);
const fire = (e: string) => doc.dispatchEvent(new Event(e));

beforeEach(() => { vi.useFakeTimers(); doc = new FakeDocument(); vi.stubGlobal('document', doc); dim = false; });
afterEach(() => { stop?.(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('ustawienia ekranu w trakcie treningu', () => {
  it('domyślnie telefon nie gaśnie, a przerwa ma ciemny ekran', () => {
    expect(staysAwake({})).toBe(true); expect(dimsRest({})).toBe(true); expect(dimsRest({ dimRest: false })).toBe(false);
  });
  it('gdy telefon ma gasnąć sam, ciemny ekran nie włącza się sam', () => {
    expect(dimsRest({ keepAwake: false })).toBe(false); expect(dimsRest({ keepAwake: false, dimRest: true })).toBe(false);
    expect(staysAwake({ lockPlayer: true })).toBe(false); expect(dimsRest({ lockPlayer: true })).toBe(false); expect(dimsRest({ lockPlayer: true, keepAwake: true })).toBe(true);
  });
});

describe('ciemny ekran przerwy', () => {
  it('włącza się po chwili bez dotykania, a każde dotknięcie liczy ją od nowa', () => {
    start(120); pass(DIM_AFTER / S - 1); expect(dim).toBe(false);
    fire('pointerdown'); pass(9); expect(dim).toBe(false); pass(1); expect(dim).toBe(true);
  });
  it('koniec przerwy rozjaśnia ekran i daje pełną chwilę, zanim znów zrobi się ciemny', () => {
    start(60); pass(59); expect(dim).toBe(true); pass(1); expect(dim).toBe(false); pass(9); expect(dim).toBe(false); pass(1); expect(dim).toBe(true);
    stop(); dim = false; start(12); pass(5); fire('pointerdown'); pass(7); expect(dim).toBe(false); pass(9); expect(dim).toBe(false); pass(1); expect(dim).toBe(true);
  });
  it('nie zasłania pola, w które właśnie wpisujesz', () => {
    start(120); doc.activeElement = { tagName: 'INPUT' }; pass(45); expect(dim).toBe(false);
    doc.activeElement = { tagName: 'BODY' }; pass(10); expect(dim).toBe(true);
  });
  it('po powrocie do aplikacji ekran jest jasny, a w tle nic się nie przyciemnia', () => {
    start(300); pass(10); expect(dim).toBe(true); doc.visibilityState = 'hidden'; fire('visibilitychange'); pass(60); expect(dim).toBe(false);
    doc.visibilityState = 'visible'; fire('visibilitychange'); pass(9); expect(dim).toBe(false); pass(1); expect(dim).toBe(true);
  });
  it('bez automatu ekran sam się nie przyciemnia, ale koniec przerwy i tak go rozjaśnia', () => {
    start(60, false); pass(50); expect(dim).toBe(false); dim = true; pass(10); expect(dim).toBe(false); pass(60); expect(dim).toBe(false);
  });
  it('po zakończeniu przerwy nic już nie działa w tle', () => {
    start(60); stop(); pass(120); fire('pointerdown'); pass(20); expect(dim).toBe(false); expect(vi.getTimerCount()).toBe(0);
  });
});
