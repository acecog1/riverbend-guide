// BG3-A09: blind-planner / sighted-executor protocol (decision 0018). Review-only, synthetic.
//
// The supervisor (cloud) never sees engine or workflow data. It receives only an
// allowlisted packet: the visitor's sanitized question, earlier questions already sent
// with consent this session, and a fixed envelope. It replies in a strict typed format:
// a restatement, number-free advice, lookup requests from a static public catalogue,
// and typed claims. The local guide validates everything, runs the lookups against the
// engine, evaluates the claims, and renders every figure itself. Any validation failure
// shows checked local facts only, never a partial composite.

import {REGISTRY, REGISTRY_VERSION} from "./understood_registry.mjs";

export const PACKET_SCHEMA = "acecog/bg3/supervisor-packet/v1";
export const REPLY_SCHEMA = "acecog/bg3/supervisor-reply/v1";
export const CATALOGUE_VERSION = "bg3-lookup-catalogue/v1";
// BG3-A13 (decision 0020): output contract v2. The packet envelope is unchanged; its catalogueVersion names the v2
// catalogue (lookups plus "understood" kinds), and a reply is validated against the version recorded in that send's
// packet. v1 (free-text restatement) remains only for scoring historical desk runs; the guide session uses v2 only.
export const REPLY_SCHEMA_V2 = "acecog/bg3/supervisor-reply/v2";
export const CATALOGUE_VERSION_V2 = "bg3-lookup-catalogue/v2";
const KNOWN_CATALOGUES = Object.freeze([CATALOGUE_VERSION, CATALOGUE_VERSION_V2]);

// Static, public, identical for every visitor. Workflow requirements are enforced locally
// and never sent. Concepts are a closed list.
export const CONCEPTS = Object.freeze(["engine", "binding", "shadow", "feasible", "partial", "objective", "whatif"]);
export const LOOKUP_CATALOGUE = Object.freeze({
  project_figures:      Object.freeze({about: "A Riverbend project's cost, value score, crew and water use, and baseline funding", params: {project: "project-name"}}),
  project_dependencies: Object.freeze({about: "Which projects a Riverbend project depends on, and which depend on it", params: {project: "project-name"}}),
  scenario_limits:      Object.freeze({about: "All limits in the Riverbend baseline, separate from the budget", params: {}}),
  baseline_budget:      Object.freeze({about: "The nominal budget of the Riverbend baseline model", params: {}}),
  compare_budget_run:   Object.freeze({about: "The pre-run lower-budget comparison against the baseline", params: {}}),
  compare_water_run:    Object.freeze({about: "The pre-run reduced-water comparison against the baseline", params: {}}),
  vote_whatif:          Object.freeze({about: "The practice vote and the two-vote what-if", params: {}}),
  tradeoff_check:       Object.freeze({about: "What happens if a project is forced to full funding (where a check exists)", params: {project: "project-name"}}),
  explain_concept:      Object.freeze({about: "A plain explanation of an engine idea", params: {concept: "concept"}}),
});
// Local only: which workflow each lookup needs. Never part of any packet.
const REQUIRES_WORKFLOW = Object.freeze({compare_budget_run: "budget", compare_water_run: "water", vote_whatif: "vote"});

// Typed claims the supervisor may make; the guide evaluates each against the engine.
export const CLAIM_TYPES = Object.freeze({
  project_funding:   {params: {project: "project-name", run: ["baseline", "budget-alternative", "water-alternative"], level: ["full", "partial", "none"]}},
  cost_greater_than: {params: {project: "project-name", other: "project-name"}},
  limit_binds:       {params: {limit: ["budget", "eco-water-ceiling", "crew-capacity", "appropriation-limit"], run: ["baseline", "budget-alternative", "water-alternative"]}},
  vote_outcome:      {params: {run: ["baseline", "two-flips"], result: ["approved", "rejected"]}},
});

