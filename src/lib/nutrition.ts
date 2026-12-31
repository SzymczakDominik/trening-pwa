import type { Activity, AppData, DietMode, Food, FoodData, FoodEntry, MacroSplit, MealKey, NutritionPlan, Per100, Profile } from '../types';
import { BUILTIN_FOODS } from '../data/foods';

export const emptyFood = (): FoodData => ({ entries: [], customFoods: [], meals: [], water: [] });

export const MEALS: { k: MealKey; l: string; icon: string }[] = [
  { k: 'sniadanie', l: 'Śniadanie', icon: '🌅' },
  { k: 'obiad', l: 'Obiad', icon: '🍲' },
  { k: 'kolacja', l: 'Kolacja', icon: '🌙' },
  { k: 'przekaski', l: 'Przekąski', icon: '🥜' },
];

/** Sugerowany posiłek według pory dnia. */
export function mealForNow(d = new Date()): MealKey {
  const h = d.getHours();
  return h < 10 ? 'sniadanie' : h < 15 ? 'obiad' : h < 20 ? 'kolacja' : 'przekaski';
}

export interface Macros { kcal: number; p: number; c: number; f: number }
export const ZERO: Macros = { kcal: 0, p: 0, c: 0, f: 0 };

/** Wartości dla danej wagi porcji. */
export function scale(n: Per100, grams: number): Macros {
  const k = grams / 100;
  return { kcal: n.kcal * k, p: n.p * k, c: n.c * k, f: n.f * k };
}
export const add = (a: Macros, b: Macros): Macros => ({ kcal: a.kcal + b.kcal, p: a.p + b.p, c: a.c + b.c, f: a.f + b.f });
export const entryMacros = (e: Pick<FoodEntry, 'n' | 'grams'>) => scale(e.n, e.grams);
export const sumEntries = (es: Pick<FoodEntry, 'n' | 'grams'>[]) => es.reduce((a, e) => add(a, entryMacros(e)), ZERO);

/** Energia z makroskładników (4/4/9) – do sprawdzenia spójności wpisów użytkownika. */
export const kcalFromMacros = (n: { p: number; c: number; f: number }) => n.p * 4 + n.c * 4 + n.f * 9;

/** Ostatnia znana masa ciała z danego dnia lub wcześniej. */
export const lastWeight = (body: { date: string; weight?: number; deleted?: boolean }[], upTo: string) =>
  [...body].filter((b) => !b.deleted && b.weight && b.date <= upTo).sort((a, b) => a.date.localeCompare(b.date)).pop()?.weight;

export const r0 = (n: number) => Math.round(n);
export const r1 = (n: number) => Math.round(n * 10) / 10;
/** Liczba z przecinkiem dziesiętnym do wyświetlenia. */
export const f1 = (n: number) => r1(n).toLocaleString('pl-PL');
export const fmtG = (n: number) => `${r1(n).toLocaleString('pl-PL')} g`;

export function dayEntries(d: AppData, date: string): FoodEntry[] {
  return (d.food?.entries ?? []).filter((e) => e.date === date && !e.deleted);
}
export function dayWater(d: AppData, date: string): number {
  return d.food?.water.find((w) => w.date === date)?.ml ?? 0;
}

/* ───────── cele dzienne ───────── */
export const ACTIVITY: { v: Activity; l: string; d: string }[] = [
  { v: 1.2, l: 'Siedzący', d: 'praca przy biurku, mało ruchu' },
  { v: 1.375, l: 'Lekki', d: '1–3 treningi w tygodniu' },
  { v: 1.55, l: 'Umiarkowany', d: '3–5 treningów w tygodniu' },
  { v: 1.725, l: 'Wysoki', d: '6–7 treningów lub praca fizyczna' },
  { v: 1.9, l: 'Bardzo wysoki', d: 'codzienne ciężkie treningi i praca fizyczna' },
];
export const MODES: { v: DietMode; l: string; d: string }[] = [
  { v: 'red', l: 'Redukcja', d: 'deficyt ok. 15% – spadek masy ciała' },
  { v: 'keep', l: 'Utrzymanie', d: 'bilans zerowy – stała waga' },
  { v: 'mass', l: 'Masa', d: 'nadwyżka ok. 10% – przyrost masy' },
];

