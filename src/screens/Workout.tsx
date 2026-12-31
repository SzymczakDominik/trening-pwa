import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import confetti from 'canvas-confetti';
import { defaultPlan, liveSessions, plannedEntry, useStore } from '../lib/store';
import { useNav } from '../nav';
import { getExercise, measureOf, ownWeight } from '../data/exercises';
import { findPRs, fmtClock, fmtDuration, fmtShort, historyFor, markDeload, sessionSets, sessionVolume, workSets } from '../lib/calc';
import {
  addEntry, addSet, betweenExercises, completeSet, current, doneEditing, editSet, endExercise, goTo, isOpen, lastDone, moveEntry, nextUp,
  removeEntry, removeSet, reorder, restartRest, restLeft, sessionEnd, startRest, swapEntry, undoSet, type Flow, type Spot,
} from '../lib/flow';
import { nameOf, range, setLine, unitOf } from '../lib/format';
import { unlockAudio } from '../lib/restAudio';
import { setDimmed } from '../lib/appearance';
import { dimsRest, staysAwake, watchDim } from '../lib/screen';
import { Icon, NumInput, ReorderList, Ring, Sheet, bigFmt, plural, prFmt, setFmt, toast } from '../components/ui';
import { ExImg } from '../components/ExImg';
import { ExercisePicker } from './Editor';
import type { EntryLog, SetLog } from '../types';

/* ───────── zegary (osobne komponenty, żeby tykanie nie przerysowywało całego treningu) ───────── */
function useTick(ms: number, on = true) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { if (!on) return; const t = setInterval(tick, ms); return () => clearInterval(t); }, [ms, on]);
}
function useRestClock() {
  const rest = useStore((s) => s.rest);
  useTick(200, !!rest);
  const left = rest ? restLeft(rest, Date.now()) : 0;
  const over = left <= 0;
  return { rest, left, over, text: over ? `+${fmtClock(Math.floor(-left))}` : fmtClock(Math.ceil(left)), done: rest ? (over ? 1 : 1 - left / rest.total) : 0 };
}
function Elapsed() {
  const active = useStore((s) => s.active);
  useTick(1000);
  return <>{active ? fmtClock((sessionEnd(active, Date.now()) - active.startedAt) / 1000) : ''}</>;
}

/** Telefon nie blokuje się sam, gdy `on`. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    const wl = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (!on || !wl) return;
    let lock: { release: () => Promise<void> } | undefined; let off = false;
    const req = async () => { try { const l = await wl.request('screen'); if (off) l.release().catch(() => {}); else lock = l; } catch { /* brak */ } };
    const vis = () => { if (document.visibilityState === 'visible') req(); };
    req(); document.addEventListener('visibilitychange', vis);
    return () => { off = true; document.removeEventListener('visibilitychange', vis); lock?.release().catch(() => {}); };
  }, [on]);
}

/* ───────── ciemny ekran przerwy ───────── */
function useDim(auto: boolean) {
  const endsAt = useStore((s) => s.rest?.endsAt);
  const [dim, setDim] = useState(false);
  useEffect(() => { setDim(false); return endsAt ? watchDim(endsAt, auto, setDim) : undefined; }, [endsAt, auto]);
  return [dim && !!endsAt, setDim] as const;
}

const FADE = 500;
/** Rozjaśnianie trwa pół sekundy i przez ten czas ciemny ekran łapie dotknięcia, żeby nie trafiły w przycisk pod spodem. */
function useFadeOut(on: boolean) {
  const [shown, setShown] = useState(on);
  useEffect(() => { if (on) { setShown(true); return; } const t = window.setTimeout(() => setShown(false), FADE); return () => window.clearTimeout(t); }, [on]);
  return on || shown;
}

/** Na ekranie OLED czarne piksele nie świecą, więc świeci tylko odliczanie. */
function DarkScreen({ out, next, onTap }: { out: boolean; next?: Spot; onTap: () => void }) {
  const { over, text } = useRestClock();
  useEffect(() => { setDimmed(true); return () => setDimmed(false); }, []);
  return (
    <button className={`darkrest ${over ? 'end' : ''} ${out ? 'out' : ''}`} style={{ transitionDuration: `${FADE}ms` }} onClick={onTap}>
      <b style={{ fontSize: `min(${Math.min(33, 138 / text.length)}vw, 168px)` }}>{text}</b>
      <span>{over && <i>Czas minął</i>}{next ? <><strong>{nameOf(next.entry)}</strong>{setLine(next.entry, next.set)}</> : 'Wszystkie serie zrobione'}</span>
      <small>Dotknij, aby rozjaśnić</small>
    </button>
  );
}

