/* Tests for src/sim.js, the task chain worked out on the phone.
   - the rule: a natural end starts what the arrows lead to (idle: whole
     time, paused: what was left, running: untouched), timed from the end;
   - catching up after time away; the forecast; alerts; deadlines;
   - the phone's own ticks laid over the feed (steps, done with leftover
     time handed on from the tick's time, undone);
   - the lists and today's tally; the words (12-hour clock);
   - time ranges: a task starts at its range's start (from then; never seen
     and over: only marked; behind a task still going: it waits), missed
     starts played back in order, the forecast and its alerts;
   - AGREEMENT with StudySession Pro itself: when its folder sits next to
     this one, its real engine (brain-tasks.js, brain-time.js) and feed
     (phone-feed.js) run on random chains, with and without time ranges and
     phone ticks, and must leave every task (and range mark) exactly as plan() does.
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

/* ── Time ranges ───────────────────────────────────────────────── */
const AT = (h, m, day) => new Date(2026, 11, day || 12, h, m).getTime();
const M = (h, m) => h * 60 + m;
function dayFeed(marks) {
  const x = marks || {};
  const rng = (k, f, t) => (x[k] != null ? [{ f, t, x: x[k] }] : [{ f, t }]);
  return {
    tasks: [
      { k: 'clean', title: 'Clean', task: { dur: 1200, state: 'idle' }, rng: rng('clean', M(15, 0), M(15, 20)) },
      { k: 'bath', title: 'Bath', task: { dur: 1200, state: 'idle' }, rng: rng('bath', M(15, 20), M(15, 40)) },
      { k: 'check', title: 'Check', task: { dur: 1200, state: 'idle' }, rng: rng('check', M(15, 40), M(16, 0)) },
    ],
    links: [{ f: 'clean', t: 'bath' }, { f: 'bath', t: 'check' }],
  };
}
const by = (p, k) => p.tasks.find(t => t.k === k);
const YDAY = { clean: AT(15, 0, 11), bath: AT(15, 20, 11), check: AT(15, 40, 11) };

test('a range starts its task at its start, and the chain goes on', () => {
  const p = plan(dayFeed(YDAY), AT(14, 0));
  eq(p.starts, [{ at: AT(15, 0), k: 'clean', end: AT(15, 20) }], 'only clean is started by its range; the rest by the arrows');
  eq(p.startAt.get('clean'), AT(15, 0), 'clean at 3:00 PM');
  eq(p.startAt.get('bath'), AT(15, 20), 'bath at 3:20 PM');
  eq(p.ends.map(e => [e.at, e.k, e.next]), [[AT(15, 20), 'clean', ['bath']], [AT(15, 40), 'bath', ['check']], [AT(16, 0), 'check', []]], 'ends');
  const q = plan(dayFeed(YDAY), AT(15, 5));
  eq(q.running, ['clean'], 'at 3:05 PM clean runs');
  eq(by(q, 'clean').task.endsAt, AT(15, 20), 'to 3:20 PM');
});

test('with the PC off all afternoon: played back in order', () => {
  const p = plan(dayFeed(YDAY), AT(15, 47));
  eq(['clean', 'bath', 'check'].map(k => by(p, k).task.state), ['done', 'done', 'running'], 'states');
  eq(by(p, 'bath').doneAt, AT(15, 40), 'bath done at 3:40 PM');
  eq(by(p, 'check').task.endsAt, AT(16, 0), 'check to 4:00 PM');
  eq(by(p, 'bath').rng[0].x, AT(15, 20), 'bath\'s range marked');
});

test('a range never seen: on now it starts, over already it is only marked', () => {
  const p = plan(dayFeed(), AT(15, 47));
  eq(['clean', 'bath', 'check'].map(k => by(p, k).task.state), ['idle', 'idle', 'running'], 'states');
  eq(by(p, 'check').task.endsAt, AT(16, 0), 'check with 13 minutes left');
  eq(by(p, 'clean').rng[0].x, AT(15, 0), 'clean\'s marked');
});

test('a range waits behind a task still going', () => {
  const f = dayFeed(YDAY);
  f.tasks[0].task = { dur: 1200, state: 'running', endsAt: AT(15, 25), startedAt: AT(15, 5) };
  f.tasks[0].rng[0].x = AT(15, 0);
  const p = plan(f, AT(15, 22));
  eq(by(p, 'bath').task.state, 'idle', 'bath waits');
  eq(by(p, 'bath').rng[0].x, AT(15, 20, 11), 'not marked yet');
  eq(p.startAt.get('bath'), AT(15, 25), 'clean\'s end will start it');
  eq(p.starts.length, 0, 'no range start alert for it');
});