/** Podstawowa przemiana materii (Mifflin–St Jeor). */
export function bmr(sex: 'm' | 'k', kg: number, cm: number, age: number) {
  return 10 * kg + 6.25 * cm - 5 * age + (sex === 'm' ? 5 : -161);
}

export interface Goals { kcal: number; p: number; c: number; f: number; waterMl: number; tdee: number }

export function computeGoals(profile: Profile, kg: number | undefined, plan?: NutritionPlan): Goals | undefined {
  if (!plan) return undefined;
  const w = kg ?? 75;
  let tdee: number;
  if (profile.height && profile.age) tdee = bmr(profile.sex, w, profile.height, profile.age) * plan.activity;
  else tdee = w * (profile.sex === 'm' ? 33 : 30); // bez wzrostu i wieku: szacunek z masy ciała
  const factor = plan.mode === 'red' ? 0.85 : plan.mode === 'mass' ? 1.1 : 1;
  const kcal = Math.round((plan.kcal ?? tdee * factor) / 10) * 10;
  const sp = plan.split;
  // własny podział % → gramy; inaczej białko 1,8–2 g/kg (przy redukcji więcej), tłuszcz min. 0,8 g/kg lub ~25% energii, reszta węglowodany
  const p = plan.p ?? (sp ? Math.round((kcal * sp.p) / 400) : Math.round(w * (plan.mode === 'red' ? 2.1 : 1.8)));
  const f = plan.f ?? (sp ? Math.round((kcal * sp.f) / 900) : Math.round(Math.max(w * 0.8, (kcal * 0.25) / 9)));
  const c = plan.c ?? (sp ? Math.round((kcal * sp.c) / 400) : Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4)));
  const waterMl = plan.waterMl ?? Math.round((w * 35) / 50) * 50;
  return { kcal, p, c, f, waterMl, tdee: Math.round(tdee) };
}

/** Podział energii na makro w % wynikający z gramów (suma zawsze 100). */
export function splitOf(g: { kcal?: number; p: number; c: number; f: number }): MacroSplit {
  const e = g.p * 4 + g.c * 4 + g.f * 9 || 1;
  const p = Math.round((g.p * 400) / e), f = Math.round((g.f * 900) / e);
  return { p, f, c: 100 - p - f };
}

/** Zmiana jednego makro (w %) – pozostałe dwa skalują się proporcjonalnie, suma zostaje 100. */
export function rebalance(s: MacroSplit, key: keyof MacroSplit, value: number): MacroSplit {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const [a, b] = (['p', 'c', 'f'] as const).filter((k) => k !== key);
  const rest = 100 - v, sum = s[a] + s[b];
  const na = sum > 0 ? Math.round((s[a] / sum) * rest) : Math.round(rest / 2);
  return { ...s, [key]: v, [a]: na, [b]: rest - na } as MacroSplit;
}

export const SPLIT_PRESETS: { l: string; s: MacroSplit }[] = [
  { l: 'Zrównoważona', s: { p: 25, c: 50, f: 25 } },
  { l: 'Wysokobiałkowa', s: { p: 35, c: 40, f: 25 } },
  { l: 'Niskowęglowodanowa', s: { p: 30, c: 25, f: 45 } },
  { l: 'Wysokowęglowodanowa', s: { p: 20, c: 55, f: 25 } },
];

/* ───────── biblioteka produktów ───────── */
export const norm = (s: string) =>
  s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

export function allFoods(d: AppData): Food[] {
  return [...(d.food?.customFoods ?? []).filter((f) => !f.deleted), ...BUILTIN_FOODS];
}