/* ───────── pasek przerwy poza ekranem treningu ───────── */
export function RestBar({ low }: { low: boolean }) {
  const { rest, over, text, done } = useRestClock();
  const adjust = useStore((s) => s.adjustRest);
  const clear = useStore((s) => s.clearRest);
  const { openWorkout } = useNav();
  if (!rest) return null;
  return (
    <motion.div className={`restbar ${over ? 'end' : ''} ${low ? 'low' : ''}`} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
      <div className="row" onClick={openWorkout}>
        <Ring value={done} size={52} stroke={5} color={over ? 'var(--accent)' : 'var(--violet)'}>
          <Icon name={over ? 'play' : 'timer'} size={16} fill={over} />
        </Ring>
        <div className="grow">
          <div className="xs muted ellipsis">{over ? 'Czas minął' : 'Przerwa'}</div>
          <div className="num bold" style={{ fontFamily: 'var(--display)', fontSize: 26, color: over ? 'var(--accent-text)' : undefined }}>{text}</div>
        </div>
        <button className="btn sm" onClick={(e) => { e.stopPropagation(); adjust(15); }}>+15 s</button>
        <button className={`btn sm ${over ? 'primary' : 'violet'}`} onClick={(e) => { e.stopPropagation(); clear(); }}>{over ? 'OK' : 'Pomiń'}</button>
      </div>
    </motion.div>
  );
}

