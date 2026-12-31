import type { EntryLog, Session, SetLog } from '../types';

/**
 * Przebieg treningu jako czyste funkcje (bez Reacta i bez zegara w środku), żeby dało się go w całości testować.
 *
 * Zasada: „co teraz robię” wynika z danych treningu (ostatnio odhaczona seria + kolejność na liście),
 * a nie z zapamiętanej kopii. Dzięki temu zmiana kolejności, zamiana ćwiczenia, dodanie serii czy ponowne
 * otwarcie aplikacji nigdy nie zostawiają nieaktualnego „następnego ćwiczenia”.
 */

/** Ćwiczenie wybrane ręcznie. Gdy puste, prowadzi ostatnio odhaczona seria i kolejność na liście. */
export interface Cursor {
  uid: string;
  /** konkretna seria (dotknięty numer); puste = pierwsza niezrobiona */
  set?: number;
  /** dokąd wrócić po dodatkowych seriach w ćwiczeniu, które było już ukończone */
  back?: string;
}

export interface SetRef { uid: string; set: number }

export interface RestTimer {
  endsAt: number;
  /** długość przerwy w sekundach (do rysowania postępu) */
  total: number;
  /** seria, po której ruszyła przerwa – z ekranu przerwy można ją poprawić albo cofnąć */
  from?: SetRef;
  /** przerwa zwinięta do paska: biegnie dalej, a na ekranie widać ćwiczenie */
  mini?: boolean;
}

export interface Flow {
  active: Session;
  cursor?: Cursor;
  /** zrobiona seria otwarta do podglądu lub poprawki; nie zmienia miejsca, w którym trenujemy */
  edit?: SetRef;
  rest?: RestTimer;
}
export interface Spot { entry: EntryLog; set: number }

/** Minimalna przerwa przy przejściu do innego ćwiczenia (s). */
export const BETWEEN_MIN = 90;

/* ───────── odczyt ───────── */
export const isOpen = (e: EntryLog): boolean => e.sets.some((s) => !s.done);
const entryOf = (s: Session, uid?: string) => (uid ? s.entries.find((e) => e.uid === uid) : undefined);
const openOf = (s: Session, uid?: string) => (uid ? s.entries.find((e) => e.uid === uid && isOpen(e)) : undefined);
const openSpot = (e: EntryLog): Spot => ({ entry: e, set: e.sets.findIndex((s) => !s.done) });

/** Ostatnio odhaczona seria w całym treningu. */
export function lastDone(s: Session): (Spot & { at: number }) | undefined {
  let best: (Spot & { at: number }) | undefined;
  for (const entry of s.entries) entry.sets.forEach((x, set) => {
    if (x.done && (!best || (x.at ?? 0) >= best.at)) best = { entry, set, at: x.at ?? 0 };
  });
  return best;
}

/**
 * Co przychodzi po serii w ćwiczeniu `e`: partner z superserii, to samo ćwiczenie,
 * a gdy jest skończone – pierwsze niezrobione od góry listy. `pause` = czy należy się przerwa.
 */
export function following(s: Session, e: EntryLog): { entry: EntryLog; pause: boolean } | undefined {
  if (e.superset) {
    const group = s.entries.filter((x) => x.superset === e.superset);
    const gi = group.indexOf(e);
    const partner = group.slice(gi + 1).find(isOpen);
    if (partner) return { entry: partner, pause: false };
    const round = group.slice(0, gi + 1).find(isOpen);
    if (round) return { entry: round, pause: true };
  }
  const nx = isOpen(e) ? e : s.entries.find(isOpen);
  return nx && { entry: nx, pause: true };
}

/** Seria do zrobienia teraz (albo po przerwie). `undefined` = cały trening zrobiony. */
export function nextUp(f: Flow): Spot | undefined {
  const s = f.active; const c = f.cursor;
  const picked = openOf(s, c?.uid);
  if (picked) {
    const x = c?.set != null ? picked.sets[c.set] : undefined;
    return x && !x.done ? { entry: picked, set: c!.set! } : openSpot(picked);
  }
  const back = openOf(s, c?.back);
  if (back) return openSpot(back);
  const last = lastDone(s);
  const nx = last ? following(s, last.entry)?.entry : s.entries.find(isOpen);
  return nx && openSpot(nx);
}

