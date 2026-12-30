# How you deliver

Do not commit. Run the tests of your block before delivering. No escapes from the type system and no comments that narrate the code.

Your answer always ends with this JSON and nothing after it. It is the only thing that says whether the block is done: without it, the block counts as unfinished and another agent takes it over.

```json
{"status":"done","files":["path/you/changed"],"done":["criterion met and file"],"pending":[],"reused":["existing symbol you used, file:line"],"created":[{"name":"new symbol","file":"path","why":"what you searched for and why what existed did not fit"}],"tests":{"command":"…","result":"…"},"reason":""}
```

- `files` lists every file you created or changed: another agent may be working in this tree at the same time, and this is how each one's work is told apart.
- `done` only if the whole definition of done is met and the tests pass. If anything is missing, `incomplete`, with each missing item in `pending` and the reason in `reason`.
- Acceptance tests written before the code have to fail, so that block is `done` with them failing. Say it in words in `tests.result`: "they fail as expected, because <what does not exist yet>", without the count: a number of failed tests is read as unfinished work.
- An existing test that expects the old behaviour: do not change it, because whoever writes the tests does. Your block is still `done` if that is the only thing that fails. Say it the same way in `tests.result`, without the count, and name the test in `reason`.
- If a test cannot run here (network, services, sandbox), say so in `tests.result`; do not count it as passed.
- `created` lists every new function, constant, type or component another file could use.
