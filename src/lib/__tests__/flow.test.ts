import { describe, expect, it } from 'vitest';
import {
  addEntry, addSet, adjustRest, betweenExercises, completeSet, current, doneEditing, editSet, endExercise, goTo, isOpen, lastDone,
  moveEntry, nextUp, removeEntry, removeSet, reorder, restLeft, restartRest, sessionEnd, startRest, swapEntry, undoSet, type Flow,
} from '../flow';
import type { EntryLog, Session } from '../../types';

const entry = (uid: string, sets: number, restSec = 120, superset?: string): EntryLog => ({
  uid, exId: uid, restSec, superset, sets: Array.from({ length: sets }, () => ({ kg: 50, reps: 10, rir: 2, done: false })),
});
const flow = (...entries: EntryLog[]): Flow => ({
  active: { id: 's', date: '2026-12-31', workoutName: 'A', startedAt: 0, updatedAt: 0, entries } as Session,
});
/** Odhacza to, co aplikacja pokazuje jako następne. */
const tap = (f: Flow, now: number) => { const n = nextUp(f)!; return completeSet(f, n.entry.uid, n.set, now); };
const at = (f: Flow) => { const n = nextUp(f); return n && `${n.entry.uid}#${n.set + 1}`; };
const MIN = 60_000;

describe('przerwa po poprawieniu serii', () => {
  it('powrót do zrobionej serii nie zatrzymuje przerwy, a po poprawce wraca duży zegar', () => {
    const f = flow(entry('A', 3), entry('B', 3));
    tap(f, 0);
    const ends = f.rest!.endsAt;
    goTo(f, 'A', 0);
    expect(current(f)).toMatchObject({ set: 0 });
    expect(f.rest).toMatchObject({ endsAt: ends, mini: true });
    editSet(f, 'A', 0, { kg: 55 });
    doneEditing(f);
    expect(f.rest).toMatchObject({ endsAt: ends, mini: false });
    expect(at(f)).toBe('A#2');
    expect(f.active.entries[0].sets.map((s) => s.kg)).toEqual([55, 55, 55]); // poprawka przechodzi na dalsze serie
  });
  it('przypadkowo pominiętą przerwę można puścić ponownie: wraca do tego samego odliczania', () => {
    const f = flow(entry('A', 3, 120));
    tap(f, 1_000);
    f.rest = undefined; // „Pomiń przerwę”
    startRest(f, 31_000);
    expect(restLeft(f.rest!, 31_000)).toBe(90);
    f.rest = undefined;
    startRest(f, 10 * MIN); // czas po serii dawno minął → pełna przerwa
    expect(restLeft(f.rest!, 10 * MIN)).toBe(120);
  });
  it('przerwę można puścić także przed pierwszą serią i po wszystkich', () => {
    const f = flow(entry('A', 1, 75));
    startRest(f, 0);
    expect(restLeft(f.rest!, 0)).toBe(75);
    expect(tap(f, MIN)).toBe('finished');
    expect(f.rest).toBeUndefined();
    startRest(f, 20 * MIN);
    expect(f.rest).toBeDefined();
  });
  it('cofnięcie przypadkowego odhaczenia przywraca serię i usuwa jej przerwę', () => {
    const f = flow(entry('A', 2), entry('B', 2));
    tap(f, 0); tap(f, 1);
    expect(at(f)).toBe('B#1');
    undoSet(f, 'A', 1);
    expect(at(f)).toBe('A#2');
    expect(f.rest).toBeUndefined();
    tap(f, 2);
    expect(at(f)).toBe('B#1');
    expect(betweenExercises(f)).toBe(true);
  });
  it('„+15 s” po czasie liczy się od teraz, a „od nowa” daje pełną przerwę', () => {
    const f = flow(entry('A', 3, 60));
    tap(f, 0);
    adjustRest(f, 15, 90_000);
    expect(restLeft(f.rest!, 90_000)).toBe(15);
    adjustRest(f, -30, 90_000);
    expect(restLeft(f.rest!, 90_000)).toBe(0);
    restartRest(f, 100_000);
    expect(restLeft(f.rest!, 100_000)).toBe(60);
  });
});

