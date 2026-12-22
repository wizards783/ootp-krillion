// Server-render the React components with the real dataset to catch render-time crashes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import React from 'react';
import { renderToString as renderRaw } from 'react-dom/server';

// React's server renderer splits text nodes with <!-- --> markers; strip them so we can match plain text.
const renderToString = (el) => renderRaw(el).replace(/<!-- -->/g, '');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
after(() => vite.close());

const load = async (p) => (await vite.ssrLoadModule(p)).default;
const raw = JSON.parse(fs.readFileSync(path.join(root, 'public', 'data', 'dataset.json'), 'utf8'));

const { buildIndex } = await vite.ssrLoadModule('/src/lib/dataset.js');
const { makeContext, generateDive } = await vite.ssrLoadModule('/src/lib/puzzles.js');
const { buildSearch } = await vite.ssrLoadModule('/src/lib/search.js');
const { answeredResult, emptyResult } = await vite.ssrLoadModule('/src/lib/game.js');
const index = buildIndex(raw);
const ctx = makeContext(index);
const search = buildSearch(index);

// Dive reads saved progress from localStorage; this stub lets a test hand it a saved state.
const withSavedDive = (saved, fn) => {
  global.window = { localStorage: { getItem: () => (saved ? JSON.stringify(saved) : null), setItem() {} } };
  try {
    return fn();
  } finally {
    delete global.window;
  }
};
const props = (puzzles, extra = {}) => ({
  index, search, puzzles, diveId: 'd', mode: 'daily', label: 'Dive 2035-01-01', storageKey: 'k', seconds: 25, ...extra,
});

test('App opens on the splash page with both topics, then shows a loading state', async () => {
  const { default: App, TopicLoader } = await vite.ssrLoadModule('/src/App.jsx');
  const html = renderToString(React.createElement(App));
  assert.match(html, /OOTP Krillion/);
  assert.match(html, /Fantasy Krillion/);
  assert.equal((html.match(/class="picker-card"/g) || []).length, 2);
  const { TOPICS } = await vite.ssrLoadModule('/src/topics.js');
  for (const topic of TOPICS) assert.match(renderToString(React.createElement(TopicLoader, { topic, onHome() {} })), /descending/);
});

test('fantasy: the whole screen renders, from first prompt to a finished dive', async () => {
  const { Shell } = await vite.ssrLoadModule('/src/App.jsx');
  const { topicById } = await vite.ssrLoadModule('/src/topics.js');
  const Dive = await load('/src/components/Dive.jsx');
  const topic = topicById('fantasy');
  const { index: fi, ctx: fc } = topic.load(JSON.parse(fs.readFileSync(path.join(root, 'public', 'data', 'fantasy.json'), 'utf8')));
  const fs_ = buildSearch(fi);
  global.window = { location: { search: '?topic=fantasy&date=2027-04-01' }, localStorage: { getItem: () => null, setItem() {} } };
  try {
    const html = renderToString(React.createElement(Shell, { index: fi, ctx: fc, search: fs_, topic, onHome() {} }));
    assert.match(html, /FANTASY KRILLION/);
    assert.match(html, /Prompt 1 of 7/);
    assert.ok(!html.includes('undefined') && !html.includes('NaN'));
  } finally {
    delete global.window;
  }
  const puzzles = topic.generate(fc, 'ssr-fantasy');
  const results = puzzles.map((p) => answeredResult(p, [...p.answers.keys()][0]));
  const html = withSavedDive({ diveId: 'd', results, seen: 7, startedAt: null }, () =>
    renderToString(React.createElement(Dive, { ...props(puzzles), index: fi, search: fs_, shareTitle: topic.title })));
  assert.match(html, /Fantasy Krillion \d\d\/\d\d\/\d\d/);
  assert.ok(!html.includes('OOTP'));
});

test('a fresh dive renders prompt 1 with a plain text box and NO suggestion list', async () => {
  const Dive = await load('/src/components/Dive.jsx');
  for (let d = 0; d < 20; d++) {
    const puzzles = generateDive(ctx, `ssr|${d}`);
    const html = withSavedDive(null, () => renderToString(React.createElement(Dive, props(puzzles))));
    assert.match(html, /Prompt 1 of 7/);
    assert.match(html, /<input[^>]*type="text"/);
    assert.ok(!html.includes('role="listbox"') && !html.includes('<datalist'), 'free response: no dropdown');
    assert.ok(!html.includes('undefined') && !html.includes('NaN'), `bad text in ${puzzles[0].id}`);
    assert.equal((html.match(/class="(current|done)?"?/g) || []).length > 0, true);
  }
});

test('mid-dive: reveal card after an answer, with the diver sunk to the new depth', async () => {
  const Dive = await load('/src/components/Dive.jsx');
  const puzzles = generateDive(ctx, 'ssr-reveal');
  const rarest = [...puzzles[0].answers].find(([, a]) => a.tier === 'krillion')[0];
  const saved = { diveId: 'd', results: [answeredResult(puzzles[0], rarest)], seen: 0, startedAt: null };
  const html = withSavedDive(saved, () => renderToString(React.createElement(Dive, props(puzzles))));
  assert.match(html, /\+100/);
  assert.match(html, /One in a Krillion/i);
  assert.match(html, /Keep descending/);
  assert.match(html, /1,000 m/); // 100 points x 10 m
});

test('a timed-out prompt reveals 0 points', async () => {
  const Dive = await load('/src/components/Dive.jsx');
  const puzzles = generateDive(ctx, 'ssr-timeout');
  const saved = { diveId: 'd', results: [emptyResult(puzzles[0], 'timeout')], seen: 0, startedAt: null };
  const html = withSavedDive(saved, () => renderToString(React.createElement(Dive, props(puzzles))));
  assert.match(html, /\+0/);
  assert.match(html, /Time’s up/);
});

test('a finished dive renders the final screen with all 7 prompts', async () => {
  const Dive = await load('/src/components/Dive.jsx');
  const puzzles = generateDive(ctx, 'ssr-final');
  const results = puzzles.map((p, i) =>
    i === 3 ? emptyResult(p, 'timeout') : answeredResult(p, [...p.answers].sort((a, b) => b[1].rank - a[1].rank)[i % 3][0]),
  );
  const saved = { diveId: 'd', results, seen: 7, startedAt: null };
  const html = withSavedDive(saved, () => renderToString(React.createElement(Dive, props(puzzles))));
  assert.match(html, /Copy result/);
  assert.match(html, /Dive again/);
  assert.match(html, /OOTP Krillion \d\d\/\d\d\/\d\d/);
  assert.match(html, /Score: \d+/);
  assert.match(html, /\|\| .+ \|\|/);
  assert.match(html, /Next daily dive in/);
  assert.equal((html.match(/class="bd-pts"/g) || []).length, 7);
  assert.match(html, /timed out/);
});

test('Modals render', async () => {
  const { HelpModal, StatsModal } = await vite.ssrLoadModule('/src/components/Modals.jsx');
  const help = renderToString(React.createElement(HelpModal, { topic: (await vite.ssrLoadModule('/src/topics.js')).TOPICS[0], meta: raw.meta, onClose() {} }));
  assert.match(help, /7 prompts a day/);
  assert.match(help, /25 seconds/);
  const stats = { played: 3, krillions: 1, best: 640, streak: 2, maxStreak: 4, perfect: 0, totalPoints: 1200, lastDate: null };
  assert.match(renderToString(React.createElement(StatsModal, { stats, onClose() {} })), /640/);
});
