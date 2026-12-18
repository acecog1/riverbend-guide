// BG3 guide wiring to the live gateway at api.acecog.org (MC #27 7819383504), behind the decision 0018 B6 guard.
// Order, and why:
// 1. prepareLive() builds the session pass and the gateway adapter (neither touches the network) and hands the adapter
//    to the guide's own guard, createSupervisorGateway. The guard accepts only this gateway endpoint, with a pass, under
//    the recorded E1 approval (S/L-B6-2026-12-17-01); otherwise the page stops there: no notice screen, no Turnstile
//    script, no request to api.acecog.org.
// 2. Only once the guard accepts does connectLive() show the exact visitor notice (v1.1). "I accept" hashes the text as
//    shown on screen and the pass accepts only the pinned SHA-256, so an altered screen can't be accepted.
// 3. Then the Turnstile widget (explicit render, the page's own site key) gives a one-use token, and the pass is
//    obtained from POST /v1/session. Each renewal ("Get a new pass") resets the widget for a fresh token; the notice is
//    not asked again in this tab (Q-42).
import {createSessionPass, createGatewayAdapter} from "./gateway/gateway_client.mjs";

export const LIVE = Object.freeze({
  apiOrigin: "https://api.acecog.org",
  sessionEndpoint: "https://api.acecog.org/v1/session",
  superviseEndpoint: "https://api.acecog.org/v1/supervise",
  noticeFile: "docs/security-licensing/e1/visitor-notice-v1.1.txt",
  noticeSha256: "ec4cfc30cf1b168eb868d14b4371a9f7bdda5ab902018b7788349d100f584858",
  turnstileHostname: "acecog1.github.io",   // the gateway pins it (BG3_GATEWAY_TURNSTILE_HOSTNAME); listed here for the record
  turnstileScript: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
  // The public site key of the 'ACECOG BG3 guide' widget (Owner, 2026-12-17). Public by design; the widget's secret key
  // lives only in the gateway's env on acecog-beta. BG3_TURNSTILE_SITE_KEY at build time overrides it.
  turnstileSiteKey: "0x4AAAAAAGz2qvHUYqOUIylD",
  // The E1 clearance this wiring is released under (Owner accepted, MC #27 7819869162; conditions 2 and 3 met, 7821805331).
  // A reference for the release record; the approval the guard checks is guide_session's E1_LIVE_APPROVAL.
  b6Clearance: "S/L-B6-2026-12-17-01",
  appointment: "https://github.com/acecog1/ACECOG-Internal/blob/19a7403/docs/security-licensing/provider-appointments/2026-12-17-e1-anthropic-haiku-beta.md",
});
// A Turnstile site key is public (it is in every page that shows the widget) but must be the 'ACECOG BG3 guide' widget's
// own key (LIVE.turnstileSiteKey, or BG3_TURNSTILE_SITE_KEY at build time); this only checks its shape.
export const SITE_KEY_RE = /^0x[0-9A-Za-z_-]{16,64}$/;

export const AI_NOT_SWITCHED_ON = "The AI helper isn't switched on yet. Nothing was sent, and the local guide still works.";
export const AI_NOT_SET_UP = "The AI helper isn't set up on this page. Nothing was sent, and the local guide still works.";
export const AI_DECLINED = "OK, no AI helper. Nothing was sent, and the local guide still works.";
export const AI_PASS_FAILED = "I couldn't get an AI pass just now, so nothing was sent. The local guide still works, and you can try again later.";
export const AI_LEFT = "Live AI helper set-up stopped. Nothing more was sent.";
export const AI_READY = "The AI helper is on. Questions are sent only after you say yes to each one.";

export async function sha256Hex(text) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Step 1. guard is the guide's createSupervisorGateway. No network here, whatever the outcome.
export function prepareLive({guard, liveApproval = null, notice, siteKey, fetchImpl = globalThis.fetch}) {
  let humanCheck = null;
  const pass = createSessionPass({sessionEndpoint: LIVE.sessionEndpoint, noticeSha256: LIVE.noticeSha256, fetchImpl,
    getHumanCheckToken: () => { if (!humanCheck) throw Error("the human check is not on screen"); return humanCheck(); }});
  const adapter = createGatewayAdapter({endpoint: LIVE.superviseEndpoint, pass, fetchImpl});
  let supervisor;
  try { supervisor = guard(adapter, {liveApproval}); } catch (e) { return {status: "guarded", message: AI_NOT_SWITCHED_ON, reason: e.message}; }
  if (!supervisor) return {status: "guarded", message: AI_NOT_SWITCHED_ON, reason: "no supervisor"};
  if (typeof notice?.text !== "string" || notice.sha256 !== LIVE.noticeSha256) return {status: "unconfigured", message: AI_NOT_SET_UP, reason: "notice"};
  if (!SITE_KEY_RE.test(siteKey || "")) return {status: "unconfigured", message: AI_NOT_SET_UP, reason: "site key"};
  return {status: "ready", supervisor, pass, setHumanCheck: fn => { humanCheck = fn; }};
}

