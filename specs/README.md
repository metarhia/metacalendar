# Specifications

What metacalendar must do, the contracts of its public API, and why it is
built this way. Guides and background are in [docs/](../docs/README.md).

| Folder                          | What is inside                                        |
| ------------------------------- | ----------------------------------------------------- |
| [plan.md](plan.md)              | Milestones, tasks, open questions                     |
| [product/](product/README.md)   | Vision, scope, user stories, acceptance criteria, NFR |
| [features/](features/README.md) | Behaviour: ICS, events, JSON, time zones, recurrence  |
| [api/](api/README.md)           | Public API types, options, error codes                |
| [adr/](adr/README.md)           | Architecture decisions and their status               |

## Status

Milestones M0 to M5 are implemented on the branch `implementation`. Version 1.0
is not reached: [plan.md](plan.md) shows the tasks that are left. The pages
describe the behaviour of the code, and a page and the code change in the same
pull request. The numbers in [nfr.md](product/nfr.md) are still targets.

## Identifiers

| Prefix   | Meaning               | Where                                                    |
| -------- | --------------------- | -------------------------------------------------------- |
| `US-n`   | User story            | [user-stories.md](product/user-stories.md)               |
| `AC-n`   | Acceptance criterion  | [acceptance-criteria.md](product/acceptance-criteria.md) |
| `NFR-n`  | Non-functional demand | [nfr.md](product/nfr.md)                                 |
| `FR-X-n` | Functional demand     | [features/](features/README.md), `X` is the feature      |
| `ADR-n`  | Architecture decision | [adr/](adr/README.md)                                    |
| `Mn`     | Milestone             | [plan.md](plan.md)                                       |

An identifier is never reused. "Must" marks a demand that a test checks.

## Sources

- [Issue #2: Research ICS
  format](https://github.com/metarhia/metacalendar/issues/2)
- [Issue #3: Structure
  proposal](https://github.com/metarhia/metacalendar/issues/3)
- [PR #4: CalendarEvent](https://github.com/metarhia/metacalendar/pull/4) and
  its review
- [Metarhia Roadmap](https://github.com/metarhia/Roadmap): mail subsystem
- RFC [5545](https://www.rfc-editor.org/rfc/rfc5545) iCalendar,
  [5546](https://www.rfc-editor.org/rfc/rfc5546) iTIP,
  [6047](https://www.rfc-editor.org/rfc/rfc6047) iMIP,
  [6321](https://www.rfc-editor.org/rfc/rfc6321) xCal,
  [7265](https://www.rfc-editor.org/rfc/rfc7265) jCal,
  [7986](https://www.rfc-editor.org/rfc/rfc7986) new properties
