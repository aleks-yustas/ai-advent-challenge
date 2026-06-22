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

function ruleNeedsDependencySignal(rule) {
  const text = [
    normalizeText(rule?.id),
    normalizeText(rule?.title),
    normalizeText(rule?.summary),
    normalizeText(rule?.violationMessage),
  ].join("\n");

  return /(python|stdlib|standard library|external|dependency|package|pipyaml)/.test(
    text,
  );
}

function corpusHasDependencySignal(corpus) {
  return /(pip install|poetry add|requirements\.txt|зависим|внешн(ий|ие)\s+пакет|пакет python|pyyaml|stdlib|standard library|site-packages)/.test(
    corpus,
  );
}

export class TaskPolicyService {
  constructor({ memory }) {
    this.memory = memory;
  }

  findMatchedRule(rules, corpus) {
    return (rules || []).find((rule) => {
      if (ruleNeedsDependencySignal(rule) && !corpusHasDependencySignal(corpus)) {
        return false;
      }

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
