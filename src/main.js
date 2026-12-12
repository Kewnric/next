/* ============================================================
   MAIN.JS — Next: your StudySession Pro tasks on your phone
   ------------------------------------------------------------
   Paints at once from the copy kept on the phone, then follows the
   account's feed live. The chain (what runs now, what comes next, every
   alert) is worked out here from the feed and the clock (sim.js), so
   countdowns run offline and with the PC off. Ticking a step or marking
   a task done is shown at once, kept on the phone and sent to the PC,
   which applies it the next time StudySession Pro is open there.
   ============================================================ */
import { plan, sections, tally, clock, digits, span, when, total } from './sim.js';
import { isNative, alertStatus, askAlerts, openExactAlarmSettings, openAppSettings, scheduleAlerts, setNowCard, onLink, onResume, onBack, openInBrowser, closeBrowser } from './native.js';
import { makeKeys, unseal, nonce } from './handoff.js';
import { chime, unlockAudio } from './sound.js';
import { demoFeed } from './demo.js';

const VERSION = typeof __VERSION__ !== 'undefined' ? __VERSION__ : 'dev';
const LINK_URL = 'https://kewnric.github.io/next/link.html';
const REPO = 'Kewnric/next';
const HORIZON = 2 * 86400000;
const SCENES = [
  ['off', 'Off (saves battery)'],
  ['blue-gate', 'Blue Gate'], ['system-alert', 'System Alert'], ['shadow-legion', 'Shadow Legion'], ['crimson-rift', 'Crimson Rift'], ['abyssal-aura', 'Abyssal Aura'],
  ['skyward-isles', 'Skyward Isles'], ['data-dive', 'Data Dive'], ['blade-arts', 'Blade Arts'], ['shard-fall', 'Shard Fall'], ['aurora-wings', 'Aurora Wings'],
  ['crystal-sanctum', 'Crystal Sanctum'], ['spirit-stream', 'Spirit Stream'], ['summoning-rite', 'Summoning Rite'], ['sky-voyage', 'Sky Voyage'], ['starfall', 'Starfall'],
];
const PREFS = { card: true, endAlerts: true, dueAlerts: true, dueEarly: 15, sound: true, vibrate: true, scene: 'blue-gate', showCleared: true, asked: false };

/* ── Little helpers ────────────────────────────────────────────── */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* full: fine */ } };
const two = n => String(n).padStart(2, '0');