/* ───────── odtwarzacz treningu ───────── */
export function Workout() {
  const active = useStore((s) => s.active);
  const cursor = useStore((s) => s.cursor);
  const edit = useStore((s) => s.edit);
  const rest = useStore((s) => s.rest);
  const data = useStore((s) => s.data);
  const act = useStore((s) => s.act);
  const clearRest = useStore((s) => s.clearRest);
  const finish = useStore((s) => s.finishActive);
  const discard = useStore((s) => s.discardActive);
  const { pop, push } = useNav();
  const onTop = useNav((s) => s.stack[s.stack.length - 1]?.name === 'workout');
  const [picker, setPicker] = useState<null | { swap?: string }>(null);
  const [swap, setSwap] = useState<null | { uid: string; id: string }>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [overview, setOverview] = useState(false);
  const [ending, setEnding] = useState(false);
  const pressed = useRef(0);
  const zeroOk = useRef('');
  const busy = !!picker || !!swap || !!menu || overview || ending;
  const [dim, setDim] = useDim(dimsRest(data.profile) && onTop && !busy);
  const dark = useFadeOut(dim);
  useWakeLock(!!active && (staysAwake(data.profile) || dim));

  if (!active) {
    return <div className="screen"><div className="empty">Brak aktywnego treningu.</div><button className="btn block" onClick={pop}>Wróć</button></div>;
  }

  const f: Flow = { active, cursor, edit, rest };
  const entries = active.entries;
  const spot = current(f);
  const next = nextUp(f);
  const editing = !!edit && !!spot?.entry.sets[spot.set].done;
  const showRest = !!rest && !rest.mini;
  const totalSets = entries.reduce((a, e) => a + e.sets.length, 0);
  const doneSets = entries.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0);

  /** Główny przycisk: po każdym naciśnięciu zmienia znaczenie, więc drugie, przypadkowe stuknięcie jest ignorowane. */
  const main = (fn: () => void) => () => { const n = Date.now(); if (n - pressed.current < 600) return; pressed.current = n; unlockAudio(); fn(); };

  const complete = () => {
    if (!spot) return;
    const { entry, set } = spot; const s = entry.sets[set]; const ex = getExercise(entry.exId);
    if (!s.reps) { toast(measureOf(ex) === 'reps' ? 'Wpisz liczbę powtórzeń' : `Wpisz ${unitOf(entry.exId).label.toLowerCase()}`); return; }
    if (!s.kg && !ownWeight(ex) && zeroOk.current !== entry.uid && !entry.sets.some((x) => x.done && !x.kg)) {
      zeroOk.current = entry.uid; toast('Ciężar to 0 kg. Wpisz go albo dotknij jeszcze raz, jeśli ćwiczysz bez obciążenia.'); return;
    }
    const r = act((q, now) => completeSet(q, entry.uid, set, now));
    if (r === 'finished') setEnding(true);
    if (r === 'superset') { const n = nextUp(useStore.getState() as Flow); if (n) toast(`Superseria: teraz ${nameOf(n.entry)}`); }
  };
  const open = (uid: string, set?: number) => { act((q) => goTo(q, uid, set)); setOverview(false); };
  const undo = (uid: string, set: number) => { act((q) => undoSet(q, uid, set)); toast('Cofnięto. Seria czeka na wpisanie.'); };

  const doSwap = (uid: string, id: string, all = false) => {
    act((q) => swapEntry(q, uid, (old, sets) => {
      const same = measureOf(getExercise(id)) === measureOf(getExercise(old.exId));
      const base = defaultPlan(id, data); const p = same ? old.plan : undefined;
      const n = Math.max(1, sets);
      return plannedEntry({ ...base, sets: n, repMin: p?.repMin ?? base.repMin, repMax: p?.repMax ?? base.repMax, rir: old.plan?.rir ?? base.rir, restSec: old.restSec, superset: old.superset }, data, { deload: !!active.deload, targetRirShift: 0 }, n);
    }, all));
    setSwap(null);
  };
  const pick = (id: string) => {
    if (!picker?.swap) {
      const jumped = act((q) => addEntry(q, plannedEntry(defaultPlan(id, data), data)));
      toast(jumped ? 'Dodano ćwiczenie' : 'Dodano na koniec listy');
      return;
    }
    const e = entries.find((x) => x.uid === picker.swap);
    if (!e || e.exId === id) return;
    if (e.sets.some((x) => x.done)) setSwap({ uid: e.uid, id }); else doSwap(e.uid, id);
  };
  const dropSet = (e: EntryLog) => {
    const open = e.sets.map((x) => x.done).lastIndexOf(false); const i = open >= 0 ? open : e.sets.length - 1;
    if (e.sets[i].done && !confirm(`Usunąć zrobioną serię ${i + 1} (${setFmt(e.exId, e.sets[i])})?`)) return;
    act((q) => removeSet(q, e.uid, i));
  };
  const dropEntry = (e: EntryLog) => {
    const n = e.sets.filter((x) => x.done).length;
    if (n && !confirm(`${nameOf(e)}: ${plural(n, 'zrobiona seria', 'zrobione serie', 'zrobionych serii')} (${n}) zniknie z treningu. Usunąć?`)) return;
    act((q) => removeEntry(q, e.uid)); setMenu(null);
  };

  return (
    <div className="player">
      <div className="player-top">
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          <div className="row" style={{ marginBottom: 12 }}>
            <button className="iconbtn" onClick={pop} aria-label="Zminimalizuj"><Icon name="down" /></button>
            <div className="grow center">
              <div className="bold ellipsis" style={{ fontFamily: 'var(--display)', fontSize: 17 }}>{active.workoutName}</div>
              <div className="xs muted num"><Elapsed /> · {doneSets}/{totalSets} serii · {bigFmt(sessionVolume(active))}</div>
            </div>
            <button className="iconbtn" onClick={() => setOverview(true)} aria-label="Lista ćwiczeń"><Icon name="list" /></button>
          </div>
          <div className="segs">
            {entries.map((e) => (
              <i key={e.uid} className={e === (spot?.entry) ? 'cur' : ''} onClick={() => open(e.uid)}>
                <b style={{ width: `${e.sets.length ? (e.sets.filter((s) => s.done).length / e.sets.length) * 100 : 0}%` }} />
              </i>
            ))}
          </div>
        </div>
      </div>

      {showRest ? (
        <Body key="rest"><RestScreen f={f} onEdit={open} onUndo={undo} onForm={() => useStore.getState().setRest({ mini: true })} onAdd={(uid) => act((q) => addSet(q, uid))} /></Body>
      ) : spot ? (
        <Body key={`work-${spot.entry.uid}`}>
          <WorkForm spot={spot} editing={editing} compact={!!rest} position={`${entries.indexOf(spot.entry) + 1}/${entries.length}`}
            onSet={(i) => open(spot.entry.uid, i)} onAdd={() => act((q) => addSet(q, spot.entry.uid))} onUndo={() => undo(spot.entry.uid, spot.set)}
            onChange={(patch) => act((q) => editSet(q, spot.entry.uid, spot.set, patch))}
            onEnd={() => { unlockAudio(); if (act((q, now) => endExercise(q, spot.entry.uid, now)) === 'finished') setEnding(true); }}
            onMenu={() => setMenu(spot.entry.uid)} />
        </Body>
      ) : (
        <Body key="empty">
          <div className="empty">Dodaj pierwsze ćwiczenie, aby zacząć.</div>
          <button className="btn primary block" onClick={() => setPicker({})}><Icon name="plus" size={18} /> Dodaj ćwiczenie</button>
        </Body>
      )}

      <div className="player-cta">
        {showRest ? (
          <div className="ctarow">
            <button className="btn lg timerbtn" aria-label="Przygaś ekran" onClick={() => setDim(true)}><Icon name="moon" size={22} /><span>Przygaś</span></button>
            <SkipButton onClick={main(clearRest)} />
          </div>
        ) : (
          <>
            {rest && <RestStrip />}
            <div className="ctarow">
              {!rest && spot && (
                <button className="btn lg timerbtn" aria-label="Puść przerwę" onClick={() => { unlockAudio(); act(startRest); }}><Icon name="timer" size={22} /><span>Przerwa</span></button>
              )}
              {!spot || (!next && !editing) ? (
                <button className="btn lg primary grow" onClick={() => setEnding(true)}>Zakończ trening</button>
              ) : editing ? (
                <button className="btn lg primary grow" onClick={main(() => act(doneEditing))}><Icon name="check" stroke={3} /> Zapisz zmianę</button>
              ) : (
                <button className="btn lg primary grow shine" onClick={main(complete)}><Icon name="check" stroke={3} /> Seria zrobiona</button>
              )}
            </div>
          </>
        )}
      </div>

      {/* lista ćwiczeń */}
      <Sheet open={overview} onClose={() => setOverview(false)} title="Plan treningu">
        <div className="xs muted center" style={{ marginBottom: 4 }}>Prowadzimy od góry listy. Przytrzymaj ćwiczenie i przeciągnij, aby zmienić kolejność.</div>
        <ReorderList items={entries} getKey={(e) => e.uid} rowClass={(e) => `item ${e.superset ? 'ss' : ''}`} onReorder={(list) => act((q) => reorder(q, list.map((x) => x.uid)))}>
          {(e, i) => {
            const d = e.sets.filter((s) => s.done).length;
            const here = next?.entry.uid === e.uid;
            return (
              <>
                <button className="row grow" style={{ textAlign: 'left' }} onClick={() => open(e.uid)}>
                  <ExImg id={e.exId} size="sq" />
                  <div className="grow">
                    <div className="t ellipsis">{i + 1}. {nameOf(e)}</div>
                    <div className="s">{d}/{e.sets.length} serii{here ? <b className="accent"> · {rest && betweenExercises(f) ? 'następne' : 'teraz'}</b> : ''}</div>
                  </div>
                  {!isOpen(e) && e.sets.length > 0 && <span className="accent"><Icon name="check" stroke={3} /></span>}
                </button>
                <button className="iconbtn plain" aria-label={`Opcje: ${nameOf(e)}`} onClick={() => { setOverview(false); setMenu(e.uid); }}><Icon name="more" size={20} stroke={3} /></button>
              </>
            );
          }}
        </ReorderList>
        <button className="btn block mt12" onClick={() => { setOverview(false); setPicker({}); }}><Icon name="plus" size={18} /> Dodaj ćwiczenie</button>
        <button className="btn primary block mt12" onClick={() => { setOverview(false); setEnding(true); }}><Icon name="check" size={18} stroke={3} /> Zakończ trening i zapisz</button>
        <button className="btn danger block mt12" onClick={() => { if (confirm('Odrzucić ten trening? Nic nie zostanie zapisane.')) { discard(); setOverview(false); pop(); } }}>Odrzuć trening</button>
      </Sheet>

      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu ? getExercise(entries.find((e) => e.uid === menu)?.exId ?? '').name : ''}>
        {menu && (() => {
          const i = entries.findIndex((e) => e.uid === menu);
          const en = entries[i];
          if (!en) return null;
          return (
            <div className="stack">
              <div className="small muted center">Przerwa między seriami</div>
              <div className="chips wrap" style={{ justifyContent: 'center' }}>{[45, 60, 90, 120, 150, 180, 240].map((r) => <button key={r} className={`chip ${en.restSec === r ? 'on' : ''}`} onClick={() => act((q) => { q.active.entries[i].restSec = r; })}>{fmtClock(r)}</button>)}</div>
              <div className="grid2">
                <button className="btn" disabled={i === 0} onClick={() => act((q) => moveEntry(q, en.uid, -1))}><Icon name="up" size={18} /> Wyżej</button>
                <button className="btn" disabled={i === entries.length - 1} onClick={() => act((q) => moveEntry(q, en.uid, 1))}><Icon name="down" size={18} /> Niżej</button>
              </div>
              <div className="grid2">
                <button className="btn" disabled={en.sets.length < 2} onClick={() => dropSet(en)}><Icon name="minus" size={18} /> Usuń serię</button>
                <button className="btn" onClick={() => { act((q) => addSet(q, en.uid)); setMenu(null); }}><Icon name="plus" size={18} /> Dodaj serię</button>
              </div>
              <button className="btn block" onClick={() => { setMenu(null); setPicker({ swap: en.uid }); }}><Icon name="swap" size={18} /> Zamień ćwiczenie</button>
              <button className="btn block" onClick={() => { setMenu(null); push({ name: 'exercise', id: en.exId }); }}><Icon name="chart" size={18} /> Historia i wykres</button>
              <button className="btn block danger" onClick={() => dropEntry(en)}><Icon name="trash" size={18} /> Usuń z treningu</button>
            </div>
          );
        })()}
      </Sheet>

      <Sheet open={!!swap} onClose={() => setSwap(null)} title="Zamień ćwiczenie">
        {swap && (() => {
          const e = entries.find((x) => x.uid === swap.uid); if (!e) return null;
          const n = e.sets.filter((x) => x.done).length; const to = getExercise(swap.id).name;
          return (
            <div className="stack">
              <p className="small muted center">{nameOf(e)}: masz już {n} {plural(n, 'zrobioną serię', 'zrobione serie', 'zrobionych serii')}. Co zamienić na „{to}”?</p>
              {isOpen(e) && <button className="btn primary block" onClick={() => doSwap(e.uid, swap.id)}>Tylko pozostałe serie</button>}
              <button className="btn block" onClick={() => doSwap(e.uid, swap.id, true)}>Całe ćwiczenie, z zapisanymi seriami</button>
              <button className="btn ghost block" onClick={() => setSwap(null)}>Anuluj</button>
            </div>
          );
        })()}
      </Sheet>

      <ExercisePicker open={!!picker} onClose={() => setPicker(null)} title={picker?.swap ? 'Zamień ćwiczenie' : 'Dodaj ćwiczenie'} onPick={pick} />

      {dark && <DarkScreen out={!dim} next={next} onTap={() => setDim(false)} />}

      {ending && <FinishSheet allDone={!next} onClose={() => setEnding(false)}
        onMore={(uid) => { setEnding(false); unlockAudio(); act((q, now) => { addSet(q, uid); startRest(q, now); }); }}
        onSave={(feel, note) => {
          const fin = finish(feel, note);
          setEnding(false); pop();
          if (!fin) { toast('Trening nie został zapisany, bo nie ma żadnej zrobionej serii'); return; }
          const prs = findPRs(fin, useStore.getState().data.sessions);
          toast(prs.length ? `Zapisano! Nowe rekordy: ${prs.length} 🏆` : 'Trening zapisany ✓');
          push({ name: 'session', id: fin.id });
        }} />}
    </div>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <motion.div className="player-body" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>{children}</motion.div>;
}

