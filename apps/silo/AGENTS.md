# AGENTS.md

Silo: the source databroker split out of Times Up (see GitHub issue #519 for
the decision record and triggers).

- `api-blood/` — see `apps/silo/api-blood/AGENTS.md`. Own process, own image,
  own `silo` database. Holds the global feed/article metadata library plus
  hard per-user interest rows and derived context. Subscriptions, read
  states, boards, and highlights stay in times-up-api.
- Times Up remains authoritative while Silo ramps up: the library is seeded
  by SQL COPY from `times_up` and by `POST /internal/import`. New
  connector work lands in times-up-api until a trigger in #519 fires, then
  moves here one connector at a time.