const ICON = {
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  check: '<svg class="sy-chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3zM12 10v4M12 17v.5"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};

/* ── State ─────────────────────────────────────────────────────── */
const kept = load('next.kept') || {};          // { uid, feed, ticks }
const S = {
  screen: 'boot',
  user: null,
  uid: kept.uid || null,
  demo: false,
  feed: kept.feed || null,
  fromCache: true,
  ticks: kept.ticks || [],
  inbox: new Set(),
  prefs: Object.assign({}, PREFS, load('next.prefs') || {}),
  plan: null, sec: null, boundary: Infinity,
  sheet: null,                                   // { kind: 'task', k } | { kind: 'settings' } | { kind: 'ask' }
  alerts: null,
  update: null,
  busy: false, err: '',
  shown: '',                                     // the last painted screen, for entrance animations
  sig: '',
  seenRun: null, seenDue: new Set(), dueReady: false,
};
let cloud = null;                                // cloud.js, loaded after the first paint
let stopFeed = null, stopInbox = null;

function keep() { if (!S.demo) save('next.kept', { uid: S.uid, feed: S.feed, ticks: S.ticks }); }
function setPref(k, v) { S.prefs[k] = v; save('next.prefs', S.prefs); }

/* ── The plan ──────────────────────────────────────────────────── */

/** Ticks stay until the PC has caught up: still in its inbox, or newer than the feed. */
function pruneTicks() {
  const fAt = (S.feed && S.feed.at) || 0;
  const weekAgo = Date.now() - 7 * 86400000;
  S.ticks = S.ticks.filter(t => t.at > weekAgo && (t.at > fAt || S.inbox.has(t.id)));
}

function recompute(reason) {
  const now = Date.now();
  pruneTicks();
  const feed = S.feed || { tasks: [], links: [], canvases: [] };
  S.plan = plan(feed, now, { ticks: S.ticks, horizon: HORIZON });
  S.sec = sections(S.plan, now);
  let b = Infinity;
  const near = t => { if (t > now && t < b) b = t; };
  S.plan.segments.forEach(s => { near(s.start); near(s.end); });
  S.plan.dues.forEach(d => { near(d.at); });
  S.plan.tasks.forEach(t => { if (!t.done && t.due) near(t.due); });
  near(new Date(now).setHours(24, 0, 0, 0));    // midnight: "Cleared today" starts over
  S.boundary = b;
  announce(now, reason);
  render();
  syncNative();
}

/** While open: a timer that just ended, one that just started, a deadline that just came. */
function announce(now, reason) {
  const run = new Set(S.plan.running);
  const by = new Map(S.plan.tasks.map(t => [t.k, t]));
  if (S.seenRun && S.screen === 'main' && reason !== 'feed') {
    const ended = [...S.seenRun].filter(k => !run.has(k) && by.get(k) && by.get(k).done && now - (by.get(k).doneAt || 0) < 90000);
    const began = [...run].filter(k => !S.seenRun.has(k));
    if (ended.length) {
      const t = by.get(ended[0]);
      const nx = began.length ? by.get(began[0]) : null;
      questComplete(t.title, nx ? nx.title : '');
    } else if (began.length) {
      if (S.prefs.sound) chime('arrived');
    }
  }
  S.seenRun = run;
  // A deadline passing while the app is open: once. Ones already past when it opened are not announced.
  S.plan.tasks.forEach(t => {
    if (t.done || !t.due || t.due > now) return;
    const id = t.k + '@' + t.due;
    if (S.seenDue.has(id)) return;
    S.seenDue.add(id);
    if (S.dueReady && S.screen === 'main' && now - t.due < 90000) {
      toast('Deadline: ' + t.title, 'warn');
      if (S.prefs.sound) chime('notice');
      buzz([80, 60, 80]);
    }
  });
  if (S.screen === 'main') S.dueReady = true;
}

/* ── The phone's own alerts (Android) ──────────────────────────── */
function syncNative() {
  if (!isNative || S.screen !== 'main') return;
  const p = S.plan, by = new Map(p.tasks.map(t => [t.k, t]));
  const name = k => (by.get(k) || {}).title || 'Task';
  const list = [];
  if (S.prefs.endAlerts) p.ends.forEach(e => {
    const nx = e.next.map(name);
    const dur = e.next.length ? (by.get(e.next[0]) || {}).task : null;
    list.push({
      at: e.at,
      title: 'Quest complete · ' + name(e.k),
      body: nx.length ? 'Next: ' + nx[0] + (nx.length > 1 ? ' (+' + (nx.length - 1) + ')' : '') + (dur ? ' · ' + span(total(dur) * 1000) : '') : 'That was the last one in the chain.',
    });
  });
  // A time range starting its task (with the PC off too): what starts, and until when.
  if (S.prefs.endAlerts) p.starts.forEach(st => {
    list.push({ at: st.at, title: 'Quest start · ' + name(st.k), body: 'Its time has come. Until ' + clock(st.end) + ' (' + span(st.end - st.at) + ').' });
  });
  if (S.prefs.dueAlerts) p.dues.forEach(d => {
    list.push({ at: d.at, title: 'Deadline · ' + name(d.k), body: 'Due now (' + clock(d.at) + ').' });
    if (S.prefs.dueEarly > 0) list.push({ at: d.at - S.prefs.dueEarly * 60000, title: 'Due in ' + S.prefs.dueEarly + ' min · ' + name(d.k), body: 'Due at ' + clock(d.at) + '.' });
  });
  scheduleAlerts(list);
  if (!S.prefs.card) { setNowCard([]); return; }
  const follow = new Map();
  p.ends.forEach(e => { if (e.next.length) follow.set(e.k + '@' + e.at, e.next[0]); });
  setNowCard(p.segments.filter(s => s.end > Date.now()).slice(0, 60).map(s => {
    const nx = follow.get(s.k + '@' + s.end);
    return { title: name(s.k), text: nx ? 'Next: ' + name(nx) + ' at ' + clock(s.end) : 'Ends ' + clock(s.end) + ' · last in the chain', start: s.start, end: s.end };
  }));
}

/* ── Painting ─────────────────────────────────────────────────── */

function cdAttr(to, mode) { return ` data-to="${to}" data-mode="${mode}"`; }

function stepsHTML(t, big) {
  if (!t.subs || !t.subs.length) return '';
  const done = t.subs.filter(s => s.ok).length;
  return `<div class="steps-h"><span>OBJECTIVES</span><b>[${done}/${t.subs.length}]</b></div><ul class="steps${big ? ' is-big' : ''}">${t.subs.map(s =>
    `<li><button type="button" class="step${s.ok ? ' is-ok' : ''}" data-act="step" data-k="${esc(t.k)}" data-sub="${esc(s.i)}" role="checkbox" aria-checked="${!!s.ok}">`
    + `<span class="step-box">${s.ok ? ICON.check : ''}</span><span class="step-t">${esc(s.t)}${s.ok ? '<i class="sy-strike"></i>' : ''}</span></button></li>`).join('')}</ul>`;
}

function priHTML(t) { return t.pri ? `<span class="pri pri-${t.pri}" title="Priority ${t.pri}">${'▲'.repeat(t.pri)}</span>` : ''; }
function where(t) { const c = S.feed && S.feed.canvases && S.feed.canvases[t.c]; return c ? c.name : ''; }

function nextOf(k) {
  const e = S.plan.ends.find(x => x.k === k);
  if (!e || !e.next.length) return null;
  return S.plan.tasks.find(t => t.k === e.next[0]) || null;
}

function heroHTML(t, i, now) {
  const tk = t.task, start = tk.endsAt - total(tk) * 1000;
  const nx = nextOf(t.k);
  return `<article class="sy-win hero${i ? ' is-side' : ''}" data-k="${esc(t.k)}"><i class="halo" aria-hidden="true"></i>
    <div class="hero-tag"><span class="dot"></span>${i ? '[ ALSO RUNNING ]' : '[ CURRENT QUEST ]'}</div>
    <h1 class="hero-title">${esc(t.title)}</h1>
    <div class="hero-where">${esc(where(t))}${priHTML(t)}</div>
    <div class="hero-cd"><span class="cd"${cdAttr(tk.endsAt, 'digits')}>${digits((tk.endsAt - now) / 1000)}</span></div>
    <div class="bar hero-bar"><i data-s="${start}" data-e="${tk.endsAt}" style="transform:scaleX(${Math.min(1, Math.max(0, (now - start) / (tk.endsAt - start)))})"></i></div>
    <div class="hero-meta"><span>ENDS ${clock(tk.endsAt)}</span>${tk.bonus > 0 ? `<span class="bonus">+${digits(tk.bonus)} carried</span>` : ''}${tk.carry ? '<span class="carry" title="Leftover time goes to the next task">CARRY ON</span>' : ''}</div>
    ${nx ? `<div class="hero-next"><span>NEXT</span><b>${esc(nx.title)}</b><em>${nx.task ? span(total(nx.task) * 1000) : ''}</em></div>` : ''}
    ${t.note ? `<p class="hero-note">${esc(t.note)}</p>` : ''}
    ${stepsHTML(t, true)}
    <button type="button" class="sy-btn gold wide" data-act="done" data-k="${esc(t.k)}">[ COMPLETE QUEST ]</button>
  </article>`;
}

function idleHTML(now) {
  const s = S.sec, due = s.due.find(t => t.due > now);
  const line = s.next.length ? 'Waiting for the next quest.' : due ? 'Next deadline: ' + esc(due.title) + ', ' + esc(when(due.due, now)) + '.' : s.paused.length ? 'A paused timer is waiting on your PC.' : 'Start a timer in StudySession Pro and it shows here, counting down.';
  return `<article class="sy-win hero is-idle"><div class="hero-tag">[ NO QUEST RUNNING ]</div><p class="idle-line">${line}</p></article>`;
}

function rowHTML(t, i, kind, now, at) {
  let right = '', meta = '';
  if (kind === 'next') {
    right = `<span class="row-cd"${cdAttr(at, 'digits')}>${digits((at - now) / 1000)}</span>`;
    meta = 'Starts ' + clock(at) + (t.task ? ' · ' + span(total(t.task) * 1000) : '');
  } else if (kind === 'due') {
    const over = t.due <= now;
    right = `<span class="row-cd${over ? ' is-over' : ''}"${cdAttr(t.due, 'due')}>${over ? 'OVERDUE ' + span(now - t.due) : span(t.due - now)}</span>`;
    meta = (over ? 'Was due ' : 'Due ') + when(t.due, now);
  } else if (kind === 'paused') {
    right = `<span class="row-cd is-paused">${ICON.pause}${digits(t.task.left || 0)}</span>`;
    meta = 'Paused on your PC';
  } else if (kind === 'cleared') {
    meta = 'Cleared ' + clock(t.doneAt);
  } else {
    meta = where(t) || 'No time set';
  }
  const steps = t.subs && t.subs.length ? ` · ${t.subs.filter(s => s.ok).length}/${t.subs.length} steps` : '';
  const num = kind === 'cleared' ? `<span class="row-n is-done">${ICON.check}</span>` : `<span class="row-n">${two(i + 1)}</span>`;
  return `<button type="button" class="row is-${kind}" data-act="open" data-k="${esc(t.k)}" style="--i:${i}">${num}`
    + `<span class="row-main"><b>${esc(t.title)}${priHTML(t)}${kind === 'cleared' ? '<i class="sy-strike"></i>' : ''}</b><small>${esc(meta)}${steps}</small></span>${right}</button>`;
}

function sectionHTML(id, title, items, kind, now) {
  if (!items.length) return '';
  const rows = items.map((x, i) => (kind === 'next' ? rowHTML(x.t, i, kind, now, x.at) : rowHTML(x, i, kind, now))).join('');
  return `<section class="sec is-${kind}" data-sec="${id}"><h2 class="sec-h"><span>${title}</span><b>${items.length}</b></h2><div class="rows">${rows}</div></section>`;
}

/** What a painted screen shows, less what changes every second (countdown digits, bars, the clock). */
function stillPart(html) {
  return html.replace(/(data-mode="\w+">)[^<]*/g, '$1').replace(/scaleX\([^)]*\)/g, '').replace(/(data-clock>|data-ampm>)[^<]*/g, '$1');
}

