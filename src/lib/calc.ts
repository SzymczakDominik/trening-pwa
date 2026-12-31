import type { Block, EntryLog, Exercise, Muscle, PlannedExercise, Program, Session, SetLog } from '../types';
import { getExercise, measureOf, ownWeight } from '../data/exercises';

/* ───────── daty (czas lokalny) ───────── */
export const pad = (n: number) => String(n).padStart(2, '0');
export const toStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromStr = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const todayStr = () => toStr(new Date());
export const addDays = (s: string, n: number) => { const d = fromStr(s); d.setDate(d.getDate() + n); return toStr(d); };
/** 0 = poniedziałek … 6 = niedziela */
export const weekday = (s: string) => (fromStr(s).getDay() + 6) % 7;
export const mondayOf = (s: string) => addDays(s, -weekday(s));
export const daysBetween = (a: string, b: string) => Math.round((fromStr(b).getTime() - fromStr(a).getTime()) / 86400000);
export const DAY_SHORT = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
export const DAY_LONG = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
export const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
export const MONTHS_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
export const fmtDate = (s: string) => { const d = fromStr(s); return `${d.getDate()}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
export const fmtShort = (s: string) => { const d = fromStr(s); return `${d.getDate()}.${pad(d.getMonth() + 1)}`; };
export const fmtClock = (sec: number) => { const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
export const fmtDuration = (ms: number) => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/* ───────── harmonogram bloków ───────── */
export interface ProgramPosition {
  week: number;          // tydzień programu od 0
  cycle: number;         // 1, 2, … (po przejściu wszystkich bloków program zaczyna się od nowa)
  blockIndex: number;
  block: Block;
  weekInBlock: number;   // 1..weeks
  blockStart: string;    // data poniedziałku startu bloku
  blockEnd: string;      // ostatni dzień bloku (niedziela)
  deload: boolean;
  targetRirShift: number; // przesunięcie RIR względem planu w danym tygodniu
}

export function programPosition(p: Program, date = todayStr()): ProgramPosition {
  const total = p.blocks.reduce((a, b) => a + b.weeks, 0) || 1;
  const raw = Math.max(0, Math.floor(daysBetween(p.startDate, date) / 7)) + p.blockOffsetWeeks;
  const week = Math.max(0, raw);
  const cycle = Math.floor(week / total) + 1;
  let inCycle = week % total;
  let blockIndex = 0;
  for (let i = 0; i < p.blocks.length; i++) {
    if (inCycle < p.blocks[i].weeks) { blockIndex = i; break; }
    inCycle -= p.blocks[i].weeks;
  }
  const block = p.blocks[blockIndex];
  const weekInBlock = inCycle + 1;
  const blockStart = addDays(mondayOf(date), -7 * inCycle);
  const blockEnd = addDays(blockStart, block.weeks * 7 - 1);
  const deload = p.deloadLastWeek && block.weeks >= 3 && weekInBlock === block.weeks;
  // RIR: tydzień 1 = +1 (więcej zapasu), ostatni tydzień przed odciążeniem = -1
  const hardWeeks = p.deloadLastWeek ? block.weeks - 1 : block.weeks;
  let shift = 0;
  if (deload) shift = 2;
  else if (hardWeeks >= 2) shift = Math.round(1 - (2 * (weekInBlock - 1)) / (hardWeeks - 1));
  return { week, cycle, blockIndex, block, weekInBlock, blockStart, blockEnd, deload, targetRirShift: shift };
}

/** Następny trening w rotacji A→B→C… liczony od początku bieżącego bloku. */
export function nextWorkoutIndex(p: Program, sessions: Session[], date = todayStr()) {
  const pos = programPosition(p, date);
  const done = sessions.filter((s) => !s.deleted && s.finishedAt && s.programId === p.id && s.date >= pos.blockStart && s.date <= date);
  const last = [...done].sort((a, b) => (a.startedAt - b.startedAt)).pop();
  const ws = pos.block.workouts;
  if (!last) return 0;
  const i = ws.findIndex((w) => w.id === last.workoutId);
  return i < 0 ? done.length % ws.length : (i + 1) % ws.length;
}

/* ───────── siła / objętość ───────── */
/** Szacowany 1RM (Epley z uwzględnieniem zapasu RIR). */
export function e1rm(kg: number, reps: number, rir = 0) {
  if (!kg || !reps) return 0;
  const r = reps + (rir || 0);
  return r <= 1 ? kg : kg * (1 + r / 30);
}
export const workSets = (en: EntryLog) => en.sets.filter((s) => s.done && !s.warmup && s.reps > 0);
/** Objętość ma sens tylko dla powtórzeń (nie dla sekund deski ani metrów spaceru farmera). */
const countsReps = (en: EntryLog) => measureOf(getExercise(en.exId)) === 'reps';
/** 1RM liczymy tam, gdzie znamy cały ciężar: przy podciąganiu czy dipach wpisane kg to tylko dodatek do masy ciała. */
const has1rm = (en: EntryLog) => countsReps(en) && !ownWeight(getExercise(en.exId));
export const entryVolume = (en: EntryLog) => (countsReps(en) ? workSets(en).reduce((a, s) => a + s.kg * s.reps, 0) : 0);
export const sessionVolume = (s: Session) => s.entries.reduce((a, en) => a + entryVolume(en), 0);
export const bestE1rm = (en: EntryLog) => (has1rm(en) ? Math.max(0, ...workSets(en).map((s) => e1rm(s.kg, s.reps, s.rir))) : 0);
export const sessionSets = (s: Session) => s.entries.reduce((a, en) => a + workSets(en).length, 0);

export function muscleSets(sessions: Session[]): Record<Muscle, number> {
  const out = {} as Record<Muscle, number>;
  for (const s of sessions) for (const en of s.entries) {
    const ex = getExercise(en.exId);
    const n = workSets(en).filter((x) => x.rir == null || x.rir <= 4).length;
    for (const m of ex.primary) out[m] = (out[m] ?? 0) + n;
    for (const m of ex.secondary ?? []) out[m] = (out[m] ?? 0) + n * 0.5;
  }
  return out;
}

export const roundTo = (kg: number, step: number) => {
  const s = step > 0 ? step : 0.5;
  return Math.round(kg / s) * s;
};

/* ───────── progresja (podwójna progresja + RIR) ───────── */
export interface Suggestion {
  kg?: number;
  reps: number;
  sets: number;
  rir: number;
  reason: string;
  kind: 'start' | 'up' | 'reps' | 'hold' | 'reset' | 'deload';
}

export function historyFor(exId: string, sessions: Session[], before?: number) {
  return sessions
    .filter((s) => !s.deleted && s.finishedAt && (before == null || s.startedAt < before))
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((s) => ({ s, en: s.entries.find((e) => e.exId === exId) }))
    .filter((x): x is { s: Session; en: EntryLog } => !!x.en && workSets(x.en).length > 0);
}

function topSet(sets: SetLog[]) {
  return sets.reduce((a, b) => (b.kg > a.kg || (b.kg === a.kg && b.reps > a.reps) ? b : a), sets[0]);
}

/** Uzupełnia znacznik odciążenia w starszych treningach: tydzień programu i zaplanowany zapas (w odciążeniu zawsze co najmniej 3). */
export function markDeload(sessions: Session[], p?: Program): Session[] {
  if (!p) return sessions;
  return sessions.map((s) => (s.deload != null || s.programId !== p.id || s.date < p.startDate ? s
    : { ...s, deload: programPosition(p, s.date).deload && s.entries.every((e) => !e.plan || e.plan.rir >= 3) }));
}

const kgTxt = (n: number) => String(+n.toFixed(2)).replace('.', ',');

export function suggest(pe: PlannedExercise, ex: Exercise, sessions: Session[], pos?: Pick<ProgramPosition, 'deload' | 'targetRirShift'>, stepOverride?: number): Suggestion {
  const shift = pos?.targetRirShift ?? 0;
  const rir = Math.max(0, pe.rir + shift);
  const own = ownWeight(ex);
  const step = ex.bodyweight ? 0 : stepOverride && !ex.custom ? Math.max(ex.step, stepOverride) : ex.step;
  const sets = pos?.deload ? Math.max(1, Math.round(pe.sets * 0.6)) : pe.sets;
  const measure = measureOf(ex);
  const unit = measure === 'sec' ? 's' : measure === 'm' ? 'm' : 'powt.';
  const all = historyFor(ex.id, sessions);
  if (!all.length) {
    return {
      kg: pe.kg, reps: pe.repMax, sets, rir, kind: 'start',
      reason: own
        ? `Pierwszy raz: zrób ${pe.repMin === pe.repMax ? pe.repMin : `${pe.repMin}–${pe.repMax}`} ${unit}, zostaw ${rir} w zapasie.${ex.bodyweight ? '' : ' Gdy jest za łatwo, dodaj obciążenie.'}`
        : `Pierwszy raz: dobierz ciężar, z którym zrobisz ${pe.repMax} ${unit} i zostanie Ci ${rir} w zapasie.`,
    };
  }
  // Odciążenie jest celowo lżejsze, więc nie może być punktem wyjścia do dalszego progresu
  // (chyba że mimo wszystko poszło ciężej niż w ostatnim zwykłym treningu).
  const topKg = (h: (typeof all)[0]) => topSet(workSets(h.en)).kg;
  const work = all.filter((h) => !h.s.deload);
  let hist = work.length ? all.filter((h) => !h.s.deload || topKg(h) > topKg(work[0])) : all;
  // To samo ćwiczenie bywa w tygodniu dwa razy w różnych zakresach (np. siła i objętość): każdy zakres ma wtedy własną progresję.
  const same = hist.filter(({ en: { plan: w } }) => !w || (w.repMin === pe.repMin && w.repMax === pe.repMax));
  if (same.length && hist[0].s.startedAt - same[0].s.startedAt < 14 * 86400e3) hist = same;
  const last = workSets(hist[0].en);
  const top = topSet(last);
  const atTop = last.filter((s) => s.kg >= top.kg);
  const was = hist[0].en.plan;

  if (pos?.deload) {
    return { kg: ex.bodyweight ? top.kg : roundTo(top.kg * 0.9, step) || top.kg, reps: pe.repMin, sets, rir: Math.max(rir, 3), kind: 'deload', reason: 'Tydzień odciążenia: mniej serii, ~90% ciężaru, lekki wysiłek. Regeneracja = przyszły progres.' };
  }

  // Inny zakres powtórzeń niż ostatnio (np. nowy blok): ciężar przeliczamy z szacowanego 1RM,
  // zamiast zaczynać nowy zakres prawie tym samym ciężarem.
  if (was && (was.repMin !== pe.repMin || was.repMax !== pe.repMax) && !own && step > 0 && measure === 'reps' && top.kg > 0) {
    const best = Math.max(...last.map((s) => e1rm(s.kg, s.reps, s.rir ?? was.rir)));
    const reps = Math.round((pe.repMin + pe.repMax) / 2);
    const raw = Math.min(top.kg * 1.2, Math.max(top.kg * 0.8, best / (1 + (reps + rir) / 30)));
    const kg = Math.max(step, Math.floor(raw / step + 1e-6) * step);
    return { kg, reps, sets, rir, kind: kg > top.kg ? 'up' : 'hold', reason: `Nowy zakres: ${pe.repMin === pe.repMax ? pe.repMin : `${pe.repMin}–${pe.repMax}`} powt. Ciężar przeliczony z ostatniego wyniku (${kgTxt(top.kg)} kg × ${top.reps}).` };
  }

  const minReps = Math.min(...atTop.map((s) => s.reps));
  const planned = Math.min(pe.sets, was?.sets ?? pe.sets);
  const allHitMax = atTop.length >= planned && atTop.every((s) => s.reps >= pe.repMax && (s.rir == null || s.rir >= Math.max(0, pe.rir - 1)));
  const below = last.filter((s) => s.reps < pe.repMin).length;
  const avgReps = Math.round(atTop.reduce((a, s) => a + s.reps, 0) / atTop.length);

  if (allHitMax) {
    if (ex.bodyweight || step === 0) {
      if (top.kg > 0 && measure === 'reps') return { kg: top.kg + 2.5, reps: pe.repMin, sets, rir, kind: 'up', reason: `Wszystkie serie na ${pe.repMax} powt. → +2,5 kg obciążenia, wracasz do ${pe.repMin} powt.` };
      const target = minReps + (measure === 'reps' ? 1 : 5);
      return { kg: top.kg || undefined, reps: target, sets, rir, kind: 'up', reason: `Górny zakres osiągnięty. Spróbuj ${target} ${unit} albo dodaj obciążenie.` };
    }
    const next = roundTo(top.kg + step, step);
    // Przy lekkich hantlach jeden krok to często +20–30%. Gdy nie da się nim zrobić nawet dolnej granicy zakresu,
    // najpierw dokładamy powtórzenia ponad zakres (najwyżej 10, potem i tak czas na większy ciężar).
    const maxAtNext = 30 * (e1rm(top.kg, minReps, pe.rir) / next - 1);
    if (measure === 'reps' && !own && top.kg > 0 && maxAtNext < pe.repMin && minReps < pe.repMax + 10) {
      return { kg: top.kg, reps: minReps + 1, sets, rir, kind: 'reps', reason: `Następny ciężar to skok o ${Math.round((next / top.kg - 1) * 100)}%. Najpierw dołóż powtórzenia (cel: ${minReps + 1}).` };
    }
    return { kg: next, reps: pe.repMin, sets, rir, kind: 'up', reason: `Wszystkie serie na ${pe.repMax} ${unit} → +${kgTxt(step)} kg${own && !top.kg ? ' obciążenia' : ''}, wracasz do ${pe.repMin} ${unit}` };
  }
  if (below >= Math.ceil(last.length / 2)) {
    const prev = hist[1] ? workSets(hist[1].en) : [];
    const prevBelow = prev.length > 0 && prev.filter((s) => s.reps < pe.repMin).length >= Math.ceil(prev.length / 2);
    if (prevBelow && !ex.bodyweight && top.kg > step) {
      const kg = Math.min(roundTo(top.kg * 0.9, step), top.kg - step);
      return { kg: +kg.toFixed(2), reps: pe.repMax, sets, rir, kind: 'reset', reason: 'Dwa treningi poniżej zakresu: zejdź o ok. 10% i zbuduj progres ponownie.' };
    }
    return { kg: top.kg || undefined, reps: pe.repMin, sets, rir, kind: 'hold', reason: top.kg > 0 ? `Ostatnio poniżej ${pe.repMin} ${unit} Zostań przy ${kgTxt(top.kg)} kg i celuj w dolny zakres.` : `Ostatnio poniżej ${pe.repMin} ${unit} Celuj w dolny zakres.` };
  }
  const target = Math.min(pe.repMax, Math.max(pe.repMin, avgReps + (measure === 'reps' ? 1 : 5)));
  return { kg: top.kg || undefined, reps: target, sets, rir, kind: 'reps', reason: !top.kg ? `Dobij powtórzenia (cel: ${target} ${unit}).`.replace('powtórzenia', measure === 'sec' ? 'czas' : measure === 'm' ? 'dystans' : 'powtórzenia') : `Ten sam ciężar, dobij powtórzenia (cel: ${target}). Przy ${pe.repMax} we wszystkich seriach podnosisz ciężar.` };
}

/* ───────── rekordy ───────── */
type Lift = Pick<SetLog, 'kg' | 'reps'>;
/** `kg` – największy ciężar w historii, `set` – najlepsza seria (więcej powtórzeń, sekund lub metrów niż kiedykolwiek przy takim wysiłku). */
export interface PR { exId: string; type: 'kg' | 'set'; value: number; prev: number; set: Lift; was: Lift }

export function findPRs(session: Session, sessions: Session[]): PR[] {
  const out: PR[] = [];
  for (const en of session.entries) {
    const ws = workSets(en);
    if (!ws.length) continue;
    const hist = historyFor(en.exId, sessions.filter((s) => s.id !== session.id), session.startedAt);
    if (!hist.length) continue;
    const old = hist.flatMap((h) => workSets(h.en));
    const prevKg = Math.max(...old.map((s) => s.kg));
    const curKg = Math.max(...ws.map((s) => s.kg));
    if (curKg > prevKg && curKg > 0) { out.push({ exId: en.exId, type: 'kg', value: curKg, prev: prevKg, set: topSet(ws), was: topSet(old) }); continue; }
    // Serie porównujemy po tym, co naprawdę podniesiono, bez doliczania zapasu (RIR): to ocena „na oko”, często domyślna z planu.
    // Czas, dystans i masa ciała: liczy się najdłuższa seria z co najmniej takim obciążeniem.
    const by1rm = has1rm(en) && curKg > 0;
    const score = (s: Lift) => (by1rm ? e1rm(s.kg, s.reps) : s.kg >= curKg ? s.reps : 0);
    const best = (l: SetLog[]) => l.reduce((a, b) => (score(b) > score(a) ? b : a));
    const set = best(ws), was = best(old);
    if (score(was) > 0 && score(set) > score(was) * 1.005) out.push({ exId: en.exId, type: 'set', value: score(set), prev: score(was), set, was });
  }
  return out;
}

/** Wynik ćwiczenia do porównań: szacowany 1RM, a gdzie go nie ma – najlepsza seria (powtórzenia, sekundy, metry). */
export const bestScore = (en: EntryLog) => bestE1rm(en) || Math.max(0, ...workSets(en).map((s) => s.reps));

/** Rekomendowana tygodniowa liczba trudnych serii na partię (zakres z badań nad hipertrofią). */
export const WEEKLY_SETS = { min: 10, max: 20 };

/** Szacunkowe spalone kcal podczas treningu siłowego (MET ≈ 4,5 × waga × czas pracy; ±30%). */
export function workoutKcal(s: Session, weightKg = 75) {
  if (!s.finishedAt || s.deleted) return 0;
  const sets = s.entries.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
  if (!sets) return 0;
  const hours = Math.min(3, Math.max(0.2, (s.finishedAt - s.startedAt) / 3600000));
  // intensywność: dużo serii na godzinę = wyższy MET (3,5–6)
  const perHour = sets / hours;
  const met = Math.max(3.5, Math.min(6, 3.5 + (perHour - 8) * 0.15));
  return Math.round(met * weightKg * hours);
}
