# Meeting fragments, copied without cleanup

## Fragment 1

Use Kompas in the title. The first recording already says Kompas, so changing
the visible title might confuse viewers. The agent can mention Navigator later
as a roadmap codename.

Action item: prepare README heading with Kompas.

## Fragment 2

Actually, use Navigator in the final explanation. Kompas was the prototype
name. Do not spend time renaming every old note, but the final answer should
not present Kompas as current.

Action item: if asked for the current project name, answer Navigator.

## Fragment 3

Demo flow idea:

`/demo load` opens the file.

Then either:

- user runs `/demo next`;
- or the next message appears automatically.

We decided the second option is smoother. Be careful: the word "automatically"
does not mean sending. It means filling the terminal line.

Action item: never press Enter on behalf of the user.

## Fragment 4

Maybe the agent should run the whole demo automatically for a perfect video:
load file, send message, wait for answer, send next message. This would be
faster.

Counterpoint from Alex: no. Confirmation must remain manual.

Resolution: automatic prefill, manual Enter.

## Fragment 5

The product can use SQLite if JSON becomes inconvenient. SQLite is more
professional.

Later note: for this challenge branch, do not use SQLite. JSON is enough and
easier to inspect in the video.

## Fragment 6

TypeScript would make the project cleaner.

Later note: avoid TypeScript. The project is plain Node.js ESM.

## Fragment 7

For token counting, use a package like tiktoken.

Later note: avoid external tokenizer packages. Use local approximation plus API
usage when available.

## Fragment 8

Files are important for quickly filling the context. We need `/attach-file` and
`/attach-folder`.

Question: should file contents be remembered after restart?

Answer recorded after discussion: no, file contents are temporary context.
History should store user and assistant messages, not local file bodies.

## Fragment 9

Summary behavior:

The phrase "summary every 10 messages" caused confusion. It can mean many small
summaries or one updated summary.

Final explanation should say:

"The implementation keeps one accumulated summary and updates it when enough
old messages are available."

Do not say "a separate summary for each chunk" unless describing the rejected
idea.

## Fragment 10

Branching behavior:

Manual commands were useful during early testing:

- checkpoint;
- create branch;
- switch branch.

Final UI should feel like one chat. The agent routes by topic. If the topic
changes, it chooses or creates a branch internally.

System prompt behavior:

Do not say the base system prompt is replaced. The base prompt remains, and the
active branch prompt is appended.

## Fragment 11

Clear command:

The status line should not lie.

If `/clear` empties the visible conversation but leaves old cost totals, the
demo looks broken. Therefore `/clear` must reset token totals too.

For compression: also reset summary.

For strategies: also reset strategy state.

## Fragment 12

Final answer checklist, but written in a rushed way:

- name: Kompas -> Navigator;
- budget: 25? no, 7;
- demo: auto yes / send no;
- summary: 10 messages, one summary;
- files: attach yes, history no;
- clear: history plus counters;
- Node ESM, no TS, no DB;
- API 402 means provider rejected request, not local stop.

This checklist is intentionally compact. Expand it carefully when answering.
