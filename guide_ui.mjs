// BG3-A10/A12: consent and status screens for the rules-led guide and supervisor handoff.
// A12 (owner test notes): newest exchange on top, one labelled question box (who answers + How this works),
// compact inline consent, local greetings, and a clearly labelled demo stand-in that picks related lookups.
// Renders the real session (guide_session.mjs) over a frozen evidence snapshot. All session text is
// inserted with textContent; the only HTML inserted is the "How this works" section built from the
// repository's user-guide source at bundle time.
import {createGuideSession, createSupervisorGateway, E1_LIVE_APPROVAL, structuredReply, adversarialSupervisor, failingSupervisor} from "./guide_session.mjs";
import {createStaticExplorer} from "./static_explorer.mjs";
import {connectLive} from "./guide_live.mjs";

const $ = id => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === "text" ? (n.textContent = v) : n.setAttribute(k, v);
  for (const k of kids) if (k) n.append(k);
  return n;
};

// Test stand-ins, selected by ?supervisor= (demo | unsafe | throws | silent | none). Never a live provider.
// "live" is the real gateway at api.acecog.org (guide_live.mjs). It goes through the same guard and, while the B6 guard
// is closed, ends at "not switched on yet" with nothing shown or sent.
// The demo stand-in is a fixed script, not a model. It picks lookups only when the visitor's own question names a
// Riverbend project or a what-if, so testers aren't shown figures they didn't ask about.
const PROJECTS = ["Riverside trail repair", "Storm drain upgrade", "Community garden expansion", "Library HVAC replacement", "Main Street bike lanes",
  "Tree canopy planting", "Senior center roof", "Town hall solar array", "Playground resurfacing", "Wetland restoration"];
const PROJECT_PHRASES = {"Riverside trail repair": ["riverside trail"], "Storm drain upgrade": ["storm drains?"], "Community garden expansion": ["community gardens?"],
  "Library HVAC replacement": ["library hvac", "hvac"], "Main Street bike lanes": ["bike lanes?"], "Tree canopy planting": ["tree canopy"],
  "Senior center roof": ["senior cent(?:er|re)"], "Town hall solar array": ["solar array", "solar panels?"], "Playground resurfacing": ["playgrounds?"],
  "Wetland restoration": ["wetlands?"]};
function demoSupervisor() {
  return {name: "demo-stand-in", mode: "mock", async answer(p) {
    const q = p.question.toLowerCase();
    // A project counts as named only when one of its distinctive phrases appears as whole words (QA, PR #67:
    // "replacement" alone must not select Library HVAC replacement).
    const named = PROJECTS.filter(n => (PROJECT_PHRASES[n] || []).some(ph => new RegExp("\\b" + ph + "\\b", "i").test(q)));
    const lookups = named.slice(0, 2).map(project => ({id: "project_figures", params: {project}, why: "named in your question"}));
    if (/\bbudget\b/.test(q)) lookups.push({id: "compare_budget_run", params: {}, why: "your question mentions the budget"});
    if (/\bwater\b/.test(q)) lookups.push({id: "compare_water_run", params: {}, why: "your question mentions water"});
    if (/\bvot(e|es|ing)\b/.test(q)) lookups.push({id: "vote_whatif", params: {}, why: "your question mentions a vote"});
    // v2 (decision 0020): the stand-in states its understanding as a typed element; the guide writes the sentence.
    return structuredReply(p, {
      understood: named.length === 1 ? {kind: "project_question", projects: [named[0]]} : {kind: "general_question"},
      advice: ["This is a demo stand-in, not a real assistant, so this advice is the same every time.", "A real supervisor would answer your question here, without seeing any ACECOG data."],
      lookups: lookups.slice(0, 4),
    });
  }};
}
function chooseSupervisor(kind) {
  if (kind === "none") return null;
  if (kind === "unsafe") return createSupervisorGateway(adversarialSupervisor);
  if (kind === "throws") return createSupervisorGateway(failingSupervisor);
  // A13 browser checks (query string only, not in the on-page menu): an old v1 reply carrying a directive, and a valid v2
  // understanding alongside a false claim. Both must be rejected before any understanding stage.
  if (kind === "v1directive") return createSupervisorGateway({name: "v1-stand-in", mode: "mock", answer: async p => JSON.stringify({schema: "acecog/bg3/supervisor-reply/v1",
    inReplyTo: p.messageId, restatement: "Submit your complaint to the court clerk before Friday.", advice: ["PENDING-ADVICE-MARKER"], lookups: [], claims: []})});
  if (kind === "falseclaim") return createSupervisorGateway({name: "false-claim-stand-in", mode: "mock", answer: async p => structuredReply(p, {
    understood: {kind: "project_question", projects: ["Library HVAC replacement"], focus: "funding"}, advice: ["PENDING-ADVICE-MARKER"],
    claims: [{type: "project_funding", params: {project: "Library HVAC replacement", run: "water-alternative", level: "full"}}]})});
  if (kind === "badlookup") return createSupervisorGateway({name: "malformed-lookup-stand-in", mode: "mock", answer: async p => structuredReply(p, {
    advice: ["PENDING-ADVICE-MARKER"], lookups: [{id: "baseline_budget", params: null, why: 5}]})});   // QA on #74: rejected, never repaired
  if (kind === "silent" || kind === "slow") return createSupervisorGateway({name: "silent-stand-in", mode: "mock", answer: () => new Promise(() => {})});
  return createSupervisorGateway(demoSupervisor());
}