test('a phone tick is played in at its own time', () => {
  const p = plan(dayFeed(YDAY), AT(15, 47), { ticks: [{ id: 't', k: 'clean', at: AT(15, 10), done: true }] });
  eq(by(p, 'clean').doneAt, AT(15, 10), 'clean done at 3:10 PM');
  eq(by(p, 'bath').doneAt, AT(15, 30), 'bath from 3:10 to 3:30 PM');
  eq(by(p, 'check').task.endsAt, AT(15, 50), 'check from 3:30 PM');
});

test('missed starts are played back 8 days at most', () => {
  const f = dayFeed({ clean: AT(15, 0, 1) });
  f.tasks = [f.tasks[0]]; f.links = [];
  const p = plan(f, AT(14, 0));
  eq(by(p, 'clean').doneAt, AT(15, 20, 4), 'from Dec 4, 3:00 PM (8 days before Dec 12, 2:00 PM)');
});

test('tomorrow: a done task is not started again, an idle one is', () => {
  const f = dayFeed(YDAY);
  f.tasks[0].done = true; f.tasks[0].task = { dur: 1200, state: 'done', doneAt: AT(15, 20) }; f.tasks[0].rng[0].x = AT(15, 0);
  f.tasks[1].done = true; f.tasks[1].task = { dur: 1200, state: 'done', doneAt: AT(15, 40) }; f.tasks[1].rng[0].x = AT(15, 20);
  f.tasks[2].rng[0].x = AT(15, 40);
  const p = plan(f, AT(16, 30));
  eq(p.starts.map(s => [s.at, s.k]), [[AT(15, 40, 13), 'check']], 'only check, tomorrow 3:40 PM');
});

/* ── Agreement with StudySession Pro's own engine ───────────────── */
const SSP = path.join(HERE, '..', '..', 'studysession-pro');
const haveSSP = fs.existsSync(path.join(SSP, 'js', 'phone-feed.js'));
/** StudySession Pro's own engine and feed in a vm, on a clock of our choosing. */
function pcEngine() {
  const pc = { now: NOW };
  const ctx = vm.createContext({
    console, Map, Set, Math, JSON, String, Number, Object, Array, RegExp, Intl,
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(pc.now); } static now() { return pc.now; } },
    performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout: () => {},
    localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => 'online' },
    document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, body: { dataset: {} } },
    window: { addEventListener() {}, removeEventListener() {} },
    brain: { nodes: [], links: [], versions: [], dirPath: [] }, viz: { activeModule: 'brain' },
  });
  vm.runInContext(`function brainPushUndo() {} function brainSaveCurrentVersion() {} function brainSave() {}
    function brainRenderCanvas() {} function toast() {} function brainTaskChime() {} var _brainCheckPop = null;
    function _brainAllNotes(v) { return (v.nodes || []).map(n => ({ n })); }`, ctx);
  for (const f of ['js/visualization/brain-time.js', 'js/visualization/brain-tasks.js', 'js/visualization/brain-labels.js', 'js/phone-feed.js']) {
    vm.runInContext(fs.readFileSync(path.join(SSP, f), 'utf8'), ctx, { filename: f });
  }
  vm.runInContext('brainTaskPulses = function () {}; _btSchedule = function () {};', ctx);
  pc.ctx = ctx;
  return pc;
}

