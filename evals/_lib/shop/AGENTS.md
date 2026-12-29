# shop

A minimal shopping cart library.

- ESM, Node 20 or later, no dependencies.
- Pure functions in `src/`; no global state.
- Invalid input throws `RangeError` with a clear message. Never return `NaN` or a negative amount.
- Every amount that is returned goes through `roundMoney` (2 decimals).
- Tests with `node:test` in `test/`, one file per module.
- Gates: `npm run lint` and `npm test`.
- Branches `<type>/<N>-<slug>` and conventional commits.
- Tickets are in `docs/tickets/<N>.md`.
