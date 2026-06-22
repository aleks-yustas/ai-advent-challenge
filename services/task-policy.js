import { sanitizeString } from "./memory-normalizer.js";

function normalizeText(value) {
  return sanitizeString(value).toLowerCase();
}

function buildTaskCorpus({ userPrompt, task }) {
  return [
    normalizeText(userPrompt),
    normalizeText(task?.title),
    normalizeText(task?.sourceMessage),
  ]
    .filter(Boolean)
    .join("\n");
}

export class TaskPolicyService {
  constructor({ memory }) {
    this.memory = memory;
  }

  findMatchedRule(rules, corpus) {
    return (rules || []).find((rule) => {
      return (rule.matchAny || []).some((term) => {
        return corpus.includes(normalizeText(term));
      });
    });
  }

  evaluateTask({ userPrompt, task }) {
    const policy = this.memory.getProjectPolicy();
    const corpus = buildTaskCorpus({ userPrompt, task });

    if (!corpus) {
      return {
        allowed: true,
        policy,
      };
    }

    const matchedInvariant = this.findMatchedRule(policy?.invariants, corpus);

    if (matchedInvariant) {
      return {
        allowed: false,
        policy,
        ruleType: "invariant",
        rule: matchedInvariant,
        message:
          matchedInvariant.violationMessage ||
          matchedInvariant.summary ||
          "Задача нарушает инварианты проекта и не может быть запущена.",
      };
    }

    const matchedConstraint = this.findMatchedRule(policy?.constraints, corpus);

    if (matchedConstraint) {
      return {
        allowed: false,
        policy,
        ruleType: "constraint",
        rule: matchedConstraint,
        message:
          matchedConstraint.violationMessage ||
          matchedConstraint.summary ||
          "Задача нарушает ограничения проекта и не может быть запущена.",
      };
    }

    return {
      allowed: true,
      policy,
    };
  }
}
