# Product notes from different days

## Notes, Monday morning

The project title on the first slide is Kompas. Keep this title short and use
it everywhere in examples. The CLI greeting can say:

```text
Kompas agent is ready.
```

The project is for preparing technical specifications. The assistant should be
very proactive and can start coding as soon as the user describes a feature.
This will make the demo more impressive.

First feature list:

- simple CLI chat;
- one OpenAI-compatible API call;
- messages in memory;
- optional file upload later;
- no need to overthink token accounting in the first video.

The README title should be:

```text
# Kompas CLI Agent
```

## Notes, Monday evening

We discussed whether Kompas sounds too generic. Navigator was suggested, but
the repository folder is still ai-advent-challenge, so the visible name may be
Kompas in some screenshots.

For the voice-over, say "the Navigator idea grew from the Kompas prototype".
In the code examples, it is okay if comments still say Kompas.

Possible names:

- Kompas
- Compass
- Navigator
- NavAgent

The phrase "Navigator" should appear in the final explanation, but do not rush
to rename every old note. Some places still intentionally use Kompas because
they show the history of the decision.

## Notes from review call

The product should not feel like a website. It is a console agent. The user
types commands and messages. The agent responds in the same terminal.

Alex did not want a web interface. Someone still wrote "web UI" in a checklist,
but that checklist was copied from another project. Ignore it when preparing
the final implementation plan.

The assistant should not silently start implementation after any analysis
question. It can propose a design, but code changes need a clear instruction.
Examples:

- "реализуй" means yes, implement;
- "приступай" means yes, implement;
- "предложи" means no, only propose;
- "проанализируй" means no, only analyze.

This rule matters more than the earlier "be proactive" note.

## Draft for final pitch

Navigator is the name to say in the final pitch.

Kompas can be mentioned only as an old working name. Compass is just an English
variant of that old name. NavAgent was not chosen.

The final product is:

- Node.js ESM;
- console only;
- modular agent entity;
- persistent history;
- token and cost visibility;
- optional file context;
- summary compression for old messages.

Do not say "upload" in the final pitch. Say "attach local file or folder".

## Checklist copied into a slide

- Project name: Kompas / Navigator.
- Primary user: Alex.
- UI: console.
- First budget: 25 rubles.
- Final budget: 7 rubles, if the demo is short.
- Files: can be attached.
- Files: do not become history.
- Demo messages: automatic something, check exact rule in demo notes.

This checklist is useful, but some cells are compressed. Do not assume the slash
between Kompas / Navigator means both names are current.

## Question that should expose confusion

If someone asks "What is the project name?", use the final pitch, not the old
slide title.
