import { useState } from 'react';
import '../food.css';
import { useStore } from '../lib/store';
import { useNav } from '../nav';
import { computeGoals, rebalance, splitOf, SPLIT_PRESETS } from '../lib/nutrition';
import { Icon, Stepper, TopBar, toast } from '../components/ui';
import type { MacroSplit } from '../types';

const ROWS: { k: keyof MacroSplit; l: string; cls: string; kcalPerG: number; color: string }[] = [
  { k: 'c', l: 'Węglowodany', cls: 'c-c', kcalPerG: 4, color: 'var(--carb)' },
  { k: 'p', l: 'Białko', cls: 'p-c', kcalPerG: 4, color: 'var(--prot)' },
  { k: 'f', l: 'Tłuszcz', cls: 'f-c', kcalPerG: 9, color: 'var(--fat)' },
];

/** Edytor proporcji: suwaki i przyciski %, suma zawsze równa 100%. */
export function MacroSplitEditor({ kcal, split, onChange }: { kcal: number; split: MacroSplit; onChange: (s: MacroSplit) => void }) {
  const same = (a: MacroSplit, b: MacroSplit) => a.p === b.p && a.c === b.c && a.f === b.f;
  return (
    <div className="stack">
      <div className="chips">
        {SPLIT_PRESETS.map((p) => <button key={p.l} className={`chip ${same(p.s, split) ? 'on' : ''}`} onClick={() => onChange(p.s)}>{p.l}</button>)}
      </div>
      {ROWS.map((r) => {
        const kc = (kcal * split[r.k]) / 100;
        return (
          <div key={r.k} className="card2 stack" style={{ gap: 10 }}>
            <div className="between">
              <div><div className="bold">{r.l}</div><div className="small muted num">{Math.round(kc / r.kcalPerG)} g · {Math.round(kc)} kcal</div></div>
              <Stepper value={split[r.k]} step={1} min={0} max={100} suffix="%" onChange={(n) => onChange(rebalance(split, r.k, n))} />
            </div>
            <input type="range" className="mslider" min={0} max={100} step={1} value={split[r.k]} style={{ ['--c' as string]: r.color }}
              aria-label={r.l} onChange={(e) => onChange(rebalance(split, r.k, Number(e.target.value)))} />
          </div>
        );
      })}
      <div className="between small" style={{ padding: '0 4px' }}><span>Suma</span><b className="accent num">{split.p + split.c + split.f}%</b></div>
      <p className="xs muted center">Zmiana jednego makro automatycznie przelicza pozostałe, żeby suma wynosiła 100%. Białko i węgle to 4 kcal/g, tłuszcz 9 kcal/g.</p>
    </div>
  );
}

/** Ekran „Proporcje makro” – edycja zapisanego planu. */
export function FoodMacros() {
  const { pop } = useNav();
  const data = useStore((s) => s.data);
  const setPlan = useStore((s) => s.setNutritionPlan);
  const plan = data.food?.plan;
  const weight = [...data.body].filter((b) => !b.deleted && b.weight).sort((a, b) => a.date.localeCompare(b.date)).pop()?.weight;
  const auto = plan ? computeGoals(data.profile, weight, { ...plan, p: undefined, c: undefined, f: undefined, split: undefined }) : undefined;
  const [split, setSplit] = useState<MacroSplit>(plan?.split ?? (auto ? splitOf(auto) : { p: 30, c: 40, f: 30 }));

  if (!plan || !auto) {
    return <div className="screen"><TopBar title="Cele odżywiania" onBack={pop} /><div className="empty">Najpierw ustaw dzienny cel kalorii w kreatorze celów.</div></div>;
  }
  const g = computeGoals(data.profile, weight, { ...plan, p: undefined, c: undefined, f: undefined, split })!;
  const save = (s: MacroSplit | undefined) => { setPlan({ mode: plan.mode, activity: plan.activity, kcal: plan.kcal, waterMl: plan.waterMl, split: s }); };
  return (
    <div className="screen">
      <TopBar title="Proporcje makro" onBack={pop} />
      <div className="result" style={{ marginBottom: 14 }}><b className="num">{g.kcal}</b><div className="bold">kcal dziennie</div></div>
      <MacroSplitEditor kcal={g.kcal} split={split} onChange={setSplit} />
      <div className="stack mt16">
        <button className="btn primary lg block" onClick={() => { save(split); toast('Proporcje zapisane'); pop(); }}>Zapisz proporcje</button>
        <button className="btn block ghost" onClick={() => { save(undefined); toast('Przywrócono domyślne proporcje'); pop(); }}><Icon name="back" size={16} /> Resetuj do domyślnych</button>
      </div>
    </div>
  );
}
