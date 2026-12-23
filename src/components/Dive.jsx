import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CONFIG } from '../config.js';
import { answeredResult, emptyResult, metersFor, summarize, tierByKey } from '../lib/game.js';
import { resolveAnswer } from '../lib/search.js';
import { freshDive, loadDive, saveDive } from '../lib/storage.js';
import AnswerPanel from './AnswerPanel.jsx';
import DiveScene from './DiveScene.jsx';
import Final from './Final.jsx';
import RevealCard from './RevealCard.jsx';

// A saved dive only resumes if its answers still belong to these prompts (an update can change a day's set).
const fits = (saved, puzzles) =>
  saved.results.every((r, i) => puzzles[i]?.id === r.puzzleId && (r.pid == null || puzzles[i].answers.has(r.pid)));

// One dive: `puzzles.length` prompts, answered one at a time. Remount (via `key`) for a new dive.
//   phase: 'intro' (a brief look) -> 'answering' (the clock runs) -> 'reveal' -> ... -> 'final'
export default function Dive({ index, search, puzzles, diveId, mode, label, storageKey, seconds, onFinish, onNext, shareDate, shareSuffix, shareTitle, bestToday }) {
  const total = puzzles.length;
  const totalMs = seconds > 0 ? seconds * 1000 : Infinity;

  const [dive, setDive] = useState(() => {
    const saved = storageKey ? loadDive(storageKey) : null;
    return saved && saved.diveId === diveId && fits(saved, puzzles) ? saved : freshDive(diveId);
  });
  const [now, setNow] = useState(() => Date.now());
  const [feedback, setFeedback] = useState(null);
  const reported = useRef(false);

  const revealing = dive.seen < dive.results.length;
  const finished = dive.results.length === total && !revealing;
  const phase = finished ? 'final' : revealing ? 'reveal' : dive.startedAt ? 'answering' : 'intro';
  const promptIdx = revealing ? dive.results.length - 1 : Math.min(dive.results.length, total - 1);
  const puzzle = puzzles[promptIdx];
  const remainingMs = dive.startedAt ? Math.max(0, totalMs - (now - dive.startedAt)) : totalMs;

  // persist progress (including when the clock started, so a reload can't reset the timer)
  useEffect(() => {
    if (storageKey) saveDive(storageKey, dive);
  }, [dive, storageKey]);

  // intro: a brief look at the prompt, then the clock starts
  useEffect(() => {
    if (phase !== 'intro') return undefined;
    const id = setTimeout(() => {
      setNow(Date.now());
      setDive((d) => (d.startedAt || d.seen < d.results.length ? d : { ...d, startedAt: Date.now() }));
    }, CONFIG.introMs);
    return () => clearTimeout(id);
  }, [phase, promptIdx]);

  // tick the clock
  useEffect(() => {
    if (phase !== 'answering' || !Number.isFinite(totalMs)) return undefined;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [phase, totalMs]);

  const commit = useCallback(
    (expectedIdx, result) => {
      setFeedback(null);
      setDive((d) => (d.results.length !== expectedIdx ? d : { ...d, results: [...d.results, result], startedAt: null }));
    },
    [],
  );

  // time ran out
  const expired = phase === 'answering' && Number.isFinite(totalMs) && remainingMs <= 0;
  useEffect(() => {
    if (expired) commit(promptIdx, emptyResult(puzzle, 'timeout'));
  }, [expired, promptIdx, puzzle, commit]);

  // report the finished dive once
  useEffect(() => {
    if (finished && !reported.current) {
      reported.current = true;
      onFinish?.(summarize(dive.results));
    }
  }, [finished, dive.results, onFinish]);

  const handleSubmit = (text) => {
    const res = resolveAnswer(search, puzzle, text);
    if (res.status === 'match') {
      commit(promptIdx, answeredResult(puzzle, res.pid));
    } else if (res.status === 'not-answer') {
      const who = res.pid != null ? index.players.get(res.pid).name : 'That name';
      setFeedback({ type: 'miss', text: `${who} isn't an answer to this prompt. Try another!` });
    } else if (res.status === 'ambiguous') {
      setFeedback({ type: 'warn', text: `Which one? ${res.names.slice(0, 4).join(', ')}. Type the full name.` });
    } else if (res.status === 'unknown') {
      setFeedback({ type: 'warn', text: 'Nobody by that name in this league. Check the spelling.' });
    } else {
      setFeedback({ type: 'warn', text: 'Type a player’s name first.' });
    }
  };

  const meters = metersFor(dive.results);
  const lastResult = dive.results[dive.results.length - 1];

  return (
    <main className="dive">
      <ol className="pips" aria-label="Progress">
        {puzzles.map((p, i) => {
          const r = dive.results[i];
          const color = r ? (r.tier ? tierByKey(r.tier).color : '#8fa6b8') : null;
          return (
            <li
              key={p.id}
              className={i === promptIdx && !finished ? 'current' : r ? 'done' : ''}
              style={color ? { background: color, borderColor: color } : undefined}
              title={r ? `${r.points} pts` : `Prompt ${i + 1}`}
            />
          );
        })}
        <span className="pips-label">{label}</span>
      </ol>

      <div className="stage">
        <DiveScene meters={meters} />
        <div className="stage-main">
          {phase === 'final' ? (
            <Final
              index={index}
              puzzles={puzzles}
              results={dive.results}
              mode={mode}
              onNext={onNext}
              shareDate={shareDate}
              shareSuffix={shareSuffix}
              shareTitle={shareTitle}
              bestToday={bestToday}
            />
          ) : phase === 'reveal' ? (
            <RevealCard
              key={promptIdx}
              index={index}
              puzzle={puzzle}
              result={lastResult}
              isLast={dive.results.length === total}
              onContinue={() => setDive((d) => ({ ...d, seen: d.seen + 1 }))}
            />
          ) : (
            <AnswerPanel
              key={promptIdx}
              puzzle={puzzle}
              number={promptIdx + 1}
              total={total}
              phase={phase}
              remainingMs={remainingMs}
              totalMs={totalMs}
              feedback={feedback}
              onSubmit={handleSubmit}
              onSkip={() => commit(promptIdx, emptyResult(puzzle, 'skipped'))}
            />
          )}
        </div>
      </div>
    </main>
  );
}
