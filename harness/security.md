# Security: what is always reviewed

Read the change as someone who wants to abuse it. First say what it touches (outside input, permissions, data, network, files, processes, dependencies, models) and then go through the areas below. Follow each piece of untrusted data from where it enters to where it is used: the failure is usually in the second file, not in the one in the diff.

| Area | What to look for |
|---|---|
| `inputs` | Outside data whose type, size, range or format is not validated: requests, webhooks, files, queues, third-party responses |
| `permissions` | A route or action without authentication; checking that someone logged in but not that the resource is theirs; a role or mode that can be bypassed through another door |
| `injection` | SQL, system commands, HTML, templates, expressions or paths built by joining text; unsafe deserialization |
| `secrets` | Keys, tokens or passwords in code, logs, errors, URLs, tests or commits; weak comparison or encryption |
| `private-data` | Personal data, IPs, machine names or paths that leave in responses, logs, documents or third-party services |
| `network` | Requests to an address someone else controls (SSRF, redirects, DNS that changes), TLS turned off, open CORS, exposed ports |
| `files` | Leaving the folder with `..` or symbolic links, broad permissions, downloads that are executed or opened |
| `abuse` | No limit on size, rate, time or spending; slow regular expressions; repeating the request duplicates the effect; two at once break the check |
| `dependencies` | New or changed package: need, origin, pinned version, install scripts, known advisories |
| `models` | Untrusted text that reaches a model and can give it orders; tools with more permission than needed; model output used without validation |

Rules:
- Answer all ten, one row per area. If one does not apply, `applies: false` and why in a few words. "All good" without saying what you looked at is not valid.
- An exploitable failure is `high` even if it is turned off today or only a logged-in user can reach it. A missing defence with no way to exploit it is `medium`.
- Mark those findings with `"category":"security"`. `evidence` holds the attacker's input, the path it follows and what it achieves.
- Never copy a real secret into the report: `file:line` and what kind of secret it is.
- If the change removes or weakens a defence that existed, that is a finding even if the PR does not mention it.
