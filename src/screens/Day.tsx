import { useMemo, useRef, useState } from 'react';
import { liveSessions, useStore } from '../lib/store';
import { useNav } from '../nav';
import { DAY_LONG, fmtShort, fromStr, MONTHS_GEN, programPosition, todayStr, weekday } from '../lib/calc';
import { dayEntries, r0, sumEntries } from '../lib/nutrition';
import { useHealth } from '../lib/health';
import { Icon, TopBar, kgFmt, toast } from '../components/ui';
import { SessionSummary } from '../components/SessionSummary';

const longDate = (s: string) => {
  const d = fromStr(s); const y = d.getFullYear();
  return `${DAY_LONG[weekday(s)]}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${y === new Date().getFullYear() ? '' : ` ${y}`}`.replace(/^./, (c) => c.toUpperCase());
};

/** Podsumowanie dnia treningowego (z kalendarza i z ekranu „Dziś”). */
export function DayDetail({ date: first }: { date: string }) {
  const data = useStore((s) => s.data);
  const del = useStore((s) => s.deleteSession);
  const { pop } = useNav();
  const [date, setDate] = useState(first);
  const all = useMemo(() => liveSessions(data).sort((a, b) => a.startedAt - b.startedAt), [data]);
  const list = all.filter((s) => s.date === date);
  const days = [...new Set(all.map((s) => s.date))].sort();
  const prev = days.filter((d) => d < date).pop();
  const next = days.find((d) => d > date);
  const root = useRef<HTMLDivElement>(null);
  const go = (d: string) => { setDate(d); root.current?.closest('.overlay')?.scrollTo(0, 0); };

  const p = data.program;
  const pos = p && date >= p.startDate && list.some((s) => s.programId === p.id) ? programPosition(p, date) : undefined;
  const food = sumEntries(dayEntries(data, date));
  const weight = data.body.find((b) => b.date === date && !b.deleted)?.weight;
  const health = useHealth(date).day;
  const facts = [
    food.kcal > 0 && { icon: 'food', v: `${r0(food.kcal).toLocaleString('pl-PL')} kcal`, l: `zjedzone · białko ${r0(food.p)} g` },
    health?.steps != null && { icon: 'steps', v: health.steps.toLocaleString('pl-PL'), l: 'kroków' },
    weight != null && { icon: 'scale', v: `${kgFmt(weight)} kg`, l: 'waga' },
  ].filter((x): x is { icon: string; v: string; l: string } => !!x);

  return (
    <div className="screen" ref={root}>
      <TopBar title={date === todayStr() ? 'Dzisiejszy trening' : 'Podsumowanie dnia'} onBack={pop} />
      <div className="daynav">
        <button className="iconbtn" disabled={!prev} aria-label={prev ? `Poprzedni trening, ${fmtShort(prev)}` : 'Brak wcześniejszych treningów'} onClick={() => prev && go(prev)}><Icon name="back" /></button>
        <div className="center grow"><b>{longDate(date)}</b>{pos && <span className="xs muted">{pos.block.name} · tydzień {pos.weekInBlock} z {pos.block.weeks}</span>}</div>
        <button className="iconbtn" disabled={!next} aria-label={next ? `Następny trening, ${fmtShort(next)}` : 'Brak późniejszych treningów'} onClick={() => next && go(next)}><Icon name="right" /></button>
      </div>

      {list.map((s) => (
        <section key={s.id} className="daysession">
          <SessionSummary s={s} title />
          <button className="btn sm ghost danger mt12" onClick={() => { if (confirm(`Usunąć trening „${s.workoutName}” ze statystyk?`)) { del(s.id); toast('Usunięto trening'); if (list.length === 1) pop(); } }}><Icon name="trash" size={16} /> Usuń ten trening</button>
        </section>
      ))}
      {!list.length && <div className="empty">Tego dnia nie ma zapisanego treningu.</div>}

      {facts.length > 0 && (
        <>
          <div className="section-h"><h2>Tego dnia</h2></div>
          <div className="card">
            {facts.map((x) => <div key={x.l} className="exrow"><div className="badge"><Icon name={x.icon} size={17} /></div><div className="grow"><div className="bold num">{x.v}</div><div className="xs muted">{x.l}</div></div></div>)}
          </div>
        </>
      )}
    </div>
  );
}
