# Scope

The order of work inside 1.0 is in [plan.md](../plan.md).

## In scope for 1.0

| Area         | What is included                                                                    | Reason or decision                                                              |
| ------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ICS          | Reading and writing of RFC 5545 text                                                | The format calendars exchange. [ADR-9](../adr/009-tolerance.md)                 |
| Events       | A model of `VEVENT`: `CalendarEvent` inside a `Calendar`                            | Issue #3. [ADR-2](../adr/002-public-api.md)                                     |
| Unknown data | Unknown properties, parameters and components are kept                              | An event must not be damaged when sent back. [ADR-3](../adr/003-lossless.md)    |
| Own JSON     | Named fields, with a version                                                        | Issue #2 asks for a convenient form. [ADR-4](../adr/004-json.md)                |
| jCal         | Reading and writing of RFC 7265                                                     | The standard JSON for the same data. [ADR-4](../adr/004-json.md)                |
| Time zones   | `VTIMEZONE` and IANA zones, conversion to an instant                                | Occurrences need it. [ADR-7](../adr/007-time-zones.md)                          |
| Recurrence   | Rules, added and excluded dates, changed instances, in a window                     | Regular meetings are common. [ADR-8](../adr/008-recurrence.md)                  |
| Alarms       | `VALARM` as data of an event                                                        | Part of an event; firing is not. [ADR-3](../adr/003-lossless.md)                |
| Scheduling   | iTIP `REQUEST`, `REPLY` and `CANCEL`: build and apply, for a series or one instance | Invitations are the main use. [ADR-11](../adr/011-scheduling.md)                |
| Free/busy    | Computing busy periods, and `VFREEBUSY`                                             | The package keywords name `ifb`; it follows from recurrence. [Plan](../plan.md) |

Behaviour is in [features/](../features/README.md): [ICS](../features/ics.md),
[events](../features/events.md), [JSON](../features/json.md),
[time zones](../features/time-zones.md),
[recurrence](../features/recurrence.md),
[scheduling](../features/scheduling.md) and
[free/busy](../features/free-busy.md).

## After 1.0

| Area                                   | Condition                                        | Reason or decision                                                       |
| -------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| xCal (RFC 6321), `fromXML` and `toXML` | A user names a system that needs it              | Exchange uses ICS, Node.js has no XML parser. [ADR-5](../adr/005-xml.md) |
| Models of `VTODO` and `VJOURNAL`       | An application needs them                        | They work as trees until then. [ADR-1](../adr/001-layers.md)             |
| Conversion to `Temporal`               | All supported Node.js versions have it           | The record does not change. [ADR-6](../adr/006-date-time.md)             |
| Browser build                          | An application needs it                          | The code uses no `node:` modules. [ADR-10](../adr/010-dependencies.md)   |
| Table of Windows zone names            | Real files have such names without a `VTIMEZONE` | It is data to maintain. [ADR-7](../adr/007-time-zones.md)                |

## Out of scope

| Area                             | Reason                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| CalDAV                           | A network protocol. The package has no transport, see [ADR-11](../adr/011-scheduling.md)                |
| Sending and receiving mail       | The mail subsystem or the application does it, see [ADR-11](../adr/011-scheduling.md)                   |
| Checking the sender of a message | Only the caller knows the authenticated sender, see [ADR-11](../adr/011-scheduling.md)                  |
| Storage                          | An application chooses its database. The package gives text and plain objects                           |
| User interface                   | The package is a library without `node:` or browser modules                                             |
| Google and Microsoft APIs        | Each has its own data model, credentials and network calls. ICS is the common format                    |
| Firing reminders                 | It needs a running process and a way to notify. The package only describes alarms                       |
| Other iTIP methods               | `PUBLISH`, `ADD`, `REFRESH`, `COUNTER` and `DECLINECOUNTER` are not needed to invite, answer and cancel |
| JSCalendar (RFC 8984)            | Another data model, see [ADR-4](../adr/004-json.md)                                                     |
