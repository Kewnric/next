/* ============================================================
   HANDOFF.JS — Google sign-in for the Android app, sealed
   ------------------------------------------------------------
   Google refuses sign-in inside an app's web view, so the app opens
   link.html in the phone's browser with a fresh public key (ECDH P-256)
   and a nonce. The page signs in with Google there, seals the Google ID
   token with that key (AES-GCM, the nonce bound in), and hands it back
   through a deep link. Only the app holds the private half, so another
   app that caught the link would get nothing it could use.
   ============================================================ */
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const enc = s => new TextEncoder().encode(s);

export const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));

export function nonce() { return b64u(crypto.getRandomValues(new Uint8Array(16))); }

/** The app's key pair: the public half for the page (raw, base64url), the private half kept (JWK). */
export async function makeKeys() {
  const kp = await crypto.subtle.generateKey(ECDH, true, ['deriveKey']);
  return { pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), priv: await crypto.subtle.exportKey('jwk', kp.privateKey) };
}

async function shared(privKey, pubRaw) {
  const pub = await crypto.subtle.importKey('raw', pubRaw, ECDH, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, privKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** The page: seal `text` for the app's public key. */
export async function seal(appPub, text, n) {
  const kp = await crypto.subtle.generateKey(ECDH, true, ['deriveKey']);
  const key = await shared(kp.privateKey, unb64u(appPub));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc(n) }, key, enc(text));
  return { e: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), iv: b64u(iv), c: b64u(c) };
}

/** The app: open what the page sealed. Throws if it was not sealed for this key and nonce. */
export async function unseal(privJwk, sealed, n) {
  const priv = await crypto.subtle.importKey('jwk', privJwk, ECDH, false, ['deriveKey']);
  const key = await shared(priv, unb64u(sealed.e));
  const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(sealed.iv), additionalData: enc(n) }, key, unb64u(sealed.c));
  return new TextDecoder().decode(p);
}