function mainHTML(now) {
  const s = S.sec, tl = tally(S.plan, now);
  const over = s.due.filter(t => t.due <= now);
  const pct = tl.total ? Math.round(tl.cleared / tl.total * 100) : 0;
  const status = S.demo ? ['is-demo', 'DEMO'] : !S.feed ? ['is-none', 'NO FEED'] : S.fromCache ? ['is-cache', 'OFFLINE'] : ['is-live', 'LIVE'];
  const d = new Date(now);
  return `<header class="top">
      <div class="brand"><span class="sys">[ SYSTEM ]</span><b>NEXT</b></div>
      <div class="top-r"><button type="button" class="sync ${status[0]}" data-act="sync"><i></i>${status[1]}</button>
      <button type="button" class="ico" data-act="settings" aria-label="Settings">${ICON.gear}</button></div>
    </header>
    ${S.update ? `<button type="button" class="update" data-act="update">[ UPDATE ] Version ${esc(S.update.v)} is ready · Download</button>` : ''}
    <div class="clockline"><span class="clock-big" data-clock>${clock(now).replace(/ [AP]M$/, '')}</span><span class="ampm" data-ampm>${d.getHours() >= 12 ? 'PM' : 'AM'}</span>
      <span class="date">${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span></div>
    <section class="daily"><div class="daily-h"><span>[ DAILY QUEST ]</span><b>${tl.cleared} / ${tl.total}</b></div>
      <div class="bar daily-bar"><i style="transform:scaleX(${pct / 100})"></i></div></section>
    ${over.length ? `<div class="penalty">${ICON.warn}<div><strong>WARNING</strong> · ${over.length === 1 ? 'A deadline has passed: ' + esc(over[0].title) + '.' : over.length + ' deadlines have passed.'}</div></div>` : ''}
    <div class="now">${s.now.length ? s.now.map((t, i) => heroHTML(t, i, now)).join('') : idleHTML(now)}</div>
    ${sectionHTML('next', '[ UP NEXT ]', s.next, 'next', now)}
    ${sectionHTML('due', '[ DEADLINES ]', s.due, 'due', now)}
    ${sectionHTML('paused', '[ PAUSED ]', s.paused, 'paused', now)}
    ${sectionHTML('other', '[ OTHER QUESTS ]', s.other, 'other', now)}
    ${S.prefs.showCleared ? sectionHTML('cleared', '[ CLEARED TODAY ]', s.cleared, 'cleared', now) : ''}
    ${!S.feed && !S.demo ? `<div class="sy-win empty"><div class="hero-tag">[ WAITING FOR QUESTS ]</div><p>Open StudySession Pro on your PC, signed in with this account. Your tasks appear here the moment it saves.</p></div>` : ''}
    <footer class="foot">${S.feed && S.feed.at ? 'Synced from your PC ' + esc(when(S.feed.at, now).replace(/^Today /, '')) : ''}${S.ticks.length ? ' · ' + S.ticks.length + ' waiting to reach your PC' : ''}</footer>`;
}