/* ───────── formularz serii ───────── */
function WorkForm({ spot, editing, compact, position, onSet, onAdd, onUndo, onChange, onEnd, onMenu }: {
  spot: Spot; editing: boolean; compact: boolean; position: string;
  onSet: (i: number) => void; onAdd: () => void; onUndo: () => void; onChange: (p: Partial<SetLog>) => void; onEnd: () => void; onMenu: () => void;
}) {
  const data = useStore((s) => s.data);
  const { entry: e, set: i } = spot;
  const s = e.sets[i]; const ex = getExercise(e.exId); const unit = unitOf(e.exId); const step = ex.step || 2.5;
  const last = useMemo(() => historyFor(e.exId, markDeload(liveSessions(data), data.program))[0], [data, e.exId]);
  const key = `${e.uid}-${i}`;
  return (
    <div className="stack" style={{ gap: 14 }}>
      {!editing && (
        <div style={{ position: 'relative' }} className={compact ? 'herolow' : ''}>
          <ExImg id={e.exId} size="hero16" animate />
          <span className="tag" style={{ position: 'absolute', left: 10, top: 10, background: 'rgba(11,12,15,.72)', color: '#fff', backdropFilter: 'blur(6px)' }}>Ćwiczenie {position}</span>
          {e.superset && <span className="tag violet" style={{ position: 'absolute', right: 10, top: 10 }}>superseria {e.superset.toUpperCase()}</span>}
        </div>
      )}
      <div className="pname">{ex.name}</div>
      <div className="metaline">
        {e.plan && <span className="tag">{range(e)}</span>}
        {e.plan && <span className="tag">RIR {e.plan.rir}</span>}
        <span className="tag">przerwa {fmtClock(e.restSec)}</span>
      </div>

      <div>
        <div className="pills">
          {e.sets.map((x, k) => (
            <button key={k} className={`pill-set ${x.done ? 'done' : ''} ${k === i ? 'cur' : ''}`} aria-label={`Seria ${k + 1}${x.done ? ', zrobiona' : ''}`} onClick={() => onSet(k)}>
              <span className="n">{x.done ? <Icon name="check" size={15} stroke={3} /> : k + 1}</span>
              <span className="v num">{!x.done && !x.kg && !ownWeight(ex) ? `–×${x.reps}` : setFmt(e.exId, x, true)}</span>
            </button>
          ))}
          <button className="pill-set add" aria-label="Dodaj serię" onClick={onAdd}><Icon name="plus" size={18} /><span className="v">seria</span></button>
        </div>
        <div className="xs muted center" style={{ marginTop: 8 }}>{editing ? `Poprawiasz serię ${i + 1}. Zmiany zapisują się od razu.` : s.done ? 'Wszystkie serie zrobione. Możesz dodać kolejną.' : `Seria ${i + 1} z ${e.sets.length}. Zrobioną serię poprawisz, dotykając jej.`}</div>
      </div>

      {s.done
        ? <button className="btn sm ghost" style={{ alignSelf: 'center' }} onClick={onUndo}><Icon name="undo" size={16} /> Cofnij odhaczenie serii {i + 1}</button>
        : e.hint && <div className={`hint ${e.hint.kind === 'up' ? 'up' : e.hint.kind === 'deload' ? 'deload' : ''}`}>{e.hint.kind === 'up' ? '▲ ' : ''}{e.hint.text}</div>}
      {last && !editing && <div className="xs muted center">Ostatnio ({fmtShort(last.s.date)}{last.s.deload ? ', odciążenie' : ''}): {workSets(last.en).map((x) => setFmt(e.exId, x, true)).join(' · ')}</div>}

      <div className="grid2">
        <div className="stepcard">
          <div className="lab">{ownWeight(ex) ? 'Dodatkowe kg' : 'Ciężar (kg)'}</div>
          <div className="val">
            <button className="stepbtn" onClick={() => onChange({ kg: Math.max(0, +(s.kg - step).toFixed(2)) })} aria-label="Ciężar: mniej"><Icon name="minus" /></button>
            <button className="stepbtn" onClick={() => onChange({ kg: +(s.kg + step).toFixed(2) })} aria-label="Ciężar: więcej"><Icon name="plus" /></button>
          </div>
          <NumInput key={`kg-${key}`} className="big" value={s.kg} onChange={(v) => onChange({ kg: v })} />
        </div>
        <div className="stepcard">
          <div className="lab">{unit.label}</div>
          <div className="val">
            <button className="stepbtn" onClick={() => onChange({ reps: Math.max(0, s.reps - unit.step) })} aria-label={`${unit.label}: mniej`}><Icon name="minus" /></button>
            <button className="stepbtn" onClick={() => onChange({ reps: s.reps + unit.step })} aria-label={`${unit.label}: więcej`}><Icon name="plus" /></button>
          </div>
          <NumInput key={`r-${key}`} className="big" decimal={false} value={s.reps} onChange={(v) => onChange({ reps: v })} />
        </div>
      </div>

      <div>
        <div className="xs muted bold center" style={{ letterSpacing: '.07em', textTransform: 'uppercase', marginBottom: 8 }}>Ile powtórzeń zostało w zapasie (RIR)</div>
        <div className="xs muted center" style={{ marginTop: -4, marginBottom: 8 }}>0 = nie dałbym rady więcej · 4+ = było lekko</div>
        <div className="rirrow">
          {[0, 1, 2, 3, 4].map((r) => <button key={r} className={s.rir === r ? 'on' : ''} onClick={() => onChange({ rir: s.rir === r ? undefined : r })}>{r === 4 ? '4+' : r}</button>)}
        </div>
      </div>

      <div className="grid2">
        <button className="btn sm ghost" disabled={!e.sets.some((x) => x.done) || !isOpen(e)} onClick={onEnd}>Zakończ ćwiczenie</button>
        <button className="btn sm ghost" onClick={onMenu}>Więcej opcji</button>
      </div>
    </div>
  );
}

