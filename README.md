# FORMA – dziennik treningowy (PWA)

Aplikacja do planowania treningów siłowych, logowania serii i śledzenia progresu. Działa w przeglądarce, instaluje się na iPhonie jako ikona na ekranie początkowym i działa offline.

**Adres:** https://szymczakdominik.github.io/trening-pwa/

## Funkcje

- **Dopasowanie planu** – krótka ankieta (staż, dni w tygodniu, cel, miejsce) i rekomendacja z biblioteki 8 planów (FBW, góra/dół, push/pull, PPL, dom).
- **Bloki 4‑tygodniowe** – kalendarz automatycznie przełącza bloki; tydzień 1–3 falowanie zapasu (RIR +1 → −1), tydzień 4 odciążenie. Po ostatnim bloku start kolejnego cyklu.
- **Edycja planu** – kolejność ćwiczeń, dodawanie/usuwanie/zamiana, serie, zakres powtórzeń, RIR, przerwa, ciężar startowy, superserie, duplikowanie treningów, własne ćwiczenia.
- **Logowanie treningu** – kg / powtórzenia / RIR dla każdej serii, podpowiedź ciężaru z uzasadnieniem (podwójna progresja), historia „ostatnio”. W trakcie można poprawić lub cofnąć zrobioną serię, dołożyć serie, zmienić kolejność i zamienić ćwiczenie; miejsce w treningu i przerwa przetrwają zamknięcie aplikacji.
- **Timer przerw** – startuje po odhaczeniu serii albo ręcznie w dowolnym momencie, odliczanie 3‑2‑1 z dźwiękiem, ±15 s, obsługa superserii. Sygnały grają razem z muzyką z innych aplikacji. Po 10 s bez dotykania ekran robi się prawie czarny i zostaje samo odliczanie, a na koniec przerwy sam się rozjaśnia. Opcjonalnie działa na ekranie blokady (jako odtwarzacz audio, bo aplikacje webowe nie mają widżetów), ale wtedy zatrzymuje inną muzykę.
- **Kalendarz** – zrobione / zaplanowane / opuszczone dni, tygodnie odciążenia, start bloków, ręczne oznaczanie dnia. Dotknięcie zrobionego dnia otwiera jego podsumowanie: czas, serie, objętość, rekordy i porównanie z poprzednim razem.
- **Statystyki** – szacowany 1RM (Epley + RIR), maks. ciężar, objętość, rekordy powtórzeń, wykresy 1/3/6 mies., tygodniowa objętość, trudne serie na partię mięśniową vs zakres 10–20.
- **Ciało** – waga, % tłuszczu, talia, BMI/FFMI.
- **Kalkulatory** – 1RM z tabelą %, BMI, FFMI, tkanka tłuszczowa (metoda obwodów), kalorie (Mifflin‑St Jeor), białko, woda.
- **Konta i synchronizacja** – Supabase Auth (e‑mail + hasło), dane w tabeli `user_data` z RLS; zapis lokalny działa offline, synchronizacja po powrocie sieci.

## Technologie

React 18 + TypeScript + Vite, `vite-plugin-pwa` (Workbox, manifest, offline), Zustand (stan + localStorage), Supabase JS, Vitest. Hosting: GitHub Pages (GitHub Actions).

## Rozwój lokalnie

```bash
npm install
npm run dev        # serwer deweloperski
npm test           # testy progresji, harmonogramu i przebiegu treningu (także losowe treningi)
npm run build      # build produkcyjny
```

Konfiguracja Supabase w `.env.production` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` – klucz publiczny/publishable). Bez nich aplikacja działa w trybie lokalnym.

### Gdzie jest logika

- `src/lib/flow.ts` – przebieg treningu jako czyste funkcje. To, co jest „teraz” i „następne”, wynika z odhaczonych serii i kolejności na liście, a nie z zapamiętanej kopii.
- `src/lib/calc.ts` – harmonogram bloków, podpowiedzi ciężaru, objętość i rekordy.
- `src/lib/restAudio.ts` – sygnały przerwy i timer na ekranie blokady.
- `src/lib/screen.ts` – kiedy telefon ma nie gasnąć i kiedy przerwa przechodzi w ciemny ekran.
- `scripts/icon.py` – ikona aplikacji: scena 3D i wszystkie rozmiary w `public/icons`.

### Baza danych

```sql
create table public.user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.user_data enable row level security;
-- polityki: każdy użytkownik widzi i zmienia tylko swój wiersz (auth.uid() = user_id)
```

### Kroki i spalone kalorie (Skrót iOS)

Plik `supabase/health.sql` tworzy tabele `health_tokens` i `health_daily` oraz funkcję `ingest_health`. Po jego uruchomieniu w SQL Editor, w aplikacji: Więcej → „Zdrowie i kroki" – klucz i instrukcja konfiguracji Skrótu.

## Źródła grafik i czcionek
- Zdjęcia ćwiczeń: [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense / domena publiczna), przekonwertowane do WebP (`public/img/ex`, patrz `CREDITS.txt`).
- Czcionki Inter i Space Grotesk (SIL OFL), hostowane lokalnie.
- Ikony: lucide (ISC), animacje: motion, konfetti: canvas-confetti.
