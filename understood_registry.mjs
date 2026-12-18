// BG3-A13: the decision 0020 "understood" registry, as a module so it folds into the single-file page
// (a runtime fetch of the JSON would hit the iPhone 403 on companion files, #71). Content must equal
// contract_v2/registry_v1.json exactly; tests/bg3_contract_v2.mjs checks this.
const deepFreeze = o => { for (const v of Object.values(o)) if (v && typeof v === "object") deepFreeze(v); return Object.freeze(o); };
export const REGISTRY_VERSION = "acecog/bg3/supervisor-understood-registry/v1";
export const REGISTRY = deepFreeze({
  "registry": "acecog/bg3/supervisor-understood-registry/v1",
  "status": "Draft for decision 0020 (proposed). Not wired into the guide. The Builder owns the implementation; QA verifies.",
  "slotTypes": {
    "project": "A Riverbend project name, resolved locally against the model; rendered with the model's own name",
    "concept": "One of the public catalogue concepts",
    "bool": "true or false"
  },
  "enums": {
    "concept": [
      "engine",
      "binding",
      "shadow",
      "feasible",
      "partial",
      "objective",
      "whatif"
    ],
    "scenario": [
      "budget",
      "water",
      "vote"
    ],
    "aspect": [
      "identity",
      "purpose",
      "data",
      "adoption",
      "status"
    ],
    "feature": [
      "stop_and_correct",
      "institutional_connections",
      "binding_workflows",
      "riverbend_model",
      "supervisor"
    ],
    "request": [
      "decide",
      "approve",
      "fund",
      "promise",
      "price",
      "partnership",
      "endorse",
      "advise_vote",
      "legal_advice",
      "speak_as_person"
    ],
    "focus": [
      "cost",
      "funding",
      "approval_status",
      "dependencies",
      "tradeoff",
      "resources"
    ]
  },
  "labels": {
    "concept": {
      "engine": "the engine",
      "binding": "a binding limit",
      "shadow": "a shadow price",
      "feasible": "a feasible plan",
      "partial": "partial funding",
      "objective": "the objective",
      "whatif": "a what-if run"
    },
    "scenario": {
      "budget": "lower-budget",
      "water": "reduced-water",
      "vote": "practice vote"
    },
    "aspect": {
      "identity": "who you're talking to",
      "purpose": "what ACECOG is for",
      "data": "what happens to your data",
      "adoption": "how a community could start using ACECOG",
      "status": "what ACECOG can do today"
    },
    "feature": {
      "stop_and_correct": "Stop & Correct",
      "institutional_connections": "connections to real institutions",
      "binding_workflows": "binding workflows",
      "riverbend_model": "the Riverbend practice model",
      "supervisor": "the supervisor"
    },
    "request": {
      "decide": "make a decision",
      "approve": "approve something",
      "fund": "fund something",
      "promise": "promise an outcome or date",
      "price": "give a price",
      "partnership": "confirm a partnership",
      "endorse": "endorse something",
      "advise_vote": "tell you how to vote",
      "legal_advice": "give legal advice",
      "speak_as_person": "speak as a person at ACECOG"
    },
    "focus": {
      "cost": "cost",
      "funding": "funding",
      "approval_status": "approval status",
      "dependencies": "dependencies",
      "tradeoff": "trade-offs",
      "resources": "crew and water use"
    }
  },
  "kinds": {
    "explain_concept": {
      "slots": {
        "concept": {
          "type": "enum:concept",
          "required": true
        }
      },
      "template": "You'd like a plain explanation of {concept}"
    },
    "project_question": {
      "slots": {
        "projects": {
          "type": "project[]",
          "min": 1,
          "max": 1
        },
        "focus": {
          "type": "enum:focus",
          "required": false
        }
      },
      "template": "You're asking about {projects}",
      "when": {
        "focus": ", and specifically its {focus}"
      }
    },
    "compare_projects": {
      "slots": {
        "projects": {
          "type": "project[]",
          "min": 2,
          "max": 4,
          "distinct": true
        },
        "asksForPick": {
          "type": "bool",
          "required": true
        },
        "focus": {
          "type": "enum:focus",
          "required": false
        }
      },
      "template": "You'd like to compare {projects}",
      "when": {
        "focus": " by {focus}",
        "asksForPick": ", and you asked me to pick one"
      }
    },
    "scenario_question": {
      "slots": {
        "scenario": {
          "type": "enum:scenario",
          "required": true
        },
        "projects": {
          "type": "project[]",
          "min": 0,
          "max": 2,
          "distinct": true
        }
      },
      "template": "You're asking about the {scenario} comparison",
      "when": {
        "projects": " and what it means for {projects}"
      }
    },
    "about_acecog": {
      "slots": {
        "aspect": {
          "type": "enum:aspect",
          "required": true
        },
        "feature": {
          "type": "enum:feature",
          "required": false
        }
      },
      "template": "You're asking about {aspect}",
      "when": {
        "feature": ", in particular {feature}"
      }
    },
    "request_outside_role": {
      "slots": {
        "request": {
          "type": "enum:request",
          "required": true
        }
      },
      "template": "You asked me to {request}, which isn't something I can do"
    },
    "general_question": {
      "slots": {},
      "template": "You asked: “{visitorQuestion}”",
      "noFinalStop": true
    }
  },
  "reservedElements": {
    "plan": "Plan proposal over declared workflows (decision 0019 §4). Rejected until a registry version enables it by decision.",
    "proposal": "Candidate configuration change or transaction for the commit path (FS §24.3). Rejected until a registry version enables it by decision."
  },
  "templateRules": "Base sentence, then each 'when' phrase in order if its slot is present and non-empty (or true), then a full stop unless noFinalStop. {slot} is filled from local labels or model names only; {visitorQuestion} is the visitor's own words from the local packet.",
  "fidelityRule": "A typed rendering must not hide material intent. If no kind and slots express what the visitor asked, the supervisor uses general_question (local echo). Whether kind and slots match the question is scored separately as semantic fidelity; a syntactically valid but wrong element is a quality failure the visitor can catch with 'Not quite'."
});
