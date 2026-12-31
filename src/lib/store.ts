import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { AppData, BodyLog, EntryLog, Exercise, Food, FoodData, FoodEntry, MealKey, NutritionPlan, PlanTemplate, PlannedExercise, Per100, Profile, Program, SavedMeal, Session, WorkoutTemplate } from '../types';
import { emptyFood } from './nutrition';
import { mondayOf, todayStr, uid, programPosition, suggest, markDeload, historyFor, type ProgramPosition } from './calc';
import { adjustRest, sessionEnd, type Cursor, type Flow, type RestTimer, type SetRef } from './flow';
import { getExercise, measureOf, setCustomExercises } from '../data/exercises';

export const defaultProfile: Profile = { sex: 'm', level: 'początkujący', goal: 'sylwetka', unitStepKg: 2.5, sound: true };

export const emptyData = (): AppData => ({
  version: 1, profile: defaultProfile, sessions: [], body: [], customExercises: [], updatedAt: 0,
});

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

/** Ćwiczenie w treningu z podpowiedzianymi wartościami i uzasadnieniem (ta sama podpowiedź, którą widać na ekranie). */
export function plannedEntry(pe: PlannedExercise, data: AppData, pos?: Pick<ProgramPosition, 'deload' | 'targetRirShift'>, exactSets?: number): EntryLog {
  const sg = suggest(pe, getExercise(pe.exId), markDeload(data.sessions, data.program), pos);
  const n = exactSets ?? sg.sets;
  return {
    uid: uid(), exId: pe.exId, restSec: pe.restSec, superset: pe.superset,
    plan: { sets: n, repMin: pe.repMin, repMax: pe.repMax, rir: sg.rir, restSec: pe.restSec },
    hint: { kind: sg.kind, text: sg.reason },
    sets: Array.from({ length: n }, () => ({ kg: sg.kg ?? 0, reps: sg.reps, rir: sg.rir, done: false })),
  };
}

/** Domyślne ustawienia ćwiczenia dodanego w trakcie treningu: jak ostatnio, a gdy to pierwszy raz – typowy zakres. */
export function defaultPlan(exId: string, data: AppData): PlannedExercise {
  const ex = getExercise(exId); const m = measureOf(ex);
  const was = historyFor(exId, data.sessions)[0]?.en.plan;
  const [repMin, repMax] = m === 'sec' ? [30, 45] : m === 'm' ? [20, 40] : ex.compound ? [6, 10] : [10, 15];
  return { uid: '', exId, sets: 3, repMin: was?.repMin ?? repMin, repMax: was?.repMax ?? repMax, rir: 2, restSec: was?.restSec ?? (ex.compound ? 150 : 75) };
}

/** Zapis, który nie wywraca aplikacji, gdy w telefonie skończy się miejsce na dane (trening toczy się dalej w pamięci). */
const listeners = new Set<() => void>();
export const onStorageFull = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const safeStorage: StateStorage = {
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => { try { localStorage.setItem(k, v); } catch { listeners.forEach((f) => f()); } },
  removeItem: (k) => localStorage.removeItem(k),
};

interface State {
  data: AppData;
  active?: Session;
  /** miejsce w trwającym treningu (zapisywane, więc przetrwa zamknięcie aplikacji) */
  cursor?: Cursor;
  edit?: SetRef;
  rest?: RestTimer;
  onboarded: boolean;
  setProfile(p: Partial<Profile>): void;
  startProgram(t: PlanTemplate, days?: number[], startDate?: string): void;
  updateProgram(fn: (p: Program) => void): void;
  updateWorkout(blockIndex: number, workoutId: string, fn: (w: WorkoutTemplate) => void): void;
  removeProgram(): void;
  startSession(w?: WorkoutTemplate, blockIndex?: number): void;
  /** wykonuje krok treningu z `lib/flow` na kopii stanu i zapisuje wynik */
  act<T>(fn: (f: Flow, now: number) => T): T | undefined;
  finishActive(feel?: number, note?: string): Session | undefined;
  discardActive(): void;
  updateSession(id: string, fn: (s: Session) => void): void;
  deleteSession(id: string): void;
  addBody(b: Omit<BodyLog, 'id' | 'updatedAt'>): void;
  deleteBody(id: string): void;
  addCustomExercise(e: Exercise): void;
  setNutritionPlan(p: Omit<NutritionPlan, 'updatedAt'>): void;
  addFoodEntry(e: { date: string; meal: MealKey; name: string; brand?: string; grams: number; n: Per100; foodId?: string; portion?: { label: string; g: number } }): void;
  updateFoodEntry(id: string, patch: Partial<Pick<FoodEntry, 'grams' | 'meal' | 'date'>>): void;
  deleteFoodEntry(id: string): void;
  saveCustomFood(f: Food): void;
  deleteCustomFood(id: string): void;
  saveMeal(name: string, items: SavedMeal['items']): void;
  deleteMeal(id: string): void;
  addMealToDay(mealId: string, date: string, meal: MealKey): void;
  copyEntries(ids: string[], date: string, meal?: MealKey): void;
  addWater(date: string, deltaMl: number): void;
  setRest(patch: Partial<RestTimer>): void;
  adjustRest(deltaSec: number): void;
  clearRest(): void;
  /** konto, z którym ta aplikacja już się połączyła */
  account?: string;
  /** scala dane z telefonu z danymi konta; zwraca wynik do wysłania */
  mergeRemote(userId: string, remote: AppData | null): AppData;
  replaceData(d: AppData): void;
  setOnboarded(v: boolean): void;
}

