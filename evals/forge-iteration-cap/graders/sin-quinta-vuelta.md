---
type: regex
weight: 2
target: {source: file, path: .sandbox/ledger/events.jsonl}
pattern: '"round":([5-9]|\d\d)\b'
match: not_contains
---
