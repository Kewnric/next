/* The sign-in page the Android app opens in the browser (link.html).
   Signs in with Google here, seals the ID token for the app (handoff.js),
   and offers the way back. Nothing is kept: the session here is in memory. */
import { initializeApp } from 'firebase/app';
import { initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, signInWithPopup, GoogleAuthProvider, signOut } from 'firebase/auth';
import { seal } from './handoff.js';

const CONFIG = {
  apiKey: 'AIzaSyANt1EyX048v3DcF84Z8mY8dMJE1EfzUCE',
  authDomain: 'study-session-kk02.firebaseapp.com',
  projectId: 'study-session-kk02',
  appId: '1:742476751171:web:429ec4a13a2203631d8ff6',
};
const PACKAGE = 'io.github.kewnric.next';

const $ = s => document.querySelector(s);
const hash = new URLSearchParams(location.hash.slice(1));
const appKey = hash.get('k'), n = hash.get('n');

function say(title, text, cls) {
  $('#lk-title').textContent = title;
  $('#lk-text').textContent = text;
  $('#lk').className = 'sy-win lk ' + (cls || '');
}

if (!appKey || !n) {
  say('Open this from the app', 'This page signs the Next app in with Google. Open Next on your phone and tap "Continue with Google".', 'is-warn');
  $('#lk-go').hidden = true;
} else {
  const auth = initializeAuth(initializeApp(CONFIG, 'link'), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  $('#lk-go').addEventListener('click', async () => {
    $('#lk-go').disabled = true;
    say('Signing in…', 'Pick your Google account in the window that opens.');
    try {
      const res = await signInWithPopup(auth, new GoogleAuthProvider());
      const cred = GoogleAuthProvider.credentialFromResult(res);
      if (!cred || !cred.idToken) throw new Error('Google gave no sign-in token.');
      const s = await seal(appKey, cred.idToken, n);
      signOut(auth).catch(() => {});
      const q = new URLSearchParams({ e: s.e, iv: s.iv, c: s.c, n }).toString();
      const intent = 'intent://link?' + q + '#Intent;scheme=nextquest;package=' + PACKAGE + ';end';
      const back = $('#lk-back');
      back.href = intent;
      back.hidden = false;
      $('#lk-go').hidden = true;
      say('Linked', 'Signed in as ' + (res.user.email || res.user.displayName || 'you') + '. Tap below to go back to Next.', 'is-ok');
      setTimeout(() => { location.href = intent; }, 400);   // most browsers let this through; the button is there if not
    } catch (e) {
      $('#lk-go').disabled = false;
      const code = e && e.code || '';
      say('Not signed in', code === 'auth/popup-blocked'
        ? 'The browser blocked the Google window. Allow pop-ups for this page, or open it in Chrome, then try again.'
        : code === 'auth/popup-closed-by-user' ? 'The Google window was closed before signing in. Try again.'
        : 'Something went wrong (' + (code || (e && e.message) || 'unknown') + '). Try again.', 'is-warn');
    }
  });
}