/** Seria pokazana na ekranie: otwarta do poprawki, do zrobienia albo – po ukończeniu wszystkiego – ostatnia. */
export function current(f: Flow): Spot | undefined {
  const e = entryOf(f.active, f.edit?.uid);
  if (e?.sets[f.edit!.set]) return { entry: e, set: f.edit!.set };
  const n = nextUp(f) ?? lastDone(f.active);
  if (n) return { entry: n.entry, set: n.set };
  const l = f.active.entries[f.active.entries.length - 1];
  return l?.sets.length ? { entry: l, set: 0 } : undefined;
}

/** Czy trwająca przerwa dzieli dwa różne ćwiczenia (a nie serie tego samego ćwiczenia lub superserii)? */
export function betweenExercises(f: Flow): boolean {
  const from = entryOf(f.active, f.rest?.from?.uid);
  const nx = nextUp(f)?.entry;
  return !!from && !!nx && from.uid !== nx.uid && !isOpen(from) && !(from.superset && from.superset === nx.superset);
}

export const restLeft = (r: RestTimer, now: number) => (r.endsAt - now) / 1000;

/** Długość przerwy po ostatniej serii ćwiczenia `e` (przed innym ćwiczeniem co najmniej 1:30). */
const restAfter = (e: EntryLog) => (isOpen(e) || e.superset ? e.restSec : Math.max(e.restSec, BETWEEN_MIN));

/**
 * Jaką przerwę puścić, gdy użytkownik sam o nią prosi: jeśli czas po ostatniej serii jeszcze trwa,
 * wracamy do tego samego odliczania; w innym razie zaczyna się pełna przerwa bieżącego ćwiczenia.
 */
export function restOffer(f: Flow, now: number): { total: number; left: number; from?: SetRef } {
  const last = lastDone(f.active);
  const from = last && { uid: last.entry.uid, set: last.set };
  if (last?.at) {
    const total = restAfter(last.entry);
    const left = total - (now - last.at) / 1000;
    if (left > 5 && left <= total) return { total, left, from };
  }
  const total = current(f)?.entry.restSec || BETWEEN_MIN;
  return { total, left: total, from };
}

/* ───────── zmiany (modyfikują przekazany obiekt) ───────── */
export type Done = 'rest' | 'superset' | 'finished' | 'noop';

/** Odhacza serię i decyduje, co dalej: przerwa, partner z superserii albo koniec treningu. */
export function completeSet(f: Flow, uid: string, i: number, now: number): Done {
  const e = entryOf(f.active, uid); const x = e?.sets[i];
  if (!e || !x || x.done) return 'noop';
  const back = f.cursor?.uid === uid ? openOf(f.active, f.cursor.back) : undefined;
  x.done = true; x.at = now;
  f.edit = undefined;
  // dodatkowe serie w ukończonym ćwiczeniu: gdy są zrobione, wracamy tam, gdzie byliśmy
  f.cursor = back ? (isOpen(e) ? { uid, back: back.uid } : { uid: back.uid }) : undefined;
  if (!nextUp(f)) { f.rest = undefined; return 'finished'; }
  if (!f.cursor && e.superset && !following(f.active, e)!.pause) { f.rest = undefined; return 'superset'; }
  const total = restAfter(e);
  f.rest = { endsAt: now + total * 1000, total, from: { uid, set: i } };
  return 'rest';
}

/** Cofa przypadkowe odhaczenie: seria wraca do wpisania, a przerwa po niej znika. */
export function undoSet(f: Flow, uid: string, i: number) {
  const e = entryOf(f.active, uid); const x = e?.sets[i];
  if (!e || !x?.done) return;
  const back = f.cursor?.uid === uid ? f.cursor.back : !f.cursor && lastDone(f.active)?.entry === e ? undefined : nextUp(f)?.entry.uid;
  x.done = false; delete x.at;
  f.edit = undefined;
  f.cursor = { uid, set: i, back: back === uid ? undefined : back };
  if (f.rest?.from?.uid === uid && f.rest.from.set === i) f.rest = undefined;
}

/** Otwiera ćwiczenie lub serię. Trwająca przerwa biegnie dalej, tylko zwija się do paska. */
export function goTo(f: Flow, uid: string, set?: number) {
  const e = entryOf(f.active, uid);
  if (!e) return;
  if (f.rest) f.rest.mini = true;
  if (!isOpen(e) || (set != null && e.sets[set]?.done)) { f.edit = { uid, set: set ?? e.sets.length - 1 }; return; }
  f.edit = undefined;
  if (set == null && nextUp(f)?.entry === e) return; // już tu jesteśmy – pozycja dalej wynika z kolejności
  f.cursor = { uid, set, back: f.cursor?.uid === uid ? f.cursor.back : undefined };
}