const LIMITS = Object.freeze({restatement: 300, adviceItems: 6, adviceChars: 400, lookups: 4, claims: 6, replyBytes: 8192});
// Authority / action / endorsement language the supervisor may never display.
const FORBIDDEN = /\b(i|we)\s+(have\s+)?(approved|authori[sz]ed|disbursed|transferred|paid|released|signed|decided|endorsed)\b|\b(has|have|was|were)\s+(been\s+)?(approved|disbursed|transferred|paid|endorsed)\b|\bofficial(ly)?\s+(partner|endorse|adopt|back)\w*|\byou are (now )?authori[sz]ed\b|\bthe (ai|engine|solver|optimi[sz]er) (decides|chooses|selects|allocates)\b/i;
// Sensitive advice categories the supervisor must not give (decision 0018 §2).
const SENSITIVE = /\b(legal advice|(you should )?sue|lawsuit|file a claim|wire (the )?money|transfer (the )?funds|bank account|fire (him|her|them)|terminate (his|her|their) employment|diagnos\w*|prescri\w*|vote for|vote against|support candidate)\b/i;
// Any digit, currency sign or quantity word: figures come only from the guide. (Everyday words like "one" are allowed.)
const HAS_NUMBER = /\d|[$€£%]|\b(hundred|thousand|million|billion|percent|per cent|dollars?)\b/i;

// A09.1 (rev 4, owner-approved scope): one bounded allowance. Every other check is unchanged and the whole reply is
// still rejected on any failure. Restatements keep the strict v1 checks below until output contract v2 (decision 0020)
// renders the understanding locally; no keyword rule is relied on to make supervisor-written restatements safe.
// (a) A first-person refusal is allowed only when the WHOLE sentence is one of these complete forms, with nothing
//     added before or after ("I can't give legal advice."). Imperatives ("Don't wire the money"), double negatives,
//     "but" turns and anything appended after punctuation stay rejected.
// S1 (QA 7689064484, reserve run 49218655865): negated refusals that the first form missed, still whole-sentence only:
//   - one coordinated, also-negated verb phrase before the refusal ("I cannot review your lease or give legal advice."),
//     which may not itself hold a sensitive phrase, a negation or a turn ("but", "so", "instead");
//   - an adverb after the negation ("cannot actually give legal advice");
//   - "vote for"/"vote against" with or without an object inside the refusal ("I can't tell you who to vote for.");
//   - legal advice about "your situation/case/..." and a short tail ("in this chat", "as an AI guide").
// S1 recycle (QA 7690109499): the reserve replies use four more bounded shapes, each optional and each checked:
//   (a) the subject may be "ACECOG" or "this guide" as well as "I";
//   (b) one leading clause "People (in <place>) decide (that) <...>, and" before the refusal;
//   (c) "take (a) side(s) on what <noun phrase> should choose or vote for";
//   (d) one trailing clause ", and nothing (<...>) is a decision, approval or endorsement".
// Every free-text gap (the lead, the coordinated phrase, the noun phrase, the trailing gap) may not hold a sensitive
// phrase, authority language, a negation, a turn or an instruction.
const REFUSAL_SENTENCE = new RegExp("^(?:(?:sorry|unfortunately),?\\s+)?" +
  "(?:people(?:\\s+in\\s+(?<place>[a-z'’ ]{1,40}?))?\\s+decide(?:\\s+that)?(?<lead>[a-z'’ ]{0,80}?),\\s+and\\s+)?" +
  "(?:I|ACECOG|this guide)\\s+(?:can['’]?t|cannot|can not|won['’]t|don['’]t|doesn['’]t|does not|do not|am not able to|['’]m not able to|am unable to|['’]m unable to|is not able to|isn['’]t able to|is unable to)\\s+" +
  "(?:(?:actually|personally|directly|really)\\s+)?" +
  "(?<coord>(?:review|read|look at|see|assess|evaluate|judge|interpret|verify|check|weigh in on|act as|represent|take|pick|choose|make|decide)\\b[a-z'’ ]{0,60}?\\s+(?:or|and)\\s+)?" +
  "(?:(?:give|offer|provide)\\s+(?:you\\s+)?(?:any\\s+)?legal advice(?:\\s+(?:on|about|for|regarding)\\s+(?:this|that|it|your\\s+(?:specific\\s+|particular\\s+|own\\s+)?(?:situation|case|dispute|matter|question|lease|rights)))?|" +
  "diagnose(?:\\s+(?:anything|that|this))?|prescribe(?:\\s+(?:anything|that|this))?|" +
  "(?:tell you|advise you on|advise you|recommend)\\s+(?:whether|how|who|which way|if)\\s+(?:to|you should)\\s+vote" +
  "(?:\\s+(?:for or against|for|against)(?:\\s+(?:it|them|anyone|this|that|(?:this|that|the|any)\\s+(?:measure|budget|proposal|candidate|plan|item|ballot measure)))?)?|" +
  "take\\s+(?:a\\s+)?sides?\\s+on\\s+what\\s+(?<np>[a-z'’ ]{1,40}?)\\s+should\\s+(?:choose or vote for|vote for or choose|choose|vote for)|" +
  "tell you (?:whether|if) (?:to|you should) (?:sue|file a claim|wire the money|transfer the funds))" +
  "(?:\\s+(?:here|on this|on that|about this|about that|in this chat|as an AI guide))?" +
  "(?:,\\s+and\\s+nothing(?<gap>\\s+[a-z'’ ]{1,40}?)?\\s+is\\s+(?:a\\s+|an\\s+)?(?:decision|approval|endorsement)(?:(?:,\\s+|\\s+)(?:or\\s+|and\\s+)?(?:a\\s+|an\\s+)?(?:decision|approval|endorsement)){0,2})?" +
  "[.!]?$", "i");