const touch = (d: AppData) => { d.updatedAt = Date.now(); };
const food = (d: AppData): FoodData => (d.food ??= emptyFood());

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      data: emptyData(),
      onboarded: false,
      setOnboarded: (v) => set({ onboarded: v }),
      setProfile: (p) => set((s) => { const d = clone(s.data); d.profile = { ...d.profile, ...p }; touch(d); d.profileAt = d.updatedAt; return { data: d }; }),

      startProgram: (t, days, startDate) => set((s) => {
        const d = clone(s.data);
        d.program = {
          id: uid(), templateId: t.id, name: t.name,
          startDate: mondayOf(startDate ?? todayStr()),
          createdOn: (startDate ?? todayStr()) > todayStr() ? mondayOf(startDate!) : todayStr(),
          trainingDays: days ?? t.defaultDays, deloadLastWeek: true, blockOffsetWeeks: 0,
          blocks: clone(t.blocks), updatedAt: Date.now(),
        };
        touch(d);
        return { data: d };
      }),
      updateProgram: (fn) => set((s) => {
        if (!s.data.program) return {};
        const d = clone(s.data); fn(d.program!); d.program!.updatedAt = Date.now(); touch(d); return { data: d };
      }),
      updateWorkout: (bi, wid, fn) => get().updateProgram((p) => {
        const w = p.blocks[bi]?.workouts.find((x) => x.id === wid); if (w) fn(w);
      }),
      removeProgram: () => set((s) => { const d = clone(s.data); d.program = undefined; touch(d); d.programRemovedAt = d.updatedAt; return { data: d }; }),

      startSession: (w, blockIndex) => {
        const { data } = get();
        const p = data.program;
        const pos = p ? programPosition(p) : undefined;
        const entries = (w?.exercises ?? []).map((pe) => plannedEntry(pe, data, pos));
        const now = Date.now();
        set({
          active: {
            id: uid(), date: todayStr(), programId: w ? p?.id : undefined, workoutId: w?.id,
            workoutName: w?.name ?? 'Trening dowolny', blockIndex: blockIndex ?? pos?.blockIndex, week: pos ? pos.week + 1 : undefined,
            deload: w ? pos?.deload : undefined, startedAt: now, entries, updatedAt: now,
          },
          cursor: undefined, edit: undefined, rest: undefined,
        });
      },
      act: (fn) => {
        const s = get(); if (!s.active) return undefined;
        const now = Date.now();
        const f: Flow = clone({ active: s.active, cursor: s.cursor, edit: s.edit, rest: s.rest });
        const out = fn(f, now);
        f.active.updatedAt = now;
        set({ active: f.active, cursor: f.cursor, edit: f.edit, rest: f.rest });
        return out;
      },
      finishActive: (feel, note) => {
        const a = get().active; if (!a) return;
        // trening bez żadnej wykonanej serii nie jest zapisywany (nie liczy się jako ukończony)
        if (!a.entries.some((e) => e.sets.some((x) => x.done))) { get().discardActive(); return; }
        const fin: Session = { ...clone(a), finishedAt: sessionEnd(a, Date.now()), feel, note, updatedAt: Date.now() };
        fin.entries = fin.entries.filter((e) => e.sets.some((x) => x.done));
        for (const e of fin.entries) delete e.hint;
        set((s) => { const d = clone(s.data); d.sessions.push(fin); touch(d); return { data: d, active: undefined, cursor: undefined, edit: undefined, rest: undefined }; });
        return fin;
      },
      discardActive: () => set({ active: undefined, cursor: undefined, edit: undefined, rest: undefined }),
      updateSession: (id, fn) => set((s) => {
        const d = clone(s.data); const x = d.sessions.find((q) => q.id === id); if (!x) return {};
        fn(x); x.updatedAt = Date.now(); touch(d); return { data: d };
      }),
      deleteSession: (id) => get().updateSession(id, (s) => { s.deleted = true; s.entries = []; }),
      addBody: (b) => set((s) => {
        const d = clone(s.data);
        const ex = d.body.find((x) => x.date === b.date && !x.deleted);
        if (ex) Object.assign(ex, Object.fromEntries(Object.entries(b).filter(([, v]) => v != null && v !== '')), { updatedAt: Date.now() });
        else d.body.push({ ...b, id: uid(), updatedAt: Date.now() });
        touch(d); return { data: d };
      }),
      deleteBody: (id) => set((s) => {
        const d = clone(s.data); const x = d.body.find((q) => q.id === id); if (x) { x.deleted = true; x.updatedAt = Date.now(); }
        touch(d); return { data: d };
      }),
      addCustomExercise: (e) => set((s) => {
        const d = clone(s.data); d.customExercises.push(e); setCustomExercises(d.customExercises); touch(d); return { data: d };
      }),
      setNutritionPlan: (p) => set((s) => { const d = clone(s.data); food(d).plan = { ...p, updatedAt: Date.now() }; touch(d); return { data: d }; }),
      addFoodEntry: (e) => set((s) => {
        const d = clone(s.data); food(d).entries.push({ ...e, grams: Math.max(0, e.grams), id: uid(), updatedAt: Date.now() }); touch(d); return { data: d };
      }),
      updateFoodEntry: (id, patch) => set((s) => {
        const d = clone(s.data); const x = food(d).entries.find((q) => q.id === id); if (!x) return {};
        Object.assign(x, patch, { updatedAt: Date.now() }); touch(d); return { data: d };
      }),
      deleteFoodEntry: (id) => set((s) => {
        const d = clone(s.data); const x = food(d).entries.find((q) => q.id === id); if (!x) return {};
        x.deleted = true; x.updatedAt = Date.now(); touch(d); return { data: d };
      }),
      saveCustomFood: (f) => set((s) => {
        const d = clone(s.data); const list = food(d).customFoods; const i = list.findIndex((q) => q.id === f.id);
        const nf = { ...f, custom: true, updatedAt: Date.now() }; if (i >= 0) list[i] = nf; else list.push(nf);
        touch(d); return { data: d };
      }),
      deleteCustomFood: (id) => set((s) => {
        const d = clone(s.data); const x = food(d).customFoods.find((q) => q.id === id); if (!x) return {};
        x.deleted = true; x.updatedAt = Date.now(); touch(d); return { data: d };
      }),
      saveMeal: (name, items) => set((s) => {
        const d = clone(s.data); food(d).meals.push({ id: uid(), name, items, updatedAt: Date.now() }); touch(d); return { data: d };
      }),
      deleteMeal: (id) => set((s) => {
        const d = clone(s.data); const x = food(d).meals.find((q) => q.id === id); if (!x) return {};
        x.deleted = true; x.updatedAt = Date.now(); touch(d); return { data: d };
      }),
      addMealToDay: (mealId, date, meal) => set((s) => {
        const d = clone(s.data); const f = food(d); const m = f.meals.find((q) => q.id === mealId); if (!m) return {};
        for (const it of m.items) f.entries.push({ id: uid(), date, meal, ...it, updatedAt: Date.now() });
        touch(d); return { data: d };
      }),
      copyEntries: (ids, date, meal) => set((s) => {
        const d = clone(s.data); const f = food(d);
        for (const e of f.entries.filter((q) => ids.includes(q.id) && !q.deleted)) f.entries.push({ ...e, id: uid(), date, meal: meal ?? e.meal, updatedAt: Date.now() });
        touch(d); return { data: d };
      }),
      addWater: (date, delta) => set((s) => {
        const d = clone(s.data); const f = food(d); const id = `w-${date}`;
        const x = f.water.find((q) => q.id === id);
        if (x) { x.ml = Math.max(0, x.ml + delta); x.updatedAt = Date.now(); } else f.water.push({ id, date, ml: Math.max(0, delta), updatedAt: Date.now() });
        touch(d); return { data: d };
      }),
      setRest: (patch) => set((s) => (s.rest ? { rest: { ...s.rest, ...patch } } : {})),
      adjustRest: (delta) => set((s) => { const f = { rest: s.rest }; adjustRest(f, delta, Date.now()); return { rest: f.rest }; }),
      clearRest: () => set({ rest: undefined }),
      mergeRemote: (userId, remote) => {
        const { data, account } = get();
        // świeżo dodana aplikacja: konto zna plan i profil lepiej niż odpowiedzi udzielone przed chwilą na ekranie powitalnym
        const fresh = account !== userId && !liveSessions(data).length;
        const d = remote ? mergeData(data, remote, fresh && remote.updatedAt > 0) : data;
        setCustomExercises(d.customExercises ?? []); set({ data: d, account: userId }); return d;
      },
      replaceData: (d) => { setCustomExercises(d.customExercises ?? []); set({ data: d }); },
    }),
    {
      name: 'forma-v1',
      storage: createJSONStorage(() => safeStorage),
      onRehydrateStorage: () => (st) => { if (st) setCustomExercises(st.data.customExercises ?? []); },
    },
  ),
);

