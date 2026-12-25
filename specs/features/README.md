# Features

Behaviour of the package, one page per feature. Types and options are in
[api/](../api/README.md), reasons are in [adr/](../adr/README.md). The order
of work is in [plan.md](../plan.md).

| Page                           | What is inside                                        |
| ------------------------------ | ----------------------------------------------------- |
| [ics.md](ics.md)               | Lines, parameters, values, component tree, the writer |
| [events.md](events.md)         | Fields of an event, validation, alarms                |
| [json.md](json.md)             | Own JSON and jCal                                     |
| [time-zones.md](time-zones.md) | `VTIMEZONE`, IANA names, conversion to an instant     |
| [recurrence.md](recurrence.md) | Rules, extra and excluded dates, changed instances    |
| [scheduling.md](scheduling.md) | Invitations, replies, cancellation                    |
| [free-busy.md](free-busy.md)   | Busy periods and `VFREEBUSY`                          |

Each demand is one statement that a test can check. The test carries the
identifier of the demand, such as `FR-ICS-1`.
