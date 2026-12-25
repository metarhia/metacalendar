# Time zones

How a local time becomes an instant, and which `VTIMEZONE` the writer adds.
Decisions: [ADR-6](../adr/006-date-time.md), [ADR-7](../adr/007-time-zones.md).
Types and codes: [API](../api/README.md), [errors](../api/errors.md). The order
of work is in the [plan](../plan.md).

Section numbers without a name are of
[RFC 5545](https://www.rfc-editor.org/rfc/rfc5545).

## Terms

| Term       | Meaning                                                             |
| ---------- | ------------------------------------------------------------------- |
| Instant    | A point on the UTC time line, a JavaScript `Date`                   |
| Local time | A date and a time on a clock, without an offset                     |
| Offset     | Local time minus UTC, in seconds                                    |
| Observance | A `STANDARD` or `DAYLIGHT` part of a `VTIMEZONE`                    |
| Onset      | The instant when an observance starts                               |
| Gap        | Local times that do not exist, because the clock goes forward       |
| Overlap    | Local times that happen twice, because the clock goes back          |
| Horizon    | 20 years, the length of the future that zone rules are examined for |

## Kinds of time

A `DateTime` has one of four kinds, see [ADR-6](../adr/006-date-time.md).

| Kind       | `toInstant` uses                                 | Section       |
| ---------- | ------------------------------------------------ | ------------- |
| `utc`      | The value as it is                               | 3.3.5, form 2 |
| `zoned`    | The zone of the value                            | 3.3.5, form 3 |
| `floating` | The option `zone`                                | 3.3.5, form 1 |
| `date`     | Local midnight, `00:00:00`, in the option `zone` | 3.3.4         |

- **FR-ZONE-1.** `toInstant` of a `utc` value must give the instant with the
  same date and time in UTC.
- **FR-ZONE-2.** `toInstant` of a `zoned` value must use the zone of the value
  and ignore the option `zone`.
- **FR-ZONE-3.** `toInstant` of a `floating` value must use the option `zone`.
- **FR-ZONE-4.** `toInstant` of a `date` value must give the start of that day
  in the option `zone`.
- **FR-ZONE-5.** `toInstant` of a `date` or `floating` value without the option
  `zone` must throw `ZONE_REQUIRED`.
- **FR-ZONE-6.** A local time without `TZID` must stay `floating` even when the
  calendar has a `VTIMEZONE` (3.3.5).
- **FR-ZONE-7.** The second `60` must give the same instant as the second `59`
  (3.3.5).

## Zone lookup

The names come from a `TZID` parameter. RFC 5545 gives them a meaning only
inside one calendar (3.2.19).

| Step | `zones: 'calendar'`, the default      | `zones: 'system'`                     |
| ---- | ------------------------------------- | ------------------------------------- |
| 1    | `VTIMEZONE` of the calendar           | `Intl`, when the name is an IANA zone |
| 2    | `Intl`, when the name is an IANA zone | `VTIMEZONE` of the calendar           |
| 3    | `UNKNOWN_ZONE`                        | `UNKNOWN_ZONE`                        |

- **FR-ZONE-8.** By default the zone of a `TZID` must be found in the order of
  the second column.
- **FR-ZONE-9.** With `zones: 'system'` it must be found in the order of the
  third column.
- **FR-ZONE-10.** A `TZID` must match a `VTIMEZONE` only when both names are
  equal, including the case of letters.
- **FR-ZONE-11.** An offset such as `+02:00` must not count as an IANA name.
  Some Node.js versions accept it in `Intl` and others do not.
- **FR-ZONE-50.** Names that only ICU knows must not count as IANA names: the
  short ones, such as `BST`, `IST` and `PST`, and all that start with
  `SystemV/`. `Intl` accepts them with a meaning that a user does not expect:
  `BST` is `Asia/Dhaka` there, not British Summer Time. `EST` is an IANA name.
- **FR-ZONE-12.** A name with the prefix `/` must not be shortened to find an
  IANA name inside it.
- **FR-ZONE-13.** Reading, `toJSON` and writing of own JSON must not throw
  `UNKNOWN_ZONE`.
- **FR-ZONE-14.** The option `zone` must be looked up only in `Intl`. An unknown
  name must throw `UNKNOWN_ZONE`.
- **FR-ZONE-15.** `CalendarEvent.occurrences` must look zones up only in `Intl`,
  because an event alone has no `VTIMEZONE`.

`CalendarEvent.fromICS` drops the `VTIMEZONE` components of the file. A zone
that only the file defines is then unknown. Such data needs `Calendar`.

## Offset from a VTIMEZONE

Section 3.6.5. An observance has `DTSTART`, `TZOFFSETFROM` and `TZOFFSETTO`, and
may have `RRULE` and `RDATE`.

- **FR-ZONE-16.** The onsets of an observance must be its `DTSTART`, the
  instances of its `RRULE` and its `RDATE` values.
- **FR-ZONE-17.** The local time of an onset must be converted with
  `TZOFFSETFROM` of the same observance.
- **FR-ZONE-18.** `UNTIL` in an observance must be compared with the onset as an
  instant, inclusive.
- **FR-ZONE-19.** The offset at an instant must be `TZOFFSETTO` of the
  observance with the latest onset that is not after the instant.
- **FR-ZONE-20.** Before the first onset the offset must be `TZOFFSETFROM` of
  the observance with the earliest onset. RFC 5545 does not define this case.
- **FR-ZONE-21.** Offsets with seconds, such as `-045602`, must be used without
  rounding (3.3.14).
- **FR-ZONE-22.** When an instant needs a `VTIMEZONE` without an observance, or
  an observance without `DTSTART`, `TZOFFSETFROM` or `TZOFFSETTO`, the error
  must be `MISSING_PROPERTY`. The lookup does not go on to `Intl`: a silent
  change of the source could move the event.
- **FR-ZONE-23.** The search for onsets must take at most 1 000 000
  [steps](recurrence.md#window-and-step-limit) in one call of `toInstant`, and
  then throw `LIMIT_EXCEEDED`. Inside a query they count as steps of the query.
- **FR-ZONE-51.** Each search in a `VTIMEZONE` with more than 100 rules must
  take 100 more steps for each rule above 100. To start a rule costs more time
  than its few steps show, and only hostile data has so many.

## Offset from Intl

- **FR-ZONE-24.** For an IANA zone the offset at an instant must be equal to the
  difference between the local time that `Intl.DateTimeFormat` shows and UTC.
- **FR-ZONE-25.** The result must not depend on the default locale, calendar or
  numbering system of the process.

## Gaps and overlaps

The rules are the same for a `VTIMEZONE` and for `Intl` (3.3.5).

- **FR-ZONE-26.** A local time in an overlap must give the first of its two
  instants.
- **FR-ZONE-27.** A local time in a gap must be converted with the offset before
  the gap.
- **FR-ZONE-28.** Midnight in a gap must follow FR-ZONE-27, so a `date` there
  starts at the first existing time of the day.

| Local time            | Zone               | Case    | Offset   | Instant                | Source             |
| --------------------- | ------------------ | ------- | -------- | ---------------------- | ------------------ |
| `2007-03-11T02:30:00` | `America/New_York` | Gap     | `-05:00` | `2007-03-11T07:30:00Z` | 3.3.5              |
| `2007-11-04T01:30:00` | `America/New_York` | Overlap | `-04:00` | `2007-11-04T05:30:00Z` | 3.3.5              |
| `2026-03-29T03:30:00` | `Europe/Kyiv`      | Gap     | `+02:00` | `2026-03-29T01:30:00Z` | Computed by script |
| `2026-10-25T03:30:00` | `Europe/Kyiv`      | Overlap | `+03:00` | `2026-10-25T00:30:00Z` | Computed by script |
| `2026-01-05T09:00:00` | `Europe/Kyiv`      |         | `+02:00` | `2026-01-05T07:00:00Z` | Computed by script |

## Nominal and exact durations

Weeks and days are nominal: their length depends on the calendar. Hours, minutes
and seconds are exact (3.3.6). A day with a change of the clock is not 24 hours.

- **FR-ZONE-29.** Weeks and days of a duration must be added to the local time,
  in the zone of the start. A week is seven days.
- **FR-ZONE-30.** Hours, minutes and seconds must be added after that, to the
  instant.
- **FR-ZONE-31.** A negative duration must follow the same order, with
  subtraction.
- **FR-ZONE-32.** In UTC a day must be exactly 24 hours.

Start `2026-03-28T22:00:00` in `Europe/Kyiv`, the night when the clock goes
forward. Computed by script:

| Duration | End, local time       | End, instant           |
| -------- | --------------------- | ---------------------- |
| `P1D`    | `2026-03-29T22:00:00` | `2026-03-29T19:00:00Z` |
| `PT24H`  | `2026-03-29T23:00:00` | `2026-03-29T20:00:00Z` |

Which of the two an event uses for each occurrence is in
[recurrence](recurrence.md#start-and-end-of-an-occurrence).

## VTIMEZONE in the output

A `VTIMEZONE` is required for each `TZID` in the text (3.2.19, 3.6.5).

- **FR-ZONE-33.** The writer must write each `VTIMEZONE` that was read, also one
  that no time uses.
- **FR-ZONE-34.** For a used `TZID` without a `VTIMEZONE` that is an IANA name,
  the writer must add one built from `Intl`.
- **FR-ZONE-35.** A `TZID` inside components without a model, such as `VTODO`,
  and inside `extra` must count as used.
- **FR-ZONE-36.** The writer must write at most one new `VTIMEZONE` for a name.
- **FR-ZONE-37.** For a used `TZID` that is neither in the calendar nor an IANA
  name, writing ICS or jCal must throw `UNKNOWN_ZONE`, see
  [ADR-7](../adr/007-time-zones.md). The caller adds a `VTIMEZONE` to `zones` or
  changes the zone.
- **FR-ZONE-38.** Writing must not change `zones` of the calendar.
- **FR-ZONE-39.** The output must not contain `VTIMEZONE` for `utc`, `floating`
  and `date` values.

A built `VTIMEZONE` covers a range. The range starts on 1 January of the year of
the earliest time that uses the zone. It has no end, because an event may be
added later to a calendar that keeps this `VTIMEZONE`.

- **FR-ZONE-40.** Inside the range, but not after the horizon, a built
  `VTIMEZONE` must give the same offset as `Intl` for every instant. The horizon
  counts from the latest `DTSTART`, `RDATE` or `RECURRENCE-ID` in the zone.
- **FR-ZONE-41.** Changes that repeat by one yearly rule from some year to the
  end of the horizon must be written as an `RRULE` without `UNTIL` that starts
  in that year. At least the last 4 years must be regular, because a shorter
  series may be regular by accident.
- **FR-ZONE-42.** Changes before that year, and all changes of a zone without
  such a rule, as in `Africa/Casablanca`, must be written as single onsets
  through the horizon. Onsets with the same two offsets must be one observance:
  the first is its `DTSTART`, the others are its `RDATE`.
- **FR-ZONE-43.** A zone without changes in the range must have one `STANDARD`
  observance with equal `TZOFFSETFROM` and `TZOFFSETTO`.
- **FR-ZONE-44.** Of two offsets that alternate, the larger one must be
  `DAYLIGHT` and the smaller one `STANDARD`. `Intl` does not name them.
- **FR-ZONE-45.** `DTSTART` of an observance must be a local time without `TZID`
  or `Z`, and `UNTIL` must be in UTC (3.6.5, 3.3.10).
- **FR-ZONE-46.** An observance must not have both `RRULE` and `RDATE`
  ([RFC 5546](https://www.rfc-editor.org/rfc/rfc5546), 3.1.2).
- **FR-ZONE-47.** The result must depend only on the calendar and the zone data,
  not on the current date.
- **FR-ZONE-52.** Building must take
  [steps](recurrence.md#window-and-step-limit), 50 for each year of the range
  and the horizon after 1800, at most 1 000 000 in one writing. More must throw
  `LIMIT_EXCEEDED`. It is enough for every zone of `Intl` over 20 years, or for
  50 zones over all years.

A rule may need more than `BYMONTH` and `BYDAY`. In `Africa/Cairo` summer time
ends at the midnight after the last Thursday of October, which may be 1
November. The rule for it is
`FREQ=YEARLY;BYYEARDAY=-61,-62,-63,-64,-65,-66,-67;BYDAY=FR`.

The horizon of 20 years is a choice of this library, not of RFC 5545. The RFC
requires valid data for all instances (3.6.5), which is not possible for a
series without an end in an irregular zone.

`TZNAME` is optional and is not written, because `Intl` names depend on the
locale. A possible result for `Europe/Kyiv` and an endless rule that starts in
2026; another set of observances with the same offsets is equally right:

```ics
BEGIN:VTIMEZONE
TZID:Europe/Kyiv
BEGIN:STANDARD
DTSTART:20260101T000000
TZOFFSETFROM:+0200
TZOFFSETTO:+0200
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:20260329T030000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
TZOFFSETFROM:+0200
TZOFFSETTO:+0300
END:DAYLIGHT
BEGIN:STANDARD
DTSTART:20261025T040000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
TZOFFSETFROM:+0300
TZOFFSETTO:+0200
END:STANDARD
END:VTIMEZONE
```

## Independence from the process

- **FR-ZONE-48.** All results on this page must be the same for any value of the
  environment variable `TZ`, see `NFR-10` in [nfr.md](../product/nfr.md).
- **FR-ZONE-49.** The zone of the process must never replace a missing option
  `zone`.
