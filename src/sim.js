/* ============================================================
   SIM.JS — the task chain, worked out on the phone
   ------------------------------------------------------------
   The same rule as StudySession Pro's brain-tasks.js, so the phone and the
   PC agree without talking:
   - a running timer is over at its endsAt: the task is done then, and every
     task an arrow leads to that is not done starts, timed from that end;
     an idle one runs its whole time, a paused one what it had left, one
     already running is left alone (a natural end hands no time on);
   - a task done by hand while its timer ran hands the time it did not use
     to the tasks its arrows lead to, if its "leftover time" (carry) is on;
   - a time range linked to a task starts it when the day reaches the range's
     start (brain-time.js "Starting on time"), timed from that start: an idle
     timer that is not done starts; one with a task still running or paused
     behind it waits for that task's end; anything else only marks the start
     as dealt with (rng[].x). A range never dealt with (x missing) counts
     from its latest start: on now it starts the task, over it is only marked.
     Missed starts are played back in time order, 8 days at most.
   Ends and range starts run oldest first, an end before a start at the same
   moment, starts at the same moment by task key.
   Nothing here touches the page: plan() takes the feed and a time and
   returns where every task stands, what runs when, and every alert.
   ============================================================ */

const DAY = 86400000;
const REPLAY = 8 * DAY;   // brain-time.js BRAIN_TIME_REPLAY_MS

/** The task in a new state, keeping what a timer carries from run to run (brain-tasks.js _btTask). */
export function keep(old, state, extra) {
  const t = { dur: old.dur, state };
  if (old.startedAt) t.startedAt = old.startedAt;
  if (old.carry) t.carry = true;
  if (old.bonus > 0 && (state === 'running' || state === 'paused')) t.bonus = old.bonus;
  return Object.assign(t, extra || {});
}

/** The whole length of this run in seconds: its own time plus any handed on. */
export function total(task) {
  if (!task) return 0;
  return task.dur + ((task.state === 'running' || task.state === 'paused') && task.bonus > 0 ? task.bonus : 0);
}

/** Seconds left at `now`. */
export function left(task, now) {
  if (!task) return 0;
  if (task.state === 'running') return Math.max(0, (task.endsAt - now) / 1000);
  if (task.state === 'paused') return Math.max(0, task.left || 0);
  if (task.state === 'done') return 0;
  return task.dur;
}

function index(tasks, links) {
  const byKey = new Map(tasks.map(t => [t.k, t]));
  const out = new Map(), inc = new Map();
  (links || []).forEach(l => {
    if (!byKey.has(l.f) || !byKey.has(l.t)) return;
    if (!out.has(l.f)) out.set(l.f, []);
    out.get(l.f).push(l.t);
    if (!inc.has(l.t)) inc.set(l.t, []);
    inc.get(l.t).push(l.f);
  });
  return { byKey, out, inc };
}

/* ── Time ranges (brain-time.js) ──────────────────────────────── */

/** Minutes from a range's start to its end; past midnight wraps. */
export function rangeLen(r) { return (((r.t - r.f) % 1440) + 1440) % 1440; }

/** Epoch ms of minute `from` on the day `days` after the day of `ms` (local time). */
function startOn(ms, days, from) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 0, from).getTime();
}

function lastStart(r, now) {
  for (let b = 0; b <= 2; b++) { const s = startOn(now, -b, r.f); if (s <= now) return s; }
  return null;
}

function nextStart(r, after) {
  for (let a = 0; a <= 2; a++) { const s = startOn(after, a, r.f); if (s > after) return s; }
  return Infinity;
}

/** The next start of this range to deal with: { at, arm } or null (brainTimePending). */
function pending(r, now) {
  if (!rangeLen(r)) return null;
  if (r.x == null) {
    const at = lastStart(r, now);
    return at == null ? null : { at, arm: at + rangeLen(r) * 60000 <= now };
  }
  return { at: nextStart(r, Math.max(r.x, now - REPLAY)), arm: false };
}

