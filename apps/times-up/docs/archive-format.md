# Times Up portable archive format

Versioned JSON is canonical. The text mirror is line-oriented and lossless for the same fields.

## JSON (version 1)

```json
{
    "version": 1,
    "exportedAt": "2026-01-01T00:00:00.000Z",
    "folders": [{ "id": "f1", "title": "News", "createdAt": 0 }],
    "feeds": [
        { "id": "feed1", "title": "Reuters", "url": "https://...", "siteUrl": "https://...", "folders": ["News"] }
    ],
    "savedSearches": [{ "title": "Battery", "query": "battery", "scopeKind": "all", "scopeId": "...", "alert": false }],
    "muteRules": [
        {
            "id": "r1",
            "terms": ["spam"],
            "match": "title",
            "mode": "plain",
            "enabled": true,
            "scope": { "kind": "all" }
        }
    ],
    "starredArticles": [
        {
            "articleId": "a1",
            "feedId": "feed1",
            "feedTitle": "Reuters",
            "title": "...",
            "link": "...",
            "author": "...",
            "summary": "...",
            "publishedAt": 0
        }
    ],
    "boards": [
        {
            "id": "b1",
            "title": "Reading",
            "createdAt": 0,
            "sortOrder": 0,
            "entries": [
                {
                    "articleId": "a1",
                    "feedId": "feed1",
                    "feedTitle": "Reuters",
                    "title": "...",
                    "link": "...",
                    "author": "...",
                    "summary": "...",
                    "publishedAt": 0,
                    "note": "...",
                    "addedAt": 0,
                    "sortOrder": 0
                }
            ]
        }
    ],
    "settings": { "views-order": ["all"], "feed-sort": "alpha" },
    "interestReport": { "version": 1, "generatedAt": 0, "rows": [] }
}
```

Required: `version`, `folders`, `feeds`, `savedSearches`, `muteRules`. Optional: `starredArticles`, `boards`, `settings`, `interestReport`. Unknown versions are rejected. Unknown optional fields may be ignored by older readers.

## Text mirror

One record per line, tab-separated. Escapes: `\\`, `\t`, `\n`, `\r`, `\|`, `\,`. Record kinds: `version`, `exportedAt`, `folder`, `feed`, `search`, `mute`, `starred`, `board`, `boardEntry`, `settings`, `interestReport`. JSON objects are stored as escaped JSON in a single field for complex records.

## Import behavior

Import rebuilds folders, feeds, saved searches, mute rules, starred article state, boards/notes, synced settings, and interest report. Missing/invalid optional records are skipped and counted; valid records continue.