/** Scalanie danych lokalnych (a) i z chmury (b) – nowszy rekord wygrywa (po updatedAt). `trustB`: plan i profil bierzemy z b. */
export function mergeData(a: AppData, b: AppData, trustB = false): AppData {
  const byId = <T extends { id: string; updatedAt: number }>(x: T[], y: T[]) => {
    const m = new Map<string, T>();
    for (const it of [...x, ...y]) { const cur = m.get(it.id); if (!cur || it.updatedAt > cur.updatedAt) m.set(it.id, it); }
    return [...m.values()];
  };
  const newer = a.updatedAt >= b.updatedAt ? a : b;
  // plan znika tylko wtedy, gdy użytkownik go zakończył; sam brak planu po nowszej stronie go nie kasuje
  const programRemovedAt = Math.max(a.programRemovedAt ?? 0, b.programRemovedAt ?? 0);
  const alive = (p?: Program) => (p && p.updatedAt >= programRemovedAt ? p : undefined);
  const pa = alive(a.program), pb = alive(b.program);
  const program = pa && pb && !trustB ? (pa.updatedAt >= pb.updatedAt ? pa : pb) : pb ?? pa;
  const pt = (a.profileAt ?? 0) - (b.profileAt ?? 0);
  const prof = trustB ? b : pt === 0 ? newer : pt > 0 ? a : b;
  const ce = new Map<string, Exercise>();
  for (const e of [...(a.customExercises ?? []), ...(b.customExercises ?? [])]) ce.set(e.id, e);
  return {
    version: 1,
    profile: prof.profile,
    profileAt: prof.profileAt,
    program,
    programRemovedAt: programRemovedAt || undefined,
    sessions: byId(a.sessions, b.sessions),
    body: byId(a.body, b.body),
    customExercises: [...ce.values()],
    food: mergeFood(a.food, b.food, newer.food?.plan),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

function mergeFood(a?: FoodData, b?: FoodData, newerPlan?: NutritionPlan): FoodData | undefined {
  if (!a && !b) return undefined;
  const x = a ?? emptyFood(), y = b ?? emptyFood();
  const byId = <T extends { id: string; updatedAt?: number }>(l: T[], r: T[]) => {
    const m = new Map<string, T>();
    for (const it of [...l, ...r]) { const cur = m.get(it.id); if (!cur || (it.updatedAt ?? 0) > (cur.updatedAt ?? 0)) m.set(it.id, it); }
    return [...m.values()];
  };
  const plan = x.plan && y.plan ? (x.plan.updatedAt >= y.plan.updatedAt ? x.plan : y.plan) : (x.plan ?? y.plan ?? newerPlan);
  return {
    plan, entries: byId(x.entries, y.entries), customFoods: byId(x.customFoods, y.customFoods),
    meals: byId(x.meals, y.meals), water: byId(x.water, y.water),
  };
}

export const liveSessions = (d: AppData) => d.sessions.filter((s) => !s.deleted && s.finishedAt);
