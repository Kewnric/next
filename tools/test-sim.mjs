/* Tests for src/sim.js, the task chain worked out on the phone.
   - the rule: a natural end starts what the arrows lead to (idle: whole
     time, paused: what was left, running: untouched), timed from the end;
   - catching up after time away; the forecast; alerts; deadlines;
   - the phone's own ticks laid over the feed (steps, done with leftover
     time handed on from the tick's time, undone);
   - the lists and today's tally; the words (12-hour clock);
   - AGREEMENT with StudySession Pro itself: when its folder sits next to
     this one, its real engine (brain-tasks.js) and feed (phone-feed.js) run
     on random chains and must leave every task exactly as plan() does.
   Run: npm test */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { plan, sections, tally, overlay, clock, digits, span, when } from '../src/sim.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}
function eq(a, b, what) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(what + ': expected ' + y + ', got ' + x);
}

const NOW = new Date(2026, 11, 12, 14, 0, 0, 0).getTime();   // Sat Dec 12 2026, 2:00 PM
const MIN = 60000;
const T = (k, task, more) => Object.assign({ k, c: 0, title: k.toUpperCase() }, task ? { task } : {}, more || {});

test('a running timer, then what its arrows lead to', () => {
  const feed = {
    tasks: [
      T('a', { dur: 1500, state: 'running', endsAt: NOW + 10 * MIN }),
      T('b', { dur: 1200, state: 'idle' }),
      T('c', { dur: 600, state: 'paused', left: 300 }),
      T('d', { dur: 900, state: 'idle' }),
    ],
    links: [{ f: 'a', t: 'b' }, { f: 'a', t: 'c' }, { f: 'b', t: 'd' }],
  };
  const p = plan(feed, NOW);
  eq(p.running, ['a'], 'one running now');
  eq(p.segments.map(s => [s.k, (s.start - NOW) / MIN, (s.end - NOW) / MIN]),
    [['a', -15, 10], ['c', 10, 15], ['b', 10, 30], ['d', 30, 45]], 'what runs when (starting together: the one ending first first): b whole, c what it had left, d after b');
  eq(p.ends.map(e => [e.k, (e.at - NOW) / MIN, e.next]), [['a', 10, ['b', 'c']], ['c', 15, []], ['b', 30, ['d']], ['d', 45, []]], 'every end and what it starts');
  eq([...p.startAt.entries()].map(([k, at]) => [k, (at - NOW) / MIN]), [['b', 10], ['c', 10], ['d', 30]], 'predicted starts');
});

test('time away: the chain caught up, each step from the real end', () => {
  const feed = {
    tasks: [T('a', { dur: 600, state: 'running', endsAt: NOW - 30 * MIN }), T('b', { dur: 600, state: 'idle' }), T('c', { dur: 3600, state: 'idle' })],
    links: [{ f: 'a', t: 'b' }, { f: 'b', t: 'c' }],
  };
  const p = plan(feed, NOW);
  const by = Object.fromEntries(p.tasks.map(t => [t.k, t]));
  eq([by.a.done, by.a.doneAt], [true, NOW - 30 * MIN], 'a ended half an hour ago');
  eq([by.b.done, by.b.doneAt], [true, NOW - 20 * MIN], 'b ran its 10 minutes from then');
  eq([by.c.task.state, by.c.task.endsAt], ['running', NOW + 40 * MIN], 'c started 20 minutes ago, 40 left');
  eq(p.running, ['c'], 'c is now');
});

test('a done task is never restarted; a loop stops there', () => {
  const feed = {
    tasks: [T('a', { dur: 60, state: 'running', endsAt: NOW + MIN }), T('b', { dur: 60, state: 'idle' })],
    links: [{ f: 'a', t: 'b' }, { f: 'b', t: 'a' }],
  };
  const p = plan(feed, NOW);
  eq(p.ends.map(e => e.k), ['a', 'b'], 'a, b, and not a again');
});

test('a running next task is left alone by a natural end', () => {
  const feed = {
    tasks: [T('a', { dur: 60, state: 'running', endsAt: NOW + MIN }), T('b', { dur: 600, state: 'running', endsAt: NOW + 5 * MIN })],
    links: [{ f: 'a', t: 'b' }],
  };
  const p = plan(feed, NOW);
  eq(p.ends.map(e => [e.k, (e.at - NOW) / MIN, e.next]), [['a', 1, []], ['b', 5, []]], 'b keeps its own end');
});

test('nothing beyond the horizon; deadlines ahead', () => {
  const feed = {
    tasks: [T('a', { dur: 3600 * 20, state: 'running', endsAt: NOW + 20 * 3600000 }), T('b', { dur: 3600 * 20, state: 'idle' }), T('c', { dur: 3600 * 20, state: 'idle' }),
      T('x', null, { card: true, due: NOW + 2 * 3600000 }), T('y', null, { card: true, due: NOW - MIN }), T('z', null, { card: true, due: NOW + MIN, done: true })],
    links: [{ f: 'a', t: 'b' }, { f: 'b', t: 'c' }],
  };
  const p = plan(feed, NOW, { horizon: 48 * 3600000 });
  eq(p.ends.map(e => e.k), ['a', 'b'], 'c would end past two days');
  eq(p.dues.map(d => d.k), ['x'], 'only deadlines still ahead, not done');
});

