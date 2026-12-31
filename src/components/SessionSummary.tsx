import { useMemo } from 'react';
import { liveSessions, useStore } from '../lib/store';
import { useNav } from '../nav';
import { getExercise } from '../data/exercises';
import { bestE1rm, entryVolume, findPRs, fmtDuration, fmtShort, historyFor, sessionSets, sessionVolume, workoutKcal, workSets } from '../lib/calc';
import { lastWeight } from '../lib/nutrition';
import { Icon, bigFmt, kgFmt, plural, prFmt, setFmt } from './ui';
import { ExImg } from './ExImg';
import type { Session } from '../types';

const clock = (t: number) => new Date(t).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
export const FEEL = ['😫', '😕', '😐', '🙂', '💪'];

/** Podsumowanie jednego treningu: czas, serie, objętość, rekordy i każde ćwiczenie obok wyniku z poprzedniego razu. */
export function SessionSummary({ s, title }: { s: Session; title?: boolean }) {
  const data = useStore((x) => x.data);
  const { push } = useNav();
  const sessions = useMemo(() => liveSessions(data), [data]);
  const prs = useMemo(() => findPRs(s, sessions), [s, sessions]);
  const timed = !!s.finishedAt && s.entries.length > 0;
  const kcal = workoutKcal(s, lastWeight(data.body, s.date) ?? 75);
  const sets = sessionSets(s);
  const info = [timed && `${clock(s.startedAt)}–${clock(s.finishedAt!)}`, s.week && `tydzień programu ${s.week}`, s.deload && 'odciążenie'].filter(Boolean).join(' · ');

  return (
    <>
      {(title || info || s.feel) && (
        <div className="row mt12">
          <div className="grow">
            {title && <div className="bold" style={{ fontFamily: 'var(--display)', fontSize: 24, letterSpacing: '-0.02em', lineHeight: 1.2 }}>{s.workoutName}</div>}
            {info && <div className="small muted">{info}</div>}
          </div>
          {s.feel ? <span style={{ fontSize: 28 }} aria-label={`Samopoczucie ${s.feel} z 5`}>{FEEL[s.feel - 1]}</span> : null}
        </div>
      )}
      {!s.entries.length ? (
        <div className="card small muted mt12">Trening oznaczony ręcznie w kalendarzu, bez zapisanych serii.</div>
      ) : (
        <>
          <div className="grid2 mt12">
            <div className="card stat"><b>{timed ? fmtDuration(s.finishedAt! - s.startedAt) : '–'}</b><span>czas treningu</span></div>
            <div className="card stat"><b>{sets}</b><span>{plural(sets, 'seria', 'serie', 'serii')} · {s.entries.length} ćw.</span></div>
            <div className="card stat"><b>{bigFmt(sessionVolume(s))}</b><span>objętość</span></div>
            <div className="card stat"><b>{kcal ? `ok. ${kcal}` : '–'}</b><span>spalone kcal</span></div>
          </div>
          {prs.length > 0 && (
            <div className="card mt12">
              <div className="bold row"><span className="accent"><Icon name="trophy" size={18} /></span> {prs.length === 1 ? 'Rekord' : `Rekordy (${prs.length})`}</div>
              {prs.map((p) => (
                <div key={p.exId} className="between small mt8" style={{ gap: 12 }}>
                  <span>{getExercise(p.exId).name}</span>
                  <span className="num" style={{ textAlign: 'right', flex: 'none' }}><b className="accent">{prFmt(p)}</b><br /><span className="xs muted">było {prFmt(p, true)}</span></span>
                </div>
              ))}
            </div>
          )}
          {s.note && <div className="card mt12"><div className="xs muted">Notatka</div><div className="small mt8" style={{ whiteSpace: 'pre-wrap' }}>{s.note}</div></div>}
          <div className="stack mt12">
            {s.entries.map((en) => {
              const ws = workSets(en);
              const before = historyFor(en.exId, sessions, s.startedAt)[0];
              const extra = [`${ws.length} ${plural(ws.length, 'seria', 'serie', 'serii')}`, entryVolume(en) > 0 && bigFmt(entryVolume(en)), bestE1rm(en) > 0 && `1RM ≈ ${kgFmt(bestE1rm(en))} kg`].filter(Boolean).join(' · ');
              return (
                <button key={en.uid} className="card" style={{ textAlign: 'left' }} onClick={() => push({ name: 'exercise', id: en.exId })}>
                  <div className="row">
                    <ExImg id={en.exId} size="sq" />
                    <div className="grow"><div className="bold" style={{ lineHeight: 1.25 }}>{getExercise(en.exId).name}</div><div className="xs muted" style={{ marginTop: 3 }}>{extra}</div></div>
                    <Icon name="right" size={18} />
                  </div>
                  <div className="setchips mt12">
                    {ws.map((x, i) => <span key={i} className="num">{setFmt(en.exId, x)}{x.rir != null && <em>RIR {x.rir === 4 ? '4+' : x.rir}</em>}</span>)}
                    {!ws.length && <span>brak zapisanych powtórzeń</span>}
                  </div>
                  {before && <div className="xs muted mt8">Poprzednio ({fmtShort(before.s.date)}): {workSets(before.en).map((x) => setFmt(en.exId, x, true)).join(' · ')}</div>}
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