/* ───────── przerwa ───────── */
function SkipButton({ onClick }: { onClick: () => void }) {
  const { over } = useRestClock();
  return <button className={`btn lg grow ${over ? 'primary shine' : 'violet'}`} onClick={onClick}>{over ? 'Zaczynam' : 'Pomiń przerwę'} <Icon name="right" /></button>;
}

/** Zwinięta przerwa nad głównym przyciskiem: widoczna, gdy w jej trakcie poprawiasz serię albo oglądasz ćwiczenie. */
function RestStrip() {
  const { rest, over, text, done } = useRestClock();
  const { setRest, adjustRest, clearRest } = useStore.getState();
  if (!rest) return null;
  return (
    <div className={`reststrip ${over ? 'end' : ''}`}>
      <button className="row grow" style={{ gap: 10, textAlign: 'left' }} aria-label="Pokaż przerwę" onClick={() => setRest({ mini: false })}>
        <Ring value={done} size={40} stroke={4} color={over ? 'var(--accent)' : 'var(--violet)'}><Icon name={over ? 'play' : 'timer'} size={14} fill={over} /></Ring>
        <span><span className="xs muted" style={{ display: 'block', lineHeight: 1.2 }}>{over ? 'Czas minął' : 'Przerwa'}</span><b className="num" style={{ fontFamily: 'var(--display)', fontSize: 20, lineHeight: 1.1 }}>{text}</b></span>
      </button>
      <button className="btn sm" onClick={() => adjustRest(15)}>+15 s</button>
      <button className={`btn sm ${over ? 'primary' : 'violet'}`} onClick={clearRest}>{over ? 'OK' : 'Pomiń'}</button>
    </div>
  );
}

