import { create } from 'zustand';
import type { Food, MealKey } from './types';

export type Tab = 'today' | 'plan' | 'food' | 'calendar' | 'progress' | 'more';
export type View =
  | { name: 'library' }
  | { name: 'planDetail'; id: string }
  | { name: 'editWorkout'; blockIndex: number; workoutId: string }
  | { name: 'workout' }
  | { name: 'exercise'; id: string }
  | { name: 'session'; id: string }
  | { name: 'day'; date: string }
  | { name: 'tools' }
  | { name: 'account' }
  | { name: 'settings' }
  | { name: 'method' }
  | { name: 'install' }
  | { name: 'foodAdd'; date: string; meal?: MealKey; browse?: boolean }
  | { name: 'foodScan'; date: string; meal?: MealKey }
  | { name: 'foodEdit'; id?: string; prefill?: Partial<Food> }
  | { name: 'foodSetup' }
  | { name: 'foodMacros' }
  | { name: 'health' }
  | { name: 'onboarding' };

interface Nav {
  tab: Tab;
  stack: View[];
  setTab(t: Tab): void;
  push(v: View): void;
  /** otwiera trening albo wraca do już otwartego (nigdy dwóch naraz) */
  openWorkout(): void;
  pop(): void;
  reset(): void;
}

export const useNav = create<Nav>((set) => ({
  tab: 'today',
  stack: [],
  setTab: (tab) => set({ tab, stack: [] }),
  // podwójne stuknięcie nie otwiera dwa razy tego samego ekranu
  push: (v) => { set((s) => (JSON.stringify(s.stack[s.stack.length - 1]) === JSON.stringify(v) ? {} : { stack: [...s.stack, v] })); window.scrollTo(0, 0); },
  openWorkout: () => set((s) => { const i = s.stack.findIndex((v) => v.name === 'workout'); return { stack: i >= 0 ? s.stack.slice(0, i + 1) : [...s.stack, { name: 'workout' }] }; }),
  pop: () => set((s) => ({ stack: s.stack.slice(0, -1) })),
  reset: () => set({ stack: [] }),
}));
