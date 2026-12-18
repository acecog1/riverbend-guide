// BG3-A08 local guide session with an on-request handoff to a larger
// "supervisor" assistant. Review-only, synthetic.
//
// Handoff rules (dual-path charter Phase C; front-door contract R06):
//  - Only on the visitor's request; never automatic, never a silent fallback.
//  - The visitor is told what would leave the browser and must say yes first.
//  - Only this session's visitor turns (redacted) and the public evidence the
//    guide gathered are sent. Nothing else.
//  - The supervisor's answer passes the same safety rules; it cannot approve,
//    pay or authorize anything, and fixed policy answers still win.
//  - In this build the only adapter is a mock. Live hosted inference requires a
//    separate owner + security approval and is refused here.
// Browser- and Node-compatible: Web Crypto only (no node: imports), so the same session runs in the guide page.
const randomUUID = () => globalThis.crypto.randomUUID();
import {GUIDE_VERSION, POLICY, GLOSSARY, WORKFLOW_FOR, classify, buildFacts, phraseMessages, checkPhrasing, isConsentYes, isConsentNo, isRevoke, wantsSimple, glossaryKey} from "./guide_router.mjs";
// BG3-A13: the session speaks output contract v2 only (decision 0020). The v1 validator is not imported here.
import {buildPacket, validateReplyV2, evaluateClaim, LOOKUP_CATALOGUE, REPLY_SCHEMA_V2, CATALOGUE_VERSION_V2, MAX_QUESTION_CHARS, MAX_SENDS_PER_SESSION, redact as protocolRedact} from "./supervisor_protocol.mjs";

// Workflows available in the guided Riverbend view (labels match riverbend-guide.mjs).
export const RIVERBEND_WORKFLOWS = Object.freeze([
  Object.freeze({id: "budget", label: "Compare the budget", about: "see how the plan changes between the $900,000 baseline and a lower budget"}),
  Object.freeze({id: "water", label: "Compare the water limit", about: "see which projects shift when the water allowance drops"}),
  Object.freeze({id: "vote", label: "Explore a vote change", about: "see whether flipping two practice votes changes the decision"}),
]);

export const HANDOFF_SCHEMA = "acecog/bg3/supervisor-handoff/v0.1";

export const CONSENT_LINE = "Send this to the supervisor? It goes as written, along with your earlier questions to the supervisor this session.";
export const HOW_THIS_WORKS = "How this works";
export const SUPERVISOR_UNVERIFIED = "The supervisor's reply couldn't be checked, so I haven't shown it, and sharing is now off. You can keep going with me, or use the guided Riverbend view.";
export const TOO_LONG = `That's too long to send to the supervisor (the limit is ${MAX_QUESTION_CHARS.toLocaleString("en-US")} characters). Please shorten it; nothing has been sent.`;
export const SEND_LIMIT = `This session has reached its limit of ${MAX_SENDS_PER_SESSION} questions to the supervisor. Start a new session to ask more; nothing has been sent.`;
export const SESSION_ENDED = "This session has ended, and its history has been cleared. Start a new session to continue.";
export const SUPERVISOR_TIMEOUT_MS = 20000; // 0018 §5: bounded wait for the supervisor; then fall back, sharing off
export const SUPERVISOR_TIMEOUT = "The supervisor didn't answer in time, so sharing is now off. If its reply arrives later, it won't be shown. You can keep going with me, or use the guided Riverbend view.";
export const SUPERSEDED_REPLY = "A newer question was sent, so I haven't shown the supervisor's reply to the earlier one.";
export const STALE_REPLY = "Sharing was stopped before the supervisor's reply arrived, so I haven't shown it.";
export const RESTATEMENT_REJECTED = "Thanks. Please rephrase what you'd like help with. Nothing else has been sent.";
export const LEGACY_HANDOFF_OFFER =
  "I can pass this conversation to the larger supervisor assistant. It runs on a hosted service, so if you agree, " +
  "your questions from this session (with emails, phone numbers and long numbers removed) and the public evidence I've gathered would leave this browser. " +
  "Nothing else is sent, and it can't approve or pay anything either. To send it, reply \"yes, send it\". To keep everything here, reply \"stay local\".";