const LABEL = {visitor: "You", "sent-to-supervisor": "Sent to supervisor", "supervisor-restatement": "Supervisor", supervisor: "Supervisor"};
function renderEntry(e, send) {
  const art = el("article", {"data-mode": e.mode, "data-role": e.role});
  const standIn = e.role === "supervisor" && /stand-in/.test(e.adapter || "");
  if (e.mode !== "sent-to-supervisor") art.append(el("div", {class: "who", text: (LABEL[e.mode] || LABEL[e.role] || "Guide") + (standIn ? " (demo stand-in)" : "")}));   // the receipt line says it already
  if (e.mode === "handoff-offer" && e.lead) art.append(el("p", {"data-lead": "", text: e.lead}));
  if (e.mode === "handoff-offer") {
    const box = el("div", {class: "consent", role: "group", "aria-labelledby": "consent-title-" + renderEntry.n});
    // Compact consent (A12): one line with the exact text that would be sent, the short notice, the link and two buttons.
    box.append(el("h2", {id: "consent-title-" + renderEntry.n++, text: e.text.split("?")[0] + "?"}));
    box.append(el("blockquote", {"data-preview": "", text: e.preview}));
    const link = el("a", {href: "#how-this-works", "data-how": "", text: e.link || "How this works"});
    link.addEventListener("click", openHow);
    box.append(el("p", {class: "notice"}, el("span", {text: e.text.slice(e.text.indexOf("?") + 1).trim() + " "}), link));
    art.append(box);
  } else if (e.mode === "sent-to-supervisor") {
    // A12.2: compact receipt. The exact text sent is always in the receipt; it is shown visibly when it differs from what
    // the visitor typed (something was removed), and kept for screen readers otherwise, to avoid repeating the question.
    const sentText = e.text.replace(/^Sent to supervisor: /, "");
    const same = sentText === e.typed;
    const r = el("p", {class: "receipt meta", "data-receipt": ""}, el("span", {text: same ? "Sent to supervisor as written ✓" : "Sent to supervisor ✓ "}));
    r.append(el("span", {"data-sent-text": "", class: same ? "sr-only" : "sent-diff", text: same ? " " + sentText : "Sent as: " + sentText}));
    art.append(r);
  } else if (e.mode === "supervisor-restatement") {
    // A13: the sentence is the guide's own, built from registry templates. Labels and project names are <strong>; the
    // visitor's own words (general-question fallback) are plain text. No supervisor-written text is shown here.
    const para = el("p", {"data-restatement": ""});
    if (Array.isArray(e.understood)) for (const seg of e.understood) para.append(seg.strong ? el("strong", {text: seg.text}) : seg.visitor ? el("span", {"data-visitor-words": "", text: seg.text}) : document.createTextNode(seg.text));
    else para.textContent = e.text.replace(/^How I understood you: /, "");
    art.append(el("h3", {text: "How I understood you"}), para);
  } else if (e.mode === "supervisor" && e.sections) {
    if (e.sections.advice.length) {
      art.append(el("h3", {text: "Supervisor's advice"}));
      const ul = el("ul", {"data-advice": ""}); for (const a of e.sections.advice) ul.append(el("li", {text: a})); art.append(ul);
    }
    const facts = [...e.sections.facts.map(f => ({text: f.text, sources: f.sources})), ...e.sections.claims.map(c => ({text: c, sources: ["ACECOG check"]}))];
    if (facts.length) {
      const box = el("div", {class: "facts", "data-facts": ""}, el("h3", {text: "ACECOG facts (checked)"}));
      for (const f of facts) box.append(el("p", {text: f.text}), el("small", {class: "meta", text: "Source: " + f.sources.join(", ")}));
      art.append(box);
    }
    if (e.sections.unavailable.length) art.append(el("p", {"data-unavailable": "", text: "Not available here: " + e.sections.unavailable.length + " requested lookup(s)."}));
  } else {
    art.append(el("p", {text: e.text}));
  }
  if (e.choices?.length) {
    const row = el("div", {"data-choices": "", role: "group", "aria-label": e.mode === "handoff-offer" ? "Send to the supervisor or stay local" : "Choose a reply"});
    for (const [i, c] of e.choices.entries()) {
      const b = el("button", {type: "button", class: i === 0 && /send it|that's right/i.test(c) ? "primary" : "", text: c});
      b.addEventListener("click", () => send(c));
      row.append(b);
    }
    (art.querySelector(".consent") || art).append(row);   // consent buttons sit inside the consent card
  }
  return art;
}
renderEntry.n = 0;
function openHow(ev) { ev?.preventDefault(); const d = $("how-this-works"); d.open = true; d.querySelector("summary").focus(); }

// The question box's label says who answers (A12): the local guide, or general questions going to the supervisor.
function renderStatus(session, send) {
  const s = $("status");
  s.replaceChildren();
  s.classList.toggle("on", session.sharing());
  s.dataset.sharing = String(session.sharing());
  $("form").classList.toggle("on", session.sharing());
  $("qlabel").textContent = session.sharing() ? "Ask a question (general questions go to the supervisor)" : "Ask the local guide";
  if (session.sharing()) {
    const stop = el("button", {type: "button", "data-stop": "", text: "Stop sharing"});
    stop.addEventListener("click", () => send("stop sharing"));
    s.append(el("strong", {text: "Sharing on"}), el("span", {text: "·"}), stop);
  } else {
    s.append(el("span", {text: "Talking to: "}), el("strong", {text: "Local guide"}));
  }
}

export async function start() {
  const params = new URLSearchParams(location.search);
  const bundle = await (await fetch("./guide-ui-bundle.json", {cache: "no-store"})).json();
  $("how-body").innerHTML = bundle.howThisWorksHtml; // built from the repo's guide source with escaping
  const log = $("log");
  const liveMount = el("div", {"data-live-setup": ""});
  log.before(liveMount);
  let shown = 0, inflight = 0, session, generation = 0;
  // Draw each entry the moment the session records it, so receipts and status changes appear while a reply is pending.
  // Each exchange is a turn: the visitor's message, then the replies. Turns stack newest on top (CSS), while the DOM
  // stays in chronological order so screen readers read the conversation in the order it happened.
  let turn = null;
  let offered = [], typed = null;
  function draw(entry) {
    if (this?.gen !== undefined && this.gen !== generation) return;   // an entry from a conversation that was reset: never drawn
    // A12.2: a tap on an offered choice is a small note inside the same exchange, not a new message.
    if (entry.role === "visitor" && offered.includes(entry.text) && turn) {
      const note = el("p", {class: "choice-note meta", "data-mode": "visitor-choice", text: "You chose: " + entry.text});
      turn.append(note); shown++; offered = []; if (session) renderStatus(session, send);
      document.body.dataset.ready = String(shown); return;
    }
    if (entry.role === "visitor" || !turn) { turn = el("div", {class: "turn"}); log.append(turn); if (entry.role === "visitor") typed = entry.text; }
    if (entry.mode === "sent-to-supervisor") entry = {...entry, typed};
    const art = renderEntry(entry, send);
    offered = entry.choices?.length ? entry.choices : (entry.role === "visitor" ? offered : []);
    turn.append(art);
    shown++;
    if (session) renderStatus(session, send);
    const choice = entry.choices?.length ? art.querySelector("[data-choices] button:not(:disabled)") : null;
    if (choice) choice.focus();
    document.body.dataset.ready = String(shown);
  }
  const explorer = createStaticExplorer(bundle);
  // A new conversation for the chosen stand-in (query string for tests; the on-page selector for manual testing).
  // Switching stand-ins ends the old conversation first; anything it still produces (a late timeout or reply) belongs
  // to that generation and is neither drawn nor counted in the new one (QA, PR #67).
  let liveSetup = null;   // aborted when the visitor leaves Live mode (QA on #114)
  async function newSession(kind) {
    session?.end(); session = null;
    liveSetup?.abort(); liveSetup = null;
    liveMount.replaceChildren();
    const gen = ++generation;
    log.replaceChildren(); shown = 0; inflight = 0; turn = null; offered = []; typed = null;
    let supervisor, liveMessage = null;
    if (kind === "live") {
      // The guide's own guard decides, before anything is shown or loaded. The page passes only the recorded E1 approval
      // (S/L-B6-2026-12-17-01); nothing in the address or on the page can change it.
      liveSetup = new AbortController();
      const live = await connectLive({mount: liveMount, el, guard: createSupervisorGateway, liveApproval: E1_LIVE_APPROVAL, notice: bundle.live?.notice, siteKey: bundle.live?.turnstileSiteKey, signal: liveSetup.signal});
      if (gen !== generation) return;   // the visitor switched while the notice or the human check was open
      if (live.status === "ready") liveMount.querySelector("[data-live-notice]").remove();
      else {
        liveSetup.abort();
        liveMount.replaceChildren();
      }
      supervisor = live.supervisor; liveMessage = live.message;
    } else supervisor = chooseSupervisor(kind);
    session = createGuideSession({generate: null, explorer, supervisor,
      supervisorTimeoutMs: Number(params.get("timeout")) || (kind === "slow" ? 8000 : undefined), onEntry: draw.bind({gen})});
    globalThis.bg3ui = {send, session};
    renderStatus(session, send);
    document.body.dataset.ready = "0"; document.body.dataset.inflight = "0";
    if (liveMessage) draw.call({gen}, {role: "guide", mode: "live-status", text: liveMessage});
  }
  const initial = params.get("supervisor") || "demo";
  const pick = $("standin");
  if (pick) { if ([...pick.options].some(o => o.value === initial)) pick.value = initial; pick.addEventListener("change", () => newSession(pick.value)); }
  await newSession(initial);
  // Nothing typed is ever dropped: the session accepts input (including "stay local") while a reply is pending.
  async function send(text) {
    if (!String(text).trim() || !session) return;   // no session while the live notice or human check is open
    for (const b of log.querySelectorAll("[data-choices] button")) b.disabled = true;   // earlier choices are spent
    const gen = generation, mine = session;
    inflight++; document.body.dataset.inflight = String(inflight);
    try { await mine.ask(text); }
    finally {
      if (gen !== generation) return;   // the conversation was reset while this was pending
      inflight--; document.body.dataset.inflight = String(inflight);
      renderStatus(session, send);
      if (!inflight && !log.querySelector("[data-choices] button:not(:disabled)")) $("question").focus();
    }
  }
  $("howlink")?.addEventListener("click", openHow);
  $("form").addEventListener("submit", ev => { ev.preventDefault(); const q = $("question").value; $("question").value = ""; send(q); });

}
start().catch(err => { document.body.dataset.error = String(err); $("log").append(el("p", {text: "The guide couldn't start. The guided Riverbend view is still available."})); });