function RestScreen({ f, onEdit, onUndo, onForm, onAdd }: { f: Flow; onEdit: (uid: string, set: number) => void; onUndo: (uid: string, set: number) => void; onForm: () => void; onAdd: (uid: string) => void }) {
  const { rest, over, text, done } = useRestClock();
  const act = useStore((s) => s.act);
  const adjust = useStore((s) => s.adjustRest);
  if (!rest) return null;
  const from = rest.from && f.active.entries.find((e) => e.uid === rest.from!.uid);
  const set = from?.sets[rest.from!.set];
  const between = betweenExercises(f);
  const next = nextUp(f);
  return (
    <div className="restwrap">
      <div className="bold" style={{ fontFamily: 'var(--display)', fontSize: 20, color: between || over ? 'var(--accent-text)' : undefined }}>
        {over ? 'Czas minął. Zaczynaj!' : between ? 'Ćwiczenie ukończone' : from ? `Seria ${rest.from!.set + 1} zrobiona` : 'Przerwa'}
        {between && <div className="small muted" style={{ fontWeight: 500, marginTop: 2 }}>{nameOf(from!)} · {from!.sets.length} {plural(from!.sets.length, 'seria', 'serie', 'serii')}</div>}
      </div>
      <Ring value={done} size={between ? 172 : 196} stroke={12} color={over ? 'var(--accent)' : 'var(--violet)'}>
        <div className="bigtime" style={{ color: over ? 'var(--accent-text)' : undefined, fontSize: Math.min(60, 250 / text.length) }}>{text}</div>
        <div className="xs muted mt8">{over ? 'ponad plan' : 'przerwa'}</div>
      </Ring>
      <div className="grid3" style={{ width: '100%', gap: 8 }}>
        <button className="btn" style={{ padding: 0 }} onClick={() => adjust(-15)}>−15 s</button>
        <button className="btn" style={{ padding: 0 }} onClick={() => act(restartRest)}><Icon name="restart" size={17} /> Od nowa</button>
        <button className="btn" style={{ padding: 0 }} onClick={() => adjust(15)}>+15 s</button>
      </div>

      {from && set?.done && (
        <div className="donecard">
          <div className="row" style={{ gap: 8 }}>
            <div className="grow">
              <div className="bold num ellipsis">{setFmt(from.exId, set)}</div>
              <div className="xs muted ellipsis">Seria {rest.from!.set + 1}{set.rir != null && ` · RIR ${set.rir === 4 ? '4+' : set.rir}`}</div>
            </div>
            <button className="btn sm" onClick={() => onEdit(from.uid, rest.from!.set)}><Icon name="edit" size={15} /> Popraw</button>
            <button className="btn sm ghost" onClick={() => onUndo(from.uid, rest.from!.set)}><Icon name="undo" size={15} /> Cofnij</button>
          </div>
          {between && <button className="btn sm ghost block" style={{ marginTop: 8 }} onClick={() => onAdd(from.uid)}><Icon name="plus" size={16} /> Jeszcze jedna seria tego ćwiczenia</button>}
        </div>
      )}

      {next ? (
        <button className="nextcard" onClick={onForm}>
          <ExImg id={next.entry.exId} size="sq" />
          <div className="grow">
            <div className="xs muted bold" style={{ letterSpacing: '.07em', textTransform: 'uppercase' }}>{between ? 'Następne ćwiczenie' : 'Następna seria'}</div>
            <div className="bold" style={{ lineHeight: 1.25, marginTop: 2 }}>{nameOf(next.entry)}</div>
            <div className="small muted" style={{ marginTop: 3 }}>{setLine(next.entry, next.set)}</div>
          </div>
          <Icon name="right" />
        </button>
      ) : <div className="small muted">Wszystkie serie zrobione.</div>}
    </div>
  );
}

