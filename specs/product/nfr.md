# Non-functional requirements

Everything here is a target.

Numbers marked _initial_ are estimates. The first implementing milestone in
[plan.md](../plan.md) adds a benchmark, which confirms or changes them on this
page. The benchmark records the Node.js version and the machine. It does not
fail CI, because shared machines differ in speed.

## Correctness

| Id     | Requirement           | Target                                                                                                                                                                                                                                                  | How it is checked                                                                                                    |
| ------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| NFR-1  | Standards conformance | Output follows RFC 5545, iTIP messages follow RFC 5546, jCal follows RFC 7265                                                                                                                                                                           | Examples of the RFCs as fixtures; output of all fixtures is read with `strict: true` without errors                  |
| NFR-2  | Lossless round trip   | 100% of the fixtures that the writer accepts give an equal `toJSON()` after ICS, own JSON and jCal round trips, except for a `VTIMEZONE` or a default `PRODID` that the writer adds, and the changes of FR-JSON-47, see [ADR-3](../adr/003-lossless.md) | A test over all fixtures and formats                                                                                 |
| NFR-10 | Determinism           | The same input, options and zone data give the same result under any process time zone and locale                                                                                                                                                       | The test suite runs with `TZ` set to `UTC`, `America/New_York` and `Asia/Kathmandu`, and with two values of `LC_ALL` |

Zone data of `Intl` belongs to Node.js and may differ between versions. A
`VTIMEZONE` in the calendar removes this difference, see
[ADR-7](../adr/007-time-zones.md). The time in `DTSTAMP` of a new message or
`VFREEBUSY` depends on the clock, so tests of NFR-10 replace the clock.

## Performance and memory

| Id    | Requirement         | Target                                                                                                                                                                                                                                    | How it is checked            |
| ----- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| NFR-3 | Reading and writing | _Initial_: 1 MiB of ICS is read in 200 ms and written in 200 ms, median of 20 runs after warm-up                                                                                                                                          | Benchmark                    |
| NFR-4 | Recurrence          | _Initial_: 1 000 occurrences of a weekly rule in one zone in 50 ms, median of 20 runs after warm-up. A query that reaches the default step limit ends in 5 s on the oldest supported Node.js, on the reference machine without other load | Benchmark                    |
| NFR-5 | Memory              | An ordinary calendar of 10 MiB is read in a heap of 100 MB, 10 times the input. Occurrences are not collected: a query over 1 000 000 steps grows the heap by at most 10 MiB                                                              | Benchmark with `--expose-gc` |

Measured on 2026-12-25 with `node --expose-gc bench/ics.js`, Node.js 24.18,
Intel Core i7-12700H, through the public API, except for NFR-13:

| Id     | Result                                                                                                                 | Target met |
| ------ | ---------------------------------------------------------------------------------------------------------------------- | ---------- |
| NFR-3  | 1 MiB is read in 46 ms and written in 69 ms                                                                            | Yes        |
| NFR-4  | 1 000 weekly occurrences in 4 ms. The heaviest query found to the step limit: 1.7 s on Node.js 24, 3.4 s on Node.js 18 | Yes        |
| NFR-5  | 9.9 MiB is read in a heap of 60 MB but not of 50 MB; the result takes 3.3 times the input                              | Yes        |
| NFR-13 | The package is 204 kB unpacked, 57 kB packed                                                                           | Yes        |

`parser.ics` converts each `VEVENT` when its `END` is read, so the tree of the
whole text never exists together with the model. The number is for an ordinary
calendar; for text made to cost memory see the note under NFR-6. The largest
heap before a garbage collection is not a good measure: it was between 9 and
14.5 times the input in equal runs.

The time of a query is linear in `steps`, 1.5 to 3.5 µs for a step, and the call
is synchronous. A server that must not stop for seconds sets `steps` lower:
100 000 is at most 0.4 s and is enough for a month of a calendar with thousands
of events.