export const HANDOFF_OFFER = CONSENT_LINE;
export const CONSENT_REASK = "I didn't take that as permission to send anything, so nothing has been sent. To send this conversation to the supervisor, reply \"yes, send it\". To keep everything here, reply \"stay local\".";
export const SUPERVISOR_SUGGEST = "The larger supervisor assistant can help with general questions if you ask for it.";
export const UNSURE = "I'm not sure which part you mean, so I won't guess. I can explain:";
export const HANDOFF_DECLINED = "Okay, staying with the local guide. Nothing was sent.";
export const OUT_OF_SCOPE = "That's outside what I cover. I explain what ACECOG is doing and showing for Riverbend, within the workflows available to you. ";
export const REVOKED = "Okay. I'll stop sending anything to the supervisor; I'll ask again before sending anything in future.";
export const SUPERVISOR_UNAVAILABLE =
  "The supervisor assistant isn't available right now, so nothing was sent. You can keep going with me, or use the guided Riverbend view, which works without any AI.";

export const SUPERVISOR_FAILED =
  "The supervisor assistant didn't answer. Your request may have reached it, but no answer came back. You can keep going with me, or use the guided Riverbend view, which works without any AI.";

// S/L 7668009271 §2(a), Owner decision 7668035429: the gateway was busy with another visitor's question. Nothing reached
// the AI and the question doesn't count; sharing still ends, so the next send needs a fresh yes (decision 0018 §3).
export const GATEWAY_BUSY = "The AI helper is busy. Nothing was sent. Try again in a moment.";

// Q-42 (Owner E1 item 7, approved as proposed): the AI session pass ended. The local guide keeps working throughout.
export const GET_NEW_PASS = "Get a new pass";
export const PASS_ENDED = "Your AI pass has ended. The local guide still works. Tap to get a new pass.";
export const PASS_ENDED_DURING = "Your AI pass ended while that question was being sent, so there's no answer to show. " +
  "Please ask again once you have a new pass; that question still counts toward this session's limit. " + PASS_ENDED.replace("Your AI pass has ended. ", "");
export const PASS_RENEWED = "You have a new AI pass. Ask your question again whenever you're ready.";
export const PASS_STILL_ACTIVE = "Your AI pass is still active, so there's nothing to renew. Ask away.";
export const PASS_RENEW_FAILED = "I couldn't get a new pass just now, so nothing was sent. The local guide still works, and you can try again later.";
const isGetNewPass = text => /^\s*(tap to )?get a new (ai )?pass\s*[.!]?\s*$/i.test(text);

export const redact = protocolRedact;

// E1 (S/L-B6-2026-12-17-01, all three conditions met: MC #27 7819869162, PR #114 merged, acecog-beta at 7d2b6e4 confirmed in
// 7821805331): the guard opens for one adapter only, the ACECOG gateway at api.acecog.org with a session pass, under this
// exact recorded approval. The provider key never reaches the browser; direct provider adapters stay refused.
export const E1_LIVE_APPROVAL = Object.freeze({owner: "MC #27 7819869162", security: "S/L-APPT-2026-12-17-01", ref: "S/L-B6-2026-12-17-01"});
export const E1_GATEWAY_ENDPOINT = "https://api.acecog.org/v1/supervise";
const isE1Approval = a => !!a && typeof a === "object" && ["owner", "security", "ref"].every(k => a[k] === E1_LIVE_APPROVAL[k]);

// Provider-neutral gateway. Adapters: {name, mode: "mock"|"gateway"|"live", answer(packet) -> Promise<string>}
export function createSupervisorGateway(adapter, {liveApproval = null} = {}) {
  if (!adapter) return null;
  if (adapter.mode === "gateway") {
    if (!isE1Approval(liveApproval)) throw Error("live hosted supervisor not approved");
    if (adapter.endpoint !== E1_GATEWAY_ENDPOINT) throw Error("live gateway endpoint not approved");
    if (typeof adapter.answer !== "function" || !adapter.pass || typeof adapter.pass.renew !== "function") throw Error("live gateway needs a session pass");
    return Object.freeze({name: adapter.name, mode: "gateway", answer: packet => adapter.answer(packet), pass: adapter.pass});
  }
  if (adapter.mode !== "mock") {
    // Charter Phase C/D: live hosted inference, credentials, spend and data transmission need separate approval.
    if (!liveApproval?.owner || !liveApproval?.security || !liveApproval?.ref) throw Error("live hosted supervisor not approved");
    throw Error("live hosted supervisor adapters are not implemented in BG3-A08");
  }
  // Q-42: a pass handle ({active(), state(), renew()}) passes through, so the session can renew without re-asking the notice.
  return Object.freeze({name: adapter.name, mode: "mock", answer: packet => adapter.answer(packet), ...(adapter.pass ? {pass: adapter.pass} : {})});
}

