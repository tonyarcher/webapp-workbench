This is a Blood package (`package.blood` + `.blood` files).
Run `blood guide` for syntax/laws, `blood guide std` for typed stdlib signatures, and `blood guide list` for all topics.
Run `blood check` and `blood test` after edits (both auto-sync disk).

Write tests in BloodScript (`.blood` test blocks run by `blood test`), not
`.mjs` / Node scratch scripts. BloodScript is on PATH for E2E.

ES256 P-256 signing and verification live in the shared `apps/blood-crypto`
Blood package (workspace `apps/workspace.blood`), not duplicated here.
