# Decisions

Architecture decisions. Each page has the status, the decision, the reason and
what follows from it. When a decision changes, its page is edited together
with the code.

| Id                            | Decision                                         | Status   |
| ----------------------------- | ------------------------------------------------ | -------- |
| [ADR-1](001-layers.md)        | Layers: lines, components, model, recurrence     | Accepted |
| [ADR-2](002-public-api.md)    | Domain classes over parser and serializer tables | Accepted |
| [ADR-3](003-lossless.md)      | Unknown data survives a round trip               | Proposed |
| [ADR-4](004-json.md)          | Own JSON by default, jCal for exchange           | Proposed |
| [ADR-5](005-xml.md)           | No XML until somebody needs it                   | Accepted |
| [ADR-6](006-date-time.md)     | Own date-time value, `Date` only for instants    | Proposed |
| [ADR-7](007-time-zones.md)    | `VTIMEZONE` first, then `Intl`                   | Proposed |
| [ADR-8](008-recurrence.md)    | Lazy recurrence inside a bounded window          | Proposed |
| [ADR-9](009-tolerance.md)     | Tolerant reader, strict writer                   | Proposed |
| [ADR-10](010-dependencies.md) | No runtime dependencies                          | Proposed |
| [ADR-11](011-scheduling.md)   | Scheduling messages without a transport          | Accepted |

A decision becomes Accepted when a maintainer approves the pull request that
implements it, or says so earlier.
