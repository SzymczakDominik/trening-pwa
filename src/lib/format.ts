import { getExercise, measureOf, ownWeight, type Measure } from '../data/exercises';
import type { EntryLog } from '../types';

/** Ciężar na sztandze czy hantlach dokładnie tak, jak go wpisano (krok bywa 1,25 kg). */
export const loadFmt = (n: number) => n.toLocaleString('pl-PL', { maximumFractionDigits: 2 });

export const UNIT: Record<Measure, { label: string; short: string; step: number }> = {
  reps: { label: 'Powtórzenia', short: 'powt.', step: 1 }, sec: { label: 'Sekundy', short: 's', step: 5 }, m: { label: 'Metry', short: 'm', step: 5 },
};
export const unitOf = (exId: string) => UNIT[measureOf(getExercise(exId))];
export const nameOf = (e: EntryLog) => getExercise(e.exId).name;
/** Zakres z planu: „8–12 powt.”, „45 s”. */
export const range = (e: EntryLog) => (e.plan ? `${e.plan.repMin === e.plan.repMax ? e.plan.repMin : `${e.plan.repMin}–${e.plan.repMax}`} ${unitOf(e.exId).short}` : '');

/** Seria słownie, zależnie od ćwiczenia: „60 kg × 10”, „12 powt.”, „+5 kg × 8”, „45 s”, „20 kg · 40 m”. */
export function setFmt(exId: string, s: { kg: number; reps: number }, short = false): string {
  const ex = getExercise(exId); const m = measureOf(ex); const kg = loadFmt(s.kg);
  if (m !== 'reps') { const u = `${s.reps} ${m === 'sec' ? 's' : 'm'}`; return s.kg ? (short ? `${kg}/${u}` : `${kg} kg · ${u}`) : u; }
  const own = ownWeight(ex);
  if (own && !s.kg) return short ? `${s.reps}×` : `${s.reps} powt.`;
  const plus = own ? '+' : '';
  return short ? `${plus}${kg}×${s.reps}` : `${plus}${kg} kg × ${s.reps}`;
}

/** Seria, która czeka po przerwie: „Seria 3 z 4 · 60 kg × 8”, a bez wpisanego ciężaru „Seria 3 z 4 · 8–12 powt.”. */
export function setLine(e: EntryLog, i: number): string {
  const s = e.sets[i]; const what = s?.kg ? setFmt(e.exId, s) : range(e);
  return `Seria ${i + 1} z ${e.sets.length}${what && ` · ${what}`}`;
}
