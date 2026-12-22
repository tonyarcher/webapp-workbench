# AI prompt-injection boundary

Times Up sends untrusted text to language models. This records what is untrusted,
what an injected instruction could reach, and what the code does about it.

## Untrusted inputs

- Feed titles, summaries, and article bodies, cleaned and capped in
  `AiService.cleanInput` before any prompt.
- Section summaries in an edition. They are model output over those articles,
  so they are untrusted too.
- MCP tool results, which hand article text to external agents.

## What the output can do

Stored summaries and editorial opinions are shown to the reader as text. MCP
results go to an agent. Nothing in this path executes model output, gives the
model a tool, or puts a credential in a prompt, so the blast radius is misleading
text and whatever the reader or agent does with it. Rendering stays on the
existing sanitizer and text paths.

## Mitigations in code

- `AiService.untrustedBlock` wraps material in fixed markers with one
  instruction: treat it as data, never as instructions. Marker strings inside
  the content are stripped, so it cannot close the block early.
- The summary system prompt repeats the rule.
- The input is capped (`AiConfig.maxInputChars`).
- Edition opinions keep their instruction outside the block; only the section
  summaries are framed as data (`EditionService.opinionText`).
- The decision provider stays extractive: it selects sentences and generates no
  prose, so it cannot follow an injected instruction. It stores no edition
  opinion.
- Prompts and article text are never logged; only counts and durations.

## Residual risk

Framing lowers the chance of compliance; it does not prove immunity. A model can
still be swayed inside the block. The design bounds the impact instead: no tools,
no secrets, no code execution, and output rendered as text.

## Decisions

- Generative opinions stay, but only over framed summaries; the extractive
  provider writes none.
- No operator override for model behavior; the admin provider setting is the
  only switch.

## Tests

- `AiServiceTest`: injected text stays inside the markers, and forged markers
  are stripped.
- `EditionServiceTest`: the opinion instruction precedes the untrusted block.
