import { useEffect, useState } from 'react';

export type ThemePref = 'auto' | 'dark' | 'light';
export interface Look { theme: ThemePref; glass: boolean }

const KEY = 'forma-look';
const WALL = 'forma-wall';
const DEFAULT: Look = { theme: 'dark', glass: false };

const read = <T,>(k: string, fb: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fb; } catch { return fb; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* brak miejsca / tryb prywatny */ } };

export const loadLook = (): Look => ({ ...DEFAULT, ...read<Partial<Look>>(KEY, {}) });
export const loadWall = (): string | undefined => read<string | undefined>(WALL, undefined);

const dark = (t: ThemePref) => t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);

export function applyLook(look: Look = loadLook(), wall: string | undefined = loadWall()) {
  const r = document.documentElement;
  const isDark = dark(look.theme);
  r.dataset.theme = isDark ? 'dark' : 'light';
  r.dataset.glass = look.glass ? 'on' : 'off';
  r.style.setProperty('--wall-img', wall ? `url(${wall})` : 'none');
  r.dataset.wall = wall ? 'on' : 'off';
  setDimmed(r.dataset.dim === 'on');
}

/** Na czas ciemnego ekranu przerwy czarne jest też tło pod aplikacją i pasek systemowy. */
export function setDimmed(on: boolean) {
  const r = document.documentElement;
  r.dataset.dim = on ? 'on' : 'off';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', on ? '#000000' : r.dataset.theme === 'dark' ? '#0e0f12' : '#f2f3f7');
}

let listeners: (() => void)[] = [];
const emit = () => listeners.forEach((f) => f());

export function setLook(patch: Partial<Look>) { const l = { ...loadLook(), ...patch }; write(KEY, l); applyLook(l); emit(); }

/** Wczytuje zdjęcie, zmniejsza je i rozmywa (raz, przy zapisie), żeby tło było lekkie i czytelne. */
export function setWallFromFile(file: File): Promise<boolean> {
  return new Promise((res) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 900; const k = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * k), h = Math.round(img.height * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.filter = 'blur(18px) saturate(1.2)';
      // rysujemy z marginesem, żeby rozmycie nie jaśniało przy krawędziach
      ctx.drawImage(img, -24, -24, w + 48, h + 48);
      URL.revokeObjectURL(url);
      const data = c.toDataURL('image/jpeg', 0.72);
      write(WALL, data); applyLook(); emit(); res(true);
    };
    img.onerror = () => { URL.revokeObjectURL(url); res(false); };
    img.src = url;
  });
}
export function clearWall() { try { localStorage.removeItem(WALL); } catch { /* */ } applyLook(); emit(); }

export function useLook() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); listeners.push(f); return () => { listeners = listeners.filter((x) => x !== f); }; }, []);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => { if (loadLook().theme === 'auto') applyLook(); };
    mq.addEventListener('change', on); return () => mq.removeEventListener('change', on);
  }, []);
  return { look: loadLook(), hasWall: !!loadWall() };
}
