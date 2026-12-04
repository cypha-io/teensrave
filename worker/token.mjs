// Live-update token verification (Web Crypto). Mirrors liveToken() in lib/live.ts.
const encoder = new TextEncoder();
const keys = new Map();

// Cache the imported key itself (never a pending promise: Workers forbids awaiting another request's work).
async function hmacKey(secret) {
  const hit = keys.get(secret);
  if (hit) return hit;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  keys.set(secret, key);
  return key;
}

function fromBase64Url(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export async function verifyToken(secret, room, token) {
  if (!secret || !token) return false;
  const dot = token.indexOf(".");
  if (dot < 1) return false;
  const exp = Number(token.slice(0, dot));
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  try {
    const sig = fromBase64Url(token.slice(dot + 1));
    return await crypto.subtle.verify("HMAC", await hmacKey(secret), sig, encoder.encode(`live|${room}|${exp}`));
  } catch {
    return false;
  }
}

