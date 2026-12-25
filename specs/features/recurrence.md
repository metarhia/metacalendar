# Recurrence

How an event with a rule, added and excluded dates and changed instances becomes
a list of occurrences. Decisions: [ADR-8](../adr/008-recurrence.md),
[ADR-6](../adr/006-date-time.md), [ADR-9](../adr/009-tolerance.md). Types and
codes: [API](../api/README.md), [errors](../api/errors.md). Conversion to
instants is in [time zones](time-zones.md). The order of work is in the
[plan](../plan.md).

Section numbers are of [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545).

## Terms

| Term       | Meaning                                                                   |
| ---------- | ------------------------------------------------------------------------- |
| Series     | An event without `RECURRENCE-ID`, with its rule and dates                 |
| Instance   | One start of a series, before changes. Its original start is its identity |
| Override   | A `VEVENT` with the `UID` of the series and a `RECURRENCE-ID`             |
| Period     | One second, minute, hour, day, week, month or year, as `FREQ` says        |
| Occurrence | The result for the caller, after overrides                                |

## Rule parts

| Part         | Field in `Rule` | Valid values                       | Valid with `FREQ`                          |
| ------------ | --------------- | ---------------------------------- | ------------------------------------------ |
| `FREQ`       | `freq`          | `SECONDLY` to `YEARLY`, required   |                                            |
| `INTERVAL`   | `interval`      | 1 and more, default 1              | All                                        |
| `COUNT`      | `count`         | 1 and more                         | All                                        |
| `UNTIL`      | `until`         | See [below](#count-and-until)      | All                                        |
| `WKST`       | `weekStart`     | `MO` to `SU`, default `MO`         | All                                        |
| `BYSECOND`   | `bySecond`      | 0 to 60                            | All                                        |
| `BYMINUTE`   | `byMinute`      | 0 to 59                            | All                                        |
| `BYHOUR`     | `byHour`        | 0 to 23                            | All                                        |
| `BYDAY`      | `byDay`         | `MO`, `1MO` to `53MO`, `-1MO`, ... | All. A number: `MONTHLY`, `YEARLY`         |
| `BYMONTHDAY` | `byMonthDay`    | 1 to 31, -31 to -1                 | All except `WEEKLY`                        |
| `BYYEARDAY`  | `byYearDay`     | 1 to 366, -366 to -1               | `SECONDLY`, `MINUTELY`, `HOURLY`, `YEARLY` |
| `BYWEEKNO`   | `byWeekNo`      | 1 to 53, -53 to -1                 | `YEARLY`                                   |
| `BYMONTH`    | `byMonth`       | 1 to 12                            | All                                        |
| `BYSETPOS`   | `bySetPos`      | 1 to 366, -366 to -1               | All, with another `BY` part                |

- **FR-RECUR-1.** The reader must accept the parts in any order, and the writer
  must write `FREQ` first (3.3.10).
- **FR-RECUR-92.** The text of a rule must be read without case, and numbers
  must be kept without a plus sign and leading zeros: `byday=+1mo` gives `1MO`
  in `byDay` and is written as `BYDAY=1MO`. In data of the constructor only the
  form `1MO` is valid.
- **FR-RECUR-2.** A value or a combination outside the table must be
  `INVALID_VALUE`, thrown by the reader and by the constructor.
- **FR-RECUR-3.** `BYDAY` with a number together with `BYWEEKNO` must be
  `INVALID_VALUE` (3.3.10).
- **FR-RECUR-4.** A part that occurs twice, and a part that is not in the table,
  such as `RSCALE`, must be `INVALID_VALUE`. A rule without an unknown part
  would give wrong dates.
- **FR-RECUR-5.** A rule without `FREQ` must be `INVALID_VALUE`.
- **FR-RECUR-6.** When `DTSTART` is a `date`, the reader must leave out
  `BYHOUR`, `BYMINUTE` and `BYSECOND` and report `INVALID_VALUE`. Section 3.3.10
  requires to ignore them.
- **FR-RECUR-7.** The constructor must throw `INVALID_VALUE` for the same three
  parts with a `date` start.
- **FR-RECUR-8.** A second `RRULE` in one event must be thrown as
  `INVALID_VALUE`. The result of several rules is undefined (3.8.5.3).
- **FR-RECUR-9.** `EXRULE` must stay in `extra` and must not change occurrences.
  RFC 5545 removed it (appendix A.3).

## Expansion

A `BY` part expands the set of a period, or limits it (3.3.10). `N/A` is an
error by FR-RECUR-2.

| Part         | `SECONDLY` | `MINUTELY` | `HOURLY` | `DAILY` | `WEEKLY` | `MONTHLY` | `YEARLY` |
| ------------ | ---------- | ---------- | -------- | ------- | -------- | --------- | -------- |
| `BYMONTH`    | Limit      | Limit      | Limit    | Limit   | Limit    | Limit     | Expand   |
| `BYWEEKNO`   | N/A        | N/A        | N/A      | N/A     | N/A      | N/A       | Expand   |
| `BYYEARDAY`  | Limit      | Limit      | Limit    | N/A     | N/A      | N/A       | Expand   |
| `BYMONTHDAY` | Limit      | Limit      | Limit    | Limit   | N/A      | Expand    | Expand   |
| `BYDAY`      | Limit      | Limit      | Limit    | Limit   | Expand   | Note 1    | Note 2   |
| `BYHOUR`     | Limit      | Limit      | Limit    | Expand  | Expand   | Expand    | Expand   |
| `BYMINUTE`   | Limit      | Limit      | Expand   | Expand  | Expand   | Expand    | Expand   |
| `BYSECOND`   | Limit      | Expand     | Expand   | Expand  | Expand   | Expand    | Expand   |
| `BYSETPOS`   | Limit      | Limit      | Limit    | Limit   | Limit    | Limit     | Limit    |

- Note 1: limits when `BYMONTHDAY` is present. Otherwise expands inside the
  month.
- Note 2: limits when `BYYEARDAY` or `BYMONTHDAY` is present. Otherwise expands
  inside the week with `BYWEEKNO`, inside the month with `BYMONTH`, or inside
  the year.

- **FR-RECUR-10.** The first period must be the one that contains `DTSTART`. The
  next ones follow after each `INTERVAL` periods.
- **FR-RECUR-11.** The days of a period must be those that match every present
  part of `BYMONTH`, `BYWEEKNO`, `BYYEARDAY`, `BYMONTHDAY` and `BYDAY`.
- **FR-RECUR-12.** A missing hour, minute or second must come from `DTSTART`,
  when it is a part smaller than the period.
- **FR-RECUR-93.** The second 60 in `BYSECOND` must be expanded as 59, as in
  [FR-ZONE-7](time-zones.md#kinds-of-time), and `BYSECOND=59,60` must give one
  instance. The number 60 must stay in `bySecond` and must be written back.
- **FR-RECUR-13.** Without any part that selects days, the day must come from
  `DTSTART`: the weekday for `WEEKLY`, the day of the month for `MONTHLY` and
  `YEARLY`.
- **FR-RECUR-14.** With only `BYWEEKNO`, the weekday must come from `DTSTART`.
- **FR-RECUR-15.** `YEARLY` without a part that selects days or months must use
  the month of `DTSTART`.
- **FR-RECUR-16.** `YEARLY` with `BYMONTHDAY` and without `BYMONTH` must give
  this day in every month, as `BYDAY` without `BYMONTH` gives every such weekday
  of the year.
- **FR-RECUR-17.** A number in `BYDAY` must count inside the month for `MONTHLY`
  and for `YEARLY` with `BYMONTH`, and inside the year for `YEARLY` without it.
- **FR-RECUR-18.** A date that does not exist, such as 30 February, must be left
  out and must not count for `COUNT` (3.3.10).
- **FR-RECUR-19.** Periods and candidates must step by the local clock of the
  zone of `DTSTART`, also for `HOURLY`, `MINUTELY` and `SECONDLY`.
- **FR-RECUR-20.** A candidate in a gap must move by the rule of
  [time zones](time-zones.md#gaps-and-overlaps), not disappear.
- **FR-RECUR-21.** A candidate in an overlap must give one instance, the first.
- **FR-RECUR-22.** Two candidates with the same instant must give one instance
  and count once.
- **FR-RECUR-94.** With a `date` start and `HOURLY`, `MINUTELY` or `SECONDLY`,
  candidates must be counted from 00:00 of `DTSTART` in the unit of `FREQ`, and
  all candidates of one day must give one instance and count once:
  `FREQ=HOURLY;INTERVAL=36` gives the days 1, 2, 4, 5 and 7. Each period is
  still a step, so `SECONDLY` takes 86 400 steps for a day.

FR-RECUR-20 is a choice. Section 3.3.10 says in one paragraph that an instance
with a nonexistent local time is ignored, and in another that it is interpreted
as in 3.3.5. An instance that disappears looks like free time, so the second one
is used.

FR-RECUR-94 is a choice. Section 3.3.10 forbids only `BYHOUR`, `BYMINUTE` and
`BYSECOND` with a `DATE` start and is silent about a `FREQ` shorter than a day.
An instance of such a series can only be a `DATE`, because `RECURRENCE-ID` has
the value type of `DTSTART` (3.8.4.4), and duplicate instances are one
(3.8.5.3).

FR-RECUR-19 follows from [ADR-6](../adr/006-date-time.md): a `zoned` value can
not name the second pass of an overlap.

### WKST and BYWEEKNO

- **FR-RECUR-23.** `WKST` must set the first day of a week for `WEEKLY` periods
  and for week numbers.
- **FR-RECUR-24.** Week 1 must be the first week with at least four days in the
  calendar year (3.3.10).
- **FR-RECUR-25.** With `BYWEEKNO` a period must be the year of weeks, from week
  1 to the day before the next week 1. Its days may be in the calendar year
  before or after.
- **FR-RECUR-26.** A year without week 53 must give nothing for `BYWEEKNO=53`.

### BYSETPOS

- **FR-RECUR-27.** `BYSETPOS` must select from the sorted candidates of one
  period, after all other `BY` parts and before `COUNT` and `UNTIL`.
- **FR-RECUR-28.** A negative position must count from the end of that set.
- **FR-RECUR-29.** Candidates of the first period that are before `DTSTART` must
  take part in the count of positions, but must not become instances.

## DTSTART

- **FR-RECUR-30.** `DTSTART` must be the first instance of a series, also when
  it does not match the rule.
- **FR-RECUR-31.** Candidates of the rule before `DTSTART` must not be
  instances.

RFC 5545 calls a series with such a start undefined (3.8.5.3), but its "Friday
the 13th" example removes the start with `EXDATE`, so there the start is an
instance too.

## COUNT and UNTIL

- **FR-RECUR-32.** A rule with both `COUNT` and `UNTIL` must be `INVALID_VALUE`.
- **FR-RECUR-33.** `COUNT` must include `DTSTART`, also when it does not match
  the rule.
- **FR-RECUR-34.** `COUNT` must be applied before `EXDATE`: an excluded instance
  still counts.
- **FR-RECUR-35.** `COUNT` must not include instances that only `RDATE` gives.
- **FR-RECUR-36.** `UNTIL` must be inclusive: an instance with this start is in
  the series.
- **FR-RECUR-37.** `UNTIL` must have the kind of the table below (the ICS and
  jCal readers also accept the forms of [FR-ICS-91](ics.md#what-is-tolerated)
  and correct them). Any other kind
  must be `INVALID_VALUE` (3.3.10).

| `DTSTART`  | `UNTIL`    | Example                  |
| ---------- | ---------- | ------------------------ |
| `date`     | `date`     | `UNTIL=20260119`         |
| `floating` | `floating` | `UNTIL=20260119T090000`  |
| `utc`      | `utc`      | `UNTIL=20260119T070000Z` |
| `zoned`    | `utc`      | `UNTIL=20260119T070000Z` |

## RDATE and EXDATE

The series is the union of `DTSTART`, the rule and `RDATE`, without `EXDATE`
(3.8.5.1, 3.8.5.2).

- **FR-RECUR-38.** Each value of `include` must be an instance, with or without
  a rule.
- **FR-RECUR-39.** An instance that both the rule and `include` give must be
  one.
- **FR-RECUR-40.** Each value of `exclude` must remove the instance with the
  same start, whatever gave it, `DTSTART` included.
- **FR-RECUR-41.** Values must be compared as instants, so an `EXDATE` in UTC
  removes an instance with a zone. Two `date` or two `floating` values must be
  compared as local values.
- **FR-RECUR-42.** An `exclude` value that matches nothing must change nothing.
- **FR-RECUR-43.** A `date` value with a date-time `DTSTART`, or the reverse,
  must be `INVALID_VALUE` in both properties. Any invalid value of `RDATE` or
  `EXDATE` must be thrown, also by the reader, see
  [ADR-9](../adr/009-tolerance.md).
- **FR-RECUR-44.** Excluding `DTSTART` must not change `start` of the event
  (3.8.5.1).

`RDATE;VALUE=PERIOD` gives an instance with its own end (3.8.5.2). It is a
`TimePeriod` in `include`.

- **FR-RECUR-45.** A period of `RDATE` must become a `TimePeriod` in `include`
  with the same form, `end` or `duration`, and must be written back as
  `VALUE=PERIOD`.
- **FR-RECUR-46.** `start` of a period must be an instance, and `end` or
  `duration` of the period must give its end.
- **FR-RECUR-47.** When a period has the same start as another instance, the end
  of the period must be used (3.8.5.3). Of several such periods, the longest
  must be used.
- **FR-RECUR-48.** `EXDATE` must remove an instance of a period by its start.
- **FR-RECUR-86.** A period with both `end` and `duration` or with neither, with
  a `date`, with different kinds or zones of `start` and `end`, or with an end
  that is not after its start must be `INVALID_VALUE` (3.3.9).
- **FR-RECUR-87.** An `RDATE` or `EXDATE` property that is in `extra` must count
  for occurrences in the same way as `include` and `exclude`.
  [ADR-3](../adr/003-lossless.md) keeps a property with an additional parameter
  there.
- **FR-RECUR-88.** An invalid value of such a property in `extra` must be thrown
  as `INVALID_VALUE` by the reader and by the constructor.

## Start and end of an occurrence

- **FR-RECUR-49.** With `DTEND`, every instance of a date-time series must have
  the exact duration of the first one (3.8.5.3).
- **FR-RECUR-50.** With `DURATION`, every instance must have the same nominal
  duration, see [time zones](time-zones.md#nominal-and-exact-durations).
- **FR-RECUR-51.** For a `date` start the duration must be a number of days,
  with `DTEND` and with `DURATION`.
- **FR-RECUR-52.** Without `DTEND` and `DURATION` an instance must last one day
  for a `date` start, and have no length otherwise (3.6.1).
- **FR-RECUR-53.** `start` of an occurrence must have the kind and zone of
  `start` of its event. `end` must have those of `end`, or of `start` when the
  event has no `end` or the instance is a period.
- **FR-RECUR-54.** `toInstant(start)` must be equal to `startsAt`, and
  `toInstant(end)` to `endsAt`, with the options of the query.
- **FR-RECUR-55.** When `start` or `end` is in the second pass of an overlap, it
  must have the kind `utc`. A `zoned` value there would mean the first pass.
- **FR-RECUR-56.** A start in a gap must be given as the existing local time
  after the gap, such as `04:30` for `03:30`.
- **FR-RECUR-89.** `recurrenceId` of an occurrence must be its original start.
  It must be present when the event has a rule, an `RDATE` or a `RECURRENCE-ID`,
  and absent otherwise.
- **FR-RECUR-90.** `recurrenceId` must have the kind and zone of `start` of the
  series, or be the one of the override when the series is not in the calendar.
  A move by an override or a range must not change it.
- **FR-RECUR-91.** `occurrences` of an event without `start` must throw
  `MISSING_PROPERTY`. Such an event is possible alone, or in a calendar with the
  method `REPLY`, `CANCEL`, `REFRESH` or `DECLINECOUNTER`.

## Overrides

An override replaces one instance. `RECURRENCE-ID` is the original start of that
instance, not the new one (3.8.4.4). Only `Calendar` applies overrides.
`CalendarEvent.occurrences` works with its own fields.

- **FR-RECUR-57.** `Calendar.occurrences` must return the override in place of
  the instance with the same `UID` and original start. `event` is then the
  override.
- **FR-RECUR-58.** `RECURRENCE-ID` must be compared as in FR-RECUR-41.
- **FR-RECUR-59.** An instance that an override moves into the window must be
  returned, also when its original start is outside.
- **FR-RECUR-60.** An instance that an override moves out of the window must not
  be returned, also when its original start is inside.
- **FR-RECUR-61.** An override with the status `CANCELLED` must remove its
  instance.
- **FR-RECUR-62.** A series with the status `CANCELLED` must give no instances
  in `Calendar.occurrences`. The event stays in `events`.
- **FR-RECUR-63.** An override whose original start is not in the series, or
  whose series is not in the calendar, must be returned as an occurrence of its
  own. An attendee may be invited to one instance only.
- **FR-RECUR-64.** For two overrides with the same `UID` and original start, the
  one with the higher `sequence`, then the later `stamp`, must be used.
- **FR-RECUR-65.** `rule`, `include` and `exclude` of an override must not be
  expanded.

### This and future

`RANGE=THISANDFUTURE` on `RECURRENCE-ID` changes this instance and all later
ones (3.2.13, 3.8.4.4). The model has no field for it, so its place in `params`
is a choice of this library.

- **FR-RECUR-66.** `RANGE` must be kept in `params['RECURRENCE-ID'].RANGE` of
  the event, and must be written back.
- **FR-RECUR-67.** A `RANGE` with another value, such as `THISANDPRIOR`, must be
  `INVALID_VALUE`.
- **FR-RECUR-68.** The override must apply to each instance whose original start
  is the same or later.
- **FR-RECUR-69.** Each such instance must move by the difference between
  `start` and `recurrenceId` of the override. The difference is taken between
  local times in the zone of `start`, so the new local time stays the same when
  the clock changes.
- **FR-RECUR-70.** Each such instance must have the duration of the override.
- **FR-RECUR-71.** An override of one instance must win over a range.
- **FR-RECUR-72.** Of several ranges, the one with the latest original start
  that is not after the instance must apply.
- **FR-RECUR-73.** A range with the status `CANCELLED` must remove all its
  instances that have no override of their own.

## Window and step limit

- **FR-RECUR-74.** An occurrence must be returned when `startsAt < to` and
  `endsAt > from`. An occurrence without length must be returned when
  `from <= startsAt < to`.
- **FR-RECUR-75.** The window must be compared with the values after overrides.
- **FR-RECUR-76.** A missing or invalid `from` or `to`, or `to` before `from`,
  must be a `TypeError`.
- **FR-RECUR-77.** The result must be a synchronous generator that computes
  occurrences on demand.
- **FR-RECUR-78.** An error of the options or zones must be thrown not later
  than at the first call of `next`.

A step is one period that is examined, and one more for each candidate date-time
in it. `DTSTART`, `RDATE` values and overrides are not steps.

The real count may be lower: periods that a limit such as `BYMONTH` or `BYHOUR`
excludes are passed in one step when `FREQ` is `HOURLY`, `MINUTELY` or
`SECONDLY`, and candidates on days before the window are not counted. It may be
higher too: a rule is examined again for each `THISANDFUTURE` range, and the
search in a [`VTIMEZONE`](time-zones.md#offset-from-a-vtimezone) takes steps.
The exact number is not a contract.

- **FR-RECUR-79.** All events of a query must share one count of steps. The
  default limit must be 1 000 000.
- **FR-RECUR-80.** When the next step would exceed `steps`, the iteration must
  throw `LIMIT_EXCEEDED`. It must never end early without an error.
- **FR-RECUR-81.** For a rule without `COUNT`, periods that can not reach the
  window must not be examined. `FREQ=SECONDLY` that started ten years ago must
  give a window of one minute without an error.
- **FR-RECUR-82.** Expansion must stop at the first period that starts after the
  window and after which no instance can move into it.

## Order and duplicates

- **FR-RECUR-83.** Occurrences must be sorted by `startsAt`, then by `endsAt`,
  then by `uid` in the order of code units, then by original start.
- **FR-RECUR-84.** Occurrences of different events, or of different instances of
  one series, must all be returned, also when their times are equal.
- **FR-RECUR-85.** The rule must be written back as a rule, never as a list of
  dates.

## Test vectors

A vector gives `startsAt` as local times in the zone of the series. When only
dates are given, the time is that of `DTSTART`. "..." means that the series goes
on.

### From RFC 5545

Section 3.8.5.3, zone `America/New_York`, time 09:00. A reference script that
follows this page gives the same dates for every row.

| `DTSTART`    | `RRULE`                                                                | Expected dates                                                                           |
| ------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `1997-09-02` | `FREQ=DAILY;INTERVAL=10;COUNT=5`                                       | 1997-09-02, 09-12, 09-22, 10-02, 10-12                                                   |
| `1997-09-02` | `FREQ=WEEKLY;UNTIL=19971007T000000Z;WKST=SU;BYDAY=TU,TH`               | 1997-09-02, 09-04, 09-09, 09-11, 09-16, 09-18, 09-23, 09-25, 09-30, 10-02                |
| `1997-08-05` | `FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO`                   | 1997-08-05, 08-10, 08-19, 08-24                                                          |
| `1997-08-05` | `FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU`                   | 1997-08-05, 08-17, 08-19, 08-31                                                          |
| `1997-09-07` | `FREQ=MONTHLY;INTERVAL=2;COUNT=10;BYDAY=1SU,-1SU`                      | 1997-09-07, 09-28, 11-02, 11-30, 1998-01-04, 01-25, 03-01, 03-29, 05-03, 05-31           |
| `1997-09-28` | `FREQ=MONTHLY;BYMONTHDAY=-3`                                           | 1997-09-28, 10-29, 11-28, 12-29, 1998-01-29, 02-26, ...                                  |
| `2007-01-15` | `FREQ=MONTHLY;BYMONTHDAY=15,30;COUNT=5`                                | 2007-01-15, 01-30, 02-15, 03-15, 03-30                                                   |
| `1997-09-04` | `FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3`                       | 1997-09-04, 10-07, 11-06                                                                 |
| `1997-09-29` | `FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-2`                        | 1997-09-29, 10-30, 11-27, 12-30, 1998-01-29, 02-26, 03-30, ...                           |
| `1997-09-02` | `FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13` with `EXDATE` equal to `DTSTART` | 1998-02-13, 03-13, 11-13, 1999-08-13, 2000-10-13, ...                                    |
| `1997-03-10` | `FREQ=YEARLY;INTERVAL=2;COUNT=10;BYMONTH=1,2,3`                        | 1997-03-10, 1999-01-10, 02-10, 03-10, 2001-01-10, 02-10, 03-10, 2003-01-10, 02-10, 03-10 |
| `1997-01-01` | `FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,200`                  | 1997-01-01, 04-10, 07-19, 2000-01-01, 04-09, 07-18, 2003-01-01, 04-10, 07-19, 2006-01-01 |
| `1997-05-19` | `FREQ=YEARLY;BYDAY=20MO`                                               | 1997-05-19, 1998-05-18, 1999-05-17, ...                                                  |
| `1997-05-12` | `FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO`                                     | 1997-05-12, 1998-05-11, 1999-05-17, ...                                                  |
| `1996-11-05` | `FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8`  | 1996-11-05, 2000-11-07, 2004-11-02, ...                                                  |

One example of the RFC contradicts its own rule. For `DTSTART` 1997-09-02 09:00
and `FREQ=HOURLY;INTERVAL=3;UNTIL=19970902T170000Z` it prints 09:00, 12:00 and
15:00. `UNTIL` is 13:00 in New York, so FR-RECUR-36 gives 09:00 and 12:00. A
test must expect these two.

### Computed rules

Zone `Europe/Kyiv`. Computed by a script written for this page, not taken from
the RFC. The offset is `+02:00` in winter and `+03:00` in summer. In 2026 the
clock goes forward on 29 March at 03:00 and back on 25 October at 04:00.

| `DTSTART`             | `RRULE` and dates                                         | Expected                                                                | Shows                   |
| --------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------- |
| `2026-03-28T03:30:00` | `FREQ=DAILY;COUNT=3`                                      | 2026-03-28T03:30, 03-29T04:30, 03-30T03:30                              | Gap                     |
| `2026-03-28T03:00:00` | `FREQ=DAILY;BYHOUR=3,4;COUNT=6`                           | 2026-03-28T03:00, T04:00, 03-29T04:00, 03-30T03:00, T04:00, 03-31T03:00 | Same instant twice      |
| `2026-10-24T03:30:00` | `FREQ=DAILY;COUNT=3`                                      | 2026-10-24T03:30, 10-25T03:30 (`+03:00`), 10-26T03:30                   | Overlap                 |
| `2026-10-25T01:00:00` | `FREQ=HOURLY;COUNT=5`                                     | 2026-10-25T01:00, T02:00, T03:00 (`+03:00`), T04:00, T05:00             | Local clock             |
| `2026-01-05T09:00:00` | `FREQ=WEEKLY;UNTIL=20260119T070000Z`                      | 2026-01-05, 01-12, 01-19                                                | `UNTIL` inclusive       |
| `2026-01-05T09:00:00` | `FREQ=WEEKLY;UNTIL=20260119T065959Z`                      | 2026-01-05, 01-12                                                       | `UNTIL` one second less |
| `2026-01-31T09:00:00` | `FREQ=MONTHLY;COUNT=4`                                    | 2026-01-31, 03-31, 05-31, 07-31                                         | Dates left out          |
| `2024-02-29T09:00:00` | `FREQ=YEARLY;COUNT=3`                                     | 2024-02-29, 2028-02-29, 2032-02-29                                      | Leap day                |
| `2026-01-07T09:00:00` | `FREQ=MONTHLY;BYMONTHDAY=13;COUNT=3`                      | 2026-01-07, 01-13, 02-13                                                | Start not in rule       |
| `2026-01-05T09:00:00` | `FREQ=WEEKLY;BYDAY=MO,WE,FR;BYSETPOS=-1;COUNT=4`          | 2026-01-05, 01-09, 01-16, 01-23                                         | `BYSETPOS`              |
| `2026-01-02T09:00:00` | `FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1,-1;COUNT=4` | 2026-01-02, 01-30, 02-02, 02-27                                         | FR-RECUR-29             |
| `2026-01-13T09:00:00` | `FREQ=YEARLY;BYMONTHDAY=13;COUNT=4`                       | 2026-01-13, 02-13, 03-13, 04-13                                         | FR-RECUR-16             |
| `2026-01-14T09:00:00` | `FREQ=YEARLY;BYWEEKNO=3,4;COUNT=4`                        | 2026-01-14, 01-21, 2027-01-20, 01-27                                    | FR-RECUR-14             |
| `2026-12-31T09:00:00` | `FREQ=YEARLY;BYWEEKNO=53;BYDAY=TH;COUNT=3`                | 2026-12-31, 2032-12-30, 2037-12-31                                      | Week 53                 |
| `2024-12-30T09:00:00` | `FREQ=YEARLY;BYWEEKNO=1;BYDAY=MO;COUNT=4`                 | 2024-12-30, 2025-12-29, 2027-01-04, 2028-01-03                          | Year of weeks           |
| `2024-12-30T09:00:00` | `FREQ=YEARLY;INTERVAL=2;BYWEEKNO=1;BYDAY=MO;COUNT=3`      | 2024-12-30, 2027-01-04, 2029-01-01                                      | Year of weeks           |

### Computed sets

Zone `Europe/Kyiv`. Series S: `DTSTART` 2026-03-16 09:00, `DTEND` 10:00 the same
day, `FREQ=WEEKLY;COUNT=5`. Alone it gives 2026-03-16, 03-23, 03-30, 04-06 and
04-13. The starts were converted by the same script, the sets follow from the
statements above.

| Case                                                         | Window, UTC midnights    | Expected `startsAt`                                                                                          |
| ------------------------------------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| S                                                            | 2026-03-01 to 2026-05-01 | 2026-03-16T07:00Z, 03-23T07:00Z, 03-30T06:00Z, 04-06T06:00Z, 04-13T06:00Z                                    |
| S, `EXDATE` 2026-03-23T07:00:00Z                             | 2026-03-01 to 2026-05-01 | 2026-03-16T07:00Z, 03-30T06:00Z, 04-06T06:00Z, 04-13T06:00Z                                                  |
| S, `RDATE` 2026-04-03 09:00 and 2026-04-06 09:00             | 2026-04-01 to 2026-04-08 | 2026-04-03T06:00Z, 04-06T06:00Z                                                                              |
| S, 04-06 moved to 04-20 14:00                                | 2026-04-20 to 2026-04-27 | 2026-04-20T11:00Z                                                                                            |
| S, 04-06 moved to 04-20 14:00                                | 2026-04-06 to 2026-04-13 | None                                                                                                         |
| S, 04-13 moved to 03-18 12:00                                | 2026-03-16 to 2026-03-23 | 2026-03-16T07:00Z, 03-18T10:00Z                                                                              |
| S, 03-30 cancelled                                           | 2026-03-23 to 2026-04-13 | 2026-03-23T07:00Z, 04-06T06:00Z                                                                              |
| S, `RANGE=THISANDFUTURE` from 03-23, moved to 11:00 to 11:30 | 2026-03-01 to 2026-05-01 | 2026-03-16T07:00Z, 03-23T09:00Z, 03-30T08:00Z, 04-06T08:00Z, 04-13T08:00Z. All but the first last 30 minutes |
| The same range, 04-06 cancelled by its own override          | 2026-03-01 to 2026-05-01 | 2026-03-16T07:00Z, 03-23T09:00Z, 03-30T08:00Z, 04-13T08:00Z                                                  |

In the row with the range, `recurrenceId` of the third occurrence is
`2026-03-30T09:00:00` in `Europe/Kyiv`, while its `start` is
`2026-03-30T11:00:00`.

Exact and nominal ends, zone `Europe/Kyiv`, `DTSTART` 2026-03-27 22:00,
`FREQ=DAILY;COUNT=3`:

| Start      | End with `DTEND` 2026-03-28 22:00 | End with `DURATION:P1D` |
| ---------- | --------------------------------- | ----------------------- |
| 2026-03-27 | 2026-03-28T20:00Z, local 22:00    | 2026-03-28T20:00Z       |
| 2026-03-28 | 2026-03-29T20:00Z, local 23:00    | 2026-03-29T19:00Z       |
| 2026-03-29 | 2026-03-30T19:00Z, local 22:00    | 2026-03-30T19:00Z       |

An event at 2026-10-25 02:30 in `Europe/Kyiv` with `DURATION:PT2H` ends at
2026-10-25T01:30Z, which is 03:30 in the second pass. By FR-RECUR-55 its `end`
is `{ kind: 'utc', value: '2026-10-25T01:30:00', zone: 'UTC' }`.