/** Is a task with an arrow into t still going (running or paused)? */
function behind(g, t) {
  return (g.inc.get(t.k) || []).some(k => {
    const a = g.byKey.get(k);
    return !!(a && a !== t && a.task && (a.task.state === 'running' || a.task.state === 'paused'));
  });
}

/**
 * The next thing to happen by `limit`: { kind: 'end', at, t } or
 * { kind: 'range', at, t, r, act } (act 'start' | 'spend' | 'arm'; a start
 * that has to wait is not one), or null. An end wins a tie.
 */
function nextEvent(g, tasks, now, limit) {
  let end = null, rng = null;
  for (const t of tasks) {
    const tk = t.task;
    if (tk && tk.state === 'running' && tk.endsAt <= limit && (!end || tk.endsAt < end.task.endsAt)) end = t;
  }
  for (const t of tasks) {
    if (!t.rng || !t.task || !(t.task.dur > 0)) continue;
    for (const r of t.rng) {
      const p = pending(r, now);
      if (!p || p.at > limit) continue;
      const act = p.arm ? 'arm' : (t.task.state === 'idle' && !t.done ? (behind(g, t) ? 'wait' : 'start') : 'spend');
      if (act === 'wait') continue;
      if (!rng || p.at < rng.at || (p.at === rng.at && t.k < rng.t.k)) rng = { at: p.at, t, r, act };
    }
  }
  if (end && (!rng || end.task.endsAt <= rng.at)) return { kind: 'end', at: end.task.endsAt, t: end };
  return rng ? Object.assign({ kind: 'range' }, rng) : null;
}

/** A range's start: marked as dealt with, and its task started from then if it was to start. */
function fireRange(ev) {
  ev.r.x = ev.at;
  if (ev.act !== 'start') return false;
  ev.t.task = keep(ev.t.task, 'running', { endsAt: ev.at + ev.t.task.dur * 1000, startedAt: ev.at });
  return true;
}

/** Everything due by `limit`, oldest first (brain-tasks.js _btCatchUp). */
function catchUp(g, tasks, now, limit) {
  for (let guard = 0, e; guard < 5000 && (e = nextEvent(g, tasks, now, limit)); guard++) {
    if (e.kind === 'end') finish(g, e.t, e.at); else fireRange(e);
  }
}

/** Start what t's arrows lead to, at endAt, with `bonus` seconds on top (brain-tasks.js _btStartNext). */
function startNext(g, t, endAt, bonus) {
  const started = [];
  const extra = bonus > 0 ? Math.round(bonus) : 0;
  (g.out.get(t.k) || []).forEach(k => {
    const m = g.byKey.get(k);
    if (!m || !m.task || m.task.state === 'done') return;
    if (m.task.state === 'running') {
      if (!extra) return;
      m.task = keep(m.task, 'running', { endsAt: m.task.endsAt + extra * 1000, bonus: (m.task.bonus || 0) + extra });
      started.push({ k, more: true });
      return;
    }
    const l = m.task.state === 'paused' && m.task.left > 0 ? m.task.left : m.task.dur;
    const had = m.task.state === 'paused' && m.task.bonus > 0 ? m.task.bonus : 0;
    const add = { endsAt: endAt + (l + extra) * 1000, startedAt: m.task.startedAt || endAt };
    if (had + extra) add.bonus = had + extra;
    m.task = keep(m.task, 'running', add);
    started.push({ k });
  });
  return started;
}

/** A timer's natural end. */
function finish(g, t, endAt) {
  t.task = keep(t.task, 'done', { doneAt: endAt });
  t.done = true;
  t.doneAt = endAt;
  return startNext(g, t, endAt, 0);
}