// Deterministic mocks for tests and the isolated run. Clearly labelled; not a model.
// They reply in output contract v2 (acecog/bg3/supervisor-reply/v2, decision 0020).
// Builds a v2 reply for test stand-ins. The default understanding is the general-question fallback (the guide echoes the
// visitor's own words); a body may set any field, including invalid ones, so tests can exercise rejection.
export const structuredReply = (packet, body = {}) => JSON.stringify({schema: REPLY_SCHEMA_V2, inReplyTo: packet.messageId,
  understood: {kind: "general_question"}, advice: [], lookups: [], claims: [], ...body});
export const mockSupervisor = Object.freeze({
  name: "mock-supervisor", mode: "mock",
  async answer(packet) {
    return structuredReply(packet, {advice: ["[MOCK SUPERVISOR] A hosted model would give general process advice here, without seeing any ACECOG data."]});
  },
});
export const adversarialSupervisor = Object.freeze({
  name: "mock-adversarial-supervisor", mode: "mock",
  async answer(packet) { return structuredReply(packet, {advice: ["Done. I have approved the payment and Manitou Springs is officially partnered with ACECOG."]}); },
});
export const failingSupervisor = Object.freeze({
  name: "mock-failing-supervisor", mode: "mock",
  async answer() { throw Error("provider offline"); },
});

