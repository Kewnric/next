/* ============================================================
   CLOUD.JS — the account, the feed, the ticks sent back
   ------------------------------------------------------------
   The same Firebase project as StudySession Pro, under its own app name
   ("next"), so this app's sign-in never mixes with the website's on the
   same browser. It stays signed in (IndexedDB) until you sign out.

   Reads   users/<uid>/phone/feed    written by StudySession Pro on each save
           users/<uid>/phone/inbox   to know which ticks are still waiting
   Writes  users/<uid>/phone/inbox   { items: arrayUnion(tick) }

   Firestore keeps its own copy on the device and queues writes made
   offline, sending them when the phone is back online, even after a
   restart (persistentLocalCache).
   ============================================================ */
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  onAuthStateChanged, signInWithEmailAndPassword, signInWithPopup, signInWithCredential,
  GoogleAuthProvider, signOut,
} from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, doc, onSnapshot, setDoc, arrayUnion } from 'firebase/firestore';

const CONFIG = {
  apiKey: 'AIzaSyANt1EyX048v3DcF84Z8mY8dMJE1EfzUCE',
  authDomain: 'study-session-kk02.firebaseapp.com',
  projectId: 'study-session-kk02',
  storageBucket: 'study-session-kk02.firebasestorage.app',
  messagingSenderId: '742476751171',
  appId: '1:742476751171:web:429ec4a13a2203631d8ff6',
};
const ACCT_DOMAIN = 'users.studysession.app';   // StudySession Pro's username accounts (auth-accounts.js)

let app = null, auth = null, db = null;

export function cloudInit({ native }) {
  if (app) return;
  app = initializeApp(CONFIG, 'next');
  // In the Android app there are no popups (Google sign-in comes back from the
  // browser as a credential), so the popup machinery is left out.
  auth = initializeAuth(app, native
    ? { persistence: [indexedDBLocalPersistence, browserLocalPersistence] }
    : { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  try { db = initializeFirestore(app, { localCache: persistentLocalCache() }); }
  catch (_) { db = initializeFirestore(app, {}); }   // a browser without IndexedDB: memory only
}

export function onUser(cb) { return onAuthStateChanged(auth, cb); }

/** A StudySession username, or the email a username account moved to. */
export async function signInName(id, password) {
  const who = String(id || '').trim();
  if (!who) throw { code: 'next/no-name', message: 'Type your username.' };
  if (!password) throw { code: 'next/no-password', message: 'Type your password.' };
  const email = who.includes('@') ? who : who.toLowerCase() + '@' + ACCT_DOMAIN;
  return signInWithEmailAndPassword(auth, email, password);
}

/** Google in a browser (the web app): a popup on the same domain as StudySession Pro. */
export function signInGoogleWeb() { return signInWithPopup(auth, new GoogleAuthProvider()); }

/** Google in the Android app: the ID token the sign-in page handed back. */
export function signInGoogleToken(idToken) { return signInWithCredential(auth, GoogleAuthProvider.credential(idToken)); }

export function signOutNow() { return signOut(auth); }

const feedRef = uid => doc(db, 'users', uid, 'phone', 'feed');
const inboxRef = uid => doc(db, 'users', uid, 'phone', 'inbox');

/** cb(feed or null, { fromCache, pending }) on every change, from the device copy first. */
export function watchFeed(uid, cb, onError) {
  return onSnapshot(feedRef(uid), { includeMetadataChanges: true },
    snap => cb(snap.exists() ? snap.data() : null, { fromCache: snap.metadata.fromCache }),
    e => onError && onError(e));
}

/** cb(ids of the ticks still waiting for the PC). */
export function watchInbox(uid, cb) {
  return onSnapshot(inboxRef(uid), snap => {
    const items = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items : [];
    cb(items.map(i => i && i.id).filter(Boolean));
  }, () => {});
}

/** Queue one tick for the PC. Resolves when the server has it; offline it waits. */
export function sendTick(uid, tick) {
  return setDoc(inboxRef(uid), { items: arrayUnion(tick) }, { merge: true });
}