function signinHTML() {
  return `<div class="signin">
    <div class="sy-win notice"><i class="halo" aria-hidden="true"></i>
      <div class="hero-tag">[ NOTICE ]</div>
      <h1>Link your account</h1>
      <p>Sign in with the account you use on StudySession Pro. Your tasks appear here with their countdowns, in order.</p>
      <button type="button" class="sy-btn wide" data-act="google"${S.busy ? ' disabled' : ''}>CONTINUE WITH GOOGLE</button>
      <div class="or"><span>OR A USERNAME</span></div>
      <form class="login" data-form="name">
        <input name="id" placeholder="Username or email" autocomplete="username" autocapitalize="none" spellcheck="false" required>
        <input name="pw" type="password" placeholder="Password" autocomplete="current-password" required>
        <button class="sy-btn wide" type="submit"${S.busy ? ' disabled' : ''}>SIGN IN</button>
      </form>
      ${S.err ? `<p class="err">${esc(S.err)}</p>` : ''}
      <button type="button" class="link" data-act="demo">Try the demo first</button>
    </div>
    <p class="fine">Next only reads your tasks and sends back what you tick. Editing stays on StudySession Pro.</p>
  </div>`;
}

function bootHTML() {
  return '<div class="boot"><div class="sy-win boot-win"><div class="hero-tag">[ SYSTEM ]</div><b>LOADING</b></div></div>';
}

function render() {
  const now = Date.now();
  const app = $('#app');
  const html = S.screen === 'main' ? mainHTML(now) : S.screen === 'signin' ? signinHTML() : bootHTML();
  // Countdowns change every second without a repaint; only a real change redraws.
  const sig = S.screen + '|' + stillPart(html);
  if (sig === S.sig && app.firstChild) { paintSheet(); return; }
  S.sig = sig;
  const scroll = window.scrollY;
  app.className = 'screen-' + S.screen + (S.shown !== S.screen ? ' is-enter' : '');
  app.innerHTML = html;
  if (S.shown === S.screen) window.scrollTo(0, scroll);
  S.shown = S.screen;
  paintSheet();
}

/* ── The sheet: a task, settings, the alerts question ───────────── */