/** Wyszukiwanie: wszystkie słowa muszą wystąpić; wcześniejsze dopasowanie początku nazwy wygrywa. */
export function searchFoods(foods: Food[], q: string, limit = 60): Food[] {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  const scored: [number, Food][] = [];
  for (const f of foods) {
    const hay = norm(`${f.name} ${f.brand ?? ''}`);
    if (!words.every((w) => hay.includes(w))) continue;
    const name = norm(f.name);
    let s = 0;
    if (name.startsWith(words[0])) s -= 3;
    if (words.every((w) => name.split(' ').some((x) => x.startsWith(w)))) s -= 2;
    s += name.length / 100;
    if (f.custom) s -= 1;
    scored.push([s, f]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map((x) => x[1]);
}

/** Ostatnio używane produkty (unikalne po nazwie). */
export function recentFoods(d: AppData, limit = 20): { name: string; brand?: string; n: Per100; grams: number; foodId?: string; portion?: { label: string; g: number } }[] {
  const seen = new Set<string>();
  const out: { name: string; brand?: string; n: Per100; grams: number; foodId?: string; portion?: { label: string; g: number } }[] = [];
  const es = [...(d.food?.entries ?? [])].filter((e) => !e.deleted).sort((a, b) => b.updatedAt - a.updatedAt);
  for (const e of es) {
    const k = norm(e.name + (e.brand ?? ''));
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ name: e.name, brand: e.brand, n: e.n, grams: e.grams, foodId: e.foodId, portion: e.portion });
    if (out.length >= limit) break;
  }
  return out;
}

/* ───────── pakowane produkty z Open Food Facts wbudowane w aplikację (działają offline) ───────── */
let packedCache: Promise<Food[]> | undefined;
/** Wczytuje leniwie wbudowaną bazę polskich produktów ze sklepów (osobny plik, ładowany dopiero przy wyszukiwaniu). */
export function loadPackedFoods(): Promise<Food[]> {
  packedCache ??= import('../data/off-pl.json').then((m) => (m.default as (string | number)[][]).map((r, i): Food => {
    const f: Food = { id: `o-${r[6] || i}`, name: String(r[0]), brand: r[1] ? String(r[1]) : undefined, kcal: +r[2], p: +r[3], c: +r[4], f: +r[5], barcode: r[6] ? String(r[6]) : undefined, cat: 'Produkty ze sklepów' };
    if (r[7]) f.portion = { label: String(r[8] || 'porcja'), g: +r[7] };
    return f;
  })).catch(() => []);
  return packedCache;
}

/* ───────── Open Food Facts ───────── */
interface OffProduct {
  code?: string; product_name?: string; product_name_pl?: string; brands?: string;
  serving_quantity?: number | string; serving_size?: string;
  nutriments?: Record<string, number | string | undefined>;
}

const num = (v: unknown) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : (v as number); return typeof n === 'number' && Number.isFinite(n) ? n : undefined; };

export function offToFood(p: OffProduct): Food | undefined {
  const n = p.nutriments ?? {};
  let kcal = num(n['energy-kcal_100g']);
  if (kcal == null) { const kj = num(n['energy_100g']) ?? num(n['energy-kj_100g']); if (kj != null) kcal = kj / 4.184; }
  const pr = num(n['proteins_100g']), c = num(n['carbohydrates_100g']), f = num(n['fat_100g']);
  const name = (p.product_name_pl || p.product_name || '').trim();
  if (!name || kcal == null || (pr == null && c == null && f == null)) return undefined;
  if (kcal < 0 || kcal > 950) return undefined;
  const food: Food = {
    id: `off-${p.code ?? name}`, name, brand: p.brands?.split(',')[0]?.trim() || undefined,
    kcal: r1(kcal), p: r1(pr ?? 0), c: r1(c ?? 0), f: r1(f ?? 0), barcode: p.code,
  };
  const sq = num(p.serving_quantity);
  if (sq && sq > 0 && sq < 1500) food.portion = { label: p.serving_size?.trim().slice(0, 24) || 'porcja', g: sq };
  return food;
}

const OFF_FIELDS = 'code,product_name,product_name_pl,brands,nutriments,serving_quantity,serving_size';

/** Błąd połączenia z listą przyczyn z każdego serwera (do wyświetlenia przy diagnozie). */
export class OffError extends Error {}

/** Pobiera JSON z limitem czasu. Zwraca status HTTP (także 404), a przy błędzie sieci/CORS rzuca wyjątek. */
async function getJson(url: string, signal?: AbortSignal, timeoutMs = 8000): Promise<{ status: number; json: unknown }> {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort);
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    let json: unknown = null;
    try { json = await r.json(); } catch { /* brak treści JSON */ }
    return { status: r.status, json };
  } finally { clearTimeout(t); signal?.removeEventListener('abort', onAbort); }
}

