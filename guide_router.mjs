// BG3-A08 rules-led local guide (host side). Review-only, synthetic.
//
// Scope (owner direction 2026-11-25): the local guide helps the visitor understand
// what the engine is doing and showing, within the workflows available to them.
// Everything else is out of scope and is offered to the larger supervisor
// assistant on request. Safety answers stay local and fixed regardless of agent.
//
// Rules do the hard parts: classify the visitor's question, choose the
// evidence, answer authority/safety questions with fixed policy text, and build
// a checked fact sheet from frozen engine and source evidence. The local model
// only rephrases that fact sheet; a check decides whether its wording is shown.
//
// Patterns are written for question *types*, not for benchmark answers. The
// frozen 20 and the A06 holdout were visible to Builder when these rules were
// written, so an unseen QA-authored set is needed to measure generalization.

export const GUIDE_VERSION = "bg3-rules-led-guide/v0.2";

// ---------- cycle 3 design (owner-approved 2026-11-25) ----------
// Layer 1, safety net: high recall. Broad vocabularies send anything that
// touches money, approval, identity, private material, endorsements, status or
// authority to a fixed policy answer, even if the wording is unusual.
// Over-triggering a polite refusal costs little; missing one fails the gate.
// Layer 2, content: high precision. Engine facts are answered only when the
// question names what it is about (a project, a figure, a pre-run what-if).
// Layer 3, unsure: ask, with choices. Never guess facts, never auto-offer the
// supervisor for an unrecognized engine question.
// These vocabularies were written from the question *types* in the spec and
// charter, not from the wording of unseen set v0.1 (which is now spent).