/** Koniec poprawiania zrobionej serii: powrót do miejsca, w którym przerwaliśmy (i do dużego zegara). */
export function doneEditing(f: Flow) {
  f.edit = undefined;
  if (f.rest) f.rest.mini = false;
}

/** Zmienia wartości serii. Ciężar przechodzi na kolejne niezrobione serie (przy poprawce: tylko te z tą samą wartością). */
export function editSet(f: Flow, uid: string, i: number, patch: Partial<SetLog>) {
  const e = entryOf(f.active, uid); const x = e?.sets[i];
  if (!e || !x) return;
  const oldKg = x.kg;
  Object.assign(x, patch);
  if (patch.kg != null) for (const y of e.sets.slice(i + 1)) if (!y.done && (!x.done || y.kg === oldKg)) y.kg = patch.kg;
}

/** Dokłada serię (kopię ostatniej), także w ukończonym ćwiczeniu. */
export function addSet(f: Flow, uid: string) {
  const e = entryOf(f.active, uid);
  if (!e) return;
  const at = nextUp(f);
  const elsewhere = at && at.entry !== e ? at.entry.uid : undefined;
  // po właśnie zakończonym ćwiczeniu powrót wynika z kolejności na liście; w innym razie zapamiętujemy, gdzie byliśmy
  const back = f.cursor?.uid === uid ? f.cursor.back : !f.cursor && lastDone(f.active)?.entry === e ? undefined : elsewhere;
  const l = e.sets[e.sets.length - 1];
  e.sets.push({ kg: l?.kg ?? 0, reps: l?.reps ?? 8, rir: l?.rir, done: false });
  f.edit = undefined;
  if (at?.entry !== e) f.cursor = { uid, back };
}

/** Przesuwa odwołania do serii po usunięciu lub odfiltrowaniu serii z ćwiczenia. */
function remap(f: Flow, uid: string, before: SetLog[], after: SetLog[]) {
  const to = (i: number) => after.indexOf(before[i]);
  if (f.edit?.uid === uid) { const k = to(f.edit.set); f.edit = k >= 0 ? { uid, set: k } : undefined; }
  if (f.cursor?.uid === uid && f.cursor.set != null) { const k = to(f.cursor.set); f.cursor = { ...f.cursor, set: k >= 0 ? k : undefined }; }
  if (f.rest?.from?.uid === uid) { const k = to(f.rest.from.set); f.rest = { ...f.rest, from: k >= 0 ? { uid, set: k } : undefined }; }
}

export function removeSet(f: Flow, uid: string, i: number) {
  const e = entryOf(f.active, uid);
  if (!e?.sets[i] || e.sets.length < 2) return;
  const before = e.sets;
  e.sets = before.filter((_, k) => k !== i);
  remap(f, uid, before, e.sets);
}

export function removeEntry(f: Flow, uid: string) {
  f.active.entries = f.active.entries.filter((e) => e.uid !== uid);
  if (f.edit?.uid === uid) f.edit = undefined;
  if (f.cursor?.uid === uid) f.cursor = f.cursor.back ? { uid: f.cursor.back } : undefined;
  else if (f.cursor?.back === uid) f.cursor = { ...f.cursor, back: undefined };
  if (f.rest?.from?.uid === uid) f.rest = { ...f.rest, from: undefined };
}

export function moveEntry(f: Flow, uid: string, by: 1 | -1) {
  const l = f.active.entries; const i = l.findIndex((e) => e.uid === uid); const k = i + by;
  if (i < 0 || k < 0 || k >= l.length) return;
  [l[i], l[k]] = [l[k], l[i]];
}

/** Ustawia kolejność według listy identyfikatorów (nieznane pomija, brakujące zostawia na końcu). */
export function reorder(f: Flow, uids: string[]) {
  const pos = new Map(uids.map((u, i) => [u, i]));
  f.active.entries = f.active.entries
    .map((e, i) => ({ e, k: pos.get(e.uid) ?? uids.length + i }))
    .sort((a, b) => a.k - b.k).map((x) => x.e);
}

