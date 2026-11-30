#!/usr/bin/env python3
"""Buduje wbudowaną bazę polskich produktów z eksportu Open Food Facts (licencja ODbL).
Użycie:
  curl -sL https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz | gunzip | python3 scripts/import-off.py [limit] [plik_wyjściowy]
Zapisuje src/data/off-pl.json: [nazwa, marka, kcal, białko, węgle, tłuszcz, kod, porcja_g, etykieta_porcji]
(najczęściej skanowane produkty sprzedawane w Polsce, z kompletnymi i spójnymi wartościami odżywczymi)."""
import csv, json, re, sys, unicodedata

LIMIT = int(sys.argv[1]) if len(sys.argv) > 1 else 6000
OUT = sys.argv[2] if len(sys.argv) > 2 else 'src/data/off-pl.json'
csv.field_size_limit(10**9)

def num(v):
    try: return float(str(v).replace(',', '.'))
    except Exception: return None

def norm(s):
    s = unicodedata.normalize('NFD', s.lower().replace('ł', 'l')); s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()

rd = csv.DictReader(sys.stdin, delimiter='\t')
cands = []
for row in rd:
    if 'en:poland' not in (row.get('countries_tags') or ''): continue
    name = (row.get('product_name_pl') or row.get('product_name') or '').strip()
    if not name or not (3 <= len(name) <= 70): continue
    kcal = num(row.get('energy-kcal_100g'))
    if kcal is None:
        kj = num(row.get('energy_100g')); kcal = kj / 4.184 if kj is not None else None
    pr, c, f = num(row.get('proteins_100g')), num(row.get('carbohydrates_100g')), num(row.get('fat_100g'))
    if None in (kcal, pr, c, f) or not (0 <= kcal <= 900) or min(pr, c, f) < 0 or pr + c + f > 101: continue
    if kcal > 25 and abs(pr * 4 + c * 4 + f * 9 - kcal) > max(40, kcal * 0.35): continue  # niespójne dane z etykiety
    code = row.get('code', '')
    # tylko produkty „polskie”: kod kraju 590, polskie znaki w nazwie albo jawna polska nazwa (odsiewa np. niemieckie/francuskie wersje z sieci Lidl)
    if not (code.startswith('590') or re.search('[ąćęłńóśźż]', name.lower()) or (row.get('product_name_pl') or '').strip()): continue
    scans = num(row.get('unique_scans_n')) or 0
    brand = (row.get('brands') or '').split(',')[0].strip()[:30]
    sq = num(row.get('serving_quantity'))
    r = [name, brand, round(kcal), round(pr, 1), round(c, 1), round(f, 1), row.get('code', '')]
    if sq and 0 < sq < 1500: r += [round(sq, 1), 'porcja']
    cands.append((scans, r))
cands.sort(key=lambda x: -x[0])
seen, out = set(), []
for _, r in cands:
    k = norm(r[0] + ' ' + r[1])
    if k in seen: continue
    seen.add(k); out.append(r)
    if len(out) >= LIMIT: break
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'kandydatów: {len(cands)}, zapisano: {len(out)} -> {OUT}', file=sys.stderr)