describe('dokładanie serii do ukończonego ćwiczenia', () => {
  it('2 serie w planie, 4 w głowie: serie 3 i 4 mają normalną przerwę, potem wracamy do następnego', () => {
    const f = flow(entry('A', 2, 120), entry('B', 3));
    tap(f, 0); tap(f, 3 * MIN);
    expect(at(f)).toBe('B#1');
    goTo(f, 'A');                 // wracam do poprzedniego
    expect(f.rest).toBeDefined(); // przerwa nadal biegnie
    addSet(f, 'A'); addSet(f, 'A');
    expect(at(f)).toBe('A#3');
    expect(tap(f, 6 * MIN)).toBe('rest');
    expect(f.rest).toMatchObject({ total: 120, from: { uid: 'A', set: 2 } });
    expect(betweenExercises(f)).toBe(false);
    expect(at(f)).toBe('A#4');
    expect(tap(f, 9 * MIN)).toBe('rest');
    expect(betweenExercises(f)).toBe(true);
    expect(at(f)).toBe('B#1');
  });
  it('działa też, gdy kolejne ćwiczenie jest już w połowie, a wcześniejsze czeka', () => {
    const f = flow(entry('A', 1), entry('B', 2), entry('C', 2));
    tap(f, 0);
    goTo(f, 'C'); tap(f, MIN);           // C zaczęte przed B
    expect(at(f)).toBe('C#2');
    goTo(f, 'A'); addSet(f, 'A');
    expect(at(f)).toBe('A#2');
    tap(f, 2 * MIN);
    expect(at(f)).toBe('C#2');           // wracamy dokładnie tam, gdzie byliśmy
  });
  it('po ostatnim ćwiczeniu też można dołożyć serię i odpoczywać', () => {
    const f = flow(entry('A', 1), entry('B', 1));
    tap(f, 0); expect(tap(f, MIN)).toBe('finished');
    addSet(f, 'B');
    expect(at(f)).toBe('B#2');
    startRest(f, MIN + 10_000);
    expect(restLeft(f.rest!, MIN + 10_000)).toBeGreaterThan(60);
  });
});

describe('zmiana kolejności, zamiana i usuwanie', () => {
  it('przestawienie w trakcie przerwy zmienia „następne ćwiczenie” i nie rusza zegara', () => {
    const f = flow(entry('A', 1), entry('B', 2), entry('C', 2));
    tap(f, 0);
    const rest = { ...f.rest! };
    reorder(f, ['A', 'C', 'B']);
    expect(at(f)).toBe('C#1');
    moveEntry(f, 'B', -1);
    expect(at(f)).toBe('B#1');
    expect(f.rest).toEqual(rest);
  });
  it('zaczęte ćwiczenie zostaje bieżące, gdziekolwiek je przesuniemy', () => {
    const f = flow(entry('A', 3), entry('B', 2), entry('C', 2));
    tap(f, 0);
    reorder(f, ['B', 'C', 'A']);
    expect(at(f)).toBe('A#2');
    tap(f, 1); tap(f, 2);
    expect(at(f)).toBe('B#1');
  });
  it('pominięte ćwiczenie wraca jako następne (prowadzi kolejność na liście)', () => {
    const f = flow(entry('A', 1), entry('B', 1), entry('C', 1), entry('D', 1));
    tap(f, 0); goTo(f, 'C'); tap(f, 1);
    expect(at(f)).toBe('B#1');
  });
  it('zamiana w połowie: zrobione serie zostają przy starym ćwiczeniu', () => {
    const f = flow(entry('A', 3), entry('B', 2));
    tap(f, 0);
    swapEntry(f, 'A', (old, n) => ({ ...entry('X', n), restSec: old.restSec }));
    expect(f.active.entries.map((e) => `${e.exId}:${e.sets.filter((s) => s.done).length}/${e.sets.length}`)).toEqual(['A:1/1', 'X:0/2', 'B:0/2']);
    expect(at(f)).toBe('X#1');
    expect(f.rest).toBeDefined();
  });
  it('zamiana całego ćwiczenia (pomyłka w nazwie) przenosi zrobione serie', () => {
    const f = flow(entry('A', 2));
    tap(f, 0); tap(f, 1);
    swapEntry(f, 'A', (_o, n) => entry('X', n), true);
    expect(f.active.entries).toHaveLength(1);
    expect(f.active.entries[0]).toMatchObject({ uid: 'A', exId: 'X' });
    expect(f.active.entries[0].sets.every((s) => s.done && s.kg === 50)).toBe(true);
  });
  it('usunięcie następnego ćwiczenia w trakcie przerwy wskazuje kolejne', () => {
    const f = flow(entry('A', 1), entry('B', 2), entry('C', 2));
    tap(f, 0); removeEntry(f, 'B');
    expect(at(f)).toBe('C#1');
    removeEntry(f, 'A');
    expect(f.rest?.from).toBeUndefined();
    expect(f.rest).toBeDefined();
  });
  it('dodane ćwiczenie nie wyrywa z ćwiczenia w połowie', () => {
    const f = flow(entry('A', 2), entry('B', 1));
    tap(f, 0);
    expect(addEntry(f, entry('N', 3))).toBe(false);
    expect(at(f)).toBe('A#2');
    tap(f, 1);
    expect(addEntry(f, entry('M', 3))).toBe(true);
    expect(at(f)).toBe('M#1');
  });
  it('„Zakończ ćwiczenie” liczy przerwę od ostatniej serii', () => {
    const f = flow(entry('A', 4, 120), entry('B', 2));
    tap(f, 0);
    expect(endExercise(f, 'A', 40_000)).toBe('rest');
    expect(restLeft(f.rest!, 40_000)).toBe(80);
    expect(at(f)).toBe('B#1');
    tap(f, 5 * MIN);
    expect(endExercise(f, 'B', 10 * MIN)).toBe('finished');
  });
});

