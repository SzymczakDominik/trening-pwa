import type { Profile } from '../types';

/* Ekran telefonu w trakcie treningu: kiedy ma nie gasnąć i kiedy przerwa przechodzi w prawie czarny ekran. */

/** Telefon nie blokuje się sam, chyba że użytkownik to wyłączył albo odlicza odtwarzacz na ekranie blokady. */
export const staysAwake = (p: Pick<Profile, 'keepAwake' | 'lockPlayer'>): boolean => p.keepAwake ?? !p.lockPlayer;
/** Ciemny ekran włącza się sam tylko wtedy, gdy telefon i tak świeciłby do końca przerwy. */
export const dimsRest = (p: Pick<Profile, 'keepAwake' | 'lockPlayer' | 'dimRest'>): boolean => staysAwake(p) && (p.dimRest ?? true);

/** Po ilu ms bez dotykania ekran robi się ciemny. */
export const DIM_AFTER = 10_000;

/**
 * Pilnuje ekranu w trakcie jednej przerwy. Chwila bez dotykania przyciemnia go (gdy `auto`), a koniec przerwy
 * i powrót do aplikacji zawsze rozjaśniają. Po końcu przerwy liczy się kolejna chwila, bo wtedy trwa już seria.
 * Zwraca funkcję, która kończy pilnowanie.
 */
export function watchDim(endsAt: number, auto: boolean, setDim: (on: boolean) => void): () => void {
  let idle: ReturnType<typeof setTimeout> | undefined;
  const typing = () => /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
  const arm = () => {
    clearTimeout(idle);
    if (auto && document.visibilityState === 'visible') idle = setTimeout(() => (typing() ? arm() : setDim(true)), DIM_AFTER);
  };
  const wake = () => { setDim(false); arm(); };
  const left = endsAt - Date.now(); const end = left > 0 ? setTimeout(wake, left) : undefined;
  const touch = ['pointerdown', 'pointerup', 'keydown', 'input', 'scroll']; const opt = { capture: true };
  touch.forEach((e) => document.addEventListener(e, arm, opt));
  document.addEventListener('visibilitychange', wake);
  arm();
  return () => {
    clearTimeout(idle); clearTimeout(end);
    touch.forEach((e) => document.removeEventListener(e, arm, opt));
    document.removeEventListener('visibilitychange', wake);
  };
}
