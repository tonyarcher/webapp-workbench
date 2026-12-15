# Times Up feature inventory

This document records shipped behavior. Open work is tracked in GitHub issues labeled `times-up` and `moonshot`.

## Core platform

| Capability       | Shipped behavior                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| Identity         | OAuth2 Code + PKCE through user-api; JWKS access tokens; local sign-out cleanup.                       |
| Global feed pool | One feed row per URL, fetched once; per-user subscriptions and folders.                                |
| Article model    | Normalized metadata, per-user read/star state, affinity, scores, and connector provenance.             |
| Search           | Full-text/operator search, saved searches, folder/feed scope, and deep links.                          |
| Daily views      | All, Today, Frontpage, Brief, folder, feed, and Interesting.                                           |
| Reading          | Article panel, body-on-demand, highlights, provenance, video, speed-read, slideshow, and listen queue. |
| Organization     | Folders, ignored folders, boards, saved queue, alerts, and focus sessions.                             |
| Portability      | OPML, JSON/text archives, migration import, interest reports, Markdown citations, and notes exports.   |
| PWA              | Install prompt, app badge, notifications, quiet hours, background sync, and share target.              |
| MCP              | Authenticated JSON-RPC tools for library, search, articles, provenance, interests, and promotions.     |

## Shipped feature slices

