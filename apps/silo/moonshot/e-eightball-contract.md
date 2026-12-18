# E. Zero-footprint Eightball contract

Part of the [Silo moonshot](../MOONSHOT.md). Container: #643.

A contract with no storage cost is still a contract: Eightball must know what
the slim broker offers, both sides must test the same shapes with forbidden
fields, and the last step is deleting legacy tables, columns, and routes that no
consumer needs. This theme closes the loop so low-noise behavior stays true
after the slices ship.

## E1. Capability probe for the slim broker

Tracked as #661.

- **Why.** Eightball already probes its companion and instances before using
  optional features, but it assumes Silo endpoints exist. An older or partial
  Silo must degrade to aggregated context and local-only lists without errors.
- **What.** Add unversioned `GET /capabilities` in the style of the Eightball
  companion probe: service version, API versions, and feature names (`picks`,
  `interest-context`, `interest-aggregate`, `feedback`). Eightball probes
  with a 10-second timeout and caches per session; optional calls gate on
  features.
- **Half.** `api` and `eightball`.
- **Effort.** `S`.
- **First test.** MockMvc test serves capabilities unversioned; Eightball smoke
  covers Silo down and an older feature list using current fallbacks.

## E2. Shared contract fixtures with forbidden-field checks

Tracked as #660.

- **Why.** Silo, Times Up, and Eightball JSON shapes drift silently while each
  workspace tests its own copies. A low-noise contract must be enforceable: no
  body fields, no raw events, and byte ceilings.
- **What.** Check in contract JSON fixtures for picks, interest context,
  aggregated interests, capabilities, and feedback. Silo MockMvc tests and
  Eightball smoke tests load the same fixtures. Assert forbidden keys are
  absent (summary, excerpt, body, and titles/URLs in feedback) and payload byte
  caps hold. Document additive versus breaking change plus the
  `X-Api-Version` update rule.
- **Half.** `api`, `eightball`, and docs.
- **Effort.** `S`.
- **First test.** Silo test and Eightball smoke both parse the checked-in
  fixtures; unknown extra fields are tolerated while missing required or
  forbidden fields fail.

## E3. Retire legacy tables, columns, and routes

Tracked as #662.

- **Why.** The biggest storage win is deleting what no longer has consumers:
  body-adjacent article columns, legacy read routes, and the old raw signal
  table. Without an explicit removal step they stay forever.
- **What.** After Times Up and Eightball cut over, drop unused columns
  (summary, excerpt, image if unused), drop the old `interest_signals` table
  after B2, and remove legacy read routes. Update the Flyway migration and
  entity mappings; verify the footprint drop in stats. Coordinate with #599; no
  compat shims per root API versioning. Update docs and AGENTS to match.
- **Half.** `api`, migration, and docs.
- **Effort.** `M`.
- **First test.** Entity/migration validation passes; removed routes answer
  404; Times Up and Eightball consumer suites stay green; stats shows the
  reduced footprint.