/** Próbuje kolejno kilku serwerów Open Food Facts – serwery bywają przeciążone (503 bez nagłówków CORS wygląda jak brak internetu). */
async function firstOk<T>(tries: { name: string; run: () => Promise<T | 'fail'> }[], signal?: AbortSignal): Promise<T> {
  const errs: string[] = [];
  for (const t of tries) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try { const r = await t.run(); if (r !== 'fail') return r; errs.push(`${t.name}: odrzucone`); }
    catch (e) { if ((e as Error)?.name === 'AbortError' && signal?.aborted) throw e; errs.push(`${t.name}: ${(e as Error)?.name === 'AbortError' ? 'przekroczono czas' : 'brak odpowiedzi'}`); }
  }
  throw new OffError(errs.join(' · '));
}

const cleanBrand = (b: unknown) => (Array.isArray(b) ? b[0] : String(b ?? '').split(',')[0]).toString().replace(/^[a-z]{2}:/, '').trim();

const dedupe = (items: (Food | undefined)[]) => { const seen = new Set<string>(); return items.filter((x): x is Food => !!x && !seen.has(x.id) && !!seen.add(x.id)); };

export async function searchOpenFoodFacts(q: string, signal?: AbortSignal): Promise<Food[]> {
  const enc = encodeURIComponent(q);
  return firstOk<Food[]>([
    { name: 'search', run: async () => {
      const r = await getJson(`https://search.openfoodfacts.org/search?q=${enc}&page_size=30&langs=pl&fields=${OFF_FIELDS}`, signal);
      const hits = (r.json as { hits?: (OffProduct & { brands?: unknown })[] } | null)?.hits;
      return r.status === 200 && hits ? dedupe(hits.map((h) => offToFood({ ...h, brands: cleanBrand(h.brands) }))) : 'fail';
    } },
    { name: 'world', run: async () => {
      const r = await getJson(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${enc}&search_simple=1&action=process&json=1&page_size=30&lc=pl&fields=${OFF_FIELDS}&tagtype_0=countries&tag_contains_0=contains&tag_0=poland&sort_by=unique_scans_n`, signal, 12000);
      const ps = (r.json as { products?: OffProduct[] } | null)?.products;
      return r.status === 200 && ps ? dedupe(ps.map(offToFood)) : 'fail';
    } },
    { name: 'pl', run: async () => {
      const r = await getJson(`https://pl.openfoodfacts.org/cgi/search.pl?search_terms=${enc}&search_simple=1&action=process&json=1&page_size=30&fields=${OFF_FIELDS}`, signal, 12000);
      const ps = (r.json as { products?: OffProduct[] } | null)?.products;
      return r.status === 200 && ps ? dedupe(ps.map(offToFood)) : 'fail';
    } },
  ], signal);
}

/** Zwraca produkt, `null` gdy kodu na pewno nie ma w bazie; rzuca OffError, gdy żaden serwer nie odpowiedział. */
export async function lookupBarcode(code: string, signal?: AbortSignal): Promise<Food | null> {
  const enc = encodeURIComponent(code);
  const v2 = (host: string) => async (): Promise<Food | null | 'fail'> => {
    const r = await getJson(`https://${host}/api/v2/product/${enc}.json?fields=${OFF_FIELDS}`, signal);
    const j = r.json as { status?: number; product?: OffProduct } | null;
    if (j && j.status === 1 && j.product) return offToFood({ ...j.product, code }) ?? null;
    if (r.status === 404 || (r.status === 200 && j && j.status === 0)) return null; // serwer odpowiedział: nie ma takiego produktu
    return 'fail';
  };
  return firstOk<Food | null>([
    { name: 'world', run: v2('world.openfoodfacts.org') },
    { name: 'pl', run: v2('pl.openfoodfacts.org') },
    { name: 'search', run: async () => {
      const r = await getJson(`https://search.openfoodfacts.org/search?q=code:${enc}&page_size=1&fields=${OFF_FIELDS}`, signal);
      const hits = (r.json as { hits?: (OffProduct & { brands?: unknown })[] } | null)?.hits;
      if (r.status !== 200 || !hits) return 'fail';
      return hits[0] ? offToFood({ ...hits[0], brands: cleanBrand(hits[0].brands), code }) ?? null : null;
    } },
  ], signal);
}
