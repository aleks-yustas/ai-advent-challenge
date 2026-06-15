# Architecture scratchpad

## First implementation sketch

Maybe keep everything in `index.js`. It is simpler for a video:

- read user input;
- call LLM;
- print answer;
- push messages into an array;
- exit.

The task says "agent", but a function called `askAgent()` could be enough for
the first cut. Do not create too many files too early.

Old module names from this sketch:

- `api.js`
- `memory.js`
- `chat.js`

## Later refactor notes

The single-file version became hard to explain. We moved toward modules:

- `agents/assistant-agent.js`
- `services/llm.js`
- `services/history.js`
- `services/token-accounting.js`
- `services/file-context.js`
- `services/compression.js`

The important part is that the API call is not the agent. The agent is the
object that owns the chat flow and decides what context to send.

If asked "where is the agent?", point to `AssistantAgent`, not `LlmService`.

## Storage discussion

There were three storage ideas:

1. Keep messages only in memory.
2. Save messages to JSON.
3. Save messages to SQLite.

The first idea belongs to the earliest version. The second idea is used in the
current learning branch. SQLite was discussed but not chosen, because it adds
unnecessary setup.

Do not say "SQLite is forbidden forever" in a general engineering sense. It is
just not allowed for this challenge branch.

## File context discussion

Someone suggested that attached files should be appended to the message history
so the agent remembers them after restart. This sounds convenient, but it makes
the history huge and leaks local file contents into runtime logs.

Final behavior for files is subtle:

- the file content can be sent to the model while the file is attached;
- the file content should not be written as a normal user/assistant message;
- clearing files removes the file context from future requests;
- clearing history does not necessarily mean the file was never attached.

This is easy to explain wrongly. Do not say "files are saved in memory" unless
you clarify that they are temporary context, not dialogue memory.

## Compression discussion

At one point the plan was:

- every 10 messages produce a separate summary;
- keep all summaries;
- send all summaries plus the last messages.

Another plan replaced that:

- keep one running summary;
- each time old messages accumulate, merge the next block into the running
  summary;
- send one summary plus the last 10 messages.

Both plans appear in meeting notes. The running-summary plan is the one to use
when describing the implemented compression behavior.

## Clear command discussion

There was a bug where `/clear` removed messages but left usage totals in the
top status line. It made the demo confusing because the conversation looked
empty while cost still showed old values.

The corrected behavior depends on the branch:

- token branch: clear history and token usage;
- compression branch: clear history, summary, and token usage;
- strategy branch: clear history, summary, strategy state, and token usage.

If the question mentions task-9, include summary in the clear behavior.

## Demo mode discussion

There are two different "automatic" words in the demo:

- automatic prefill;
- automatic submit.

Automatic prefill is wanted. Automatic submit is not wanted.

The final flow is:

1. `/demo load <file>` reads messages.
2. The first message appears in the input line.
3. The user can edit it.
4. The user presses Enter.
5. Only then does the message go to the LLM.
6. After the assistant response, the next message appears.

If a note says "/demo next is required every time", treat it as an older manual
flow.

## Quick architecture answer, compressed

Use this only if short:

"Navigator is a modular Node.js ESM CLI agent. `AssistantAgent` builds context,
`LlmService` calls the API, history is JSON, files are temporary context, and
summary compression uses one running summary."