/** Done by hand at `at` (on the phone): leftover time goes on if carry is on. */
export function doneByHand(g, t, at) {
  if (t.done) return [];
  t.done = true;
  t.doneAt = at;
  delete t.doing;
  if (!t.task || t.task.state === 'done') return [];
  const bonus = t.task.carry ? Math.floor(Math.max(0, t.task.state === 'running' ? (t.task.endsAt - at) / 1000 : t.task.state === 'paused' ? (t.task.left || 0) : 0)) : 0;
  t.task = keep(t.task, 'done', { doneAt: at });
  return startNext(g, t, at, bonus);
}

/** Undone by hand: a done timer is ready to run again. */
function undone(t) {
  t.done = false;
  delete t.doneAt;
  delete t.doing;
  if (t.task && t.task.state === 'done') t.task = keep({ dur: t.task.dur, carry: t.task.carry }, 'idle');
}

function copyTasks(tasks) { return JSON.parse(JSON.stringify(tasks || [])); }

/**
 * Lay the phone's own ticks over the feed, in time order, catching the chain up
 * to each tick first (a task done at 2:10 PM on the phone hands on its time from
 * then). A tick is { id, k, at, sub?, ok?, done? }.
 */
export function overlay(tasks, links, ticks, now) {
  const g = index(tasks, links);
  const at = now == null ? Date.now() : now;
  (ticks || []).slice().sort((a, b) => a.at - b.at).forEach(tk => {
    catchUp(g, tasks, at, Math.min(tk.at, at));
    const t = g.byKey.get(tk.k);
    if (!t) return;
    if (tk.sub != null) {
      const s = (t.subs || []).find(x => x.i === tk.sub);
      if (s) { if (tk.ok) s.ok = true; else delete s.ok; }
    } else if (tk.done === true) doneByHand(g, t, tk.at);
    else if (tk.done === false && t.done) undone(t);
  });
  return tasks;
}

/**
 * Everything the phone shows and announces, at `now`:
 *   tasks     every task as it stands now (the chain caught up)
 *   running   keys of running timers, soonest end first
 *   segments  [{ k, start, end, now? }]: what runs when, now and predicted
 *   ends      [{ at, k, next: [keys] }]: each timer's end, with what it starts
 *   starts    [{ at, k, end }]: a task its time range will start (not one an end starts)
 *   dues      [{ at, k }]: deadlines still ahead
 *   startAt   Map key -> predicted start, for tasks that will start later
 */
export function plan(feed, now, opts) {
  const o = Object.assign({ horizon: 2 * DAY, max: 500, ticks: [] }, opts || {});
  const tasks = copyTasks(feed && feed.tasks);
  const links = (feed && feed.links) || [];
  overlay(tasks, links, o.ticks, now);
  const g = index(tasks, links);
  // Catch up to now: every end and range start that has passed.
  catchUp(g, tasks, now, now);
  const present = copyTasks(tasks);
  const segments = [], ends = [], starts = [], startAt = new Map();
  present.forEach(t => {
    if (t.task && t.task.state === 'running') {
      segments.push({ k: t.k, start: t.task.endsAt - total(t.task) * 1000, end: t.task.endsAt, now: true });
    }
  });
  // Then forward: the same rule, event after event, up to the horizon.
  const limit = now + o.horizon;
  for (let n = 0, e; n < o.max && (e = nextEvent(g, tasks, now, limit)); n++) {
    const at = e.at;
    if (e.kind === 'range') {
      if (!fireRange(e)) continue;
      const k = e.t.k;
      segments.push({ k, start: at, end: e.t.task.endsAt });
      starts.push({ at, k, end: e.t.task.endsAt });
      if (!startAt.has(k)) startAt.set(k, at);
      continue;
    }
    const d = e.t;
    const started = finish(g, d, at);
    ends.push({ at, k: d.k, next: started.filter(s => !s.more).map(s => s.k) });
    started.forEach(s => {
      if (s.more) return;
      const m = g.byKey.get(s.k);
      segments.push({ k: s.k, start: at, end: m.task.endsAt });
      if (!startAt.has(s.k)) startAt.set(s.k, at);
    });
  }
  segments.sort((a, b) => a.start - b.start || a.end - b.end);
  const dues = present.filter(t => !t.done && t.due > now).map(t => ({ at: t.due, k: t.k })).sort((a, b) => a.at - b.at);
  const running = present.filter(t => t.task && t.task.state === 'running').sort((a, b) => a.task.endsAt - b.task.endsAt).map(t => t.k);
  return { tasks: present, running, segments, ends, starts, dues, startAt };
}

