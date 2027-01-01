# Per-repo profiles (optional)

`devline profile` detects the stack, the gates and the kind of project of any repo by itself. Your profiles are kept in `~/.local/share/devline-harness/profiles/<server>/<owner>/<repo>.json`, in lower case, such as `profiles/github.com/ana/shop.json`, outside this repo. Without a remote on a server they go in `profiles/_local/`; the exact path is the "Lessons" one that `devline profile` shows, with `profiles` and `.json`. They are kept like this so that someone else's repo with the same name does not use yours.

You only need a profile for what **cannot be detected**. A `.harness.json` in the root of the repo does the same and wins over yours, but it comes with the repo and anyone could have written it: nothing in it is used until you see all of it and accept it with `! devline profile <repo> --trust <fingerprint>`, written in `claude`. Only what adds human review applies from the start, and it can never remove what you ask for.

Accepted keys (all optional; arrays are added up, objects are merged). Any other key or type is an error:

```json
{
  "alwaysHumanRepo": false,
  "alwaysHuman": ["src/app/router/**"],
  "testPatterns": ["(^|/)checks/"],
  "ticket": { "inProgressCmd": "command that moves ticket N to In Progress (use {N})", "branchFrom": "main" },
  "acceptance": { "baseUrl": "http://localhost:3000", "startCmd": "pnpm dev", "notes": "what has to be running" },
  "docs": { "dir": "docs/", "kb": "map of the knowledge base: it leads to a module with the rules in force" },
  "stacks": []
}
```

To set or correct the gates of a stack, add an object to `stacks` with the same `dir` and the `gates` to override. A malformed profile stops the command, because ignoring it would remove its rules without a warning.
