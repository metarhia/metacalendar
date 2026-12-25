# Plan

The order of work from the template to version 1.0. Each milestone ends with a
package that passes `npm test`; from M2 on it can be published. There are no
dates and no assignees here: a maintainer sets them in the issues.

Milestones M0 to M5 are implemented on the branch `implementation`. Tasks
without a tick are still open, and 1.0 is not reached.

## Where it comes from

| Source                                                            | State on 2026-12-25     | What the plan takes from it                                |
| ----------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------- |
| [#2](https://github.com/metarhia/metacalendar/issues/2) Research  | Open                    | Examples in ICS and JSON; own JSON; analysis of real files |
| [#3](https://github.com/metarhia/metacalendar/issues/3) Structure | Open                    | `CalendarEvent` with `from*` and `to*` methods             |
| [#4](https://github.com/metarhia/metacalendar/pull/4) Prototype   | Open, changes requested | Sample data, review comments                               |
| [Roadmap](https://github.com/metarhia/Roadmap)                    | Mail subsystem, medium  | Invitations as the main use                                |

Everything else on this page is a proposal made while writing the
specifications.

## Milestones

| Id  | Result                                                | Depends on | Version |
| --- | ----------------------------------------------------- | ---------- | ------- |
| M0  | Repository ready for code, decisions accepted         |            |         |
| M1  | ICS text to a component tree and back, without losses | M0         |         |
| M2  | `Calendar`, `CalendarEvent`, own JSON                 | M1         | 0.2.0   |
| M3  | Time zones and recurrence                             | M2         | 0.3.0   |
| M4  | Invitations                                           | M3         | 0.4.0   |
| M5  | Free/busy and jCal                                    | M3         | 0.5.0   |
| M6  | Stable API                                            | M4, M5     | 1.0.0   |

M4 and M5 can go in parallel; the comparison of addresses that both need is in
M2. M2 is already useful for an application that writes single events.

## M0. Foundation

- [ ] Review the [decisions](adr/README.md) and change their status.
- [ ] Answer the [open questions](#open-questions) that block M1 and M2.
- [ ] Tell axbuglak that the code is written again by layers and that sample data and credit are taken from PR #4; see the
      [notes](../docs/prototype-review.md).
- [x] `package.json`: `types` names `metacalendar.ts`, which does not exist;
      it has to be `metacalendar.d.ts`.
- [x] `package.json`: add `lib/` to `files`, otherwise the published package
      has no code.
- [x] `package.json`: `engines` ends at Node.js 23. Choose the supported
      versions and use the same list in the CI matrix.
- [x] CI: update `actions/checkout`, `actions/setup-node` and `actions/cache`
      from v1 and v2.
- [x] CI runs only on pull requests; run it on pushes to `main` too.
- [x] Add `CHANGELOG.md`, which the pull request template asks for.

Done when: CI is green on every supported version, and `npm pack --dry-run`
lists `lib/` and the types.

## M1. ICS core

Specification: [ics.md](features/ics.md). Decisions: ADR-1, 3, 9, 10.

- [x] `lib/error.js`: `CalendarError` with the [codes](api/errors.md).
- [x] `lib/line.js`: unfolding, folding by octets, names, parameters.
- [x] `lib/value.js`: escaping of text, value types.
- [x] `lib/component.js`: tree, limits, problems.
- [x] Fixtures: examples of RFC 5545, the sample of PR #4 without indentation,
      each deviation of ADR-9.
- [ ] Analysis of real files from issue #2: export events from Google, Apple
      and Outlook, remove personal data, add as fixtures.
- [ ] Benchmark, and confirmed numbers in [nfr.md](product/nfr.md).

Done when: every fixture that the writer accepts gives an equal tree after a
round trip, and every defect in the [prototype
notes](../docs/prototype-review.md) that belongs to this layer has a test.

## M2. Calendar, event, JSON

Specification: [events.md](features/events.md), [json.md](features/json.md).
Decisions: ADR-2, 3, 4, 6.

- [x] `lib/time.js`: date-time and duration values, without zones.
- [x] `lib/calendar.js`: `Calendar` and `CalendarEvent`, validation, tables
      `parser` and `serializer`.
- [x] `rule`, `include` and `exclude` as data: reading, validation, writing,
      without expansion; see [recurrence.md](features/recurrence.md).
- [x] Comparison of addresses, see [scheduling.md](features/scheduling.md).
- [x] `lib/format/ics.js`, `lib/format/json.js`. Until M3 the ICS writer throws
      `UNKNOWN_ZONE` for a `TZID` without a `VTIMEZONE`.
- [x] `metacalendar.d.ts` from the [API](api/README.md), with a type test.
- [x] README with an example that runs in the tests.

Done when: ICS to JSON to ICS gives an equal tree for all fixtures that the
writer accepts and whose zones have a `VTIMEZONE`. Issue #3 can be closed.

## M3. Time zones and recurrence

Specification: [time-zones.md](features/time-zones.md),
[recurrence.md](features/recurrence.md). Decisions: ADR-6, 7, 8.

- [x] `lib/zone.js`: offsets from `VTIMEZONE` and from `Intl`, gaps and
      overlaps.
- [x] `VTIMEZONE` for the writer.
- [x] `lib/recurrence.js`: rules, `RDATE`, `EXDATE`, step limit.
- [x] `Calendar.occurrences` with changed and cancelled instances.
- [x] Tests under several values of the `TZ` variable.

Done when: the examples of RFC 5545, section 3.8.5.3, give the dates printed
there. One example is an exception: `FREQ=HOURLY;INTERVAL=3` with
`UNTIL=19970902T170000Z` prints three instances, but the limit is 13:00 in New
York and leaves two.

This is the largest risk of the plan. If it has to be cut, `BYSETPOS`,
`BYWEEKNO` and `BYYEARDAY` can come later, and a rule that uses them has to
fail with an error until then.

## M4. Invitations

Specification: [scheduling.md](features/scheduling.md). Decision: ADR-11.

- [x] `request`, `reply`, `cancel`.
- [x] `apply` with the comparison of `SEQUENCE` and `DTSTAMP`.
- [ ] A guide: an invitation as a part of a mail.
- [ ] A manual check that Google, Apple and Outlook show an invitation and
      that their replies are applied.

`metamail` accepts only `text` and `html` today, so sending an invitation
through it needs
[attachments](https://github.com/metarhia/metamail/issues/2) there first. This
does not block M4.

## M5. Free/busy and jCal

Specification: [free-busy.md](features/free-busy.md),
[json.md](features/json.md). Decisions: ADR-3, 4.

- [x] `Calendar.freeBusy`, `Calendar.toFreeBusy` and reading of `VFREEBUSY`.
- [x] `lib/format/jcal.js`.

## M6. Stable API

- [x] Every [acceptance criterion](product/acceptance-criteria.md) for 1.0 has
      a test with its id.
- [ ] Every [NFR](product/nfr.md) is measured.
- [ ] Use in one real Metarhia application, and corrections after it.
- [ ] Guides in [docs/](../docs/README.md) match the code.

## After 1.0

- XML (xCal), under the condition of [ADR-5](adr/005-xml.md).
- Models of `VTODO` and `VJOURNAL`; until then they are kept as trees.
- A browser build.
- `Temporal` conversion, when all supported Node.js versions have it.

## Open questions

| Id  | Question                                                                                                                                                                              | Blocks | Proposed answer                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------- |
| Q9  | Dense hostile text inside `limits.length` takes up to 262 times its size in memory. A limit on the number of properties, or only the advice in [NFR-6](product/nfr.md#hostile-input)? | M6     | Only the advice, unless an application reads large files from strangers |
| Q10 | Do applications store events one by one? Their JSON has no `version`                                                                                                                  | M6     | If they do, a `version` in the event before 1.0                         |
| Q11 | Does a server restart a worker that blocks for 10 s? Writing a hostile calendar with all zones takes that once in a process                                                           | M6     | If it does, a limit of steps in the writer                              |

## Answered questions

Answered on 2026-12-25: Q1 to Q3, Q5 and Q6 by the maintainer, Q4, Q7 and Q8 by
an architecture review at the request of the maintainer.

| Id  | Question                                                                                                  | Blocks | Answer                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| Q1  | Continue PR #4 or start again by layers?                                                                  | M1     | New code by layers, sample data and credit from the PR                                                    |
| Q2  | Which Node.js versions?                                                                                   | M0     | `>=18`, as in `metautil` and `metalog`                                                                    |
| Q3  | Does `toJSON()` return an object, not the string that issue #3 suggests?                                  | M2     | Object, see [ADR-2](adr/002-public-api.md)                                                                |
| Q5  | Does somebody need XML?                                                                                   |        | No, see [ADR-5](adr/005-xml.md)                                                                           |
| Q6  | Are invitations and free/busy a part of 1.0?                                                              | M4     | Yes: `ifb` is in the keywords, the Roadmap has a mail subsystem                                           |
| Q4  | Is the own JSON a contract for storage, or only between our parts?                                        | M2     | For storage: later releases read all earlier data, fields are only added, see [ADR-4](adr/004-json.md)    |
| Q7  | Reading 10 MiB takes 16 times its size in memory, the target is 10. A streaming reader or another target? | M6     | Keep the target. `parser.ics` converts each event at its `END`; no streaming reader                       |
| Q8  | The package is 202 kB unpacked, the target was 150 kB. Another target?                                    | M6     | 250 kB and a check of the files. 95% is code; 150 kB was the size without invitations, free/busy and jCal |

## Risks

| Risk                                                  | Answer                                            |
| ----------------------------------------------------- | ------------------------------------------------- |
| Recurrence and time zones take more than all the rest | A separate milestone after a useful release       |
| Real files deviate in ways the RFC does not show      | Fixtures from real systems already in M1          |
| Input by mail is hostile                              | Limits from M1, step limit in M3                  |
| Zone data differs between Node.js versions            | Tests use zones and years whose rules are settled |