function taskSheetHTML(k, now) {
  const t = S.plan.tasks.find(x => x.k === k);
  if (!t) return '';
  const tk = t.task, st = S.plan.startAt.get(k);
  const kv = [];
  if (where(t)) kv.push(['CANVAS', esc(where(t))]);
  if (tk) {
    if (tk.state === 'running') kv.push(['TIMER', `<span${cdAttr(tk.endsAt, 'digits')}>${digits((tk.endsAt - now) / 1000)}</span> left · ends ${clock(tk.endsAt)}`]);
    else if (st) kv.push(['TIMER', span(total(tk) * 1000) + ' · starts ' + esc(when(st, now)) + ' <em>(after the task before it)</em>']);
    else if (tk.state === 'paused') kv.push(['TIMER', 'Paused · ' + digits(tk.left || 0) + ' left']);
    else if (tk.state === 'done') kv.push(['TIMER', 'Done']);
    else kv.push(['TIMER', span(tk.dur * 1000) + ' · not started']);
    if (tk.carry) kv.push(['LEFTOVER', 'Goes to the next task']);
  }
  if (t.due) kv.push(['DUE', esc(when(t.due, now)) + ` · <span class="${t.due <= now && !t.done ? 'is-over' : ''}"${cdAttr(t.due, 'due')}>${t.due <= now ? 'overdue ' + span(now - t.due) : 'in ' + span(t.due - now)}</span>`]);
  if (t.pri) kv.push(['PRIORITY', ['', 'Low', 'Medium', 'High'][t.pri] || t.pri]);
  if (t.done && t.doneAt) kv.push(['CLEARED', esc(when(t.doneAt, now))]);
  return `<div class="sheet-card sy-win" role="dialog" aria-label="${esc(t.title)}">
    <button type="button" class="sheet-x" data-act="close" aria-label="Close">${ICON.close}</button>
    <div class="hero-tag">[ QUEST INFO ]</div>
    <h2 class="sheet-title">${esc(t.title)}</h2>
    <dl class="kv">${kv.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>
    ${t.note ? `<p class="hero-note">${esc(t.note)}</p>` : ''}
    ${stepsHTML(t, true)}
    <div class="sheet-acts">${t.done
      ? `<button type="button" class="sy-btn wide" data-act="undone" data-k="${esc(k)}">[ NOT DONE YET ]</button>`
      : `<button type="button" class="sy-btn gold wide" data-act="done" data-k="${esc(k)}">[ COMPLETE QUEST ]</button>`}</div>
  </div>`;
}

function toggle(id, label, on, hint) {
  return `<label class="opt"><span><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" data-pref="${id}"${on ? ' checked' : ''}><i class="sw"></i></label>`;
}