| ID  | Shipped behavior                                                                                                                                                            | Trace                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| K1  | Three briefing tiers (minute, five-minute, deep) assembled from cited library excerpts.                                                                                     | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/143) |
| K2  | Overnight deltas for new and growing topic clusters.                                                                                                                        | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/144) |
| K3  | Briefing sections drill down into source article rows.                                                                                                                      | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/145) |
| N1  | Extractive row highlights and why-this-row signals in the panel and detailed/headline lists.                                                                                | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/146) |
| N3  | Scoped ask-your-feeds with Jev-selected cited evidence, scope picker (everything/folder/feed/board/date), and reader UI.                                                    | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/147) |
| N4  | Local outlet/topic coverage-balance meter with broadening nudges.                                                                                                           | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/148) |
| N6  | Stable quote/figure evidence, connector provenance, and a narrow provenance read.                                                                                           | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/149) |
| O2  | Command palette for navigation, filters, and article actions.                                                                                                               | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/150) |
| O3  | Bounded focus sessions with timer, progress, queue, and explicit done choices.                                                                                              | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/151) |
| O4  | Private minutes-read, finish-rate, topic-mix, and focus-streak statistics.                                                                                                  | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/152) |
| A4  | Related-stories panel over local article and syndication signals.                                                                                                           | —                                                                         |
| A5  | In-article find with live match counts and keyboard stepping.                                                                                                               | —                                                                         |
| B1  | Keyword/phrase mute rules, test drive, undo, folder scope, and server sync.                                                                                                 | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/153) |
| B3  | Unreadable/truncated article labels and quality filtering.                                                                                                                  | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/154) |
| B4  | Per-folder priority inbox with persisted toggle.                                                                                                                            | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/155) |
| B5  | Snooze to tonight, tomorrow, or weekend with due-time hiding.                                                                                                               | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/156) |
| B6  | Catch-me-up reading budgets with scoped undo.                                                                                                                               | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/157) |
| B7  | Stable topic clusters with growth and member reads.                                                                                                                         | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/158) |
| B8  | Explicit ignored folders excluded from counts and default views.                                                                                                            | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/159) |
| C1  | Speed-read mode with chunking, pacing controls, and reduced-motion behavior.                                                                                                | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/160) |
| C2  | Device text-to-speech listen queue with rate and sleep controls.                                                                                                            | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/84)  |
| C3  | Reader fonts, spacing, paragraph spotlight, and per-feed defaults.                                                                                                          | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/161) |
| C4  | Per-article reading progress restored on reopen.                                                                                                                            | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/162) |
| C8  | One-article-at-a-time slideshow with quick actions.                                                                                                                         | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/163) |
| D1  | Named boards with ordering, notes, search, OPML export, and public link sharing.                                                                                            | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/88)  |
| D2  | Saved-for-later queue with offline pack, storage controls, and eviction.                                                                                                    | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/89)  |
| D3  | OPML plus versioned JSON/text library archives and portable interest reports.                                                                                               | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/166) |
| D4  | Feed health grouping, recent-volume filters, and explicit single/bulk removal.                                                                                              | —                                                                         |
| E1  | Site-to-feed discovery with safe fetch, candidate previews, and one-tap subscribe.                                                                                          | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/167) |
| E4  | OPML, library archive, Google News, and local-data migration imports.                                                                                                       | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/168) |
| F1  | Saved-search keyword alerts, in-app hits, push delivery, and quiet hours.                                                                                                   | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/169) |
| F4  | Alerts seed ready focus sessions; sessions put saved rows first.                                                                                                            | —                                                                         |
| G1  | Markdown citations and locally rendered quote cards.                                                                                                                        | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/170) |
| G4  | Obsidian, Notion, Bear, and generic Markdown notes exports.                                                                                                                 | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/171) |
| G5  | PWA share-target receiving with subscribe-or-save flow.                                                                                                                     | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/172) |
| G6  | Read-first MCP server with consent-gated, confirmable write tools.                                                                                                          | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/173) |
| P1  | RSS, Atom, and JSON Feed 1.0/1.1 parsing and normalization.                                                                                                                 | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/174) |
| P2  | Advertised/linked feed discovery and common-path probing.                                                                                                                   | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/175) |
| P4  | Conditional GET, validator persistence, 304 handling, and capped fetch backoff.                                                                                             | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/176) |
| P5  | Watched-page sources with visual picker and layered list extraction.                                                                                                        | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/177) |
| P12 | Connector contract, capability registry, provenance, and source-info API.                                                                                                   | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/178) |
| P13 | Pinned-DNS SSRF guards and robots-aware safe fetch seams.                                                                                                                   | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/179) |
| R1  | Two-list Google News import and review workbench.                                                                                                                           | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/180) |
| R2  | Weighted per-user interest records and source separation.                                                                                                                   | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/181) |
| R3  | Cached publisher-host resolution from Google News source attributes.                                                                                                        | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/182) |
| R4  | Read-only source candidate review and feed discovery.                                                                                                                       | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/183) |
| R5  | Bounded, rotating Google News topic sensors in the global feed pool.                                                                                                        | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/184) |
| R6  | Interest matching over article keys, feeds, hosts, and titles.                                                                                                              | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/185) |
| R7  | Batched Jev importance judgments with quota and deterministic fallback.                                                                                                     | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/186) |
| R8  | Cached promoted-today lane with typed reasons.                                                                                                                              | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/187) |
| R9  | Interest-linked extractive highlights.                                                                                                                                      | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/188) |
| R10 | Bounded feedback deltas and scheduled weight decay.                                                                                                                         | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/189) |
| R11 | Promotion-only source/host coverage guard.                                                                                                                                  | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/190) |
| R12 | Canonical-link resolution through the safe HTTP seam.                                                                                                                       | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/191) |
| R13 | Deterministic corroboration and source-signal boosts.                                                                                                                       | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/192) |
| R14 | Interest operator in search and saved queries.                                                                                                                              | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/193) |
| R15 | Interest and promotion wiring in daily views.                                                                                                                               | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/194) |
| R16 | Portable interest export/import with conflict-aware re-import.                                                                                                              | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/195) |
| R17 | Interest and promotion tools over the MCP transport.                                                                                                                        | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/196) |
| R18 | Import/resolution feature flags, budgets, action logs, and safety controls.                                                                                                 | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/197) |
| R19 | Versioned server-side mute-rule synchronization and promotion veto.                                                                                                         | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/198) |
| R20 | Per-row import workbench with bulk actions, filters, and keyboard controls.                                                                                                 | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/199) |
| R21 | Single-thread rate-limited resolver with permanent host/feed caches.                                                                                                        | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/200) |
| R22 | Batch status, partial results, persisted due times, and restart-safe resume.                                                                                                | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/201) |
| R23 | Source approval through the existing OPML subscribe path.                                                                                                                   | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/202) |
| R24 | Dry-run approval previews and confirm tokens.                                                                                                                               | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/203) |
| R25 | Interest editor, manual overrides, merge, and rename.                                                                                                                       | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/204) |
| R26 | Portable JSON/text interest reports with schema and goldens.                                                                                                                | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/205) |
| S1  | PWA install-prompt capture.                                                                                                                                                 | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/206) |
| S2  | Notification permission onboarding.                                                                                                                                         | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/207) |
| S3  | Alert and briefing notification delivery.                                                                                                                                   | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/208) |
| S4  | Unread app-icon badge.                                                                                                                                                      | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/209) |
| S5  | Service-worker notification actions and deep-link routing.                                                                                                                  | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/210) |
| S6  | Background refresh without a resident process.                                                                                                                              | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/211) |
| S7  | Browser surface settings and quiet hours.                                                                                                                                   | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/212) |
| S8  | Documented privacy and platform limits.                                                                                                                                     | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/213) |
| Q1  | Tiered body/excerpt storage, object offload, dynamic reads, purge controls, and restore drill.                                                                              | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/214) |
| Q2  | Privacy-preserving feature-usage counters and pruning.                                                                                                                      | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/215) |
| Q3  | Admin storage screen: pressure dashboard, dry-run prune actions with audit, runbook checklist.                                                                              | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/508) |
| Q7  | Interest-graph operator tools: import batches (pause/resume, dry-run cancel), resolver queue, promotion lane rebuild + Silo publish state, budget read-back.                | [issue](https://github.com/tonyarcher/webapp-workbench/issues/512)        |
| Q8  | Search/index status: trigram + table sizes, aggregate search counters (latency buckets, window hits, operator class), DB_SCALE_PLAN trigger readings, reindex runbook card. | [issue](https://github.com/tonyarcher/webapp-workbench/issues/513)        |
| Q9  | Notification operations: subscription/delivery aggregates, pending alert/cluster growth, per-alert baselines, operator test send, quiet-hours read-back.                    | [issue](https://github.com/tonyarcher/webapp-workbench/issues/514)        |
| Q10 | Access and audit viewer: admin audit timeline with action/actor/day-part filters and JSON/text export, token-rejection and request counters, retention window read-back.    | [issue](https://github.com/tonyarcher/webapp-workbench/issues/515)        |
| Q11 | Flags and thresholds panel: registry-guarded operator settings with bounds, hot-reloadable overrides, staged restart-required values, dry previews, audited apply/revert.   | [issue](https://github.com/tonyarcher/webapp-workbench/issues/516)        |
| Z   | In-app help, shortcut tables, and product documentation.                                                                                                                    | [closed issue](https://github.com/tonyarcher/webapp-workbench/issues/216) |

## Partial features

These slices are usable today. The linked issue tracks only the remaining gap.

| ID  | Shipped baseline                      | Remaining work                                          | Issue                                                             |
| --- | ------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| N6  | Evidence and provenance reads         | Linked entities, cross-article sources, and case export | [#122](https://github.com/tonyarcher/webapp-workbench/issues/122) |
| O2  | Go/filter/act palette                 | Ask verb and richer briefing triggers                   | [#124](https://github.com/tonyarcher/webapp-workbench/issues/124) |
| B1  | Rules, test drive, sync               | Author/domain/pattern matching                          | [#80](https://github.com/tonyarcher/webapp-workbench/issues/80)   |
| B7  | Topic keys, clusters, growth, members | Entity links and merge-history aliases                  | [#82](https://github.com/tonyarcher/webapp-workbench/issues/82)   |

| D3 | OPML/JSON/text archives and interest reports | Stars, boards, notes, and settings in one round-trip | [#90](https://github.com/tonyarcher/webapp-workbench/issues/90) |
| D4 | Health dashboard and explicit removal | Moved-URL detection, dupe rate, undo, and pre-subscribe preview | [#91](https://github.com/tonyarcher/webapp-workbench/issues/91) |
| E4 | Core import paths | Remaining common formats and guided before/after reporting | [#96](https://github.com/tonyarcher/webapp-workbench/issues/96) |
| F1 | Keyword alerts, push, quiet hours | Per-alert channels and cluster-break alerts | [#97](https://github.com/tonyarcher/webapp-workbench/issues/97) |
| P2 | Alternate/link/common-path discovery | Microformats2 h-feed fallback | [#131](https://github.com/tonyarcher/webapp-workbench/issues/131) |
| P4 | Conditional GET and backoff | Retry-After and adaptive cadence | [#133](https://github.com/tonyarcher/webapp-workbench/issues/133) |
| P5 | Watched pages and visual picker | h-feed, pagination caps, polite checks, and health errors | [#134](https://github.com/tonyarcher/webapp-workbench/issues/134) |
| P12 | Contract, registry, provenance, source API | Source-info UI and remaining connectors | [#129](https://github.com/tonyarcher/webapp-workbench/issues/129) |
| P13 | SSRF and robots-safe fetch | Per-source permissions, consent, audit, and revoke controls | [#130](https://github.com/tonyarcher/webapp-workbench/issues/130) |

## Related documents

- `OVERVIEW.md` — product and architecture.
- `PORTABLE_INTERESTS.md` — interest schema.
- `DB_SCALE_PLAN.md` — storage and scale plan.