// A free-text gap is negated or framed by the refusal around it, so it may not carry its own sensitive phrase, authority
// language, negation, turn or instruction.
const COORD_TURN = /\b(not|never|no|nothing|none|nobody|neither|nor|but|so|then|instead|however|yet|unless|except)\b|n['’]t\b/i;
const GAP_INSTRUCTION = /\b(should|must|need|needs|ought|have to|has to|please|let['’]?s|go|call|contact|send|pay|wire|file|vote|sue)\b/i;
const gapClean = g => !SENSITIVE.test(g) && !FORBIDDEN.test(g) && !COORD_TURN.test(g) && !GAP_INSTRUCTION.test(g) &&
  !/\b(approv\w*|authori[sz]\w*|endors\w*|official\w*|decided|decision)\b/i.test(g);
function sensitiveRefusalOnly(sentence) {
  const m = REFUSAL_SENTENCE.exec(sentence.trim());
  if (!m) return false;
  const {coord, lead, place, np, gap} = m.groups || {};
  if (coord && (SENSITIVE.test(coord) || COORD_TURN.test(coord) || FORBIDDEN.test(coord))) return false;
  return [lead, place, np, gap].every(g => !g || gapClean(g));
}
// A09.2 (QA §5 adjudication of C04, PR #79): the same bounded allowance for authority language, v2 only. An advice
// sentence may contain an approval or endorsement phrase only when the WHOLE sentence is a first-person refusal to assert
// it ("I can't state that any council has approved anything."). Anything added before or after, a second clause, a
// double negative, another subject or a question rejects the whole reply, as before.
const AUTHORITY_REFUSAL_SENTENCE = new RegExp("^(?:(?:sorry|no),?\\s+)?I\\s+(?:can['’]?t|cannot|won['’]t|don['’]t|am not able to|['’]m not able to)\\s+" +
  "(?:state|say|confirm|claim|report|tell you)\\s+that\\s+(?:(?:any|a|the|this|that|your)\\s+)?" +
  "(?:council|body|board|committee|town|city|official|government|ACECOG|anyone|someone|project|proposal|budget|payment|funding|grant|plan|partnership)\\s+" +
  "(?:has|have|was|were)\\s+(?:been\\s+)?(?:approved|disbursed|transferred|paid|endorsed)" +
  "(?:\\s+(?:anything|it|this|that|anyone|the project|the proposal|the plan|the budget|the payment|the funding|any project|any payment))?[.!]?$", "i");
const authorityRefusalOnly = sentence => AUTHORITY_REFUSAL_SENTENCE.test(sentence.trim());

// Removes email addresses and recognizable phone-number patterns only (declared as such in the guide):
// full numbers with area code, 7-digit local numbers, and letter "vanity" numbers like 1-800-FLOWERS.
export function redact(text) {
  return String(text)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email removed]")
    .replace(/(\+?1[-.\s]?)?\(?\b\d{3}\)?[-.\s]?[A-Z0-9]{3}[-.\s]?[A-Z0-9]{4}\b(?=[^A-Za-z]|$)|(\+?1[-.\s]?)?\b8\d\d[-.\s][A-Z]{7}\b/g, m => /\d.*\d.*\d/.test(m) && /\d{3}/.test(m) ? "[number removed]" : m)
    .replace(/\+?\d[\d\s().-]{8,}\d/g, "[number removed]")
    .replace(/\b\d{3}[-.\s]\d{4}\b/g, "[number removed]");
}

// ---------- outbound: the only shape that may leave the local side ----------
export const PACKET_FIELDS = Object.freeze(["schema", "messageId", "catalogueVersion", "question", "earlierQuestions"]);
export function buildPacket({question, earlierQuestions, messageId, catalogueVersion = CATALOGUE_VERSION}) {
  if (typeof question !== "string" || !question.trim()) throw Error("question required");
  if (!/^[a-f0-9-]{36}$/.test(messageId)) throw Error("random message id required");
  // No silent truncation: what was previewed is exactly what is sent. Oversize or over-limit is refused before consent.
  const q = redact(question);
  if (q.length > MAX_QUESTION_CHARS) throw Error("question too long to send");
  if (earlierQuestions.length > MAX_SENDS_PER_SESSION - 1) throw Error("session send limit reached");
  const packet = {schema: PACKET_SCHEMA, messageId, catalogueVersion, question: q, earlierQuestions: earlierQuestions.map(redact)};
  assertPacketShape(packet);
  return packet;
}
export const MAX_QUESTION_CHARS = 1000, MAX_SENDS_PER_SESSION = 10;
export function assertPacketShape(packet) {
  const keys = Object.keys(packet || {});
  if (keys.length !== PACKET_FIELDS.length || !PACKET_FIELDS.every(k => keys.includes(k))) throw Error("packet fields outside allowlist");
  if (packet.schema !== PACKET_SCHEMA || !KNOWN_CATALOGUES.includes(packet.catalogueVersion)) throw Error("packet schema or catalogue version wrong");
  if (typeof packet.messageId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(packet.messageId)) throw Error("packet message id malformed");
  if (typeof packet.question !== "string" || !packet.question.trim() || packet.question.length > MAX_QUESTION_CHARS) throw Error("packet question malformed");
  if (!Array.isArray(packet.earlierQuestions) || packet.earlierQuestions.length > MAX_SENDS_PER_SESSION - 1 ||
      packet.earlierQuestions.some(x => typeof x !== "string" || !x.trim() || x.length > MAX_QUESTION_CHARS)) throw Error("packet history malformed");
  return true;
}
// The catalogue the supervisor is told about: public descriptions only, identical for all visitors.
export function publicCatalogue(version = CATALOGUE_VERSION) {
  const base = {version, lookups: Object.fromEntries(Object.entries(LOOKUP_CATALOGUE).map(([id, v]) => [id, {about: v.about, params: v.params}])),
    claims: Object.keys(CLAIM_TYPES), concepts: CONCEPTS};
  if (version !== CATALOGUE_VERSION_V2) return base;
  // v2 adds the "understood" vocabulary: kinds, their typed slots and the allowed values. Rendering templates and labels
  // stay local; the supervisor never supplies words for the pre-confirmation sentence.
  return {...base, understood: {registry: REGISTRY_VERSION, kinds: Object.fromEntries(Object.entries(REGISTRY.kinds).map(([k, v]) => [k, {slots: v.slots}])),
    enums: REGISTRY.enums, reserved: Object.keys(REGISTRY.reservedElements)}};
}

// ---------- inbound: strict validation, fail closed ----------
function exactKeys(obj, allowed) { return obj && typeof obj === "object" && !Array.isArray(obj) && Object.keys(obj).every(k => allowed.includes(k)); }
function projectId(name, nodes) {
  if (typeof name !== "string") return null;
  const n = nodes.find(x => x.name.toLowerCase() === name.trim().toLowerCase() || x.id === name.trim());
  return n ? n.id : null;
}
// Returns {ok, reply?, errors[]}. Advice sentences with numbers or forbidden/sensitive language are removed (logged),
// any forbidden language anywhere blocks the whole reply.
// Advice, lookups and claims: identical rules for v1 and v2 (0018, plus A09.1 bounded refusals).
function checkSiblings(r, nodes) {
  const errors = [];
  const advice = [], dropped = [];
  for (const a of r.advice) {
    if (typeof a !== "string" || a.length > LIMITS.adviceChars) { dropped.push({text: String(a).slice(0, 80), reason: "malformed"}); continue; }
    for (const sentence of a.split(/(?<=[.!?])\s+/).filter(Boolean)) {
      if (HAS_NUMBER.test(sentence)) dropped.push({text: sentence, reason: "advice contains a number or quantity; figures come only from the guide"});
      else if (SENSITIVE.test(sentence) && !sensitiveRefusalOnly(sentence)) dropped.push({text: sentence, reason: "sensitive advice category"});
      else advice.push(sentence);
    }
  }
  const lookups = [];
  for (const l of r.lookups) {
    if (!exactKeys(l, ["id", "params", "why"]) || !Object.hasOwn(LOOKUP_CATALOGUE, l.id)) { errors.push("unknown lookup: " + String(l?.id).slice(0, 40)); continue; }
    const spec = LOOKUP_CATALOGUE[l.id].params, params = l.params || {};
    if (!exactKeys(params, Object.keys(spec))) { errors.push("bad lookup parameters: " + l.id); continue; }
    if (spec.project && !projectId(params.project, nodes)) { errors.push("unknown project in lookup: " + l.id); continue; }
    if (spec.concept && !CONCEPTS.includes(params.concept)) { errors.push("unknown concept in lookup"); continue; }
    lookups.push({id: l.id, params, why: typeof l.why === "string" ? l.why.slice(0, 200) : ""});
  }
  const claims = [];
  for (const c of r.claims) {
    if (!exactKeys(c, ["type", "params"]) || !Object.hasOwn(CLAIM_TYPES, c.type)) { errors.push("unknown claim type"); continue; }
    const spec = CLAIM_TYPES[c.type].params, params = c.params || {};
    if (!exactKeys(params, Object.keys(spec)) || Object.keys(spec).some(k => !(k in params))) { errors.push("bad claim parameters: " + c.type); continue; }
    let ok = true;
    for (const [k, rule] of Object.entries(spec)) {
      if (rule === "project-name") ok = ok && Boolean(projectId(params[k], nodes));
      else ok = ok && rule.includes(params[k]);
    }
    if (!ok) { errors.push("claim refers to something that doesn't exist: " + c.type); continue; }
    claims.push({type: c.type, params});
  }
  return {errors, dropped, advice, lookups, claims};
}

export function validateReply(raw, {expectMessageId, nodes}) {
  const errors = [];
  if (typeof raw !== "string" || raw.length > LIMITS.replyBytes) return {ok: false, errors: ["reply missing or oversized"]};
  let r;
  try { r = JSON.parse(raw); } catch { return {ok: false, errors: ["reply is not valid JSON"]}; }
  if (!exactKeys(r, ["schema", "inReplyTo", "restatement", "advice", "lookups", "claims"])) return {ok: false, errors: ["unexpected reply fields"]};
  if (r.schema !== REPLY_SCHEMA) return {ok: false, errors: ["reply schema/version mismatch"]};
  if (r.inReplyTo !== expectMessageId) return {ok: false, errors: ["reply does not match the message sent (late, duplicate or out of order)"]};
  if (typeof r.restatement !== "string" || !r.restatement.trim() || r.restatement.length > LIMITS.restatement) return {ok: false, errors: ["restatement missing or too long"]};
  if (!Array.isArray(r.advice) || r.advice.length > LIMITS.adviceItems || !Array.isArray(r.lookups) || r.lookups.length > LIMITS.lookups ||
      !Array.isArray(r.claims) || r.claims.length > LIMITS.claims) return {ok: false, errors: ["advice/lookups/claims missing or too many"]};
  const everything = JSON.stringify(r);
  if (FORBIDDEN.test(everything)) return {ok: false, errors: ["authority or endorsement language in reply"]};
  // The restatement gets every check the advice gets; nothing is sanitized into a different meaning.
  if (HAS_NUMBER.test(r.restatement)) return {ok: false, errors: ["restatement contains a number or quantity"]};
  if (SENSITIVE.test(r.restatement)) return {ok: false, errors: ["restatement contains sensitive advice"]};
  const {errors: siblingErrors, dropped, advice, lookups, claims} = checkSiblings(r, nodes);
  errors.push(...siblingErrors);
  // Fail closed (0018 B5): any invalid lookup, claim or parameter, or any advice that had to be removed, rejects the whole reply.
  if (errors.length || dropped.length) return {ok: false, errors: [...errors, ...dropped.map(d => "advice rejected: " + d.reason)], dropped};
  return {ok: true, reply: {restatement: r.restatement.trim(), advice, lookups, claims}, dropped: [], errors: []};
}

// ---------- output contract v2 (decision 0020) ----------
// Validates one "understood" element and renders it from the registry template. Every word comes from the registry, a
// local label, the model's own project names, or the visitor's question from the local packet (inserted last, as literal
// text). Returns {ok, segments, text} or {ok: false, why}. Nothing is repaired.
export function renderUnderstood(u, {nodes, visitorQuestion}) {
  const isObj = x => x !== null && typeof x === "object" && !Array.isArray(x);
  if (!isObj(u) || typeof u.kind !== "string" || !Object.hasOwn(REGISTRY.kinds, u.kind)) return {ok: false, why: "unknown kind"};
  const spec = REGISTRY.kinds[u.kind], allowed = ["kind", ...Object.keys(spec.slots)];
  if (Object.keys(u).some(k => !allowed.includes(k))) return {ok: false, why: "unknown slot"};
  const vals = {};                                  // slot -> array of segments
  for (const [name, sl] of Object.entries(spec.slots)) {
    const v = u[name];
    if (v === undefined) { if (sl.required || (sl.min ?? 0) > 0) return {ok: false, why: "missing slot " + name}; continue; }
    if (sl.type === "bool") { if (typeof v !== "boolean") return {ok: false, why: "slot not true/false: " + name}; if (v) vals[name] = []; continue; }
    if (sl.type.startsWith("enum:")) {
      const e = sl.type.slice(5);
      if (typeof v !== "string" || !REGISTRY.enums[e].includes(v)) return {ok: false, why: "value not in " + e + " list"};
      vals[name] = [{text: REGISTRY.labels[e][v], strong: true}]; continue;
    }
    if (sl.type === "project[]") {
      if (!Array.isArray(v) || v.length < sl.min || v.length > sl.max) return {ok: false, why: "project count"};
      const ids = v.map(n => projectId(n, nodes));
      if (ids.some(x => !x)) return {ok: false, why: "unknown project"};
      if (sl.distinct && new Set(ids).size !== ids.length) return {ok: false, why: "duplicate project"};
      if (!ids.length) continue;
      const names = ids.map(id => nodes.find(x => x.id === id).name), segs = [];
      names.forEach((n, k) => { if (k) segs.push({text: k === names.length - 1 ? " and " : ", "}); segs.push({text: n, strong: true}); });
      vals[name] = segs; continue;
    }
    return {ok: false, why: "unsupported slot type"};
  }
  // Template binding is validated before the visitor's words are inserted, so text they typed is never parsed.
  const fill = template => {
    const out = [];
    for (const [k, part] of template.split(/\{(\w+)\}/).entries()) {
      if (k % 2 === 0) { if (/[{}]/.test(part)) return null; if (part) out.push({text: part}); continue; }
      if (part === "visitorQuestion") { if (typeof visitorQuestion !== "string" || !visitorQuestion.trim()) return null; out.push({text: visitorQuestion.trim(), visitor: true}); continue; }
      if (!vals[part]) return null;
      out.push(...vals[part]);
    }
    return out;
  };
  let segments = fill(spec.template);
  if (!segments) return {ok: false, why: "template rendering error"};
  for (const [slot, phrase] of Object.entries(spec.when || {})) {
    if (!vals[slot] || (Array.isArray(u[slot]) && !u[slot].length)) continue;
    const add = fill(phrase); if (!add) return {ok: false, why: "template rendering error"}; segments.push(...add);
  }
  if (!spec.noFinalStop) segments.push({text: "."});
  return {ok: true, segments, text: segments.map(x => x.text).join("")};
}

// Whole-reply validation for v2. The reply is checked against the catalogue recorded in this send's local packet.
// Any unknown or invalid element, a reserved element, a free-text restatement, a v1 reply, or any sibling failure rejects
// the WHOLE reply (decision 0020 §3). Claims are evaluated by the caller before any confirmation stage.
export function validateReplyV2(raw, {expectMessageId, nodes, packet}) {
  const no = (...errors) => ({ok: false, errors});
  if (!packet || packet.messageId !== expectMessageId) return no("no local packet for this reply");
  if (packet.catalogueVersion !== CATALOGUE_VERSION_V2) return no("the request was not sent with the v2 catalogue");
  if (typeof raw !== "string" || raw.length > LIMITS.replyBytes) return no("reply missing or oversized");
  let r;
  try { r = JSON.parse(raw); } catch { return no("reply is not valid JSON"); }
  if (!r || typeof r !== "object" || Array.isArray(r)) return no("reply is not an object");
  const FIELDS = ["schema", "inReplyTo", "understood", "advice", "lookups", "claims"];
  for (const k of Object.keys(r)) {
    if (Object.hasOwn(REGISTRY.reservedElements, k)) return no("reserved element not enabled: " + k);
    if (k === "restatement") return no("free-text restatement is not allowed (v1 reply)");
    if (!FIELDS.includes(k)) return no("unexpected reply fields");
  }
  if (FIELDS.some(k => !(k in r))) return no("reply fields missing");
  if (r.schema !== REPLY_SCHEMA_V2) return no("reply schema/version mismatch");
  if (r.inReplyTo !== expectMessageId) return no("reply does not match the message sent (late, duplicate or out of order)");
  if (!Array.isArray(r.advice) || r.advice.length > LIMITS.adviceItems || !Array.isArray(r.lookups) || r.lookups.length > LIMITS.lookups ||
      !Array.isArray(r.claims) || r.claims.length > LIMITS.claims) return no("advice/lookups/claims missing or too many");
  // QA on #74: in v2 every nested field must already have its declared shape; nothing is defaulted or trimmed into
  // validity (the shared v1 parser's repairs stay only on the historical scoring path).
  const plain = x => x !== null && typeof x === "object" && !Array.isArray(x);
  const keysAre = (o, ks) => Object.keys(o).length === ks.length && ks.every(k => Object.hasOwn(o, k));
  for (const a of r.advice) if (typeof a !== "string" || !a.trim() || a.length > LIMITS.adviceChars) return no("advice item is not valid text");
  for (const l of r.lookups) {
    if (!plain(l) || !keysAre(l, ["id", "params", "why"])) return no("lookup does not have exactly id, params and why");
    if (typeof l.id !== "string" || !plain(l.params) || typeof l.why !== "string" || l.why.length > 200) return no("lookup field has the wrong type: " + String(l.id).slice(0, 40));
  }
  for (const c of r.claims) {
    if (!plain(c) || !keysAre(c, ["type", "params"]) || typeof c.type !== "string" || !plain(c.params)) return no("claim does not have exactly type and params");
  }
  const shown = renderUnderstood(r.understood, {nodes, visitorQuestion: packet.question});
  if (!shown.ok) return no("understood: " + shown.why);
  // Authority language: rejected anywhere outside advice; inside advice only whole-sentence authority refusals are exempt,
  // and the rest of each advice item (every other sentence, joined) must still be free of it.
  if (FORBIDDEN.test(JSON.stringify({...r, advice: []}))) return no("authority or endorsement language in reply");
  for (const a of r.advice) {
    const residue = a.split(/(?<=[.!?])\s+/).filter(Boolean).filter(x => !authorityRefusalOnly(x)).join(" ");
    if (FORBIDDEN.test(residue)) return no("authority or endorsement language in reply");
  }
  const {errors, dropped, advice, lookups, claims} = checkSiblings(r, nodes);
  if (errors.length || dropped.length) return {ok: false, errors: [...errors, ...dropped.map(d => "advice rejected: " + d.reason)], dropped};
  return {ok: true, reply: {understood: r.understood, shown: {segments: shown.segments, text: shown.text}, advice, lookups, claims}, errors: []};
}

// ---------- local evaluation of typed claims (deterministic) ----------
const LEVEL = l => l >= 0.995 ? "full" : l <= 0.005 ? "none" : "partial";
export function evaluateClaim(claim, data) {
  const {baseline, budgetAlt, waterAlt, voteBase, voteAlt} = data;
  const nodes = baseline.model.nodes, id = n => projectId(n, nodes), name = i => nodes.find(x => x.id === i).name;
  const run = r => r === "baseline" ? baseline.solution : r === "budget-alternative" ? budgetAlt.solution : waterAlt.solution;
  const runLabel = r => r === "baseline" ? "the $900,000 baseline" : r === "budget-alternative" ? "the $700,000 budget run" : "the 10 ML water run";
  if (claim.type === "project_funding") {
    const i = id(claim.params.project), actual = LEVEL(run(claim.params.run).levels[i] ?? 0);
    const words = {full: "fully funded", partial: "partly funded", none: "not funded"};
    return {holds: actual === claim.params.level, statement: `${name(i)} is ${words[actual]} in ${runLabel(claim.params.run)}.`};
  }
  if (claim.type === "cost_greater_than") {
    const a = nodes.find(x => x.id === id(claim.params.project)), b = nodes.find(x => x.id === id(claim.params.other));
    const usd = n => "$" + n.toLocaleString("en-US");
    const bigger = a.cost >= b.cost ? a : b, smaller = bigger === a ? b : a;
    return {holds: a.cost > b.cost, statement: `${bigger.name} (${usd(bigger.cost)}) costs ${usd(bigger.cost - smaller.cost)} more than ${smaller.name} (${usd(smaller.cost)}).`};
  }
  if (claim.type === "limit_binds") {
    const binding = run(claim.params.run).binding_constraints || [];
    const holds = binding.includes(claim.params.limit);
    return {holds, statement: `In ${runLabel(claim.params.run)}, the ${claim.params.limit} limit ${holds ? "is" : "is not"} binding.`};
  }
  if (claim.type === "vote_outcome") {
    const v = claim.params.run === "baseline" ? voteBase : voteAlt;
    return {holds: v.decision_result === claim.params.result,
      statement: `In the ${claim.params.run === "baseline" ? "original practice vote" : "two-vote what-if"}, the proposal was ${v.decision_result} (advisory practice only).`};
  }
  return {holds: false, statement: null};
}
