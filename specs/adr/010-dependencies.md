# ADR-10. Dependencies

Status: Accepted

## Decision

- No runtime dependencies.
- CommonJS and plain JavaScript, types in `metacalendar.d.ts`.
- The code uses the language and `Intl`, without `node:` modules, except
  tests.

## Why

`ical.js` covers a similar area, and issue #2 names it. We need a smaller API,
our own JSON and the conventions of Metarhia. A format library is also placed
deep in the dependency tree of applications, where each extra package is a
risk.

## Consequences

- `ical.js` may be used by hand to compare results, but it is not in
  `package.json`.
- A browser build is possible later without a change of the code.