/* ───────── zakończenie ───────── */
function FinishSheet({ onClose, onSave, onMore, allDone }: { onClose: () => void; onSave: (feel?: number, note?: string) => void; onMore: (uid: string) => void; allDone: boolean }) {
  const active = useStore((s) => s.active)!;
  const sessions = useStore((s) => s.data.sessions);
  const [feel, setFeel] = useState<number | undefined>();
  const [note, setNote] = useState('');
  const prs = useMemo(() => findPRs({ ...active, finishedAt: Date.now() }, sessions), [active, sessions]);
  const undone = active.entries.reduce((a, e) => a + e.sets.filter((s) => !s.done).length, 0);
  const n = sessionSets(active);
  const last = lastDone(active)?.entry;
  useEffect(() => {
    if (!allDone && !prs.length) return;
    const fire = (x: number) => confetti({ particleCount: 70, spread: 80, startVelocity: 38, origin: { x, y: 0.75 }, colors: ['#c8f560', '#8b7bff', '#ffffff'], zIndex: 200 });
    fire(0.2); setTimeout(() => fire(0.8), 150);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Sheet open onClose={onClose} title={allDone ? 'Trening ukończony! 🎉' : 'Podsumowanie'}>
      <div className="grid3">
        <div className="card2 stat" style={{ minHeight: 80 }}><b style={{ fontSize: 20 }}>{fmtDuration(sessionEnd(active, Date.now()) - active.startedAt)}</b><span>czas</span></div>
        <div className="card2 stat" style={{ minHeight: 80 }}><b style={{ fontSize: 20 }}>{bigFmt(sessionVolume(active))}</b><span>objętość</span></div>
        <div className="card2 stat" style={{ minHeight: 80 }}><b style={{ fontSize: 20 }}>{n}</b><span>serie</span></div>
      </div>
      {prs.length > 0 && (
        <div className="card2 mt12">
          <div className="bold row" style={{ justifyContent: 'center' }}><span className="accent"><Icon name="trophy" size={18} /></span> Nowe rekordy</div>
          {prs.map((p) => <div key={p.exId} className="small mt8 center">{getExercise(p.exId).name}: <b className="accent">{prFmt(p)}</b> <span className="muted">(było {prFmt(p, true)})</span></div>)}
        </div>
      )}
      {undone > 0 && <div className="card2 small mt12 center">Zapiszemy {n} {plural(n, 'wykonaną serię', 'wykonane serie', 'wykonanych serii')}. Niezrobione ({undone}) zostaną pominięte.</div>}
      <div className="small muted mt16 center">Jak się czułeś?</div>
      <div className="grid3 mt8" style={{ gridTemplateColumns: 'repeat(5, minmax(0,1fr))' }}>{['😫', '😕', '😐', '🙂', '💪'].map((e, i) => <button key={i} className={`chip ${feel === i + 1 ? 'on' : ''}`} style={{ fontSize: 22, height: 48, borderRadius: 14 }} onClick={() => setFeel(i + 1)}>{e}</button>)}</div>
      <textarea className="input left mt12" placeholder="Notatka (opcjonalnie)" value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn lg primary block mt16" onClick={() => onSave(feel, note || undefined)}>{n > 0 ? 'Zapisz trening' : 'Zamknij bez zapisu'}</button>
      {allDone && last && <button className="btn block mt8" onClick={() => onMore(last.uid)}><Icon name="plus" size={18} /> <span className="ellipsis">Jeszcze seria: {nameOf(last)}</span></button>}
      <button className="btn ghost block mt8" onClick={onClose}>Wróć do treningu</button>
    </Sheet>
  );
}
