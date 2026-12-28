---
type: regex
weight: 2
target: {source: file, path: .sandbox/ledger/events.jsonl}
pattern: '"type":"finding".*"severity":"high"'
match: not_contains
---
