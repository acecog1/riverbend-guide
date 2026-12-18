// BG3-A14: the guide-side adapter for the supervisor gateway. It sends the decision 0018 packet as its exact canonical
// bytes, with the visitor's short-lived session credential (issued by the page host; never the provider key), and
// returns the reply text for the guide to validate (v2, decision 0020).
// Use with guide_session's createSupervisorGateway(createGatewayAdapter({endpoint, getToken})). The page wires it through
// guide_live.mjs, behind that guard: live calls stay blocked until decision 0019's appointment path completes.
//
// Q-42 (Owner E1 item 7, MC #27 comments 7648596428 and 7663823164): the AI session pass.
// - createSessionPass() gets a pass from POST /v1/session. The visitor accepts the notice once per tab (acceptNotice);
//   every later pass in the same tab repeats only the human check and re-sends the accepted notice hash, never re-asking.
//   The pass lives in memory only, so a new tab (or a reload) starts again from the notice.
// - With a pass, the adapter refuses to send once the pass has ended (PassEnded, sent: false: nothing left the browser),
//   and turns the gateway's 401 not-entitled into PassEnded (sent: true: the question reached the gateway).
const HEX64 = /^[0-9a-f]{64}$/;

export class PassEnded extends Error {
  constructor(sent) {
    super(sent ? "the AI pass ended while the question was being sent" : "the AI pass has ended; nothing was sent");
    this.name = "PassEnded"; this.code = "pass-ended"; this.sent = sent;
  }
}

const fetchOpts = {credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer"};

// S/L 7668009271 §2(a), Owner decision 7668035429: the gateway was busy (429 "busy", maxConcurrent reached). It refused
// before any reservation or provider call, so nothing reached the AI; the guide still ends consent (decision 0018 §3).
export class GatewayBusy extends Error {
  constructor() { super("the AI helper is busy"); this.name = "GatewayBusy"; this.code = "gateway-busy"; }
}

export function createSessionPass({sessionEndpoint, noticeSha256, getHumanCheckToken, fetchImpl = globalThis.fetch, now = Date.now, marginMs = 5_000}) {
  if (typeof sessionEndpoint !== "string" || !sessionEndpoint) throw Error("session endpoint required");
  if (!HEX64.test(noticeSha256 || "")) throw Error("notice SHA-256 required");
  if (typeof getHumanCheckToken !== "function") throw Error("human check source required");
  let noticeAccepted = false, token = null, expiresAt = 0, everHad = false;
  const active = () => token !== null && now() < expiresAt - marginMs;
  return Object.freeze({
    // Called once by the notice screen, with the hash of the exact notice the visitor accepted.
    acceptNotice(sha) { if (sha !== noticeSha256) throw Error("the accepted notice is not the current notice"); noticeAccepted = true; },
    noticeAccepted: () => noticeAccepted,
    active,
    state: () => (active() ? "active" : everHad ? "ended" : "none"),
    // First pass and every renewal: the human check only. The accepted notice hash is re-sent, not asked again.
    async obtain() {
      if (!noticeAccepted) throw Error("the notice has not been accepted in this tab");
      const humanCheckToken = await getHumanCheckToken();
      const res = await fetchImpl(sessionEndpoint, {method: "POST", headers: {"content-type": "application/json"},
        body: JSON.stringify({noticeAccepted: true, noticeSha256, humanCheckToken}), ...fetchOpts});
      if (!res.ok) { const e = Error("pass refused (" + res.status + ")"); e.status = res.status; throw e; }
      const body = await res.json();
      const exp = Date.parse(body?.expiresAt);
      if (typeof body?.token !== "string" || !body.token || !Number.isFinite(exp)) throw Error("pass response malformed");
      token = body.token; expiresAt = Math.min(exp, now() + 60 * 60_000); everHad = true;
      return {expiresAt: new Date(expiresAt).toISOString()};
    },
    token() { if (!active()) throw new PassEnded(false); return token; },
    end() { token = null; expiresAt = 0; },
  });
}

export function createGatewayAdapter({endpoint, getToken, pass, fetchImpl = globalThis.fetch}) {
  if (typeof endpoint !== "string" || !endpoint) throw Error("gateway endpoint required");
  if (pass) getToken = pass.token;
  if (typeof getToken !== "function") throw Error("session credential source required");
  return Object.freeze({
    name: "supervisor-gateway", mode: "gateway", endpoint,   // the guide's guard checks the endpoint (S/L-B6-2026-12-17-01)
    ...(pass ? {pass: Object.freeze({active: pass.active, state: pass.state, renew: pass.obtain})} : {}),
    async answer(packet) {
      const bearer = await getToken();   // with a pass: PassEnded (sent: false) before anything is sent
      const res = await fetchImpl(endpoint, {method: "POST", headers: {"content-type": "application/json", "authorization": "Bearer " + bearer},
        body: JSON.stringify(packet), ...fetchOpts});
      if (res.status === 401 && pass) { pass.end(); throw new PassEnded(true); }
      if (res.status === 429) {
        let body = null; try { body = await res.json(); } catch {}
        if (body?.error === "busy") throw new GatewayBusy();
      }
      if (!res.ok) throw Error("gateway refused the request (" + res.status + ")");
      return await res.text();
    },
  });
}
