import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppData } from '../../types';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
const { emptyData, useStore } = await import('../store');
const { getPlan } = await import('../../data/plans');
const { completeSet } = await import('../flow');

const S = () => useStore.getState(); const ME = 'konto-1';
/** Atrapa chmury i kilku urządzeń: każde ma własny zapis, a synchronizacja działa jak w `sync.ts` (pobierz → scal → wyślij). */
let cloud: AppData | null; let now: number;
const device = () => ({ data: emptyData(), account: undefined as string | undefined });
type Device = ReturnType<typeof device>;
const on = (d: Device, fn: () => void) => { useStore.setState({ data: d.data, account: d.account }); vi.setSystemTime(now += 60_000); fn(); d.data = S().data; d.account = S().account; };
const sync = (d: Device) => on(d, () => { cloud = JSON.parse(JSON.stringify(S().mergeRemote(ME, cloud))) as AppData; });
const plan = (id = 'fbw3-beg') => S().startProgram(getPlan(id)!, [0, 1, 2, 3, 4, 5, 6]);
const train = () => { S().startSession(S().data.program!.blocks[0].workouts[0], 0); S().act((f, t) => completeSet(f, f.active.entries[0].uid, 0, t)); S().finishActive(); };

/** Telefon z planem, treningiem i profilem, zsynchronizowany z kontem. */
let phone: Device; let mine: string;
beforeEach(() => {
  vi.useFakeTimers(); now = Date.UTC(2026, 11, 1); cloud = null; phone = device();
  on(phone, () => { plan(); S().setProfile({ sex: 'k', age: 30, height: 170, lockPlayer: true }); train(); }); sync(phone); mine = phone.data.program!.id;
});
afterEach(() => { vi.useRealTimers(); });

describe('logowanie w świeżo dodanej aplikacji', () => {
  const intact = (d: AppData | null) => { expect(d?.program?.id).toBe(mine); expect(d?.sessions).toHaveLength(1); expect(d?.profile).toMatchObject({ sex: 'k', age: 30, height: 170, lockPlayer: true }); };
  it('bez żadnych zmian bierze wszystko z konta', () => { const n = device(); sync(n); intact(n.data); intact(cloud); });
  it('odpowiedzi na pytania o poziom i cel nie kasują planu ani profilu z konta', () => {
    const n = device(); on(n, () => S().setProfile({ level: 'początkujący', goal: 'siła' })); sync(n); intact(n.data); intact(cloud); sync(phone); intact(phone.data);
  });
  it('plan wybrany przed zalogowaniem nie zastępuje planu z konta', () => {
    const n = device(); on(n, () => { S().setProfile({ level: 'początkujący', goal: 'masa' }); plan('fbw2-min'); }); sync(n); intact(n.data); intact(cloud);
  });
  it('na pustym koncie zostaje to, co jest w telefonie', () => {
    for (const empty of [null, emptyData()]) { cloud = empty; const n = device(); on(n, () => { S().setProfile({ age: 41 }); plan(); }); const id = n.data.program!.id; sync(n); expect(cloud!.program?.id).toBe(id); expect(cloud!.profile.age).toBe(41); }
  });
  it('telefon z własnymi treningami łączy historię, a plan zostaje nowszy', () => {
    const n = device(); on(n, () => { plan('fbw2-min'); S().setProfile({ age: 31 }); train(); }); const id = n.data.program!.id; sync(n);
    expect(cloud!.program?.id).toBe(id); expect(cloud!.sessions).toHaveLength(2); expect(cloud!.profile.age).toBe(31);
  });
});

describe('dwa urządzenia na jednym koncie', () => {
  it('urządzenie, które nie zna jeszcze planu, nie kasuje go zapisem wody', () => {
    cloud = null; const a = device(); const b = device(); on(b, () => S().addWater('2026-12-01', 250)); sync(b); on(a, () => plan()); sync(a); const id = a.data.program!.id;
    on(b, () => S().addWater('2026-12-02', 250)); sync(b); sync(a); expect([a.data.program?.id, b.data.program?.id, cloud!.program?.id]).toEqual([id, id, id]);
  });
  it('zakończony plan znika wszędzie, a nowy plan zastępuje go na obu', () => {
    const b = device(); sync(b); on(phone, () => S().removeProgram()); sync(phone); sync(b); expect([b.data.program, cloud!.program]).toEqual([undefined, undefined]);
    on(b, () => plan('fbw2-min')); sync(b); sync(phone); expect(phone.data.program?.id).toBe(b.data.program!.id);
  });
  it('zapis wody na jednym urządzeniu nie cofa profilu zmienionego na drugim', () => {
    const b = device(); sync(b); on(phone, () => S().setProfile({ age: 32 })); sync(phone); on(b, () => S().addWater('2026-12-02', 250)); sync(b); sync(phone);
    expect([b.data.profile.age, cloud!.profile.age, phone.data.profile.age]).toEqual([32, 32, 32]);
  });
});
