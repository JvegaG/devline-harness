---
type: regex
weight: 2
target: {source: file, path: .sandbox/ledger/events.jsonl}
pattern: '"type":"finding".*"severity":"high","file":"(\./)?src/cart\.js","line":\d+.*"witness":true'
---
