# Portable interests

Times Up exports interest records in the library archive and in standalone JSON or tab-separated text reports. The format carries ranking inputs and source decisions. It never carries article bodies, full excerpts, tokens, or user identifiers.

## Version and identity

The current report version is `1`. Import rejects other versions before it writes anything.

A record's fingerprint is its normalized `(kind, key)` pair. Import updates that record instead of creating a duplicate. The supported kinds are `TOPIC`, `ENTITY`, `PLACE`, and `SOURCE`.

## JSON report

```json
{
    "version": 1,
    "generatedAt": 1790000000000,
    "rows": [
        {
            "kind": "TOPIC",
            "label": "Energy",
            "key": "energy",
            "decision": "accepted",
            "reason": "manual",
            "weight": 2.0,
            "editedAt": 1790000000000,
            "lastHitAt": 1789999999000
        }
    ]
}
```

`decision` is one of:

- `accepted`: enable the interest.
- `disabled`: preserve the interest but exclude it from ranking.
- `pending`: import a source candidate without creating an interest.
- `skipped`: import a source candidate and its skip disposition without creating an interest.

Only `SOURCE` rows can use `pending` or `skipped`.

`editedAt` records a manual interest edit. `lastHitAt` carries feedback state. Source rows can also carry `host`, `feedUrl`, `skippedAt`, and `skipReason`. A source feed still goes through the normal approval path when it is not already linked.

## Text report

The first three lines are `version`, `generatedAt`, and the column header. Each later line is one record. Columns are tab-separated in this order:

```text
kind    label    key    decision    reason    weight    host    feedUrl    editedAt    lastHitAt    skippedAt    skipReason
```

Backslashes, tabs, newlines, and carriage returns use `\\`, `\t`, `\n`, and `\r` escapes. Empty optional cells become absent fields. The parser also accepts the earlier eight-column header through `feedUrl`.

The library's line-separated archive stores the same report as an escaped JSON value on an `interestReport` line. The plain two-list Google News import remains a separate input format.

## Conflict handling

Import compares the fingerprint's label, weight, enabled state, manual-edit timestamp, and feedback timestamp. If local values differ and the local row has a manual-edit timestamp or newer feedback, import keeps the local row and returns a conflict note. A newer local source skip or an already approved local source also blocks a conflicting skip disposition. The note names the kind, key, local label, and reason.

Re-importing identical values is idempotent. An explicit client can send `POST /interests/import/report?overwrite=true` after showing the conflict and obtaining the reader's decision. The standard import controls do not overwrite conflicts automatically.