test('the phone\'s ticks over the feed', () => {
  const feed = {
    tasks: [
      T('a', { dur: 1500, state: 'running', endsAt: NOW + 10 * MIN, carry: true }, { card: true, subs: [{ i: 's1', t: 'Skim' }, { i: 's2', t: 'Notes', ok: true }] }),
      T('b', { dur: 1200, state: 'idle' }),
      T('e', null, { card: true, done: true, doneAt: NOW - 5 * MIN }),
    ],
    links: [{ f: 'a', t: 'b' }],
  };
  const ticks = [
    { id: 't1', k: 'a', at: NOW - 2 * MIN, sub: 's1', ok: true },
    { id: 't2', k: 'a', at: NOW - 2 * MIN, sub: 's2', ok: false },
    { id: 't3', k: 'a', at: NOW - MIN, done: true },
    { id: 't4', k: 'e', at: NOW - MIN, done: false },
    { id: 't5', k: 'gone', at: NOW, done: true },
  ];
  const p = plan(feed, NOW, { ticks });
  const by = Object.fromEntries(p.tasks.map(t => [t.k, t]));
  eq(by.a.subs, [{ i: 's1', t: 'Skim', ok: true }, { i: 's2', t: 'Notes' }], 'steps set as ticked');
  eq([by.a.done, by.a.doneAt, by.a.task.state], [true, NOW - MIN, 'done'], 'done at the tick\'s time');
  eq([by.b.task.state, by.b.task.endsAt, by.b.task.bonus], ['running', NOW - MIN + (1200 + 660) * 1000, 660], 'b started then, with the 11 minutes a did not use');
  eq([by.e.done, by.e.task], [false, undefined], 'undone');
  eq(feed.tasks[0].done, undefined, 'the feed itself is not changed');
});

test('a tick after time away catches the chain up first', () => {
  const tasks = [T('a', { dur: 60, state: 'running', endsAt: NOW - 10 * MIN }), T('b', { dur: 3600, state: 'idle', carry: true }), T('c', { dur: 600, state: 'idle' })];
  const links = [{ f: 'a', t: 'b' }, { f: 'b', t: 'c' }];
  overlay(tasks, links, [{ id: 'x', k: 'b', at: NOW - 5 * MIN, done: true }]);
  const by = Object.fromEntries(tasks.map(t => [t.k, t]));
  eq([by.a.done, by.b.done, by.b.doneAt], [true, true, NOW - 5 * MIN], 'a ended, b ran, then was done on the phone');
  eq([by.c.task.state, by.c.task.endsAt, by.c.task.bonus], ['running', NOW - 5 * MIN + (600 + 3300) * 1000, 3300], 'c got b\'s 55 unused minutes');
});

test('the lists and today\'s tally', () => {
  const feed = {
    tasks: [
      T('run', { dur: 600, state: 'running', endsAt: NOW + 5 * MIN }),
      T('next', { dur: 600, state: 'idle' }),
      T('late', null, { card: true, due: NOW - 3600000 }),
      T('soon', null, { card: true, due: NOW + 3600000 }),
      T('held', { dur: 600, state: 'paused', left: 120 }),
      T('loose', null, { card: true, pri: 2 }),
      T('alpha', null, { card: true }),
      T('cleared', null, { card: true, done: true, doneAt: NOW - 3600000 }),
      T('yesterday', null, { card: true, done: true, doneAt: NOW - 20 * 3600000 }),
    ],
    links: [{ f: 'run', t: 'next' }],
  };
  const p = plan(feed, NOW);
  const s = sections(p, NOW);
  eq(s.now.map(t => t.k), ['run'], 'now');
  eq(s.next.map(x => [x.t.k, (x.at - NOW) / MIN]), [['next', 5]], 'up next with its start');
  eq(s.due.map(t => t.k), ['late', 'soon'], 'deadlines, overdue first');
  eq(s.paused.map(t => t.k), ['held'], 'paused');
  eq(s.other.map(t => t.k), ['loose', 'alpha'], 'the rest: priority, then name');
  eq(s.cleared.map(t => t.k), ['cleared'], 'cleared since midnight only');
  eq(tally(p, NOW), { cleared: 1, total: 8 }, 'one cleared of eight today (seven open; yesterday\'s not counted)');
});