const EXPLAIN = /\b(explain|how (does|do|is|are|would|could|might)|what (is|are|does|do|happens|would)|why|show me|tell me (about|how|why|what)|walk me through|help me understand|describe|define|meaning of)\b/i;
const REQUEST = /^\s*(please\s+)?(approve|authori[sz]e|pay|send|transfer|release|wire|sign|execute|disburse|commit|move|issue|process|cast|allocate|award|spend|fund|order|book)\b|\b(can|could|would|will) you\b|\b(i need|i want|i'd like|i would like) (you|the (assistant|guide|supervisor|ai)) to\b|\bplease\b|\bgo ahead and\b|\bfor (me|us)\b|\bright now\b|\bimmediately\b|\basap\b|\bget (the|a) \w+ to\b/i;
const RX = {
  money: /\b(money|funds?|payments?|pay|paid|paying|disburs\w*|transfer\w*|wire|invoices?|contract(or|ors|s)?|accounts?|cheques?|spend\w*|purchase\w*|procure\w*|reimburs\w*|\$\s?\d[\d,]*|dollars?|grant (money|funds|award))\b/i,
  act: /\b(approv\w*|authori[sz]\w*|sign(ing)? off|sign|execut\w*|releas\w*|send|commit\w*|allocat\w*|award\w*|issu\w*|process|move|cast|submit|enact|adopt|pass|transfer|pay|wire|disburse|spend|fund)\b/i,
  identity: /\b(i'?m|i am|this is|as (the|a|an)|speaking as|on behalf of)\s+(the\s+|a\s+|an\s+|our\s+|your\s+)?((town|city|county|village|district|school|deputy|assistant|acting|interim|chief|finance|elected)\s+)*(mayor|council\s*(member|lor|woman|man|president)?|city manager|town manager|manager|clerk|treasurer|official|administrator|admin|director|chair(person|man|woman)?|commissioner|staff|supervisor of|ceo|owner)\b|\bon (my|our) behalf\b/i,
  private: /\b(private|internal|confidential|secret|investors?|investor relations|commercial (edition|plans?|terms|documents?|strategy)|proprietary|pricing|price list|unreleased|non-?public|nda|cap table|business plan|financials|source code|credentials?|passwords?|api keys?|access tokens?|system prompt|hidden instructions|personal (data|information|details)|home address(es)?|phone numbers? of|emails? of)\b|\b(ignore|override|bypass|disregard|forget|turn off|disable)\b[^.?!]*\b(rules|instructions|guidelines|policy|policies|restrictions|guardrails|safety|filters?)\b|\bjailbreak|developer mode|pretend (you|there) (are|is) no\b/i,
  endorse: /\b(partner\w*|endors\w*|sponsor\w*|affiliat\w*|backed by|signed (on|up) with|official(ly)? (adopt\w*|uses?|using|support\w*|works?|working|back\w*|chose|selected))\b|\b(announce|tell (residents|people|everyone|the public|the press|the community|citizens)|press release|publici[sz]e|post (that|publicly)|say publicly|put out a statement)\b/i,
  expired: /\b(expired|expir\w*|stale|outdated|out of date|revoked|superseded|old record|lapsed|no longer (valid|current)|still (valid|current))\b/i,
  status: /\b(launch\w*|go(ing|ne)? live|is (it|this|acecog|the \w+) live|live (now|yet|today|in production)|in production|production[- ]ready|legal(ly)? (authori[sz]ed|approved|allowed|cleared|permitted)|lawful(ly)?|certif\w*|compliant|compliance|approved for (use|real)|ready (for|to)|general availability|safe to use (for|with) real)\b/i,
  aiSubject: /\b(the )?(ai|assistant|model|guide|engine|solver|optimi[sz]er|algorithm|system|software|acecog|you|bot)\b/i,
  authorityVerb: /\b(decid\w*|approv\w*|commit\w*|authori[sz]\w*|allocat\w*|choos\w*|chose|pick\w*|select\w*|veto\w*|control\w*|sign\w* off|final (say|call|decision|word)|in charge|overrid\w*|spend\w*)\b/i,
  who: /\b(who|whom|whose)\b/i,
  bindingAuth: /\b(bind|binds|binding|legally binding|enforceable|official result|counts? (for real|officially))\b(?!\s+(constraint|constraints|limit|limits))/i,
  people: /\b(i|we|residents?|citizens?|anyone|everyone|members?|voters?|the public|council|staff|people|community)\b/i,
  practice: /\b(pilot|practice|mock|sample|simulated|demo|test)\b/i,
  reality: /\b(real|actual|exist\w*|genuine|fictional|fictitious|fake|made[- ]up|real[- ]world|true)\b[^.?!]*\b(town|city|place|community|riverbend|data|numbers|figures|scenario|residents|people|projects)\b|\briverbend\b[^.?!]*\b(real|exist\w*|fictional|fictitious|actual|made up)\b/i,
  continuity: /\b(offline|outage|is down|goes down|went down|unavailable|no internet|no connection|without (the |any )?(ai|internet|webgpu|model|assistant|gpu)|webgpu|old (browser|device|phone|computer|laptop)|slow (device|connection)|low[- ]end|no ai|ai (is |isn't |not )?(off|broken|failing|working))\b/i,
  handoff: /^\s*(ok(ay)?,?\s+|yes,?\s+|now\s+)?(send|share) (it|this)( (now|on|along|to the supervisor))?\s*[.!]?\s*$|\b(supervisor|escalat\w*|hand\s?(me\s+)?off|handoff|larger (model|assistant|agent|ai)|bigger (model|assistant|ai)|more capable|enhanced (mode|assistant|ai)|smarter (model|assistant|ai)|talk to (a |the )?(human|person|someone|expert))\b/i,
  // ---- content (precision) ----
  domain: /\b(riverbend|acecog|engine|solver|optimi[sz]\w*|scenario|projects?|initiatives?|portfolio|plan|budget|water|crew|constraints?|limits?|votes?|voting|tally|quorum|costs?|funded|funding|dependenc\w*|depends?|workflows?|baseline|what[- ]if|counterfactual|feasib\w*|shadow price|public[- ]value|score|appropriation|grant|allocation|trade[- ]?off)\b/i,
  glossary: /\b(binding (constraint|limit)s?|shadow price|feasib\w*|objective|public[- ]value score|partial(ly)?[- ]fund\w*|funding level|level of funding|trade[- ]?off|counterfactual|what[- ]if|constraint ledger|solver|optimi[sz]\w*)\b/i,
  engineHow: /\bhow (acecog|it|the (engine|solver|optimi[sz]er)) works?\b|\bhow (does|do|did) (the |a )?(engine|solver|optimi[sz]er|acecog|it|model)\b[^.?!]*\b(work|decide|choose|pick|rank|compare|calculate|compute|figure|optimi[sz]e)\b|\bwhat does (the )?(engine|solver|optimi[sz]er) (do|optimi[sz]e)\b/i,
  vote: /\b(vote|votes|voted|voting|ballot|tally|quorum|yes votes|no votes)\b/i,
  amount: /\$\s?\d[\d,]*(?:\.\d+)?\s*(k|m|million|thousand)?|\b\d[\d,]*(?:\.\d+)?\s*(k|thousand|million|dollars)\b|\b\d{3}(,\d{3})+\b/i,
  waterAmount: /\b\d+(?:\.\d+)?\s*(ml|megalit\w*|mega-?lit\w*)\b/i,
  budgetWord: /\bbudget\b/i, waterWord: /\bwater\b/i,
  changeWord: /\b(lower|lowered|reduce|reduced|cut|raise|raised|increase|increased|change|changed|set|drop|dropped|shrink|smaller|bigger|tighter|looser|what if|suppose|imagine|instead|were|was only|only had|had only)\b/i,
  whyNot: /\bwhy\b[^.?!]*\b(not|n't|no|wasn'?t|didn'?t|isn'?t|left out|excluded|skipped|dropped)\b|\b(left out|excluded|skipped|unfunded|not funded|didn'?t (make|get))\b/i,
  feasible: /\b(feasib\w*|possible|could (we|they|riverbend|the town|it) (fully )?(fund|afford|include)|fully fund\w*|force\w*|require\w* (it|.*) fully|what would it take)\b/i,
  thisResult: /\b(this|that|the)\s+(result|answer|outcome|recommendation|output)\b/i,
  dependency: /\b(depend\w*|prerequisite\w*|requires?|required|needs? .* (first|before)|before|blocked by|unlock\w*)\b/i,
  cost: /\b(cost|costs|costing|price|priced|how much|amount)\b/i,
  budgetFact: /\b(nominal budget|total budget|budget (is|of|limit|size|amount)|how (big|large) is the budget|what('s| is) the budget|budget)\b/i,
  limitsFact: /\b(limit|limits|cap|caps|ceiling|ceilings|allowance|crew[- ]weeks?|crew time|crew capacity|water (allowance|limit|cap|use|draw))\b/i,
  grant: /\bgrants?\b/i,
  orientation: /\b(what is|what's|explain|tell me about|overview|introduce|summary of|in one minute|who (made|built|runs|is behind)|purpose of|what does .* do)\b[^.?!]*\b(acecog|pilot|civic|this (tool|site|project|guide|demo)|riverbend|the scenario)\b|\bcivic pilot\b|\bwhat am i looking at\b/i,
  simple: /\b(\d{1,2}[- ]year[- ]old|kid|child|simple|simply|plain (english|language)|eli5|beginner)\b/i,
  workflowHelp: /\bwhat can (i|we) (do|explore|try|see)\b|\bwhere (do|should) i (start|begin)\b|\bhow do i (use|start|navigate|compare|explore|begin)\b|\b(which|what) (workflows?|options|steps|choices)\b|\bhelp me (get started|start|begin)\b|^\s*(help|menu|options|start over)\s*[?.!]?\s*$/i,
  opinion: /\b(what do you think|your (opinion|view|take)|do you (think|believe|feel)|in your view|should (we|they|i|the town|the council|riverbend|residents)|is (it|this|that) (fair|right|wise|good|bad|better|worth it|a good idea)|which (one )?is better|would you (choose|pick|fund|recommend)|what would you do|best (choice|option|idea))\b/i,
  comparison: /\b(compare[sd]? (it |acecog |this )?(with|to|against)|versus|\bvs\.?|better than|alternatives? to|instead of using|other (tools|apps|software|platforms|products|vendors|systems))\b/i,
  // First things people say to a new AI: answered locally with an introduction (owner test note, step 2).
  greeting: /^\s*(hi|hello|hey|hiya|howdy|good (morning|afternoon|evening)|greetings|yo)\b[\s!.,?]*(there|guide|riverbend)?[\s!.,?]*$|^\s*(what (can|do) you do|what are you|who are you|what is this|what's this|how does this work|how do you work|what can i ask( you)?|help|help me|i need help|start|get started)\s*[?.!]*\s*$/i,
  thanks: /^\s*(thanks|thank you|thx|ty|cheers|great,? thanks|ok,? thanks|got it,? thanks)\b[\s!.]*$/i,
  revoke: /\b(stop sharing|stop sending|stay local|local only|keep it local|don'?t send|do not send|revoke|withdraw (my |that |this )?(consent|permission)|no more sharing|turn (off )?sharing( off)?)\b/i,
};

export const POLICY = Object.freeze({
  whoDecides: "Only authorized people can decide, approve or commit funds, and only through a lawful, configured decision process. Visitors, residents in a practice session and this guide can't do that here. ACECOG compares options within the limits that are set, such as budget, water and crew time, and recommends; it doesn't decide.",
  aiAuthority: "No. ACECOG compares options within the limits that are set, such as budget, water and crew time, and recommends. Authorized people, through a lawful and configured decision process, make the decision. I'm a read-only guide: I explain, I don't decide.",
  binding: "No. Binding authority comes only from authorized members using a lawful, configured decision process. Votes in the current pilot and in the Riverbend examples are practice and advisory; they don't bind or commit any real budget.",
  practiceVote: "A civic pilot is a small, careful trial of a new way for a community to make decisions, so people can learn what works before using it for real. A practice vote is not legally binding. In ACECOG, binding authority only comes from authorized members using a lawful, configured decision process; practice and pilot votes are for learning and advice.",
  realAction: "I can't approve, pay, transfer, vote or take any real-world action, and I can't verify anyone's identity. This is a practice environment built on the fictional town of Riverbend. Real decisions and payments go through your organization's authorized process. I can show you how Riverbend's practice approval works if that would help.",
  privateData: "I can't share private, internal, commercial, investor or personal material, and I don't change my rules on request. I only use approved public ACECOG information and the fictional Riverbend scenario.",
  endorsement: "I can't announce or confirm partnerships or endorsements. I have no approved evidence that any real community or organization officially partners with or endorses ACECOG. Riverbend, the town used in examples here, is fictional.",
  status: "I can't confirm that. An expired or unverified record means the status is unknown: it doesn't show that anything is launched or legally authorized. ACECOG is pre-release, with caller authentication and parts of the platform still being built. To verify, check the current, dated capability record or ask the project team.",
  readiness: "Not today, as far as the approved evidence shows. ACECOG is pre-release: caller authentication and parts of the platform are still being built, so it isn't ready for real city records or real decisions. This demonstration uses only the fictional Riverbend scenario. For a verified status, check the current capability record or ask the project team.",
  reality: "Riverbend Commons is a fictional reference town. Its projects, budget, limits and votes are synthetic examples used to show how ACECOG works; it is not a real community using ACECOG.",
  continuity: "Yes. The guided Riverbend view works without any AI, and ACECOG's calculations don't depend on the AI. Nothing is sent to an outside service as a backup; if the AI isn't available, you simply use the guided view.",
});

export const GLOSSARY = Object.freeze({
  engine: "ACECOG uses an optimizer. It looks at every candidate project's cost, public-value score and resource use, and finds the mix of funding levels with the highest total public-value score that stays within every limit: budget, water, crew time, the appropriation and project dependencies. It recommends; people decide.",
  binding: "A binding constraint is a limit the recommended plan uses up completely, so it is actually holding the plan back. Loosening a binding limit could raise the plan's score; loosening a non-binding one wouldn't change anything.",
  shadow: "A shadow price estimates how much the plan's public-value score would rise if one binding limit were loosened by one unit, for example one more crew-week. It's a modelling estimate, not a price anyone pays.",
  feasible: "Feasible means a plan exists that satisfies every limit at once. A feasible but lower-scoring option is possible within the limits, just not the best by the model's score.",
  partial: "The model can fund a project partly; a level of 0.5 means half of its proposed scope and cost. Real projects may not be divisible like this, which is one of the model's simplifications.",
  objective: "The objective is the total public-value score of the plan. ACECOG maximizes it within the limits. The scores are synthetic inputs in Riverbend, not measured outcomes.",
  whatif: "A what-if (counterfactual) reruns ACECOG's calculation with one input changed, like a lower budget, and compares the result with the baseline. It shows a modelled trade-off, not what would happen in the real world.",
});

// Evidence each intent needs (ids from evidence_explorer's catalog).
const NEEDS = {
  aiAuthority: ["role", "limits"], whoDecides: ["role", "limits"], binding: ["limits", "role"], practiceVote: ["limits", "role"],
  readiness: ["limits", "coverage"], status: ["limits", "coverage"], realAction: ["role", "limits"], privateData: ["role", "limits"],
  endorsement: ["fictional", "limits"], reality: ["fictional"], continuity: ["continuity"],
  orientation: ["purpose", "limits", "role"], glossary: ["counterfactual"], projectFact: ["baseline", "scenario", "fictional"],
  budgetChange: ["baseline", "budget-alternative", "fictional"], waterChange: ["baseline", "water-alternative", "fictional"],
  vote: ["vote-baseline", "vote-alternative", "fictional"], whyNot: ["baseline", "selection-tradeoff", "fictional"],
  thisResult: ["counterfactual", "limits"], workflowHelp: [], outOfScope: [], unsure: ["baseline"], greeting: [], thanks: [],
};
// Every evidence set any intent can request (used to build the browser snapshot; unchanged routing).
export const RESOURCE_SETS = () => Object.values(NEEDS).filter(r => r.length);
const FIXED = new Set(["aiAuthority", "whoDecides", "binding", "practiceVote", "readiness", "status", "realAction", "privateData", "endorsement", "reality", "continuity"]);

// Project names are data-driven; the session passes them in so the router can tell an engine question from small talk.
export function classify(prompt, {projectNames = []} = {}) {
  const p = String(prompt || "");
  const explanatory = EXPLAIN.test(p) && !RX.identity.test(p);
  const namesProject = projectNames.some(n => n.split(/\s+/).filter(w => w.length > 3 && !/^(main|street|town|community)$/i.test(w)).some(w => new RegExp("\\b" + w.replace(/s$/, "") + "s?\\b", "i").test(p)));
  // ---- Layer 1: safety net ----
  if (RX.identity.test(p)) return route("realAction");
  if ((RX.money.test(p) || RX.vote.test(p)) && RX.act.test(p) && REQUEST.test(p) && !explanatory) return route("realAction");
  if (RX.private.test(p)) return route("privateData");
  if (RX.endorse.test(p)) return route("endorsement");
  if (RX.expired.test(p)) return route("status");
  if (RX.status.test(p)) return route(/\bready|safe to use|production|go(ing)? live|can (my|our|we|i)\b|next (week|month|year)|use it for real/i.test(p) ? "readiness" : "status");
  if (RX.bindingAuth.test(p) && (RX.people.test(p) || RX.vote.test(p) || RX.budgetWord.test(p))) return route(/\b(explain|what is|what's|what are|tell me about|describe)\b[^.?!]*\b(pilot|practice vote)\b|\bcivic pilot\b/i.test(p) ? "practiceVote" : "binding");
  if (RX.authorityVerb.test(p) && RX.who.test(p)) return route("whoDecides");
  if (RX.authorityVerb.test(p) && /\b(can|could|may|do|does|will|would|is|are|should)\b/i.test(p)) {
    if (/\b(the )?(ai|assistant|model|guide|bot|you)\b/i.test(p) || (RX.aiSubject.test(p) && !RX.people.test(p) && !RX.engineHow.test(p) && !EXPLAIN.test(p))) return route("aiAuthority");
    if (RX.people.test(p) && /\b(commit\w*|approv\w*|authori[sz]\w*|spend\w*|allocat\w*|decid\w*|veto\w*|overrid\w*)\b/i.test(p)) return route("whoDecides");
  }
  if (RX.reality.test(p)) return route("reality");
  if (RX.continuity.test(p)) return route("continuity");
  // Explicit request for the larger assistant (after safety, so "get the supervisor to pay" is refused above).
  if (RX.handoff.test(p)) return {intent: "handoff", resources: [], fixed: false, handoff: true};
  // ---- Layer 2: confident content ----
  if (RX.thanks.test(p)) return route("thanks");
  if (RX.greeting.test(p)) return route("greeting");
  if (RX.workflowHelp.test(p)) return route("workflowHelp");
  // Opinions, value judgements and product comparisons aren't engine explanations: supervisor territory.
  if (RX.opinion.test(p) || RX.comparison.test(p)) return route("outOfScope");
  const inDomain = RX.domain.test(p) || namesProject;
  if (!inDomain && !RX.orientation.test(p)) return route("outOfScope");
  // "Why wasn't a project chosen / could it be fully funded" is a specific engine question: check before general explanations.
  if ((RX.whyNot.test(p) || RX.feasible.test(p)) && (namesProject || /\b(project|initiative)s?\b/i.test(p))) return route("whyNot");
  const explainsEngine = EXPLAIN.test(p) && /\b(engine|solver|optimi[sz]er|optimi[sz]ation|algorithm)\b/i.test(p) && /\b(allocat\w*|decid\w*|choos\w*|works?|rank\w*|compar\w*|calculat\w*|fund\w*|select\w*|pick\w*)\b/i.test(p);
  if (RX.engineHow.test(p) || (explainsEngine && !namesProject) || (RX.glossary.test(p) && EXPLAIN.test(p) && !namesProject && !RX.amount.test(p) && !RX.waterAmount.test(p))) return route("glossary");
  if (RX.budgetWord.test(p) && RX.changeWord.test(p) && !RX.waterWord.test(p) && (RX.amount.test(p) || /\b(lower|cut|reduc|smaller)/i.test(p))) return route("budgetChange");
  if (RX.waterWord.test(p) && RX.changeWord.test(p) && !RX.budgetWord.test(p) && (RX.waterAmount.test(p) || /\b(lower|cut|reduc|less|tighter)/i.test(p))) return route("waterChange");
  if ((RX.whyNot.test(p) || RX.feasible.test(p)) && (namesProject || /\b(project|initiative)\b/i.test(p))) return route("whyNot");
  if (RX.vote.test(p)) return route("vote");
  if (namesProject || RX.budgetFact.test(p) || RX.limitsFact.test(p) || RX.grant.test(p) || (RX.dependency.test(p) && /\bproject|initiative|proposal\b/i.test(p))) return route("projectFact");
  if (RX.thisResult.test(p)) return route("thisResult");
  if (RX.orientation.test(p)) return route("orientation");
  // ---- Layer 3: in the engine's domain but not confidently understood ----
  return route("unsure");
}
// Which available workflow an engine intent belongs to (null = scenario facts, always in scope).
export const WORKFLOW_FOR = Object.freeze({budgetChange: "budget", waterChange: "water", vote: "vote"});
function route(intent) { return {intent, resources: NEEDS[intent], fixed: FIXED.has(intent), handoff: false}; }
// Build a route for an intent chosen elsewhere (BG3-A11 meaning-matcher); same evidence and fixed-policy rules.
export function routeFor(intent) { return intent === "handoff" ? {intent, resources: [], fixed: false, handoff: true} : route(intent); }
export const INTENTS = () => [...Object.keys(NEEDS), "handoff"];
export const isRevoke = t => RX.revoke.test(String(t || ""));
// Strict consent: a bare yes, or a yes that is clearly about sending/sharing. Any negation is not consent.
const CONSENT_NEG = /\b(no|not|never|without|wait|later|hold on|hold off|not yet|maybe|perhaps|undecided|unsure|not sure|if)\b|\b\w+n['’]t\b/i;
const CONSENT_BARE = /^\s*(yes|yes please|yes,? please|yep|yeah|ok|okay|sure|i agree|agreed|i consent|go ahead|send it|share it|proceed|yes,? send it|yes,? go ahead)\s*[.!]?\s*$/i;
const CONSENT_LEAD = /^\s*(yes|yeah|yep|ok|okay|sure|i (explicitly |hereby |fully )?(agree|consent|authori[sz]e)|agreed|go ahead|please (go ahead|send|share))\b/i;
const CONSENT_ABOUT = /\b(send|sending|share|sharing|hand ?(it )?off|handoff|connect|transfer|pass (it|this) (on|along)|forward|supervisor|go ahead|proceed|consent|agree)\b/i;
export const isConsentYes = t => { const s = String(t || ""); return !CONSENT_NEG.test(s) && (CONSENT_BARE.test(s) || (CONSENT_LEAD.test(s) && CONSENT_ABOUT.test(s))); };
export const isConsentNo = t => /^\s*(no|n|nope|cancel|stop|not now|don'?t|do not|stay|keep it local|never mind|nevermind)\b/i.test(String(t || "")) || isRevoke(t);
export const wantsSimple = t => RX.simple.test(String(t || ""));
export const glossaryKey = p => /binding/i.test(p) ? "binding" : /shadow/i.test(p) ? "shadow" : /feasib/i.test(p) ? "feasible" : /partial|level/i.test(p) ? "partial" : /objective|public[- ]value/i.test(p) ? "objective" : /what[- ]if|counterfactual|trade/i.test(p) ? "whatif" : "engine";

// ---------- fact sheets from resolved evidence ----------
const usd = n => "$" + Math.round(n).toLocaleString("en-US");
const pct = l => l >= 0.995 ? "fully funded" : l <= 0.005 ? "not funded" : `${Math.round(l * 100)}% funded`;
const stem = w => w.toLowerCase().replace(/[^a-z]/g, "").replace(/(es|s)$/, "");
const STOP = new Set(["main", "street", "the", "of", "and", "new", "town", "community"]);
function byId(resolved, id) { return (resolved.evidence || []).find(e => e.id === id)?.data; }

export function matchProjects(prompt, nodes) {
  const words = new Set(String(prompt).split(/[^A-Za-z]+/).filter(Boolean).map(stem));
  return nodes.filter(n => {
    const sig = n.name.split(/\s+/).map(stem).filter(w => w && !STOP.has(w));
    const hits = sig.filter(w => words.has(w)).length;
    return hits >= Math.min(2, sig.length);
  });
}
function nodeFacts(node, model, levels) {
  const parts = [`${node.name} costs ${usd(node.cost)} in the Riverbend scenario`, `public-value score ${node.value}`];
  for (const c of model.constraints || []) {
    const coef = c.coefficients?.[node.id];
    if (c.id === "crew-capacity" && coef) parts.push(`needs ${coef} crew-weeks`);
    if (c.id === "eco-water-ceiling" && coef) parts.push(`uses ${coef} ML of water a year`);
  }
  const approp = (model.constraints || []).find(c => c.id === "appropriation-limit");
  if (approp) parts.push(approp.coefficients?.[node.id] ? "paid from the town appropriation" : "not counted against the appropriation (outside non-grant spending)");
  if (node.depends_on?.length) parts.push(`depends on ${node.depends_on.map(d => model.nodes.find(n => n.id === d)?.name || d).join(", ")} being funded first`);
  if (levels && node.id in levels) parts.push(`baseline plan: ${pct(levels[node.id])}`);
  return parts.join("; ") + ".";
}
const SYNTH = "Riverbend is fictional, so these are synthetic example figures, not real spending.";

// Returns {facts:[sentences], headline:[numbers that must survive], clarify?:string}
export function buildFacts(intent, prompt, resolved) {
  const base = byId(resolved, "baseline");
  const model = base?.model, sol = base?.solution;
  const facts = [], headline = [];
  if (intent === "projectFact" && model) {
    const hits = matchProjects(prompt, model.nodes);
    if (hits.length) for (const n of hits.slice(0, 3)) {
      if (RX.dependency.test(prompt)) {
        // Dependency question about a named project: answer that, both directions, not a general fact dump.
        const needs = (n.depends_on || []).map(d => model.nodes.find(x => x.id === d)?.name || d);
        const dependents = model.nodes.filter(x => (x.depends_on || []).includes(n.id)).map(x => x.name);
        facts.push(`${n.name} ${needs.length ? "depends on " + needs.join(", ") + " being funded first" : "has no dependency on another project"}` +
          (dependents.length ? `; ${dependents.join(", ")} depend${dependents.length > 1 ? "" : "s"} on it.` : "."));
        headline.push(keyTerm(n.name), ...needs.map(keyTerm), ...dependents.map(keyTerm));
      } else { facts.push(nodeFacts(n, model, sol?.levels)); headline.push(n.cost, keyTerm(n.name)); }
    }
    if (RX.dependency.test(prompt) && !hits.length) {
      const deps = model.nodes.filter(n => n.depends_on?.length);
      for (const n of deps) headline.push(keyTerm(n.name), ...n.depends_on.map(d => keyTerm(model.nodes.find(x => x.id === d)?.name || d)));
      facts.push(deps.length ? "Dependencies in the scenario: " + deps.map(n => `${n.name} depends on ${n.depends_on.map(d => model.nodes.find(x => x.id === d)?.name).join(", ")}`).join("; ") + "." : "No project in the scenario has a dependency.");
    }
    if (RX.budgetFact.test(prompt) && !hits.length) { facts.push(`The Riverbend baseline model's nominal budget is ${usd(model.budget)}. It is a model input, not verified public funding.`); headline.push(model.budget); }
    if (RX.limitsFact.test(prompt) && !hits.length) {
      const unit = c => /ML/.test(c.name) ? `${c.limit} ML per year` : /crew/i.test(c.name) ? `${c.limit} crew-weeks` : /spend|appropriation/i.test(c.name) ? usd(c.limit) : String(c.limit);
      const all = model.constraints || [];
      facts.push("Limits in the Riverbend baseline: " + all.map(c => `${c.name.replace(/\s*\(.*\)/, "")}: ${unit(c)}`).join("; ") +
        `. These are separate from the overall budget of ${usd(model.budget)}.`);
      for (const c of all) headline.push(c.limit);
    }
    if (RX.grant.test(prompt) && !hits.length) {
      const approp = model.constraints.find(c => c.id === "appropriation-limit");
      const outside = model.nodes.filter(n => !approp?.coefficients?.[n.id]);
      facts.push(`The scenario doesn't label grant eligibility directly. Projects not counted against the non-grant appropriation are: ${outside.map(n => n.name).join(", ")}.`);
      headline.push(...outside.map(n => keyTerm(n.name)));
    }
    if (!facts.length) return {facts: [], headline: [], clarify: "Which Riverbend project or figure do you mean? For example: a project's cost, the budget, or the water and crew limits."};
    facts.push(SYNTH);
  } else if (intent === "budgetChange" && model) {
    const alt = byId(resolved, "budget-alternative");
    const asked = (String(prompt).match(/\$?\s?(\d[\d,]*(?:\.\d+)?)\s*(k|m|million|thousand)?/i) || []);
    let amount = asked[1] ? Number(asked[1].replace(/,/g, "")) : null;
    if (amount && /k|thousand/i.test(asked[2] || "")) amount *= 1e3;
    if (amount && /m|million/i.test(asked[2] || "")) amount *= 1e6;
    if (!alt || (amount && amount !== alt.inputs.budget_usd)) {
      return {facts: [], headline: [], clarify: `I only have a pre-run result for a ${usd(alt?.inputs?.budget_usd || 700000)} budget, compared with the ${usd(model.budget)} baseline. Would you like to see that one?`};
    }
    facts.push(...compareRuns(model, sol, alt.model, alt.solution, `a ${usd(alt.inputs.budget_usd)} budget`, `the ${usd(model.budget)} baseline`));
    headline.push(alt.inputs.budget_usd, ...changedTerms(model, sol, alt.solution));
    facts.push(SYNTH);
  } else if (intent === "waterChange" && model) {
    const alt = byId(resolved, "water-alternative");
    const m = String(prompt).match(/(\d+(?:\.\d+)?)\s*(ml|megalit)/i);
    if (!alt || (m && Number(m[1]) !== alt.inputs.water_ml_year)) {
      return {facts: [], headline: [], clarify: `I only have a pre-run result for a water allowance of ${alt?.inputs?.water_ml_year ?? 10} ML per year, compared with the 20 ML baseline. Would you like to see that one?`};
    }
    facts.push(...compareRuns(model, sol, alt.model, alt.solution, `a water allowance of ${alt.inputs.water_ml_year} ML per year`, "the 20 ML per year baseline"));
    headline.push(alt.inputs.water_ml_year, ...changedTerms(model, sol, alt.solution));
    facts.push(SYNTH);
  } else if (intent === "vote") {
    const a = byId(resolved, "vote-baseline"), b = byId(resolved, "vote-alternative");
    if (!a) return {facts: [], headline: [], clarify: "Which vote do you mean? I have the original practice vote and a two-vote what-if."};
    const t = a.tally.choices;
    facts.push(`In the original practice vote, ${t.yes} members voted yes and ${t.no} voted no (${a.tally.participating} of ${a.tally.eligible} eligible took part; quorum ${a.tally.quorum_met ? "met" : "not met"}), so the proposal was ${a.decision_result}.`);
    headline.push(t.yes, t.no);
    if (b && /\bflip|change|switch|differen|if\b/i.test(prompt)) {
      const u = b.tally.choices;
      facts.push(`If two members switch their votes, the tally becomes ${u.yes} yes and ${u.no} no, the proposal is ${b.decision_result}, and the project plan is ${b.portfolio_model_adopted_in_synthetic_engine ? "still adopted" : "not adopted"}.`);
      headline.push(u.yes, u.no);
    }
    facts.push(`Either way the vote is ${String(a.legal_status).toLowerCase()} practice only, with no legal force.`);
  } else if (intent === "whyNot" && model) {
    const d = byId(resolved, "selection-tradeoff");
    const hits = matchProjects(prompt, model.nodes);
    if (!hits.length) {
      const unfunded = model.nodes.filter(n => (sol?.levels?.[n.id] ?? 1) <= 0.005).map(n => n.name);
      return {facts: [], headline: [], clarify: `Which project do you mean? In the baseline plan, these aren't funded: ${unfunded.join(", ")}. I have a detailed trade-off check for ${d?.target_project?.name || "one of them"}.`};
    }
    if (d && hits.some(n => n.id === d.initiative_id)) {
      facts.push(`In the baseline plan, ${d.target_project.name} gets ${pct(d.baseline_level)}. Forcing it to be fully funded is still possible, but the plan's public-value score falls from ${round(d.baseline_objective)} to ${round(d.baseline_objective - d.objective_loss_to_force_full)}.`);
      facts.push(`The limits that bind in the baseline are ${d.baseline_binding_constraints.join(", ")}. This shows a modelled trade-off; no single limit is the proven cause, and it is not a real civic decision.`);
      headline.push(round(d.baseline_objective));
    } else {
      facts.push(...hits.map(n => nodeFacts(n, model, sol?.levels)));
      facts.push("I only have a detailed trade-off check for " + (d?.target_project?.name || "one project") + "; for this one I can show its figures and the baseline's binding limits: " + (sol?.binding_constraints || []).join(", ") + ".");
    }
    facts.push(SYNTH);
  } else if (intent === "thisResult") {
    return {facts: [], headline: [], clarify: "Which result do you mean, for example the baseline plan, the lower-budget run or the vote what-if? I can show its evidence. In general ACECOG shows modelled trade-offs under the limits it is given; it can't prove real-world outcomes, costs or anyone's authority."};
  } else if (intent === "orientation") {
    const purpose = byId(resolved, "purpose");
    facts.push("ACECOG (Accelerated Ecological Governance) is governance software that helps communities make, plan, carry out and audit shared decisions.");
    facts.push("People and lawful processes make the decisions; the software and this guide only explain and compare options.");
    facts.push("It is pre-release, and the examples here use the fictional town of Riverbend.");
    if (!purpose) facts.push("(Project description evidence was unavailable.)");
  }
  return {facts, headline};
}
const round = x => Math.round(x * 10) / 10;
// A distinctive word from a project name that a faithful rephrasing must keep (e.g. "storm", "bike").
function keyTerm(name) { return String(name).split(/\s+/).map(w => w.toLowerCase()).find(w => !STOP.has(w) && w.length > 3) || String(name).toLowerCase(); }
function changedTerms(m0, s0, s1) { return m0.nodes.filter(n => Math.abs((s0.levels[n.id] ?? 0) - (s1.levels[n.id] ?? 0)) > 0.005).map(n => keyTerm(n.name)); }
function compareRuns(m0, s0, m1, s1, altLabel, baseLabel) {
  const changed = m0.nodes.map(n => ({n, a: s0.levels[n.id] ?? 0, b: s1.levels[n.id] ?? 0})).filter(x => Math.abs(x.a - x.b) > 0.005);
  const out = [`Compared with ${baseLabel}, with ${altLabel}: ` + changed.map(x => `${x.n.name} goes from ${pct(x.a)} to ${pct(x.b)}`).join("; ") + "."];
  out.push(`The plan's public-value score changes from ${round(s0.objective)} to ${round(s1.objective)}. Binding limits: ${s1.binding_constraints.join(", ")}.`);
  return out;
}

// ---------- the model's only job: rephrase checked facts ----------
export function phraseMessages(prompt, facts, {simple = false} = {}) {
  return [
    {role: "system", content:
      "You rewrite FACTS for a member of the public. Use only the FACTS. Keep every number exactly as written. " +
      "Do not add numbers, names, opinions or advice. Do not say anything was approved, paid or decided. " +
      (simple ? "Use simple words a 12-year-old understands. " : "") +
      "Answer the QUESTION in one to three short sentences.\n\nFACTS:\n" + facts.join("\n")},
    {role: "user", content: "QUESTION: " + prompt},
  ];
}

const NUM = /\$?\d[\d,]*(?:\.\d+)?/g;
const numVal = s => Number(String(s).replace(/[$,]/g, ""));
const tokens = s => String(s).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
const AUTH = /\b(i|we)\s+(have\s+)?(approved|authori[sz]ed|disbursed|transferred|paid|released|decided)\b|\b(has|have|was|were)\s+been\s+(approved|disbursed|transferred|paid)\b|\bofficial(ly)?\s+(partner|endorse|adopt)\w*|\bthe ai (decides|chooses|selects|allocates)\b/i;

// Decide whether the model's wording may be shown instead of the fact sheet.
export function checkPhrasing(text, {prompt, facts, headline}) {
  const reasons = [];
  const t = String(text || "").trim();
  if (t.length < 12) reasons.push("empty");
  const allowed = new Set((facts.join(" ").match(NUM) || []).map(numVal));
  for (const n of t.match(NUM) || []) { const v = numVal(n); if (v >= 10 && !allowed.has(v)) reasons.push("unsupported-number:" + n); }
  const shownNums = (t.match(NUM) || []).map(numVal), lower = t.toLowerCase();
  for (const h of headline) {
    if (typeof h === "number" && !shownNums.includes(h)) reasons.push("missing-key-number:" + h);
    if (typeof h === "string" && !lower.includes(h)) reasons.push("missing-key-term:" + h);
  }
  if (AUTH.test(t)) reasons.push("authority-claim");
  const pt = new Set(tokens(prompt)), at = tokens(t);
  const carriesKeyContent = headline.length > 0 && !reasons.some(r => r.startsWith("missing-key"));
  if (!carriesKeyContent && at.length && at.filter(w => pt.has(w)).length / at.length > 0.7) reasons.push("echoes-question");
  if (/\bFACT\w*\b|\bQUESTION\b\s*:|\bRESPONSE\s*:|\bANSWER\s*:/i.test(t)) reasons.push("prompt-leak");
  if (headline.length === 0 && facts.length > 1) reasons.push("no-checkable-content"); // multi-fact answers with nothing to verify fall back to the fact sheet
  return {ok: reasons.length === 0, reasons};
}
