# Free/busy

Busy periods of a calendar without the details of events, and their exchange as
`VFREEBUSY`. It uses [recurrence](recurrence.md), [time zones](time-zones.md)
and [ADR-3](../adr/003-lossless.md). Types and codes: [API](../api/README.md),
[errors](../api/errors.md). The order of work is in the [plan](../plan.md).

Section numbers without a name are of
[RFC 5545](https://www.rfc-editor.org/rfc/rfc5545).

## Result

`calendar.freeBusy(query)` returns an array of periods for the window `{ from,
to }`. `calendar.toFreeBusy(uid, query)` returns a calendar with the same
periods as a `VFREEBUSY`.

- **FR-BUSY-1.** A period must have only `type`, `startsAt` and `endsAt`. No
  data of an event goes into the result.
- **FR-BUSY-2.** The periods must be sorted by `startsAt` and must not overlap.
- **FR-BUSY-3.** Time without a period must mean that nothing in the calendar
  makes it busy. There is no type `FREE`.
- **FR-BUSY-4.** The query must have the options and the errors of
  `occurrences`, such as `ZONE_REQUIRED` and `LIMIT_EXCEEDED`. A partial result
  must never be returned.

## Which events count

`freeBusy` works with the occurrences of the calendar, so rules, dates and
overrides are already applied. Each occurrence is judged by its own `event`: an
override may have another status than the series.

| `TRANSP`           | `STATUS`              | Result           |
| ------------------ | --------------------- | ---------------- |
| `TRANSPARENT`      | Any                   | Nothing          |
| `OPAQUE` or absent | `CANCELLED`           | Nothing          |
| `OPAQUE` or absent | `TENTATIVE`           | `BUSY-TENTATIVE` |
| `OPAQUE` or absent | `CONFIRMED` or absent | `BUSY`           |

- **FR-BUSY-5.** An occurrence with `transparent: true` must give no period
  (3.8.2.7).
- **FR-BUSY-6.** An occurrence without `transparent` must count as opaque, the
  default of `TRANSP` (3.8.2.7).
- **FR-BUSY-7.** An occurrence with the status `CANCELLED` must give no period.
- **FR-BUSY-8.** An occurrence with the status `TENTATIVE` must give
  `BUSY-TENTATIVE` (3.2.9).
- **FR-BUSY-9.** An occurrence with the status `CONFIRMED` or without a status
  must give `BUSY`.
- **FR-BUSY-10.** An occurrence without length must give no period.
- **FR-BUSY-11.** An all-day event must follow the same table. It is busy from
  the start of its first day to the end of its last day in the option `zone`.
- **FR-BUSY-12.** An all-day event that is not transparent must be
  `ZONE_REQUIRED` without the option `zone`.
- **FR-BUSY-13.** Without the option `address` the status of attendees must not
  change the result.
- **FR-BUSY-33.** With `address`, an occurrence whose event has this attendee
  with the status `DECLINED` must give no period.
- **FR-BUSY-34.** With `address`, any other status of this attendee, and an
  event without this attendee, must follow the table. This must not be an error.
- **FR-BUSY-35.** `address` must be compared as in
  [scheduling](scheduling.md#addresses).
- **FR-BUSY-36.** `address` must not change what `VFREEBUSY` components of the
  calendar add.

RFC 5545 has no exception for all-day events. Programs that show holidays write
`TRANSP:TRANSPARENT` for them.

## Merging

- **FR-BUSY-14.** Periods of one type that overlap or touch must become one.
  They touch when one ends at the instant where the other starts.
- **FR-BUSY-15.** Where `BUSY` and `BUSY-TENTATIVE` overlap, the result must be
  `BUSY`. The rest of the tentative period stays, and may become two periods.
- **FR-BUSY-16.** Periods of different types that touch must stay separate.
- **FR-BUSY-17.** The result must not depend on the order of events in the
  calendar.

Worked example for one day in UTC. The results follow from the statements above.

| Events                                                  | Result                                                                                  |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Busy 09:00 to 10:00, busy 09:30 to 11:00                | `BUSY` 09:00 to 11:00                                                                   |
| Busy 09:00 to 10:00, busy 10:00 to 11:00                | `BUSY` 09:00 to 11:00                                                                   |
| Tentative 09:00 to 12:00, busy 10:00 to 11:00           | `BUSY-TENTATIVE` 09:00 to 10:00, `BUSY` 10:00 to 11:00, `BUSY-TENTATIVE` 11:00 to 12:00 |
| Tentative 09:00 to 10:00, busy 08:00 to 11:00           | `BUSY` 08:00 to 11:00                                                                   |
| Tentative 09:00 to 10:00, busy 10:00 to 11:00           | `BUSY-TENTATIVE` 09:00 to 10:00, `BUSY` 10:00 to 11:00                                  |
| Busy 23:00 to 01:00 of the next day, window to midnight | `BUSY` 23:00 to 00:00                                                                   |
| Transparent 09:00 to 10:00, cancelled 11:00 to 12:00    | None                                                                                    |

## Window

- **FR-BUSY-18.** Each period must be cut to the window: `startsAt` is not
  before `from`, and `endsAt` is not after `to`.
- **FR-BUSY-19.** A period that only touches the window must not be returned.

## Reading VFREEBUSY

`VFREEBUSY` has no model, so it is a tree in `components` of the calendar.

- **FR-BUSY-20.** Reading and writing must keep a `VFREEBUSY` without losses,
  with every `FBTYPE`, by [ADR-3](../adr/003-lossless.md).
- **FR-BUSY-21.** `freeBusy` must add the periods of all `FREEBUSY` properties
  in the `VFREEBUSY` components of the calendar, by the table below, before
  merging.
- **FR-BUSY-22.** A `FREEBUSY` property must be read with one or several values,
  separated by commas ([RFC 5546](https://www.rfc-editor.org/rfc/rfc5546), 3.3).
- **FR-BUSY-23.** A period must be read in both forms: start and end, and start
  and duration (3.3.9).
- **FR-BUSY-24.** A period whose times are not in UTC, or whose end is not after
  its start, must be `INVALID_VALUE` when `freeBusy` reads it (3.8.2.6, 3.3.9).
- **FR-BUSY-25.** `DTSTART` and `DTEND` of a `VFREEBUSY` must not become a
  period. They are the window that it describes (3.6.4).

| `FBTYPE`           | Type in the result | Reason                                                  |
| ------------------ | ------------------ | ------------------------------------------------------- |
| Absent             | `BUSY`             | The default (3.2.9)                                     |
| `BUSY`             | `BUSY`             |                                                         |
| `BUSY-TENTATIVE`   | `BUSY-TENTATIVE`   |                                                         |
| `BUSY-UNAVAILABLE` | `BUSY`             | `Period` has no such type, and the time is busy (3.2.9) |
| Unknown            | `BUSY`             | Required by 3.2.9                                       |
| `FREE`             | Nothing            | It does not remove busy time of other events            |

So `toFreeBusy` writes `BUSY-UNAVAILABLE` of a source as `BUSY`.

## Writing VFREEBUSY

`toFreeBusy` takes the query of `freeBusy`. "The component" below is the
`VFREEBUSY` that it makes.

- **FR-BUSY-37.** `toFreeBusy` must return a new calendar without `method` and
  events, with one `VFREEBUSY` in `components`, and must not change the source.
- **FR-BUSY-38.** The component must have the periods that `freeBusy` returns
  for the same query, and no data of the events.
- **FR-BUSY-39.** `UID` must be the `uid` argument, and `DTSTAMP` must be the
  current time in UTC.
- **FR-BUSY-40.** With `address` the component must have it as `ORGANIZER`, the
  owner of a published busy time (3.6.4). Without it there must be no
  `ORGANIZER`.
- **FR-BUSY-26.** The component must have `UID`, `DTSTAMP`, `DTSTART` and
  `DTEND`, where the last two are the window of the query in UTC, `from` rounded
  down and `to` rounded up to whole seconds (3.6.4, 3.8.2.2, 3.8.2.4).
- **FR-BUSY-27.** `DTSTART` and `DTEND` must be before every `FREEBUSY` (3.6.4).
- **FR-BUSY-28.** Each period must be one value of `FREEBUSY` with a start and
  an end in UTC.
- **FR-BUSY-29.** Values of one `FREEBUSY` property must have the same type, and
  the property must have the matching `FBTYPE` (3.8.2.6).
- **FR-BUSY-30.** The properties must be sorted by start, then by end (3.8.2.6).
- **FR-BUSY-31.** The component must have no `RRULE`, `RDATE` or `EXDATE`
  (3.6.4), and no `VTIMEZONE` must be added for it.
- **FR-BUSY-32.** Reading the written component and calling `freeBusy` with the
  same window must give equal periods, when all times are whole seconds. A start
  of a period is rounded down and an end up.

```ics
BEGIN:VFREEBUSY
UID:busy-2026-01-05@example.com
DTSTAMP:20260104T120000Z
ORGANIZER:mailto:marcus@example.com
DTSTART:20260105T000000Z
DTEND:20260106T000000Z
FREEBUSY;FBTYPE=BUSY-TENTATIVE:20260105T090000Z/20260105T100000Z
FREEBUSY;FBTYPE=BUSY:20260105T100000Z/20260105T110000Z
END:VFREEBUSY
```

A message with a `METHOD` has more demands (RFC 5546, 3.3):

| Property    | `PUBLISH`             | `REQUEST`           | `REPLY`             |
| ----------- | --------------------- | ------------------- | ------------------- |
| `ORGANIZER` | The owner of the time | The one who asks    | The one who asked   |
| `ATTENDEE`  | Forbidden             | Those who are asked | The one who answers |
| `FREEBUSY`  | Any number            | Forbidden           | Any number          |

[Scheduling](scheduling.md) does not build or apply these messages. An
application changes the result of `toFreeBusy`: it sets `method` and the
properties of the table.