// Loads Turnstile once, from its one origin (CSP script-src and frame-src https://challenges.cloudflare.com).
export function loadTurnstile(doc = globalThis.document) {
  const w = doc.defaultView;
  if (w.turnstile) return Promise.resolve(w.turnstile);
  return new Promise((resolve, reject) => {
    const s = doc.createElement("script");
    s.src = LIVE.turnstileScript; s.async = true; s.referrerPolicy = "no-referrer";
    s.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(Error("Turnstile did not load")));
    s.onerror = () => reject(Error("Turnstile did not load"));
    doc.head.append(s);
  });
}

// One-use tokens from an explicitly rendered widget: the first call waits for the first token, each later call resets
// the widget and waits for the next one.
export function turnstileTokens(ts, container, siteKey, signal) {
  let waiting = null, id = null;
  const settle = (ok, v) => { const w = waiting; waiting = null; if (w) ok ? w.resolve(v) : w.reject(Error(v)); };
  signal?.addEventListener("abort", () => {
    settle(false, "left live mode");
    if (id !== null) ts.remove(id);
  }, {once: true});
  return () => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Error("left live mode"));
    if (waiting) return reject(Error("a human check is already in progress"));
    waiting = {resolve, reject};
    const opts = {sitekey: siteKey, callback: t => settle(true, t), "error-callback": () => settle(false, "the human check failed"),
      "expired-callback": () => settle(false, "the human check expired"), "refresh-expired": "manual"};
    try {
      if (id === null) id = ts.render(container, opts);
      else ts.reset(id);
    } catch {
      settle(false, "the human check could not start");
    }
  });
}

// Steps 2 and 3, on the page. mount is where the notice card goes; el builds elements. Resolves to
// {supervisor, message} with supervisor null whenever nothing may be sent.
// signal (QA on #114, 7820279112): the visitor left Live mode. Set-up stops at the next step, and above all a human-check
// token that arrives afterwards never reaches /v1/session.
export async function connectLive({doc = globalThis.document, mount, el, guard, liveApproval = null, notice, siteKey, fetchImpl, load = loadTurnstile, signal = null}) {
  const left = {supervisor: null, message: AI_LEFT, status: "left"};
  const live = prepareLive({guard, liveApproval, notice, siteKey, fetchImpl});
  if (live.status !== "ready") return {supervisor: null, message: live.message, status: live.status};
  if (signal?.aborted) return left;
  const card = el("section", {class: "consent", "data-live-notice": "", "aria-labelledby": "live-notice-title"},
    el("h2", {id: "live-notice-title", text: "Before you use the AI helper"}));
  const text = el("blockquote", {"data-notice-text": "", text: notice.text});
  const accept = el("button", {type: "button", class: "primary", "data-notice-accept": "", text: "I accept"});
  const decline = el("button", {type: "button", "data-notice-decline": "", text: "No thanks, stay local"});
  card.append(text, el("div", {role: "group", "aria-label": "Accept the notice or stay local"}, accept, decline));
  mount.append(card);
  accept.focus();
  const yes = await new Promise(r => { accept.addEventListener("click", () => r(true)); decline.addEventListener("click", () => r(false));
    signal?.addEventListener("abort", () => r(null)); });
  accept.disabled = decline.disabled = true;
  if (yes === null || signal?.aborted) return left;
  if (!yes) return {supervisor: null, message: AI_DECLINED, status: "declined"};
  // The hash of what is on screen, not of what the bundle claims: the pass refuses anything but the pinned notice.
  try { live.pass.acceptNotice(await sha256Hex(text.textContent)); } catch { return {supervisor: null, message: AI_NOT_SET_UP, status: "unconfigured"}; }
  if (signal?.aborted) return left;
  const box = el("div", {"data-turnstile": "", "aria-label": "Cloudflare Turnstile human check"});
  card.append(el("p", {class: "notice", text: "One quick check that you're a person (Cloudflare Turnstile):"}));
  mount.append(box);
  try {
    const ts = await load(doc);
    if (signal?.aborted) return left;
    const tokens = turnstileTokens(ts, box, siteKey, signal);
    // Checked after the token arrives and before the pass request: nothing is sent once the visitor has left.
    live.setHumanCheck(async () => { const t = await tokens(); if (signal?.aborted) throw Error("left live mode"); return t; });
    await live.pass.obtain();
  } catch { return signal?.aborted ? left : {supervisor: null, message: AI_PASS_FAILED, status: "pass-failed"}; }
  if (signal?.aborted) { live.pass.end(); return left; }
  return {supervisor: live.supervisor, message: AI_READY, status: "ready"};
}
