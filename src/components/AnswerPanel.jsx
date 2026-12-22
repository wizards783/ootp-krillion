import React, { useEffect, useRef, useState } from 'react';

// The prompt, the 25-second clock, and a plain free-response text box (no suggestions).
export default function AnswerPanel({ puzzle, number, total, phase, remainingMs, totalMs, feedback, onSubmit, onSkip }) {
  const [text, setText] = useState('');
  const inputRef = useRef(null);
  const active = phase === 'answering';
  const timed = Number.isFinite(totalMs);

  useEffect(() => {
    if (active) inputRef.current?.focus();
  }, [active]);

  const submit = (e) => {
    e.preventDefault();
    if (!active) return;
    onSubmit(text);
    setText('');
  };

  const secs = timed ? Math.ceil(remainingMs / 1000) : null;
  const pct = timed ? Math.max(0, Math.min(100, (remainingMs / totalMs) * 100)) : 100;

  return (
    <section className="panel">
      <div className="prompt-card">
        <div className="prompt-kicker">
          Prompt {number} of {total} · {puzzle.size} possible answers
        </div>
        <h1 className="prompt">{puzzle.prompt}</h1>
        {puzzle.context && <div className="prompt-context">{puzzle.context}</div>}
      </div>

      <div className={`timer${timed && remainingMs < 6000 && active ? ' low' : ''}`} aria-hidden={!timed}>
        <div className="timer-bar" style={{ width: `${phase === 'intro' ? 100 : pct}%` }} />
        <span className="timer-text">{phase === 'intro' ? 'get ready…' : timed ? `${secs}s` : 'no clock'}</span>
      </div>

      <form className="answer-form" onSubmit={submit} autoComplete="off">
        <input
          ref={inputRef}
          type="text"
          value={text}
          disabled={!active}
          placeholder={active ? 'Type a player’s name and press Enter…' : 'Wait for it…'}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck="false"
          name="krillion-answer"
          aria-label="Your answer"
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn primary" disabled={!active}>
          Dive
        </button>
      </form>

      {feedback && (
        <div className={`toast ${feedback.type}`} role="status">
          {feedback.text}
        </div>
      )}

      <button type="button" className="btn link" disabled={!active} onClick={onSkip}>
        Skip this prompt (0 points)
      </button>
    </section>
  );
}