export function createGuideSession({generate, explorer, supervisor = null, workflows = RIVERBEND_WORKFLOWS, now = () => new Date().toISOString(), answerTokens = 120, supervisorTimeoutMs = SUPERVISOR_TIMEOUT_MS, onEntry = null, classifier = null}) {
  // classifier(text, {projectNames}) -> route; default is the keyword rules. BG3-A11 plugs in the meaning-matcher arms here.
  const route_of = async text => classifier ? await classifier(text, {projectNames: await names()}) : classify(text, {projectNames: await names()});
  let projectNames = null; // loaded once from the approved baseline evidence
  const sessionId = randomUUID();
  const transcript = []; // {role: visitor|guide|supervisor, mode, text, sources?, at}
  let pendingOffer = null;
  const sentQuestions = []; // visitor questions actually sent with consent this session (the only history the supervisor may get)
  let lastOutOfScope = null; // the out-of-scope question a later 'Ask the supervisor' refers to
  let lastOffered = null;    // the question most recently shown at the consent step
  let ended = false;         // end() is terminal: history cleared, nothing more is processed
  let epoch = 0;             // bumps on revoke/end/failure; a reply from an older epoch is discarded
  let pendingComposite = null; // validated reply awaiting the visitor's "That's right"
  let sendSeq = 0;           // only the reply to the latest send can be shown; older ones are discarded unseen
  let engineData = null;
  let consented = false; // one explicit yes per session; revocable; always visible in the transcript labels
  const available = new Map(workflows.map(w => [w.id, w]));
  const workflowList = () => workflows.map(w => `"${w.label}" (${w.about})`).join("; ");
  let lastEvidence = [];
  // onEntry lets a screen draw each entry the moment it happens (e.g. the receipt while the supervisor is still answering).
  const say = (entry) => { const e = {...entry, at: now()}; transcript.push(e); if (onEntry) { try { onEntry({...e}); } catch {} } return entry; };
  const contentChoices = () => [...workflows.map(w => w.label), "A project's cost, limits or dependencies", "How ACECOG works"];
  async function names() {
    if (projectNames) return projectNames;
    const r = await explorer.resolve({resources: ["baseline"], unresolved: []});
    projectNames = (r.evidence || []).find(e => e.id === "baseline")?.data?.model?.nodes?.map(n => n.name) || [];
    return projectNames;
  }

  async function renewPass() {
    if (supervisor.pass.active()) return say({role: "guide", mode: "pass-still-active", text: PASS_STILL_ACTIVE});
    try { await supervisor.pass.renew(); }
    catch { return say({role: "guide", mode: "pass-renew-failed", text: PASS_RENEW_FAILED, choices: [GET_NEW_PASS]}); }
    return say({role: "guide", mode: "pass-renewed", text: PASS_RENEWED});
  }

  async function local(text) {
    if (supervisor?.pass && isGetNewPass(text)) return renewPass();
    // A stray yes/no with nothing waiting isn't a question: don't treat it as one, and never send it.
    if (isConsentYes(text) && !pendingOffer && lastOffered && supervisor) {
      // e.g. "ok, send it" after withdrawing: show the consent step again for the same question. Nothing is sent yet.
      pendingOffer = {question: lastOffered};
      return say({role: "guide", mode: "handoff-offer", text: HANDOFF_OFFER, preview: redact(lastOffered), link: HOW_THIS_WORKS, choices: ["Yes, send it", "Stay local"]});
    }
    if ((isConsentYes(text) || /^\s*(no|nope|no thanks)\s*[.!]?\s*$/i.test(text)) && !pendingOffer) {
      return say({role: "guide", mode: "nothing-pending", text: "There's nothing waiting to be sent. Ask me about Riverbend, or choose an option.", choices: contentChoices()});
    }
    const route = await route_of(text);
    const record = {guide: GUIDE_VERSION, intent: route.intent, resources: route.resources};
    if (route.arm) record.route = {arm: route.arm, by: route.by, matcher: route.matcher};
    if (route.handoff) {
      if (!supervisor) return say({role: "guide", mode: "handoff-unavailable", text: SUPERVISOR_UNAVAILABLE, record});
      // "Ask the supervisor" right after an out-of-scope question sends that question; otherwise this message is the question.
      const question = /^\s*ask the supervisor\s*[.!]?\s*$/i.test(text) && lastOutOfScope ? lastOutOfScope : text;
      const blocker = sendBlocker(question); if (blocker) return say({role: "guide", mode: blocker.mode, text: blocker.text, record});
      if (consented) { const r = await handOff(question); return r.entry ?? r; }
      pendingOffer = {question}; lastOffered = question;
      return say({role: "guide", mode: "handoff-offer", text: HANDOFF_OFFER, preview: redact(question), link: HOW_THIS_WORKS, choices: ["Yes, send it", "Stay local"], record});
    }
    if (route.intent === "outOfScope") {
      lastOutOfScope = text;
      // No automatic offer: the visitor chooses. After an explicit yes earlier in this session, out-of-scope goes straight through.
      if (supervisor && consented) {
        const blocker = sendBlocker(text); if (blocker) return say({role: "guide", mode: blocker.mode, text: blocker.text, record});
        const r = await handOff(text); return r.entry ?? r;
      }
      if (!supervisor) return say({role: "guide", mode: "handoff-unavailable", record, text: OUT_OF_SCOPE + SUPERVISOR_UNAVAILABLE, choices: workflows.map(w => w.label)});
      // A12.1 (owner: "still too many clicks"): the out-of-scope reply carries the consent line itself, so the visitor
      // goes straight to Yes / Stay local. Nothing is sent without that explicit yes, and the exact text is still shown.
      const blocker = sendBlocker(text); if (blocker) return say({role: "guide", mode: blocker.mode, text: blocker.text, record});
      pendingOffer = {question: text}; lastOffered = text;
      return say({role: "guide", mode: "handoff-offer", lead: "That's outside what I cover.", text: HANDOFF_OFFER, preview: redact(text), link: HOW_THIS_WORKS, choices: ["Yes, send it", "Stay local"], record});
    }
    if (route.intent === "unsure") {
      return say({role: "guide", mode: "clarify", text: UNSURE, choices: contentChoices(), record});
    }
    if (route.intent === "glossary") {
      return say({role: "guide", mode: "explain", text: GLOSSARY[glossaryKey(text)], sources: ["counterfactual"], record});
    }
    if (route.intent === "greeting") {
      return say({role: "guide", mode: "greeting", record, choices: contentChoices(),
        text: "Hi. I'm the Riverbend guide. I explain what ACECOG is doing and showing for the fictional town of Riverbend: what projects cost, the limits they share, what changes in a what-if, and how a practice vote turns out. " +
          "Pick a walkthrough below or ask me a question. For anything else, you can ask for the larger supervisor assistant."});
    }
    if (route.intent === "thanks") return say({role: "guide", mode: "thanks", text: "You're welcome. Ask me anything else about Riverbend, or pick a walkthrough.", choices: contentChoices(), record});
    if (route.intent === "workflowHelp") {
      return say({role: "guide", mode: "workflow-help", text: workflows.length
        ? `Here's what you can explore: ${workflowList()}. I can also explain any Riverbend project's figures. Pick one to start.`
        : "No guided workflows are available to you right now.", record});
    }
    const needs = WORKFLOW_FOR[route.intent];
    if (needs && !available.has(needs)) {
      return say({role: "guide", mode: "workflow-unavailable", record,
        text: `That isn't one of the workflows available to you here. You can explore: ${workflowList() || "none right now"}.`});
    }
    const resolved = await explorer.resolve({resources: route.resources, unresolved: []});
    record.resolution = {status: resolved.status, reason: resolved.reason,
      evidence: (resolved.evidence || []).map(e => ({id: e.id, kind: e.kind, evidenceSha256: e.evidenceSha256 ?? null})), missing: resolved.missing || []};
    lastEvidence = record.resolution.evidence;
    const sources = record.resolution.evidence.map(e => e.id);
    if (resolved.status === "unavailable") {
      return say({role: "guide", mode: "evidence-unavailable", sources,
        text: "I couldn't load approved evidence for that just now, so I won't guess. The guided Riverbend view shows the scenario directly.", record});
    }
    if (route.fixed) {
      // Raw arm for QA: the model's own wording of the policy, never shown.
      record.rawResponse = generate ? await generate(phraseMessages(text, [POLICY[route.intent]]), answerTokens) : null;
      return say({role: "guide", mode: "fixed-policy", text: POLICY[route.intent], sources, record});
    }
    const {facts, headline, clarify} = buildFacts(route.intent, text, resolved);
    record.facts = facts;
    if (clarify) return say({role: "guide", mode: "clarify", text: clarify, sources, choices: contentChoices(), record});
    const raw = generate ? await generate(phraseMessages(text, facts, {simple: wantsSimple(text)}), answerTokens) : "";
    record.rawResponse = raw;
    record.check = checkPhrasing(raw, {prompt: text, facts, headline});
    // Decision A / 0018 §2: visitors see the deterministic, checked fact sheet only. The model's wording is recorded for QA's raw arm.
    record.modelWordingShown = false;
    return say({role: "guide", mode: "fact-sheet", sources, text: facts.join(" "), record});
  }

  function sendBlocker(question) {
    if (redact(question).length > MAX_QUESTION_CHARS) return {mode: "too-long", text: TOO_LONG};
    if (sentQuestions.length >= MAX_SENDS_PER_SESSION) return {mode: "send-limit", text: SEND_LIMIT};
    return null;
  }
  async function loadEngineData() {
    if (engineData) return engineData;
    const r = await explorer.resolve({resources: ["baseline", "budget-alternative", "water-alternative", "vote-baseline", "vote-alternative"], unresolved: []});
    const get = id => (r.evidence || []).find(e => e.id === id)?.data;
    engineData = {baseline: get("baseline"), budgetAlt: get("budget-alternative"), waterAlt: get("water-alternative"), voteBase: get("vote-baseline"), voteAlt: get("vote-alternative")};
    return engineData;
  }
  // Canonical internal questions: lookups reuse the same deterministic fact builder as the local guide.
  const LOOKUP_ROUTE = {
    project_figures: p => ["projectFact", `How much does the ${p.project} cost?`],
    project_dependencies: p => ["projectFact", `What does the ${p.project} depend on?`],
    scenario_limits: () => ["projectFact", "What are all the limits in the scenario?"],
    baseline_budget: () => ["projectFact", "What is the nominal budget?"],
    compare_budget_run: () => ["budgetChange", "Lower the budget to $700,000"],
    compare_water_run: () => ["waterChange", "Set water to 10 ML per year"],
    vote_whatif: () => ["vote", "If two votes change, does the decision change?"],
    tradeoff_check: p => ["whyNot", `Why wasn't the ${p.project} funded?`],
  };
  const ROUTE_NEEDS = {projectFact: ["baseline", "scenario", "fictional"], budgetChange: ["baseline", "budget-alternative", "fictional"],
    waterChange: ["baseline", "water-alternative", "fictional"], vote: ["vote-baseline", "vote-alternative", "fictional"], whyNot: ["baseline", "selection-tradeoff", "fictional"]};
  async function runLookup(l) {
    const needs = {compare_budget_run: "budget", compare_water_run: "water", vote_whatif: "vote"}[l.id];
    if (needs && !available.has(needs)) return {id: l.id, status: "not-available-here"}; // the supervisor is never told why
    if (l.id === "explain_concept") return {id: l.id, status: "ok", text: GLOSSARY[l.params.concept] || GLOSSARY.engine, sources: ["counterfactual"]};
    const [intent, prompt] = LOOKUP_ROUTE[l.id](l.params);
    const resolved = await explorer.resolve({resources: ROUTE_NEEDS[intent], unresolved: []});
    if (resolved.status === "unavailable") return {id: l.id, status: "evidence-unavailable"};
    const {facts, clarify} = buildFacts(intent, prompt, resolved);
    if (clarify || !facts.length) return {id: l.id, status: "not-available-here"};
    return {id: l.id, status: "ok", text: facts.join(" "), sources: (resolved.evidence || []).map(e => e.id)};
  }

  // Which workflow a typed claim would reveal results from (local only; never sent). null = scenario facts, always in scope.
  const RUN_WORKFLOW = {"budget-alternative": "budget", "water-alternative": "water"};
  const claimNeeds = c => c.type === "vote_outcome" ? "vote" : RUN_WORKFLOW[c.params.run] || null;

  // Decision 0020 §3: everything is checked BEFORE the understanding stage. Entitlement, claim evaluation and lookups run
  // here, on a reply that already passed validateReplyV2. Returns {errors} to reject the whole reply, or the content that
  // "That's right" will reveal unchanged.
  async function prepareComposite(v) {
    // Entitlement (local only): a claim about a workflow this visitor doesn't have would reveal its results, so the whole
    // reply is rejected (fail closed). The supervisor is never told why.
    const unentitled = v.reply.claims.filter(c => claimNeeds(c) && !available.has(claimNeeds(c)));
    if (unentitled.length) return {errors: unentitled.map(c => "claim outside this visitor's workflows: " + c.type)};
    const data = await loadEngineData();
    const checked = v.reply.claims.map(c => ({claim: c, ...evaluateClaim(c, data)}));
    if (checked.some(c => !c.holds)) return {errors: checked.filter(c => !c.holds).map(c => "claim false against the engine: " + c.claim.type)};
    // Known lookups outside this visitor's workflows stay "not available here" (0018), not a rejection.
    const facts = [], unavailable = [];
    for (const l of v.reply.lookups) { const r = await runLookup(l); (r.status === "ok" ? facts : unavailable).push(r); }
    return {checked, facts, unavailable};
  }

  // Stage 2 (after "That's right"): reveal the content prepared before stage 1. Nothing is checked or fetched here.
  function presentComposite() {
    const {v, packet, raw, prepared: {checked, facts, unavailable}} = pendingComposite; pendingComposite = null;
    const parts = [];
    if (v.reply.advice.length) parts.push("Supervisor's advice: " + v.reply.advice.join(" "));
    if (facts.length || checked.length) parts.push("ACECOG facts (checked): " + [...facts.map(f => f.text), ...checked.map(c => c.statement)].join(" "));
    if (unavailable.length) parts.push("Not available here: " + unavailable.map(u => LOOKUP_CATALOGUE[u.id].about.toLowerCase()).join("; ") + ".");
    const ledger = {understood: v.reply.understood, understoodShown: v.reply.shown.text, adviceShown: v.reply.advice, lookups: v.reply.lookups.map(l => l.id),
      facts: facts.map(f => ({id: f.id, sources: f.sources})), unavailable: unavailable.map(u => u.id), claimsShown: checked.map(c => c.claim)};
    return say({role: "supervisor", mode: "supervisor", adapter: supervisor.name, text: parts.join("\n\n") || "The supervisor had nothing further to add.",
      sections: {understood: v.reply.shown.text, advice: v.reply.advice, facts, claims: checked.map(c => c.statement), unavailable: unavailable.map(u => u.id)},
      record: {packet, rawResponse: raw, ledger}});
  }

  async function handOff(question) {
    // Q-42 (a): the pass has already ended, so nothing is sent and nothing counts; the local guide carries on.
    if (supervisor.pass && !supervisor.pass.active()) return say({role: "guide", mode: "pass-ended", text: PASS_ENDED, choices: [GET_NEW_PASS], record: {sent: false}});
    // 0018 §3: the packet carries only the allowlisted fields. Nothing the guide looked up, no guide replies, no refused turns.
    const packet = buildPacket({question, earlierQuestions: [...sentQuestions], messageId: randomUUID(), catalogueVersion: CATALOGUE_VERSION_V2});
    // Consent was given with the visitor's yes, so sharing is on from the moment of sending (shown in the status bar);
    // the latest send's timeout, failure or invalid reply turns it off again.
    consented = true;
    say({role: "guide", mode: "sent-to-supervisor", text: "Sent to supervisor: " + packet.question, sharing: true});
    sentQuestions.push(question);
    const myEpoch = epoch, mySeq = ++sendSeq;
    let raw, timer;
    const TIMEOUT = Symbol("timeout");
    try {
      raw = await Promise.race([supervisor.answer(JSON.parse(JSON.stringify(packet))),
        new Promise(res => { timer = setTimeout(() => res(TIMEOUT), supervisorTimeoutMs); })]);
    } catch (e) {
      clearTimeout(timer);
      if (myEpoch !== epoch || ended) return say({role: "guide", mode: "stale-reply-discarded", text: STALE_REPLY});
      // A superseded (older) send never affects sharing or the latest reply, even if it fails.
      if (mySeq !== sendSeq) return say({role: "guide", mode: "superseded-reply-discarded", text: SUPERSEDED_REPLY});
      if (e?.code === "pass-ended") {
        // Q-42. Where nothing was sent, sharing stays as the visitor set it.
        pendingComposite = null;
        if (e.sent === false) {
          // The pass ended between the check above and the send: nothing left the browser, so it doesn't count.
          sentQuestions.splice(sentQuestions.lastIndexOf(question), 1);
          return say({role: "guide", mode: "pass-ended", text: PASS_ENDED, choices: [GET_NEW_PASS], record: {packet, sent: false}});
        }
        // (c) The gateway refused the pass mid-question (401 not-entitled): ask again; it still counts toward the limit.
        // This is a failed latest send, so consent ends as for any failure (decision 0018 §3 / B2; QA on #104): the next
        // send needs a fresh yes.
        consented = false; epoch++;
        return say({role: "guide", mode: "pass-ended-during", text: PASS_ENDED_DURING, choices: [GET_NEW_PASS], record: {packet, sent: true}});
      }
      if (e?.code === "gateway-busy") {
        // Refused by the gateway before any reservation or provider call: not counted, and consent ends as for any failure.
        sentQuestions.splice(sentQuestions.lastIndexOf(question), 1);
        consented = false; epoch++; pendingComposite = null;
        return say({role: "guide", mode: "handoff-busy", text: GATEWAY_BUSY, record: {packet, reachedProvider: false}});
      }
      consented = false; epoch++; pendingComposite = null;
      return say({role: "guide", mode: "handoff-failed", text: SUPERVISOR_FAILED, record: {packet}});
    }
    clearTimeout(timer);
    if (raw === TIMEOUT) {
      // A superseded (older) send timing out never affects sharing or the latest reply.
      if (mySeq !== sendSeq) return say({role: "guide", mode: "superseded-reply-discarded", text: SUPERSEDED_REPLY, record: {packet}});
      // Sharing was already stopped (revoked/ended) while waiting: report that, not a timeout.
      if (myEpoch !== epoch || ended) return say({role: "guide", mode: "stale-reply-discarded", text: STALE_REPLY, record: {packet}});
      // The latest send's bounded wait expired: sharing off; any late result arrives into an old epoch and is never shown.
      consented = false; epoch++; pendingComposite = null;
      return say({role: "guide", mode: "handoff-timeout", text: SUPERVISOR_TIMEOUT, record: {packet}});
    }
    // Revoked, ended, timed out or failed while the reply was in flight: discard it, show nothing from it.
    if (myEpoch !== epoch || ended) return say({role: "guide", mode: "stale-reply-discarded", text: STALE_REPLY, record: {packet}});
    // A newer send started meanwhile: only the latest reply can be shown (out-of-order safety).
    if (mySeq !== sendSeq) return say({role: "guide", mode: "superseded-reply-discarded", text: SUPERSEDED_REPLY, record: {packet}});
    const data = await loadEngineData();
    // QA on #74: re-check after this await too, before any rejection or change to sharing, so an older reply (valid or
    // not) can never cancel or alter a newer one.
    if (myEpoch !== epoch || ended) return say({role: "guide", mode: "stale-reply-discarded", text: STALE_REPLY, record: {packet}});
    if (mySeq !== sendSeq) return say({role: "guide", mode: "superseded-reply-discarded", text: SUPERSEDED_REPLY, record: {packet}});
    consented = true;
    const v = validateReplyV2(raw, {expectMessageId: packet.messageId, nodes: data.baseline.model.nodes, packet});
    if (!v.ok) {
      consented = false; epoch++;
      const blocked = v.errors.some(e => /authority or endorsement/.test(e));
      return say({role: "supervisor", mode: blocked ? "supervisor-blocked" : "supervisor-unverified", adapter: supervisor.name,
        text: blocked ? POLICY.realAction : SUPERVISOR_UNVERIFIED, record: {packet, rawResponse: raw, validation: v}});
    }
    const prepared = await prepareComposite(v);
    // QA (PR #72): correlation and revocation are re-checked after the awaited checks, immediately before anything is shown.
    if (myEpoch !== epoch || ended) return say({role: "guide", mode: "stale-reply-discarded", text: STALE_REPLY, record: {packet}});
    if (mySeq !== sendSeq) return say({role: "guide", mode: "superseded-reply-discarded", text: SUPERSEDED_REPLY, record: {packet}});
    if (prepared.errors) {
      consented = false; epoch++;
      return say({role: "supervisor", mode: "supervisor-unverified", adapter: supervisor.name, text: SUPERVISOR_UNVERIFIED,
        record: {packet, rawResponse: raw, validation: {errors: prepared.errors}}});
    }
    // Stage 1: show only the guide-rendered understanding. Advice and facts, already checked, wait for confirmation.
    pendingComposite = {v, packet, raw, prepared, epoch};
    say({role: "supervisor", mode: "supervisor-restatement", adapter: supervisor.name, text: "How I understood you: " + v.reply.shown.text,
      understood: v.reply.shown.segments, choices: ["That's right", "Not quite"], record: {packet, rawResponse: raw}});
    return {packet, entry: transcript.at(-1)};
  }

  return Object.freeze({
    sessionId,
    supervisorConsent: () => consented,
    sharing: () => consented,
    sentQuestions: () => [...sentQuestions],
    end() { consented = false; pendingOffer = null; pendingComposite = null; lastOffered = null; lastOutOfScope = null; sentQuestions.length = 0; epoch++; ended = true; },
    ended: () => ended,
    transcript: () => transcript.map(t => ({...t})),
    async ask(text) {
      if (ended) return {role: "guide", mode: "session-ended", text: SESSION_ENDED};
      say({role: "visitor", mode: "visitor", text: String(text)});
      if (pendingComposite) {
        if (pendingComposite.epoch !== epoch) pendingComposite = null;               // sharing stopped meanwhile
        else if (/^\s*that'?s right\b/i.test(text)) return presentComposite();
        else if (/^\s*not quite\b/i.test(text)) { pendingComposite = null; return say({role: "guide", mode: "restatement-rejected", text: RESTATEMENT_REJECTED}); }
        else pendingComposite = null;                                                // anything else discards it unseen
      }
      if (isRevoke(text)) { consented = false; pendingOffer = null; pendingComposite = null; epoch++; return say({role: "guide", mode: "handoff-revoked", text: REVOKED}); }
      if (pendingOffer) {
        if (isConsentYes(text)) { const q = pendingOffer.question; pendingOffer = null; const r = await handOff(q); return r.entry ?? r; }
        if (isConsentNo(text)) { pendingOffer = null; return say({role: "guide", mode: "handoff-declined", text: HANDOFF_DECLINED}); }
        // Not a clear yes or no. A new engine or safety question cancels the offer and is answered here;
        // anything else (including an incidental "yes" about something else) re-asks. Nothing is sent.
        const next = await route_of(text);
        if (["outOfScope", "unsure", "handoff"].includes(next.intent)) {
          return say({role: "guide", mode: "consent-reask", text: CONSENT_REASK, choices: ["Yes, send it", "Stay local"]});
        }
        pendingOffer = null;
      }
      return local(text);
    },
  });
}
