# Decisions

Architecture decisions. Each page has the status, the decision, the reason and
what follows from it. When a decision changes, its page is edited together
with the code.

| Id                            | Decision                                         | Status   |
| ----------------------------- | ------------------------------------------------ | -------- |
| [ADR-1](001-layers.md)        | Layers: lines, components, model, recurrence     | Accepted |
| [ADR-2](002-public-api.md)    | Domain classes over parser and serializer tables | Accepted |
| [ADR-3](003-lossless.md)      | Unknown data survives a round trip               | Accepted |
| [ADR-4](004-json.md)          | Own JSON by default, jCal for exchange           | Accepted |
| [ADR-5](005-xml.md)           | No XML until somebody needs it                   | Accepted |
| [ADR-6](006-date-time.md)     | Own date-time value, `Date` only for instants    | Accepted |
| [ADR-7](007-time-zones.md)    | `VTIMEZONE` first, then `Intl`                   | Accepted |
| [ADR-8](008-recurrence.md)    | Lazy recurrence inside a bounded window          | Accepted |
| [ADR-9](009-tolerance.md)     | Tolerant reader, strict writer                   | Accepted |
| [ADR-10](010-dependencies.md) | No runtime dependencies                          | Accepted |
| [ADR-11](011-scheduling.md)   | Scheduling messages without a transport          | Accepted |

A decision becomes Accepted when a maintainer approves the pull request that
implements it, or says so earlier. ADR-3, 4 and 6 to 10 were accepted on
2026-12-25 by an architecture review at the request of the maintainer.
