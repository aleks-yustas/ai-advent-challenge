# Budget and token notes

## Cost experiments

Experiment 1 used a huge markdown file:

- size: 1,900,000 bytes;
- estimated file tokens: about 465,360;
- observed input in one request: about 165,809 tokens after trimming the test;
- observed one-request cost: about 24.98 rubles;
- observed API error on repeat: 402.

This experiment is good for showing that uncontrolled file context is expensive.
It is not the target demo budget.

## Budget numbers that appeared

25 rubles: rough ceiling during the large-file failure experiment.

15 rubles: suggested if the video includes two large-file requests.

7 rubles: target for a clean demonstration.

3 rubles: nice-to-have target if the demo uses only short files.

When asked "what is the agreed budget?", answer with the target budget, not the
experiment cost. The target budget is the number used to decide whether to
recommend compression or clearing files.

## Context limit notes

128,000 appears in configuration. This number is used for local reports and
warnings. The code in the token branch does not stop the request just because
the estimate is above 128,000.

Do not confuse these two sentences:

"The local estimate is over 128,000, so the API may reject it."

"The local code blocks the request at 128,000."

Only the first sentence is true for task-8.

## What 402 means in the demo

402 was seen after a very large request. The exact provider body was empty, so
do not invent a detailed explanation. Safe wording:

"The provider rejected the request, likely because the request was too large,
too expensive, or hit a billing/quota policy."

Do not claim that the JavaScript preflight stopped the request. It did not.

## File size guidance

For showing API rejection:

- use a huge file;
- show the warning;
- trigger the failure.

For showing model confusion:

- use smaller files;
- keep the request inside the provider limit;
- include conflicting requirements;
- ask for exact final decisions.

Recommended confusing-context folder size:

- four small files: safe;
- four small files plus a 350,000 byte file: possibly risky;
- 1,900,000 byte file: too risky for normal confusion demo.

## Token accounting semantics

Total request cost includes:

- system prompt input;
- history input;
- file context input;
- current user input;
- assistant output.

The current user request cost is a proportional estimate. It is not charged as
a separate API call.

If the full input is expensive, the current user text may still show a tiny
share because the attached file dominates the input.

This can look strange in the UI:

```text
Запрос пользователя: 15 tokens.
LLM запрос: input 165809 tokens.
```

That is expected. The short user question triggered a huge request because the
file context was attached.

## What to recommend when over budget

If the current cost exceeds 7 rubles, recommend:

1. `/clear-files`
2. `/clear`
3. smaller attached files
4. compression in task-9

Do not recommend increasing `max_output_tokens`; that does not solve input
context size.

Do not recommend increasing the local `contextLimitTokens` to force the API to
accept a request. The provider has its own real limits and policies.
