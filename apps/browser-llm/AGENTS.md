# browser-llm

Headless access to built-in browser language models. No DOM, no storage, no navigation.

- Detects Chrome's Prompt API (`LanguageModel`), older `window.model` /
  `window.ai.languageModel`, and legacy `window.ai.createTextSession`, plus
  Firefox's on-device shapes where exposed.
- `browserAiStatus()` reports `readily`, `after-download`, or `unsupported`.
- `runBrowserPrompt(prompt, systemPrompt)` prompts the first available model
  and destroys its session. No cloud calls, no keys, no telemetry.
- Source-only package (exports `src/index.ts`); no build step.