describe('superserie', () => {
  it('bez przerwy między partnerami, z przerwą po rundzie', () => {
    const f = flow(entry('A', 2, 60, 'a'), entry('B', 2, 60, 'a'), entry('C', 1));
    expect([tap(f, 0), at(f)]).toEqual(['superset', 'B#1']);
    expect([tap(f, 1), at(f)]).toEqual(['rest', 'A#2']);
    expect(betweenExercises(f)).toBe(false);
    expect([tap(f, 2), at(f)]).toEqual(['superset', 'B#2']);
    expect([tap(f, 3), at(f)]).toEqual(['rest', 'C#1']);
  });
  it('nierówna liczba serii: po wyczerpaniu partnera normalne przerwy', () => {
    const f = flow(entry('A', 3, 60, 'a'), entry('B', 1, 60, 'a'));
    tap(f, 0); tap(f, 1);
    expect([tap(f, 2), at(f)]).toEqual(['rest', 'A#3']);
    expect(tap(f, 3)).toBe('finished');
  });
});

describe('czas treningu', () => {
  it('zapomniany trening kończy się przy ostatniej serii', () => {
    const f = flow(entry('A', 1));
    tap(f, 40 * MIN);
    expect(sessionEnd(f.active, 45 * MIN)).toBe(45 * MIN);
    expect(sessionEnd(f.active, 14 * 60 * MIN)).toBe(41 * MIN);
  });
});

/* ───────── symulacja: tysiące losowych stuknięć ───────── */
const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

