import { describe, expect, it } from 'vitest';
import { bestE1rm, bestScore, e1rm, entryVolume, markDeload, programPosition, suggest, nextWorkoutIndex, findPRs } from '../calc';
import { getExercise } from '../../data/exercises';
import { PLANS } from '../../data/plans';
import type { PlannedExercise, Program, Session } from '../../types';

const prog = (start = '2026-11-02'): Program => ({
  id: 'p', templateId: 'fbw3-beg', name: 'x', startDate: start, trainingDays: [0, 2, 4],
  deloadLastWeek: true, blockOffsetWeeks: 0, blocks: PLANS[0].blocks, updatedAt: 0,
});
const sess = (date: string, exId: string, sets: [number, number, number?][], workoutId = 'A', t = 0): Session => ({
  id: date + exId + t, date, programId: 'p', workoutId, workoutName: workoutId, startedAt: new Date(date).getTime() + t, finishedAt: 1, updatedAt: 1,
  entries: [{ uid: 'u', exId, restSec: 90, sets: sets.map(([kg, reps, rir]) => ({ kg, reps, rir, done: true })) }],
});
const pe: PlannedExercise = { uid: 'x', exId: 'bench', sets: 3, repMin: 6, repMax: 8, rir: 2, restSec: 120 };

describe('e1rm', () => {
  it('Epley z RIR', () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(100, 5, 0)).toBeCloseTo(116.67, 1);
    expect(e1rm(100, 3, 2)).toBeCloseTo(116.67, 1);
  });
});

describe('harmonogram bloków', () => {
  it('przełącza blok po 4 tygodniach i oznacza odciążenie', () => {
    const p = prog('2026-11-02');
    expect(programPosition(p, '2026-11-02').blockIndex).toBe(0);
    expect(programPosition(p, '2026-11-02').targetRirShift).toBe(1);
    expect(programPosition(p, '2026-11-16').targetRirShift).toBe(-1);
    const w4 = programPosition(p, '2026-11-25');
    expect(w4.weekInBlock).toBe(4); expect(w4.deload).toBe(true);
    const b2 = programPosition(p, '2026-11-30');
    expect(b2.blockIndex).toBe(1); expect(b2.weekInBlock).toBe(1); expect(b2.blockStart).toBe('2026-11-30');
    const c2 = programPosition(p, '2026-12-28');
    expect(c2.cycle).toBe(2); expect(c2.blockIndex).toBe(0);
  });
  it('rotacja treningów A→B→C', () => {
    const p = prog('2026-11-02');
    expect(nextWorkoutIndex(p, [], '2026-11-04')).toBe(0);
    const s = [sess('2026-11-02', 'goblet', [[20, 10]], 'A'), sess('2026-11-04', 'rdl', [[60, 8]], 'B')];
    expect(nextWorkoutIndex(p, s, '2026-11-06')).toBe(2);
  });
});

describe('podwójna progresja', () => {
  const ex = getExercise('bench');
  it('podnosi ciężar gdy wszystkie serie na górze zakresu', () => {
    const s = suggest(pe, ex, [sess('2026-11-02', 'bench', [[60, 8, 2], [60, 8, 2], [60, 8, 1]])]);
    expect(s.kind).toBe('up'); expect(s.kg).toBe(62.5); expect(s.reps).toBe(6);
  });
  it('dokłada powtórzenia w zakresie', () => {
    const s = suggest(pe, ex, [sess('2026-11-02', 'bench', [[60, 7], [60, 6], [60, 6]])]);
    expect(s.kind).toBe('reps'); expect(s.kg).toBe(60); expect(s.reps).toBe(7);
  });
  it('reset po dwóch treningach poniżej zakresu', () => {
    const s = suggest(pe, ex, [sess('2026-11-02', 'bench', [[80, 4], [80, 4], [80, 3]], 'A', 0), sess('2026-11-04', 'bench', [[80, 4], [80, 3], [80, 3]], 'A', 1)]);
    expect(s.kind).toBe('reset'); expect(s.kg).toBe(72.5);
  });
  it('odciążenie zmniejsza serie i ciężar', () => {
    const s = suggest(pe, ex, [sess('2026-11-02', 'bench', [[100, 8]])], { deload: true, targetRirShift: 2 });
    expect(s.sets).toBe(2); expect(s.kg).toBe(90);
  });
});