if (!haveSSP) console.log('skip agreement with StudySession Pro (its folder is not next to this one)');
else test('agrees with StudySession Pro\'s engine on 400 random chains', () => {
  const pc = pcEngine(), ctx = pc.ctx;
  let clockNow = NOW;
  Object.defineProperty(pc, 'now', { get: () => clockNow });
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

if (haveSSP) test('agrees with StudySession Pro\'s engine on 400 random days with time ranges and phone ticks', () => {
  const pc = pcEngine(), ctx = pc.ctx;
  let seed = 11;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  for (let round = 0; round < 400; round++) {
    const n = 2 + Math.floor(rnd() * 5);
    const nodes = [], links = [];
    for (let i = 0; i < n; i++) {
      const dur = 60 * (5 + Math.floor(rnd() * 40));
      const r = rnd();
      let task = { dur, state: 'idle' };
      if (r < 0.15) task = { dur, state: 'running', endsAt: NOW + Math.floor(rnd() * 60) * MIN, startedAt: NOW - 10 * MIN };
      else if (r < 0.25) task = { dur, state: 'paused', left: Math.floor(rnd() * dur) + 1 };
      else if (r < 0.32) task = { dur, state: 'done', doneAt: NOW - 3 * MIN };
      if (rnd() < 0.3) task.carry = true;
      const node = { id: 'n' + i, todo: { title: 'T' + i }, task };
      if (task.state === 'done' || rnd() < 0.05) { node.checked = true; node.checkedAt = NOW - 3 * MIN; }
      nodes.push(node);
    }
    const clocks = 1 + Math.floor(rnd() * 4);
    for (let j = 0; j < clocks; j++) {
      const from = (14 * 60 - 120 + Math.floor(rnd() * 72) * 5 + 1440) % 1440;   // 12:00 PM to 6:00 PM, by 5 minutes
      const time = { from, to: (from + 5 * (1 + Math.floor(rnd() * 12))) % 1440 };
      const target = 'n' + Math.floor(rnd() * n);
      const seen = rnd();
      if (seen < 0.08) time.fired = { [target]: new Date(2026, 10, 30, 0, from).getTime() };          // 12 days ago: 8 days played back
      else if (seen < 0.45) time.fired = { [target]: new Date(2026, 11, 11, 0, from).getTime() };     // dealt with yesterday
      else if (seen < 0.6 && new Date(2026, 11, 12, 0, from).getTime() <= NOW) time.fired = { [target]: new Date(2026, 11, 12, 0, from).getTime() };   // today, already
      nodes.push({ id: 'k' + j, time });
      links.push(rnd() < 0.8 ? { id: 'lk' + j, from: 'k' + j, to: target } : { id: 'lk' + j, from: target, to: 'k' + j });
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j && rnd() < 0.22) links.push({ id: 'a' + i + '_' + j, from: 'n' + i, to: 'n' + j });
    ctx.__brain = JSON.stringify({ id: 'v', name: 'C', nodes, links });
    pc.now = NOW;
    vm.runInContext('brain.versions = [JSON.parse(__brain)]; brain.nodes = []; brain.links = [];', ctx);
    const feed = JSON.parse(JSON.stringify(vm.runInContext('phoneFeedBuild(Date.now())', ctx)));
    const later = NOW + Math.floor(rnd() * (rnd() < 0.2 ? 1500 : 300)) * MIN;
    // Sometimes a task is marked done on the phone between the two.
    const ticks = [];
    if (rnd() < 0.4) ticks.push({ id: 'tk' + round, k: 'v||' + pick(nodes.filter(x => x.task)).id, at: NOW + Math.floor(rnd() * (later - NOW) / MIN) * MIN, done: true });
    pc.now = later;
    ctx.__ticks = JSON.stringify(ticks);
    vm.runInContext('if (JSON.parse(__ticks).length) phoneInboxRun(JSON.parse(__ticks), Date.now()); _btFire();', ctx);
    const pcNodes = JSON.parse(JSON.stringify(vm.runInContext('brain.versions[0].nodes', ctx)));
    const phone = plan(feed, later, { ticks }).tasks;
    for (const node of pcNodes.filter(x => x.task)) {
      const t = phone.find(x => x.k === 'v||' + node.id);
      const marks = pcNodes.filter(c => c.time && links.some(l => (l.from === c.id && l.to === node.id) || (l.to === c.id && l.from === node.id)));
      const want = { done: !!node.checked, state: node.task.state, endsAt: node.task.state === 'running' ? node.task.endsAt : null, doneAt: node.task.doneAt || null, bonus: node.task.bonus || 0 };
      const got = { done: !!t.done, state: t.task.state, endsAt: t.task.state === 'running' ? t.task.endsAt : null, doneAt: t.task.doneAt || null, bonus: t.task.bonus || 0 };
      eq(got, want, 'round ' + round + ', ' + node.id);
      const pcX = [...new Set(marks.map(c => c.id))].map(id => { const c = pcNodes.find(x => x.id === id); return (c.time.fired && c.time.fired[node.id]) || null; });
      const phX = (t.rng || []).map(r => r.x || null);
      eq(phX, pcX, 'round ' + round + ', ' + node.id + ' range marks');
    }
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