test('words: 12-hour clock, digits, spans, days', () => {
  eq(clock(new Date(2026, 0, 1, 0, 5).getTime()), '12:05 AM', 'midnight');
  eq(clock(new Date(2026, 0, 1, 12, 0).getTime()), '12:00 PM', 'noon');
  eq(clock(new Date(2026, 0, 1, 17, 30).getTime()), '5:30 PM', 'evening');
  eq([digits(65), digits(3725), digits(0.2)], ['1:05', '1:02:05', '0:01'], 'countdown digits round up');
  eq([span(30000), span(12 * MIN), span(125 * MIN), span(3 * 86400000 + 4 * 3600000)], ['30s', '12m', '2h 05m', '3d 4h'], 'spans');
  eq(when(NOW + 3 * 3600000, NOW), 'Today 5:00 PM', 'today');
  eq(when(new Date(2026, 11, 13, 9).getTime(), NOW), 'Tomorrow 9:00 AM', 'tomorrow');
  eq(when(new Date(2026, 11, 15, 9).getTime(), NOW), 'Tue 9:00 AM', 'this week');
  eq(when(new Date(2026, 11, 30, 9).getTime(), NOW), 'Dec 30, 9:00 AM', 'later');
});

/* ── Agreement with StudySession Pro's own engine ───────────────── */
const SSP = path.join(HERE, '..', '..', 'studysession-pro');
const haveSSP = fs.existsSync(path.join(SSP, 'js', 'phone-feed.js'));
if (!haveSSP) console.log('skip agreement with StudySession Pro (its folder is not next to this one)');
else test('agrees with StudySession Pro\'s engine on 400 random chains', () => {
  let clockNow = NOW;
  const ctx = vm.createContext({
    console, Map, Set, Math, JSON, String, Number, Object, Array, RegExp, Intl,
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(clockNow); } static now() { return clockNow; } },
    performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout: () => {},
    localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => 'online' },
    document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, body: { dataset: {} } },
    window: { addEventListener() {}, removeEventListener() {} },
    brain: { nodes: [], links: [], versions: [], dirPath: [] }, viz: { activeModule: 'brain' },
  });
  vm.runInContext(`function brainPushUndo() {} function brainSaveCurrentVersion() {} function brainSave() {}
    function brainRenderCanvas() {} function toast() {} function brainTaskChime() {} var _brainCheckPop = null;
    function _brainAllNotes(v) { return (v.nodes || []).map(n => ({ n })); }`, ctx);
  for (const f of ['js/visualization/brain-tasks.js', 'js/visualization/brain-labels.js', 'js/phone-feed.js']) {
    vm.runInContext(fs.readFileSync(path.join(SSP, f), 'utf8'), ctx, { filename: f });
  }
  vm.runInContext('brainTaskPulses = function () {}; _btSchedule = function () {};', ctx);
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let round = 0; round < 400; round++) {
    const n = 2 + Math.floor(rnd() * 7);
    const nodes = [];
    for (let i = 0; i < n; i++) {
      const dur = 60 * (1 + Math.floor(rnd() * 30));
      const r = rnd();
      let task;
      if (r < 0.35) task = { dur, state: 'idle' };
      else if (r < 0.6) task = { dur, state: 'running', endsAt: NOW - 40 * MIN + Math.floor(rnd() * 90) * MIN, startedAt: NOW - 50 * MIN };
      else if (r < 0.75) task = { dur, state: 'paused', left: Math.floor(rnd() * dur) + 1 };
      else if (r < 0.85) task = { dur, state: 'done', doneAt: NOW - 3 * MIN };
      if (task && rnd() < 0.4) task.carry = true;
      const node = { id: 'n' + i, todo: { title: 'T' + i } };
      if (task) node.task = task;
      if (task && task.state === 'done') { node.checked = true; node.checkedAt = NOW - 3 * MIN; }
      nodes.push(node);
    }
    const links = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j && rnd() < 0.25) links.push({ from: 'n' + i, to: 'n' + j });
    ctx.__brain = JSON.stringify({ id: 'v', name: 'C', nodes, links });
    clockNow = NOW;
    vm.runInContext(`brain.versions = [JSON.parse(__brain)]; brain.nodes = []; brain.links = [];`, ctx);
    const feed = JSON.parse(JSON.stringify(vm.runInContext('phoneFeedBuild(Date.now())', ctx)));
    // Later on: the PC's engine fires everything due by then; the phone plans from the old feed.
    const later = NOW + Math.floor(rnd() * 120) * MIN;
    clockNow = later;
    vm.runInContext('_btFire()', ctx);
    const pc = JSON.parse(JSON.stringify(vm.runInContext('brain.versions[0].nodes', ctx)));
    const phone = plan(feed, later).tasks;
    for (const node of pc) {
      const t = phone.find(x => x.k === 'v||' + node.id);
      const want = { done: !!node.checked, state: node.task ? node.task.state : null, endsAt: node.task && node.task.state === 'running' ? node.task.endsAt : null, bonus: node.task && node.task.bonus || 0 };
      const got = { done: !!t.done, state: t.task ? t.task.state : null, endsAt: t.task && t.task.state === 'running' ? t.task.endsAt : null, bonus: t.task && t.task.bonus || 0 };
      eq(got, want, 'round ' + round + ', ' + node.id);
    }
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