describe('podwójna progresja: przypadki brzegowe', () => {
  const bench = getExercise('bench');
  const withPlan = (s: Session, plan: Partial<PlannedExercise>, more: Partial<Session> = {}): Session => ({
    ...s, ...more, entries: s.entries.map((e) => ({ ...e, plan: { sets: 3, repMin: 6, repMax: 8, rir: 2, restSec: 120, ...plan } })),
  });
  const hard = withPlan(sess('2026-11-16', 'bench', [[60, 8, 2], [60, 8, 2], [60, 8, 2]]), {});
  const light = withPlan(sess('2026-11-23', 'bench', [[55, 6, 4], [55, 6, 4]]), { sets: 2, rir: 4 }, { deload: true });

  it('po tygodniu odciążenia wraca do ciężaru sprzed niego i idzie dalej', () => {
    const s = suggest(pe, bench, [hard, light]);
    expect(s).toMatchObject({ kind: 'up', kg: 62.5, reps: 6 });
  });
  it('starsze treningi bez znacznika odciążenia rozpoznaje po dacie w programie', () => {
    const p = prog('2026-11-02'); const old = { ...light, deload: undefined };
    expect(markDeload([hard, old], p).map((x) => !!x.deload)).toEqual([false, true]);
  });
  it('gdy odciążenie poszło ciężej niż zwykły trening, liczy się ono', () => {
    const heavy = { ...light, entries: [{ ...light.entries[0], sets: [{ kg: 65, reps: 6, rir: 2, done: true }] }] };
    expect(suggest(pe, bench, [hard, heavy]).kg).toBe(65);
  });
  it('przy zmianie zakresu powtórzeń przelicza ciężar z szacowanego 1RM', () => {
    const lower = suggest({ ...pe, repMin: 10, repMax: 12 }, bench, [hard]);
    expect(lower.kg).toBeLessThan(60); expect(lower.kg).toBeGreaterThanOrEqual(48); expect(lower.reps).toBe(11);
    const higher = suggest({ ...pe, repMin: 3, repMax: 5 }, bench, [hard]);
    expect(higher.kg).toBeGreaterThan(60); expect(higher.kg! % 2.5).toBe(0);
  });
  it('ćwiczenie robione w tygodniu w dwóch zakresach ma dla każdego osobną progresję', () => {
    const strong = withPlan(sess('2026-11-16', 'bench', [[80, 6, 2], [80, 6, 2], [80, 6, 2]]), { repMin: 4, repMax: 6 });
    const volume = withPlan(sess('2026-11-19', 'bench', [[65, 9, 2], [65, 9, 2], [65, 8, 2]]), { repMin: 8, repMax: 12 });
    expect(suggest({ ...pe, repMin: 4, repMax: 6 }, bench, [strong, volume])).toMatchObject({ kind: 'up', kg: 82.5, reps: 4 });
    expect(suggest({ ...pe, repMin: 8, repMax: 12 }, bench, [strong, volume])).toMatchObject({ kind: 'reps', kg: 65, reps: 10 });
  });
  it('gdy krok ciężaru jest za duży, najpierw dokłada powtórzenia', () => {
    const lat = getExercise('lateral'); const plan: PlannedExercise = { ...pe, exId: 'lateral', repMin: 12, repMax: 15 };
    const at = (kg: number, reps: number) => suggest(plan, lat, [sess('2026-11-02', 'lateral', [[kg, reps, 2], [kg, reps, 2], [kg, reps, 2]])]);
    expect(at(4, 15)).toMatchObject({ kind: 'reps', kg: 4, reps: 16 });
    expect(at(4, 21)).toMatchObject({ kind: 'up', kg: 5, reps: 12 });
    expect(at(1, 25)).toMatchObject({ kind: 'up', kg: 2, reps: 12 });
    expect(at(14, 15)).toMatchObject({ kind: 'up', kg: 15, reps: 12 });
  });
  it('jedna z trzech zaplanowanych serii to za mało, żeby podnieść ciężar', () => {
    const one = withPlan(sess('2026-11-02', 'bench', [[60, 8, 2]]), {});
    expect(suggest(pe, bench, [one]).kind).toBe('reps');
  });
  it('podciąganie z obciążeniem rośnie co krok, bo wpisane kg to tylko dodatek do masy ciała', () => {
    const pull = getExercise('pullup'); const plan: PlannedExercise = { ...pe, exId: 'pullup' };
    const at = (kg: number) => suggest(plan, pull, [sess('2026-11-02', 'pullup', [[kg, 8, 2], [kg, 8, 2], [kg, 8, 2]])]);
    expect(at(0)).toMatchObject({ kind: 'up', kg: 2.5 }); expect(at(2.5)).toMatchObject({ kind: 'up', kg: 5 });
  });
  it('deska: cel rośnie w sekundach', () => {
    const plank = getExercise('plank'); const plan: PlannedExercise = { ...pe, exId: 'plank', repMin: 30, repMax: 45 };
    expect(suggest(plan, plank, [sess('2026-11-02', 'plank', [[0, 35], [0, 35], [0, 35]])])).toMatchObject({ reps: 40 });
    expect(suggest(plan, plank, [sess('2026-11-02', 'plank', [[0, 45], [0, 45], [0, 45]])])).toMatchObject({ kind: 'up', reps: 50 });
  });
  it('nigdy nie proponuje ujemnego ani zerowego ciężaru w miejsce zapisanego', () => {
    for (const ex of ['bench', 'lateral', 'leg_press', 'farmer', 'dips']) for (const kg of [1, 1.25, 2, 2.5, 5, 20]) for (const reps of [1, 5, 8, 12, 30]) {
      const h = [1, 2].map((d) => sess(`2026-11-0${d}`, ex, [[kg, reps], [kg, reps], [kg, reps]], 'A', d));
      for (const pos of [undefined, { deload: true, targetRirShift: 2 }]) {
        const s = suggest({ ...pe, exId: ex }, getExercise(ex), h, pos);
        expect(s.kg, `${ex} ${kg}×${reps}`).toBeGreaterThan(0); expect(s.reps).toBeGreaterThan(0); expect(s.reason).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
  });
});

describe('objętość i 1RM', () => {
  it('sekundy, metry i masa ciała nie udają kilogramów', () => {
    const plank = sess('2026-11-02', 'plank', [[10, 60]]).entries[0]; const farmer = sess('2026-11-02', 'farmer', [[30, 40]]).entries[0]; const dips = sess('2026-11-02', 'dips', [[10, 8]]).entries[0];
    expect([entryVolume(plank), entryVolume(farmer)]).toEqual([0, 0]);
    expect([bestE1rm(plank), bestE1rm(farmer), bestE1rm(dips)]).toEqual([0, 0, 0]);
    expect([bestScore(plank), bestScore(dips)]).toEqual([60, 8]);
  });
});

describe('rekordy', () => {
  it('wykrywa nowy maks. ciężar', () => {
    const a = sess('2026-11-02', 'bench', [[60, 8]]);
    const b = sess('2026-11-04', 'bench', [[65, 5]]);
    expect(findPRs(b, [a, b])[0]).toMatchObject({ type: 'kg', value: 65, prev: 60 });
  });
  it('sam wyższy zapas (RIR) przy tym samym wyniku nie jest rekordem', () => {
    const a = sess('2026-11-02', 'bench', [[60, 8, 1]]); const b = sess('2026-11-04', 'bench', [[60, 8, 3]]);
    expect(findPRs(b, [a, b])).toEqual([]);
    const c = sess('2026-11-06', 'bench', [[60, 10, 1]]);
    expect(findPRs(c, [a, b, c])[0]).toMatchObject({ type: 'set', set: { kg: 60, reps: 10 }, was: { kg: 60, reps: 8 } });
  });
  it('deska i podciąganie: rekordem jest najlepsza seria', () => {
    for (const ex of ['plank', 'pullup']) {
      const a = sess('2026-11-02', ex, [[0, 8]]); const b = sess('2026-11-04', ex, [[0, 10]]);
      expect(findPRs(b, [a, b])[0]).toMatchObject({ type: 'set', value: 10, prev: 8 });
    }
  });
});

import { workoutKcal } from '../calc';
describe('workoutKcal', () => {
  it('szacuje kcal dla treningu i 0 dla pustego', () => {
    const base: any = { id: 'x', date: '2026-01-01', startedAt: 0, finishedAt: 3600000, entries: [{ sets: Array(16).fill({ done: true, kg: 50, reps: 8 }) }] };
    const k = workoutKcal(base, 80);
    expect(k).toBeGreaterThan(250); expect(k).toBeLessThan(600);
    expect(workoutKcal({ ...base, entries: [{ sets: [{ done: false }] }] }, 80)).toBe(0);
  });
});