/**
 * The phone's lists, in order:
 *   now      running timers (soonest end first)
 *   next     tasks the chain will start, by predicted start
 *   due      not done, not running or coming, with a deadline (overdue first)
 *   paused   paused timers
 *   other    the rest not done (priority, then name)
 *   cleared  done since the start of today, latest first
 */
export function sections(p, now) {
  const by = new Map(p.tasks.map(t => [t.k, t]));
  const used = new Set();
  const take = k => { used.add(k); return by.get(k); };
  const nowList = p.running.map(take);
  const next = [...p.startAt.entries()].filter(([k]) => !used.has(k)).sort((a, b) => a[1] - b[1]).map(([k, at]) => ({ t: take(k), at }));
  const open = p.tasks.filter(t => !t.done && !used.has(t.k));
  const due = open.filter(t => t.due > 0 && !(t.task && t.task.state === 'paused')).sort((a, b) => a.due - b.due);
  due.forEach(t => used.add(t.k));
  const paused = open.filter(t => t.task && t.task.state === 'paused' && !used.has(t.k));
  paused.forEach(t => used.add(t.k));
  const other = open.filter(t => !used.has(t.k)).sort((a, b) => ((b.pri || 0) - (a.pri || 0)) || String(a.title).localeCompare(String(b.title)));
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const cleared = p.tasks.filter(t => t.done && (t.doneAt || 0) >= dayStart.getTime()).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  return { now: nowList, next, due, paused, other, cleared };
}

/** Today's tally: cleared today out of cleared today plus everything still open. */
export function tally(p, now) {
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const cleared = p.tasks.filter(t => t.done && (t.doneAt || 0) >= dayStart.getTime()).length;
  const open = p.tasks.filter(t => !t.done).length;
  return { cleared, total: cleared + open };
}

/* ── Words ─────────────────────────────────────────────────────── */

/** 2:05 PM */
export function clock(ms) {
  const d = new Date(ms);
  let h = d.getHours();
  const m = d.getMinutes(), pm = h >= 12;
  h = h % 12 || 12;
  return h + ':' + String(m).padStart(2, '0') + ' ' + (pm ? 'PM' : 'AM');
}

/** 1:05:09 / 4:07 */
export function digits(secs) {
  const s = Math.max(0, Math.ceil(secs));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = n => String(n).padStart(2, '0');
  return h ? h + ':' + two(m) + ':' + two(r) : m + ':' + two(r);
}

/** 45s / 12m / 2h 05m / 3d 4h */
export function span(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60);
  if (h < 48) return h + 'h ' + String(m % 60).padStart(2, '0') + 'm';
  return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
}

/** "Today 5:00 PM", "Tomorrow 9:00 AM", "Mon 9:00 AM", "Dec 30, 9:00 AM". */
export function when(ms, now) {
  const a = new Date(now); a.setHours(0, 0, 0, 0);
  const b = new Date(ms); b.setHours(0, 0, 0, 0);
  const days = Math.round((b - a) / DAY);
  const c = clock(ms);
  if (days === 0) return 'Today ' + c;
  if (days === 1) return 'Tomorrow ' + c;
  if (days === -1) return 'Yesterday ' + c;
  if (days > 1 && days < 7) return new Date(ms).toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + c;
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + c;
}
