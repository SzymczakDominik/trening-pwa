import { beforeEach, describe, expect, it, vi } from 'vitest';

let full = false; const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null, removeItem: (k: string) => void mem.delete(k),
  setItem: (k: string, v: string) => { if (full) throw new DOMException('pełno', 'QuotaExceededError'); mem.set(k, v); },
});
const { emptyData, onStorageFull, useStore } = await import('../store');
const { getPlan } = await import('../../data/plans');
const { completeSet, addSet, endExercise } = await import('../flow');

const S = () => useStore.getState();
beforeEach(() => {
  full = false; S().discardActive(); S().replaceData(emptyData());
  S().startProgram(getPlan('fbw3-beg')!, [0, 1, 2, 3, 4, 5, 6]);
  S().startSession(S().data.program!.blocks[0].workouts[0], 0);
});

describe('zapis treningu', () => {
  it('zapisuje tylko zrobione ćwiczenia, bez podpowiedzi, i czyści stan', () => {
    const [a, b] = S().active!.entries;
    S().act((f, now) => completeSet(f, a.uid, 0, now)); expect(S().rest).toBeTruthy();
    S().act((f) => addSet(f, a.uid)); S().act((f, now) => endExercise(f, a.uid, now)); S().act((f, now) => completeSet(f, b.uid, 0, now));
    const fin = S().finishActive(4, 'ok')!;
    expect(fin.entries.map((e) => e.exId)).toEqual([a.exId, b.exId]); expect(fin.entries.some((e) => 'hint' in e)).toBe(false);
    expect(fin).toMatchObject({ feel: 4, note: 'ok', deload: false });
    expect([S().active, S().rest, S().cursor, S().edit]).toEqual([undefined, undefined, undefined, undefined]);
    expect(S().data.sessions).toHaveLength(1);
  });
  it('trening bez żadnej serii nie trafia do historii', () => {
    expect(S().finishActive()).toBeUndefined(); expect(S().data.sessions).toHaveLength(0); expect(S().active).toBeUndefined();
  });
  it('pełna pamięć telefonu nie przerywa treningu, tylko zgłasza problem', () => {
    const warn = vi.fn(); const off = onStorageFull(warn); full = true;
    const e = S().active!.entries[0];
    expect(() => S().act((f, now) => completeSet(f, e.uid, 0, now))).not.toThrow();
    expect(S().active!.entries[0].sets[0].done).toBe(true); expect(warn).toHaveBeenCalled(); off();
  });
  it('zapis w telefonie pozwala wrócić do treningu po zamknięciu aplikacji', () => {
    const e = S().active!.entries[2]; S().act((f, now) => completeSet(f, e.uid, 0, now));
    const saved = JSON.parse(mem.get('forma-v1')!).state;
    expect(saved.active.entries[2].sets[0].done).toBe(true); expect(saved.rest.from).toEqual({ uid: e.uid, set: 0 });
  });
});