function settingsHTML(now) {
  const a = S.alerts;
  const who = S.demo ? 'Demo (nothing is sent)' : S.user ? (S.user.email && !S.user.email.endsWith('@users.studysession.app') ? S.user.email : (S.user.displayName || (S.user.email || '').split('@')[0])) : '';
  const alertRows = !isNative ? '<p class="fine">Alerts with the app closed, and the countdown in your notifications, come with the Android app.</p>'
    : `<div class="opt"><span><b>Notifications</b><small>${a ? (a.display === 'granted' ? 'Allowed' : 'Not allowed: nothing can ring') : '…'}</small></span>${a && a.display !== 'granted' ? '<button type="button" class="mini" data-act="ask">ALLOW</button>' : ''}</div>
       <div class="opt"><span><b>Exact alarms</b><small>${a ? (a.exact ? 'On: alerts ring on the minute' : 'Off: alerts may come late') : '…'}</small></span>${a && a.exact === false ? '<button type="button" class="mini" data-act="exact">OPEN</button>' : ''}</div>
       <div class="opt"><span><b>Keep running in the background</b><small>On Xiaomi / POCO: Battery saver → No restrictions, and Autostart on.</small></span><button type="button" class="mini" data-act="appsettings">OPEN</button></div>
       ${toggle('card', 'Countdown in notifications', S.prefs.card, 'The task now, ticking, even with the app closed')}
       ${toggle('endAlerts', 'Alert when a quest starts or ends', S.prefs.endAlerts, 'At its time range\'s start, and which one starts next')}
       ${toggle('dueAlerts', 'Alert at deadlines', S.prefs.dueAlerts)}
       <label class="opt"><span><b>Warn before a deadline</b></span><select data-pref="dueEarly">${[[0, 'Off'], [5, '5 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour']].map(([v, l]) => `<option value="${v}"${S.prefs.dueEarly === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  return `<div class="sheet-card sy-win settings" role="dialog" aria-label="Settings">
    <button type="button" class="sheet-x" data-act="close" aria-label="Close">${ICON.close}</button>
    <div class="hero-tag">[ SETTINGS ]</div>
    <h3 class="set-h">PLAYER</h3>
    <div class="opt"><span><b>${esc(who)}</b><small>${S.feed && S.feed.at ? 'Last synced ' + esc(when(S.feed.at, now)) : 'No tasks from your PC yet'}</small></span><button type="button" class="mini warn" data-act="signout">${S.demo ? 'LEAVE' : 'SIGN OUT'}</button></div>
    <h3 class="set-h">ALERTS</h3>${alertRows}
    <h3 class="set-h">IN THE APP</h3>
    ${toggle('sound', 'Sounds', S.prefs.sound, 'System chimes when a quest ends or starts')}
    ${toggle('vibrate', 'Vibration', S.prefs.vibrate)}
    ${toggle('showCleared', 'Show cleared today', S.prefs.showCleared)}
    <label class="opt"><span><b>Background</b><small>Animated scenes use more battery</small></span><select data-pref="scene">${SCENES.map(([v, l]) => `<option value="${v}"${S.prefs.scene === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <h3 class="set-h">ABOUT</h3>
    <div class="opt"><span><b>Next ${esc(VERSION)}</b><small>Reads the tasks StudySession Pro publishes; sends back what you tick.</small></span>${isNative ? '<button type="button" class="mini" data-act="checkupdate">UPDATES</button>' : ''}</div>
  </div>`;
}

function askHTML() {
  return `<div class="sheet-card sy-win" role="dialog" aria-label="Allow alerts"><i class="halo" aria-hidden="true"></i>
    <div class="hero-tag">[ PERMISSION ]</div>
    <h2 class="sheet-title">Let Next ring</h2>
    <p class="hero-note">Allow notifications and Next tells you when a quest ends, what starts next, and when a deadline comes. It works with the app closed and the phone offline.</p>
    <div class="sheet-acts two"><button type="button" class="sy-btn" data-act="later">LATER</button><button type="button" class="sy-btn gold" data-act="ask">ALLOW</button></div>
  </div>`;
}

let _sheetSig = '';
function paintSheet() {
  const box = $('#sheet');
  const now = Date.now();
  if (!S.sheet || S.screen !== 'main') { box.hidden = true; box.innerHTML = ''; _sheetSig = ''; document.body.classList.remove('sheet-open'); return; }
  const html = S.sheet.kind === 'task' ? taskSheetHTML(S.sheet.k, now) : S.sheet.kind === 'settings' ? settingsHTML(now) : askHTML();
  if (!html) { S.sheet = null; paintSheet(); return; }
  const sig = stillPart(html);
  if (sig === _sheetSig) return;
  const first = !_sheetSig;
  _sheetSig = sig;
  const sc = box.querySelector('.sheet-card');
  const keepScroll = sc ? sc.scrollTop : 0;
  box.innerHTML = `<div class="sheet-back" data-act="close"></div>${html}`;
  box.hidden = false;
  box.classList.toggle('is-enter', first);
  if (!first) { const c = box.querySelector('.sheet-card'); if (c) c.scrollTop = keepScroll; }
  document.body.classList.add('sheet-open');
}

function openSheet(s) {
  S.sheet = s;
  _sheetSig = '';
  if (s && s.kind === 'settings') refreshAlertStatus();
  paintSheet();
}

async function refreshAlertStatus() {
  S.alerts = await alertStatus();
  _sheetSig = '';
  paintSheet();
}

/* ── Every second ──────────────────────────────────────────────── */
let _tickTimer = 0;
function tick() {
  clearTimeout(_tickTimer);
  if (document.hidden) return;
  const now = Date.now();
  if (now >= S.boundary) recompute('time');
  else paintTime(now);
  _tickTimer = setTimeout(tick, 1000 - (Date.now() % 1000) + 8);
}

function paintTime(now) {
  document.querySelectorAll('[data-to]').forEach(el => {
    const to = +el.dataset.to, m = el.dataset.mode;
    if (m === 'digits') el.textContent = digits((to - now) / 1000);
    else if (m === 'due') {
      const over = to <= now;
      const text = el.closest('.row-cd') || el.classList.contains('row-cd') ? (over ? 'OVERDUE ' + span(now - to) : span(to - now)) : (over ? 'overdue ' + span(now - to) : 'in ' + span(to - now));
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('is-over', over);
    }
  });
  document.querySelectorAll('[data-s]').forEach(el => {
    const s = +el.dataset.s, e = +el.dataset.e;
    el.style.transform = 'scaleX(' + Math.min(1, Math.max(0, (now - s) / Math.max(1, e - s))) + ')';
  });
  const c = $('[data-clock]');
  if (c) { const t = clock(now); c.textContent = t.replace(/ [AP]M$/, ''); $('[data-ampm]').textContent = t.slice(-2); }
}

/* ── Effects ───────────────────────────────────────────────────── */
let _toastTimer = 0;
function toast(text, kind) {
  const el = $('#toast');
  el.textContent = text;
  el.className = 'toast is-on' + (kind ? ' is-' + kind : '');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

function buzz(p) { if (S.prefs.vibrate && navigator.vibrate) try { navigator.vibrate(p); } catch (_) { /* fine */ } }

function questComplete(title, next) {
  if (S.prefs.sound) chime('complete');
  buzz([60, 40, 120]);
  const fx = $('#fx');
  fx.innerHTML = `<div class="sy-win gold done-win"><i class="rays" aria-hidden="true"></i>
    <div class="sy-pop done-tag">[ QUEST COMPLETE ]</div><div class="sy-pop done-title">${esc(title)}</div>
    ${next ? `<div class="sy-fade done-next"><span>NEXT</span> ${esc(next)}</div>` : '<div class="sy-fade done-next">Chain cleared</div>'}</div>`;
  fx.className = 'fx is-on';
  clearTimeout(fx._t);
  fx._t = setTimeout(() => { fx.className = 'fx'; fx.innerHTML = ''; }, 2600);
}

/* ── Acting ────────────────────────────────────────────────────── */

function addTick(t) {
  t.id = nonce();
  t.at = Date.now();
  S.ticks.push(t);
  keep();
  if (!S.demo && cloud && S.uid) cloud.sendTick(S.uid, t).catch(e => console.warn('[tick]', e));
}

function actStep(k, sub) {
  const t = S.plan.tasks.find(x => x.k === k);
  const s = t && (t.subs || []).find(x => x.i === sub);
  if (!s) return;
  addTick({ k, sub, ok: !s.ok });
  if (!s.ok && S.prefs.sound) chime('tick');
  buzz(15);
  recompute('tick');
}

function actDone(k, on) {
  const t = S.plan.tasks.find(x => x.k === k);
  if (!t || !!t.done === on) return;
  const nx = on ? nextOf(k) : null;
  const running = t.task && t.task.state === 'running';
  addTick({ k, done: on });
  S.sheet = null;
  if (on) {
    questComplete(t.title, running && nx ? nx.title : '');
    // Already announced: do not announce it again when the plan sees it.
    recompute('feed');
  } else recompute('tick');
}

async function actGoogle() {
  unlockAudio();
  if (!isNative) {
    if (!cloud) { toast('One moment, still starting…'); return; }
    S.busy = true; S.err = ''; render();
    try { await cloud.signInGoogleWeb(); } catch (e) { S.err = authWords(e); }
    S.busy = false; render();
    return;
  }
  const { pub, priv } = await makeKeys();
  const n = nonce();
  save('next.link', { priv, n, at: Date.now() });
  openInBrowser(LINK_URL + '#k=' + pub + '&n=' + n);
}

async function onDeepLink(url) {
  if (!/^nextquest:\/\/link/.test(url)) return;
  const q = new URLSearchParams(url.split('?')[1] || '');
  const st = load('next.link');
  closeBrowser();
  if (!st || st.n !== q.get('n') || Date.now() - st.at > 15 * 60000) { S.err = 'That sign-in link is old. Tap Continue with Google again.'; render(); return; }
  try {
    const idToken = await unseal(st.priv, { e: q.get('e'), iv: q.get('iv'), c: q.get('c') }, st.n);
    localStorage.removeItem('next.link');
    S.busy = true; S.err = ''; render();
    await whenCloud();
    await cloud.signInGoogleToken(idToken);
  } catch (e) { S.err = authWords(e); }
  S.busy = false; render();
}

function authWords(e) {
  const c = (e && e.code) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'That username or password is not right. (An account that moved to a recovery email signs in with that email.)';
  if (/too-many-requests/.test(c)) return 'Too many tries. Wait a minute, then try again.';
  if (/network/.test(c)) return 'No connection. Sign-in needs the internet once; after that Next works offline.';
  if (/popup-closed/.test(c)) return 'The Google window was closed.';
  if (/popup-blocked/.test(c)) return 'The browser blocked the Google window. Allow pop-ups and try again.';
  return (e && e.message) || 'Could not sign in.';
}

async function actSignOut() {
  S.sheet = null;
  if (S.demo) { S.demo = false; S.feed = null; S.ticks = []; S.screen = 'signin'; history.replaceState(null, '', location.pathname); render(); return; }
  stopWatching();
  setNowCard([]); scheduleAlerts([]);
  S.feed = null; S.ticks = []; S.uid = null;
  localStorage.removeItem('next.kept');
  if (cloud) await cloud.signOutNow().catch(() => {});
}

function startDemo() {
  S.demo = true;
  S.feed = demoFeed(Date.now());
  S.ticks = [];
  S.fromCache = false;
  S.screen = 'main';
  S.sig = '';
  recompute('feed');
}

async function checkUpdate(manual) {
  if (!isNative) return;
  try {
    const r = await fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    const v = String(j.tag_name || '').replace(/^v/, '');
    const apk = (j.assets || []).find(a => /\.apk$/.test(a.name));
    const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
    if (apk && VERSION !== 'dev' && newer(v, VERSION)) { S.update = { v, url: apk.browser_download_url }; S.sig = ''; render(); }
    else if (manual) toast('You have the latest version (' + VERSION + ').');
  } catch (e) { if (manual) toast('Could not check for updates.'); }
}

/* ── Events ────────────────────────────────────────────────────── */
document.addEventListener('click', e => {
  unlockAudio();
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const a = el.dataset.act, k = el.dataset.k;
  if (a === 'step') actStep(k, el.dataset.sub);
  else if (a === 'done') actDone(k, true);
  else if (a === 'undone') actDone(k, false);
  else if (a === 'open') openSheet({ kind: 'task', k });
  else if (a === 'settings') openSheet({ kind: 'settings' });
  else if (a === 'close' || a === 'later') { if (a === 'later') setPref('asked', true); openSheet(null); }
  else if (a === 'google') actGoogle();
  else if (a === 'demo') startDemo();
  else if (a === 'signout') actSignOut();
  else if (a === 'ask') { setPref('asked', true); askAlerts().then(() => { if (S.sheet && S.sheet.kind === 'ask') openSheet(null); refreshAlertStatus(); syncNative(); }); }
  else if (a === 'exact') openExactAlarmSettings();
  else if (a === 'appsettings') openAppSettings();
  else if (a === 'checkupdate') checkUpdate(true);
  else if (a === 'update' && S.update) openInBrowser(S.update.url);
  else if (a === 'sync') toast(S.demo ? 'Demo: made-up tasks, nothing is sent.' : !S.feed ? 'No tasks yet. Open StudySession Pro on your PC, signed in.' : S.fromCache ? 'Offline: showing the copy on this phone. Countdowns still run.' : 'Live: changes on your PC show here at once.');
});

document.addEventListener('change', e => {
  const el = e.target.closest('[data-pref]');
  if (!el) return;
  const k = el.dataset.pref;
  const v = el.type === 'checkbox' ? el.checked : (k === 'dueEarly' ? +el.value : el.value);
  setPref(k, v);
  if (k === 'scene') mountScene();
  S.sig = '';
  recompute('pref');
});

document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-form="name"]');
  if (!f) return;
  e.preventDefault();
  unlockAudio();
  S.busy = true; S.err = ''; render();
  try { await whenCloud(); await cloud.signInName(f.id.value, f.pw.value); }
  catch (err) { S.err = authWords(err); }
  S.busy = false; render();
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) { recompute('time'); tick(); } });
onResume(() => { recompute('time'); tick(); checkUpdate(false); });
onLink(onDeepLink);
onBack(() => { if (S.sheet) { openSheet(null); return true; } return false; });

/* ── The background scene (from "Animated Theme Backgrounds") ──── */
window.AMB_FPS = 30;
window.perfFreezeActive = () => document.hidden;
function mountScene() {
  const pin = $('#bg .amb-pin');
  if (!pin || !window.AmbScenes) return;
  if (S.prefs.scene === 'off' || !window.AmbScenes.has(S.prefs.scene)) { window.AmbScenes.unmount(pin); document.body.classList.add('no-scene'); return; }
  document.body.classList.remove('no-scene');
  window.AmbScenes.mount(pin, S.prefs.scene);
  window.AmbScenes.releaseExcept(S.prefs.scene);
}

/* ── Start ─────────────────────────────────────────────────────── */
let _cloudWaiters = [];
function whenCloud() { return cloud ? Promise.resolve() : new Promise(r => _cloudWaiters.push(r)); }

function stopWatching() {
  if (stopFeed) stopFeed();
  if (stopInbox) stopInbox();
  stopFeed = stopInbox = null;
}

function watch(uid) {
  stopWatching();
  stopFeed = cloud.watchFeed(uid, (feed, meta) => {
    S.fromCache = meta.fromCache;
    if (feed && (!S.feed || feed.at !== S.feed.at || JSON.stringify(feed) !== JSON.stringify(S.feed))) { S.feed = feed; keep(); recompute('feed'); }
    else { S.sig = ''; render(); }
  }, e => { console.warn('[feed]', e); });
  stopInbox = cloud.watchInbox(uid, ids => { S.inbox = new Set(ids); const n = S.ticks.length; pruneTicks(); if (S.ticks.length !== n) { keep(); recompute('feed'); } });
}

async function start() {
  if (/[?&]demo\b/.test(location.search)) { startDemo(); }
  else if (S.uid && S.feed) { S.screen = 'main'; recompute('feed'); }   // the phone's copy, at once
  else render();
  mountScene();
  tick();
  if (S.demo) return;
  cloud = await import('./cloud.js');
  cloud.cloudInit({ native: isNative });
  _cloudWaiters.forEach(r => r()); _cloudWaiters = [];
  cloud.onUser(u => {
    if (S.demo) return;
    S.user = u;
    if (!u) { stopWatching(); S.screen = 'signin'; S.sig = ''; render(); return; }
    if (S.uid !== u.uid) { S.feed = null; S.ticks = []; }
    S.uid = u.uid;
    keep();
    S.screen = 'main';
    S.sig = '';
    recompute('feed');
    watch(u.uid);
    if (isNative && !S.prefs.asked) alertStatus().then(st => { if (st.display !== 'granted') openSheet({ kind: 'ask' }); else setPref('asked', true); });
    checkUpdate(false);
  });
}

if (!isNative && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
start();