describe('losowe treningi (niezmienniki)', () => {
  it('w każdej chwili można puścić przerwę, nic nie ginie i „następne” zawsze istnieje', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= Number(process.env.SEEDS ?? 120); seed++) {
      const R = rng(seed); const int = (n: number) => Math.floor(R() * n);
      const f = flow(...Array.from({ length: 2 + int(6) }, (_, i) => entry(`e${i}`, 1 + int(5), 45 + int(5) * 30, R() < 0.25 ? 'a' : undefined)));
      let now = 1_000; let id = 100;
      const done = () => f.active.entries.flatMap((e) => e.sets.filter((s) => s.done).map((s) => `${e.exId}@${s.at}:${s.reps}`)).sort();
      const log: string[] = [];
      for (let step = 0; step < 120; step++) {
        now += 1_000 + int(150_000);
        const es = f.active.entries; const e = es[int(es.length)]; const before = done(); const rest = f.rest && { ...f.rest };
        const op = int(15); let expectDone: string[] | null = before; let keepsRest = false;
        log.push(`${op}:${e?.uid}`);
        if (!e || op <= 4) {
          const n = nextUp(f);
          if (n) {
            const r = completeSet(f, n.entry.uid, n.set, now); expectDone = null;
            expect(done()).toHaveLength(before.length + 1);
            expect(!!f.rest, log.join(' ')).toBe(r === 'rest');
            if (r === 'finished') expect(nextUp(f)).toBeUndefined(); else expect(nextUp(f)).toBeDefined();
            if (r === 'superset') expect(nextUp(f)!.entry.superset).toBe('a');
          }
        } else if (op === 5) { const d = lastDone(f.active); if (d) { undoSet(f, d.entry.uid, d.set); expectDone = null; expect(done()).toHaveLength(before.length - 1); expect(nextUp(f)).toMatchObject({ set: d.set }); } }
        else if (op === 6) { goTo(f, e.uid, R() < 0.5 ? int(e.sets.length) : undefined); keepsRest = true; expect(current(f)!.entry.uid).toBe(e.uid); }
        else if (op === 7) { addSet(f, e.uid); keepsRest = true; expect(isOpen(e)).toBe(true); }
        else if (op === 8) { const o = es.map((x) => x.uid).sort(() => R() - 0.5); reorder(f, o); keepsRest = true; expect(f.active.entries.map((x) => x.uid)).toEqual(o); }
        else if (op === 9) { moveEntry(f, e.uid, R() < 0.5 ? 1 : -1); keepsRest = true; }
        else if (op === 10) { const nu = `n${id++}`; swapEntry(f, e.uid, (old, n) => ({ ...entry(nu, n, old.restSec, old.superset) })); keepsRest = true; }
        else if (op === 11) { addEntry(f, entry(`n${id++}`, 1 + int(4))); keepsRest = true; }
        else if (op === 12) { endExercise(f, e.uid, now); }
        else if (op === 13) { if (es.length > 1 && R() < 0.4) { removeEntry(f, e.uid); expectDone = before.filter((x) => !x.startsWith(`${e.exId}@`)); } else { const i = int(e.sets.length); if (!e.sets[i].done) removeSet(f, e.uid, i); keepsRest = true; } }
        else { const c = current(f); if (c) editSet(f, c.entry.uid, c.set, { kg: int(100) }); doneEditing(f); keepsRest = true; }

        const ctx = `seed ${seed} | ${log.slice(-6).join(' ')}`;
        if (expectDone) expect(done(), ctx).toEqual(expectDone);
        if (keepsRest) expect(f.rest?.endsAt, ctx).toBe(rest?.endsAt);
        // zawsze wiadomo, co dalej, i jest to naprawdę niezrobiona seria z listy
        const n = nextUp(f); const open = f.active.entries.some(isOpen);
        expect(!!n, ctx).toBe(open);
        if (n) { expect(f.active.entries, ctx).toContain(n.entry); expect(n.entry.sets[n.set].done, ctx).toBe(false); }
        expect(!!current(f), ctx).toBe(f.active.entries.length > 0);
        if (f.rest?.from) { const x = f.active.entries.find((q) => q.uid === f.rest!.from!.uid)?.sets[f.rest.from.set]; expect(x?.done, ctx).toBe(true); }
        // przerwę zawsze da się puścić
        const t: Flow = JSON.parse(JSON.stringify(f)); delete t.rest; startRest(t, now);
        const left = restLeft(t.rest!, now); expect(left, ctx).toBeGreaterThan(0); expect(left, ctx).toBeLessThanOrEqual(t.rest!.total);
        // ponowne otwarcie aplikacji (zapis i odczyt) niczego nie zmienia
        const back: Flow = JSON.parse(JSON.stringify(f));
        expect(nextUp(back)?.entry.uid, ctx).toBe(n?.entry.uid); expect(current(back)?.set, ctx).toBe(current(f)?.set);
      }
    }
  });
});