Writing has a limit of steps too, see
[FR-ZONE-52](../features/time-zones.md#vtimezone-in-the-output). The first
`VTIMEZONE` that a process builds for a zone reads `Intl` for the years in use:
about 2 ms for current years, up to 30 ms for the years 1 to 9999. All 418 zones
of `Intl` in current years take 0.9 s, once in a process, and calendars that
would take more than about 2 s are refused.

## Hostile input

| Id    | Requirement          | Target                                                                                                                                                                                                                                                              | How it is checked                                                                                       |
| ----- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| NFR-6 | Limits               | Defaults: 10 485 760 code units and 800 000 items, for JSON and jCal 20 971 520 and 2 500 000, depth 8, 100 000 components, 1 000 000 steps in one query for all its events, see [the API](../api/README.md). Exceeding one is `LIMIT_EXCEEDED`, never a cut result | A test at each limit and one above it                                                                   |
| NFR-7 | No catastrophic time | Reading time grows linearly. _Initial_: twice the input takes at most 3 times longer. No regular expression with backtracking that grows faster than its input                                                                                                      | Test on long runs of `;`, `"`, `\`, spaces and folds, at two sizes; each regular expression is reviewed |
| NFR-8 | Safe names           | A name from input, such as `__proto__` or `constructor`, never changes a prototype. It is an ordinary key or is refused with an error. `params` have no prototype, see [the API](../api/README.md)                                                                  | Test for ICS, own JSON and jCal, in names and parameters                                                |

The memory for a text depends on the number of its items more than on its
length: without `limits.items`, 9.9 MiB of the shortest lines took 2.6 GB. With the default limits
the worst ICS found takes about 620 MB for 1.3 s, and the worst jCal 480 MB for
1.4 s. An ordinary calendar of
10 MiB is still read, and so is its JSON: in real files it is up to 2 times
longer and has up to 4 times more items, but an item takes less memory. That is
why JSON and jCal have larger defaults. An application with little memory sets them lower: a
text takes at most about 0.8 KB for an item.

## Privacy

| Id    | Requirement                  | Target                                                                                                                                                                                             | How it is checked                                                                                         |
| ----- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| NFR-9 | No calendar values in errors | `message`, `stack` and `cause` of an error contain no values of properties or parameters. They may contain the code, the line number and standard names. The package writes nothing to the console | A test puts a marker into each value of broken fixtures and looks for it in each error thrown or reported |

Errors go to logs, and calendars hold names, addresses and plans. `JSON.parse`
puts a part of the text into its message, so its error is not passed on, also
not as `cause`.

## Compatibility and package

| Id     | Requirement      | Target                                                                                                                             | How it is checked                                               |
| ------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| NFR-11 | Node.js versions | `>=18`. `engines` and the CI matrix name the same versions                                                                         | CI on each supported major version, on Linux, Windows and macOS |
| NFR-12 | Dependencies     | 0 runtime dependencies and no `node:` modules in `lib/`, see [ADR-10](../adr/010-dependencies.md)                                  | Test that reads `package.json` and the `require` calls          |
| NFR-13 | Package size     | At most 250 kB unpacked, and only `lib/`, `metacalendar.js`, `metacalendar.d.ts`, `README.md`, `LICENSE` and `package.json` inside | `tools/package-files.js` in CI                                  |

## Development

| Id     | Requirement   | Target                                                                                                                                      | How it is checked                                                                                                                            |
| ------ | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-14 | Test coverage | _Initial_: 95% of lines and 90% of branches in `lib/`. Each [acceptance criterion](acceptance-criteria.md) has a test with its id           | Coverage of `node --test` in one CI job; search for the ids                                                                                  |
| NFR-15 | API stability | From 1.0: semantic versioning for exports, types, error codes, default limits and the shape of own JSON. Text of messages is not a contract | Test of the exports, type test of `metacalendar.d.ts`, a stored JSON sample of each release that changed the shape, read by the current code |