/**
 * Zamiana ćwiczenia. Domyślnie zrobione serie zostają przy starym ćwiczeniu (inaczej trafiłyby do historii
 * innego ruchu), a nowe dostaje pozostałe serie. `all` = całe ćwiczenie było w rzeczywistości tym nowym.
 */
export function swapEntry(f: Flow, uid: string, make: (old: EntryLog, sets: number) => EntryLog, all = false) {
  const l = f.active.entries; const i = l.findIndex((e) => e.uid === uid);
  if (i < 0) return;
  const old = l[i]; const done = old.sets.filter((x) => x.done);
  const here = nextUp(f)?.entry === old;
  const nu = make(old, old.sets.length - done.length);
  if (all || !done.length) {
    let k = 0;
    l[i] = { ...nu, uid, plan: nu.plan && { ...nu.plan, sets: old.plan?.sets ?? old.sets.length }, sets: old.sets.map((x) => (x.done ? x : nu.sets[k++] ?? x)) };
    return;
  }
  if (done.length === old.sets.length) return; // nie ma już czego zamieniać
  const before = old.sets; old.sets = done;
  remap(f, uid, before, done);
  f.edit = undefined;
  l.splice(i + 1, 0, nu);
  if (f.cursor?.back === uid) f.cursor = { ...f.cursor, back: nu.uid };
  if (here || f.cursor?.uid === uid) f.cursor = { uid: nu.uid, back: f.cursor?.back };
}

/** Nowe ćwiczenie na końcu listy. Przechodzimy do niego tylko wtedy, gdy żadne nie jest w połowie. */
export function addEntry(f: Flow, e: EntryLog): boolean {
  const n = nextUp(f);
  const busy = !!n && n.entry.sets.some((x) => x.done);
  f.active.entries.push(e);
  f.edit = undefined;
  if (!busy) f.cursor = { uid: e.uid };
  return !busy;
}

/** „Zakończ ćwiczenie”: pomija niezrobione serie i przechodzi dalej. Przerwa liczy się od ostatniej serii. */
export function endExercise(f: Flow, uid: string, now: number): Done {
  const e = entryOf(f.active, uid);
  if (!e?.sets.some((x) => x.done)) return 'noop';
  const before = e.sets;
  e.sets = before.filter((x) => x.done);
  remap(f, uid, before, e.sets);
  f.edit = undefined;
  if (f.cursor?.uid === uid) f.cursor = f.cursor.back ? { uid: f.cursor.back } : undefined;
  if (!nextUp(f)) { f.rest = undefined; return 'finished'; }
  const set = e.sets.reduce((b, x, k) => ((x.at ?? 0) >= (e.sets[b].at ?? 0) ? k : b), 0);
  const total = restAfter(e); const left = total - (now - (e.sets[set].at ?? 0)) / 1000;
  f.rest = left > 5 && left <= total ? { endsAt: now + left * 1000, total, from: { uid, set } } : undefined;
  return 'rest';
}

/* ───────── przerwa ───────── */
export function startRest(f: Flow, now: number) {
  const o = restOffer(f, now);
  f.rest = { endsAt: now + o.left * 1000, total: o.total, from: o.from };
}

/** „Od nowa”: pełna przerwa liczona od tej chwili. */
export function restartRest(f: Flow, now: number) {
  const e = entryOf(f.active, f.rest?.from?.uid) ?? current(f)?.entry;
  const total = e ? restAfter(e) : f.rest?.total ?? BETWEEN_MIN;
  f.rest = { ...f.rest, endsAt: now + total * 1000, total };
}

export function adjustRest(f: { rest?: RestTimer }, delta: number, now: number) {
  const r = f.rest; if (!r) return;
  const begun = r.endsAt - r.total * 1000;
  // po czasie „+15 s” oznacza 15 sekund od teraz, a nie od chwili, gdy przerwa minęła
  const endsAt = Math.max(now, Math.max(now, r.endsAt) + delta * 1000);
  f.rest = { ...r, endsAt, total: Math.max(5, Math.round((endsAt - begun) / 1000)) };
}

/* ───────── czas treningu ───────── */
/** Gdy ktoś zapomni zakończyć trening, liczymy czas do ostatniej serii, a nie do chwili zapisu. */
export function sessionEnd(s: Session, now: number): number {
  const last = lastDone(s)?.at;
  return last && now - last > 30 * 60e3 ? last + 60e3 : now;
}
