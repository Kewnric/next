/* ============================================================
   NATIVE.JS — what only the Android app does
   ------------------------------------------------------------
   - Alerts: every predicted timer end ("Quest complete · Next: …") and
     every deadline is scheduled as a phone alarm (LocalNotifications,
     exact, allowed while idle), so they ring with the app closed, the
     screen off and no network. Rescheduled whenever the plan changes.
   - The Now card: an ongoing notification whose countdown Android ticks by
     itself (NowCard, our own plugin: android/.../NowCard*.java). It is
     handed the whole plan and moves to the next task at each end on its
     own alarm, with the app closed.
   - Google sign-in comes back from the browser through a deep link
     (nextquest://link?...), and the browser is closed.
   In a browser every function here quietly does nothing.
   ============================================================ */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';

export const isNative = Capacitor.isNativePlatform();
const NowCard = registerPlugin('NowCard');

const CHANNEL = 'quests';
const ALERT_IDS_FROM = 1000;   // our alert ids: 1000, 1001, ...
const ALERT_MAX = 60;          // Android keeps at most ~500 alarms an app; a day or two of tasks is plenty

let _channelReady = false;
let _lastSig = '';

async function channel() {
  if (_channelReady || !isNative) return;
  _channelReady = true;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL, name: 'Quest alerts', description: 'A task ends or a deadline arrives',
      importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#3EA6FF',
    });
  } catch (_) { _channelReady = false; }
}

/** { display: 'granted' | 'denied' | 'prompt', exact: true | false | null } */
export async function alertStatus() {
  if (!isNative) return { display: 'n/a', exact: null };
  let display = 'prompt', exact = null;
  try { display = (await LocalNotifications.checkPermissions()).display; } catch (_) { /* keep */ }
  try { exact = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted'; } catch (_) { exact = null; }
  return { display, exact };
}

export async function askAlerts() {
  if (!isNative) return 'n/a';
  try { return (await LocalNotifications.requestPermissions()).display; } catch (_) { return 'denied'; }
}

export function openExactAlarmSettings() { if (isNative) LocalNotifications.changeExactNotificationSetting().catch(() => {}); }
export function openAppSettings() { if (isNative) NowCard.openAppSettings().catch(() => {}); }

/**
 * Replace the scheduled alerts with these: [{ at, title, body }]. Nothing is
 * touched when the list is the same as last time (the plan is worked out often).
 */
export async function scheduleAlerts(list) {
  if (!isNative) return;
  const now = Date.now();
  const want = list.filter(a => a.at > now + 1000).sort((a, b) => a.at - b.at).slice(0, ALERT_MAX);
  const sig = JSON.stringify(want.map(a => [a.at, a.title, a.body]));
  if (sig === _lastSig) return;
  _lastSig = sig;
  await channel();
  try {
    const pending = await LocalNotifications.getPending();
    const ours = (pending.notifications || []).filter(n => n.id >= ALERT_IDS_FROM && n.id < ALERT_IDS_FROM + 1000);
    if (ours.length) await LocalNotifications.cancel({ notifications: ours.map(n => ({ id: n.id })) });
    if (!want.length) return;
    await LocalNotifications.schedule({
      notifications: want.map((a, i) => ({
        id: ALERT_IDS_FROM + i,
        title: a.title,
        body: a.body,
        largeBody: a.body,
        channelId: CHANNEL,
        group: 'next-quests',
        schedule: { at: new Date(a.at), allowWhileIdle: true },
      })),
    });
  } catch (e) {
    _lastSig = '';   // try again next time
    console.warn('[alerts]', e);
  }
}

/** The ongoing countdown card: [{ title, text, start, end }] (empty clears it). */
let _cardSig = '';
export async function setNowCard(items) {
  if (!isNative) return;
  const sig = JSON.stringify(items);
  if (sig === _cardSig) return;
  _cardSig = sig;
  try { await NowCard.setPlan({ items }); } catch (e) { _cardSig = ''; console.warn('[now card]', e); }
}

/* ── Deep links and the browser ─────────────────────────────────── */

export function onLink(cb) {
  if (!isNative) return;
  App.addListener('appUrlOpen', e => cb(e.url));
  App.getLaunchUrl().then(r => { if (r && r.url) cb(r.url); }).catch(() => {});
}

export function onResume(cb) {
  if (!isNative) return;
  App.addListener('resume', cb);
}

/** Android's back button: cb() returns true when it handled it (a sheet closed); else the app goes to the background. */
export function onBack(cb) {
  if (!isNative) return;
  App.addListener('backButton', () => { if (!cb()) App.minimizeApp(); });
}

export function openInBrowser(url) {
  if (isNative) return Browser.open({ url, toolbarColor: '#04060c' });
  window.open(url, '_blank', 'noopener');
  return Promise.resolve();
}

export function closeBrowser() { if (isNative) Browser.close().catch(() => {}); }
