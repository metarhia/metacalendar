# Events

`CalendarEvent` holds one `VEVENT`. Types are in the
[API](../api/README.md#calendarevent), the text format is in [ics.md](ics.md).
Section numbers without a document name are sections of
[RFC 5545](https://www.rfc-editor.org/rfc/rfc5545).

## Fields

Cardinality is for a `VEVENT` in ICS: `1` is required, `0..1` is optional, `*`
may repeat (section 3.6.1).

| Property        | Field          | Type in ICS                     | Type in the model            | Cardinality       |
| --------------- | -------------- | ------------------------------- | ---------------------------- | ----------------- |
| `UID`           | `uid`          | `TEXT`                          | `string`                     | 1                 |
| `DTSTAMP`       | `stamp`        | `DATE-TIME`, UTC                | `DateTime`                   | 1                 |
| `DTSTART`       | `start`        | `DATE-TIME` or `DATE`           | `DateTime`                   | 1, see FR-EVENT-7 |
| `DTEND`         | `end`          | `DATE-TIME` or `DATE`           | `DateTime`                   | 0..1              |
| `DURATION`      | `duration`     | `DURATION`                      | `string`                     | 0..1              |
| `SUMMARY`       | `summary`      | `TEXT`                          | `string`                     | 0..1              |
| `DESCRIPTION`   | `description`  | `TEXT`                          | `string`                     | 0..1              |
| `LOCATION`      | `location`     | `TEXT`                          | `string`                     | 0..1              |
| `URL`           | `url`          | `URI`                           | `string`                     | 0..1              |
| `STATUS`        | `status`       | `TEXT`, three values            | `string`                     | 0..1              |
| `TRANSP`        | `transparent`  | `TEXT`, two values              | `boolean`                    | 0..1              |
| `SEQUENCE`      | `sequence`     | `INTEGER`                       | `number`                     | 0..1              |
| `CATEGORIES`    | `categories`   | `TEXT`, list                    | `string[]`                   | \*                |
| `ORGANIZER`     | `organizer`    | `CAL-ADDRESS`                   | `Person`                     | 0..1              |
| `ATTENDEE`      | `attendees`    | `CAL-ADDRESS`                   | `Attendee[]`                 | \*                |
| `RRULE`         | `rule`         | `RECUR`                         | `Rule`                       | 0..1              |
| `RDATE`         | `include`      | `DATE-TIME`, `DATE` or `PERIOD` | `(DateTime \| TimePeriod)[]` | \*                |
| `EXDATE`        | `exclude`      | `DATE-TIME` or `DATE`           | `DateTime[]`                 | \*                |
| `RECURRENCE-ID` | `recurrenceId` | `DATE-TIME` or `DATE`           | `DateTime`                   | 0..1              |
| Any other       | `extra`        | By name or `VALUE`              | `Property[]`                 | \*                |
| `VALARM`        | `alarms`       | Component                       | `Alarm[]`                    | \*                |
| Other component | `components`   | Component                       | `Component[]`                | \*                |

- **FR-EVENT-1.** Reading and writing ICS must follow the table in both
  directions.
- **FR-EVENT-2.** A field must be absent when its property is absent. Defaults
  of the RFC, such as `TRANSP:OPAQUE`, must not be filled in.
- **FR-EVENT-3.** An empty value must be kept: `SUMMARY:` gives `''`.
- **FR-EVENT-4.** `TRANSP:TRANSPARENT` must give `true` and `TRANSP:OPAQUE`
  must give `false`, and the writer must do the reverse.
- **FR-EVENT-5.** Values of `STATUS` and `TRANSP` must be read without case
  and kept in upper case.
- **FR-EVENT-6.** An empty array and an empty `params` in the data must mean the
  same as an absent field.

`CLASS`, `PRIORITY`, `GEO`, `ATTACH`, `COMMENT`, `CONTACT`, `RELATED-TO`,
`RESOURCES`, `CREATED`, `LAST-MODIFIED`, `REQUEST-STATUS`, and `COLOR`, `IMAGE`
and `CONFERENCE` of [RFC 7986](https://www.rfc-editor.org/rfc/rfc7986) have no
field. They are in `extra`. `CREATED` and `LAST-MODIFIED` must be in UTC, see
[FR-ICS-87](ics.md#dates-and-invalid-values).

## Validation

The constructor, the readers and the writers use the same rules. The
constructor throws. What the ICS reader does with a wrong property is in
[ics.md](ics.md#dates-and-invalid-values).

- **FR-EVENT-7.** An event without `uid` must be thrown as `MISSING_PROPERTY`.
  An event without `start` must be thrown so by `Calendar` and by the ICS and
  jCal readers and writers, unless `method` of the calendar is `REPLY`, `CANCEL`, `REFRESH` or `DECLINECOUNTER`. The constructor of `CalendarEvent` must accept it.
- **FR-EVENT-57.** An event with `rule` and without `start` must be thrown as
  `MISSING_PROPERTY` (section 3.8.2.4).
- **FR-EVENT-8.** An event without `stamp` must be accepted by the
  constructor. The ICS reader must report `MISSING_PROPERTY`, and the ICS and
  jCal writers must throw it.
- **FR-EVENT-9.** A field with a wrong JavaScript type and an unknown field in
  the data of the constructor must be thrown as `TypeError`. Every other wrong
  value must be thrown as `INVALID_VALUE`.
- **FR-EVENT-10.** `uid` must not be empty.
- **FR-EVENT-11.** `stamp` must have the kind `utc` (section 3.8.7.2).
- **FR-EVENT-12.** `status` must be `TENTATIVE`, `CONFIRMED` or `CANCELLED`
  (section 3.8.1.11).
- **FR-EVENT-13.** `sequence` must be an integer from 0 to 2 147 483 647.
- **FR-EVENT-14.** `url` and every `address` must be a URI that starts with a
  scheme and `:`. `marcus@metarhia.com` without `mailto:` is invalid.
- **FR-EVENT-15.** The constructor must copy the data. A later change of the
  argument must not change the event.

Section 3.6.1 allows an event without `DTSTART` in a calendar with any `METHOD`.
Of the supported methods, RFC 5546 makes it optional only in `REPLY` and
`CANCEL` (its sections 3.2.3 and 3.2.5).

The generator of a `uid` is the application. RFC 7986, section 5.3, recommends
a random UUID and forbids names of hosts and users in it.

### Date-time records

- **FR-EVENT-16.** `value` must have the exact form of its `kind` from
  [ADR-6](../adr/006-date-time.md) and name a date and a time that exist in
  the calendar.
- **FR-EVENT-17.** `zone` must be `''` for `date` and `floating`, `UTC` for
  `utc`, and not empty for `zoned`.
- **FR-EVENT-18.** An unknown zone name must be accepted by the constructor, the
  readers and own JSON. The ICS and jCal writers throw `UNKNOWN_ZONE`, see
  [time-zones.md](time-zones.md).

### End and duration

| `start` | `end`  | `duration` | Length of the event                          |
| ------- | ------ | ---------- | -------------------------------------------- |
| Any     | Given  | Absent     | From `start` to `end`, `end` is not included |
| Any     | Absent | Given      | `duration`                                   |
| `date`  | Absent | Absent     | One day                                      |
| Other   | Absent | Absent     | Zero                                         |

- **FR-EVENT-19.** The length must follow the table (section 3.6.1).
- **FR-EVENT-20.** `end` and `duration` together must be thrown as
  `INVALID_VALUE`.
- **FR-EVENT-21.** `end` must be a `date` if and only if `start` is a `date`
  (section 3.8.2.2).
- **FR-EVENT-22.** `end` must be `floating` if and only if `start` is
  `floating` (section 3.8.2.2). `utc` and `zoned` may be combined, and two
  `zoned` times may have different zones, as for a flight.
- **FR-EVENT-23.** When `start` and `end` have the same `kind` and `zone`,
  `end` must be later than `start` (section 3.8.2.2). An equal `end` must be
  thrown by the constructor too.
- **FR-EVENT-24.** When the kinds or zones differ, the constructor must accept
  the event without comparing the times, because that needs the zones of the
  calendar. The ICS and jCal writers and `occurrences` must throw
  `INVALID_VALUE` when the instant of `end` is not after that of `start`.
- **FR-EVENT-25.** `duration` must match `dur-value` of section 3.3.6 and be
  longer than zero (section 3.8.2.5). Years and months do not exist there.
- **FR-EVENT-26.** With a `date` start, `duration` must have only days or only
  weeks, such as `P2D` or `P1W` (section 3.6.1).
- **FR-EVENT-58.** `DTEND` equal to `DTSTART` must be left out by the reader and
  reported as `INVALID_VALUE`. The event then has the length of the table
  without `end`: one day for a `date`, zero for other kinds.
- **FR-EVENT-59.** Without `start` the rules that compare it with `end` and
  `duration` must not be applied.
- **FR-EVENT-27.** The form that was given must be kept. The writer must not
  replace `duration` by `end` or the reverse, and must not rewrite `PT60M` as
  `PT1H`.

### Periods

An item of `include` is a `DateTime` or a `TimePeriod`.

- **FR-EVENT-60.** `start` of a `TimePeriod` must not be a `date`.
- **FR-EVENT-61.** A `TimePeriod` must have exactly one of `end` and `duration`.
- **FR-EVENT-62.** `end` of a `TimePeriod` must have the `kind` and `zone` of
  its `start` and be later (section 3.3.9). ICS has one `TZID` for both.
- **FR-EVENT-63.** `duration` of a `TimePeriod` must follow FR-EVENT-25.

A `TimePeriod` that breaks a rule is `INVALID_VALUE`, thrown by the reader too.

## All-day events

An all-day event has a `start` of the kind `date`. `end` is the first day after
the event.

```text
DTSTART;VALUE=DATE:20260105
DTEND;VALUE=DATE:20260107
```

This event covers January 5 and 6:

```json
{
  "start": { "kind": "date", "value": "2026-01-05", "zone": "" },
  "end": { "kind": "date", "value": "2026-01-07", "zone": "" }
}
```

- **FR-EVENT-28.** A `date` must be written with `VALUE=DATE` and without
  `TZID`.
- **FR-EVENT-29.** Reading and writing an all-day event must give the same
  dates for every value of the `TZ` variable.

## Organizer and attendees

| Parameter  | Field    | Values                                               |
| ---------- | -------- | ---------------------------------------------------- |
| `CN`       | `name`   | Any text                                             |
| `ROLE`     | `role`   | The four values of the API type                      |
| `PARTSTAT` | `status` | The five values of the API type                      |
| `RSVP`     | `rsvp`   | `TRUE` and `FALSE`                                   |
| Any other  | `params` | Such as `CUTYPE`, `SENT-BY`, `DELEGATED-TO`, `EMAIL` |

- **FR-EVENT-30.** Each `ATTENDEE` line must give one item of `attendees`.
  Lines with the same address must not be merged.
- **FR-EVENT-31.** Parameters must follow the table. For `ORGANIZER` only `CN`
  has a field, and `ROLE`, `PARTSTAT` and `RSVP` must go to `params`.
- **FR-EVENT-32.** `ROLE`, `PARTSTAT` and `RSVP` must be read without case.
- **FR-EVENT-33.** A value that the field cannot hold must stay in `params`
  without a report, and the field must be absent. This is an unknown `ROLE` or
  `PARTSTAT`, which sections 3.2.12 and 3.2.16 allow, another word in `RSVP`,
  or several values, as in `CN=Aurelius,Marcus`.
- **FR-EVENT-34.** An absent parameter must give an absent field. The
  application applies the defaults of the RFC: `REQ-PARTICIPANT`,
  `NEEDS-ACTION` and `false`.
- **FR-EVENT-35.** A parameter that is present both in a field and in `params`
  must be thrown as `INVALID_VALUE`.
- **FR-EVENT-36.** `address` must be kept as it was given, including its case.

The input

```text
ATTENDEE;CN="Aurelius, Marcus";PARTSTAT=ACCEPTED;CUTYPE=INDIVIDUAL:mailto:
 marcus@metarhia.com
```

gives

```json
{
  "address": "mailto:marcus@metarhia.com",
  "name": "Aurelius, Marcus",
  "status": "ACCEPTED",
  "params": { "CUTYPE": ["INDIVIDUAL"] }
}
```

## Alarms

An alarm is data. The package reads and writes it, but never shows a message,
plays a sound or sends a mail.

| Property or parameter       | Field         | Note                                        |
| --------------------------- | ------------- | ------------------------------------------- |
| `ACTION`                    | `action`      | Upper case, any name                        |
| `TRIGGER`                   | `trigger`     | `string` for a duration, `DateTime` for UTC |
| `RELATED` parameter         | `related`     | `START` or `END`                            |
| `DESCRIPTION`               | `description` |                                             |
| Any other, such as `REPEAT` | `extra`       |                                             |
| Any other parameter         | `params`      | Of `ACTION`, `TRIGGER` and `DESCRIPTION`    |
| Nested component            | `components`  | As a tree                                   |

- **FR-EVENT-37.** Each `VALARM` of an event must give one item of `alarms`, in
  the order of the file, unless FR-EVENT-40 applies.
- **FR-EVENT-38.** A string `trigger` must be a duration by section 3.3.6. It
  may be negative or zero.
- **FR-EVENT-39.** A `DateTime` in `trigger` must have the kind `utc` and must
  not be combined with `related` (section 3.8.6.3).
- **FR-EVENT-40.** A `VALARM` without `ACTION` or `TRIGGER`, or with an invalid
  value of one of them, must be kept whole as a tree in `components` of the
  event. The reader must report `MISSING_PROPERTY` or `INVALID_VALUE`.
- **FR-EVENT-41.** A parameter of `ACTION`, `TRIGGER` or `DESCRIPTION` without a
  field must be kept in `params` of the alarm under the name of the property. A
  nested component must be kept in `components` of the alarm.
- **FR-EVENT-42.** The writer must throw `MISSING_PROPERTY` for a `VALARM`
  without `ACTION` or `TRIGGER`, for `DISPLAY` without a description, and for
  `EMAIL` without a description, `SUMMARY` or `ATTENDEE` (section 3.6.6).
- **FR-EVENT-43.** The writer must throw `MISSING_PROPERTY` for an alarm with
  only one of `DURATION` and `REPEAT` (section 3.6.6).

FR-EVENT-42 and FR-EVENT-43 cover trees in `components` too. The reader must
report the same problems.

## Unknown data

- **FR-EVENT-44.** A property without a field must be kept in `extra` with its
  name in upper case, its decoded parameters and its raw value, in the order
  of the file.
- **FR-EVENT-45.** A parameter that the model does not use must be kept in
  `params` under the name of its property: `SUMMARY;LANGUAGE=en:Call` gives
  `{ "SUMMARY": { "LANGUAGE": ["en"] } }`.
- **FR-EVENT-46.** `VALUE` of any field, `TZID` of a date-time field and
  `RELATED` of `TRIGGER` must not be in `params`. The constructor must throw
  `INVALID_VALUE` for them.
- **FR-EVENT-47.** Parameters of `ORGANIZER` and `ATTENDEE` must be only in
  `params` of the person. These keys in `params` of the event must be thrown as
  `INVALID_VALUE`.
- **FR-EVENT-48.** A `CATEGORIES`, `RDATE` or `EXDATE` line with a parameter
  other than `VALUE` and `TZID` must go whole to `extra`, without a report. Its
  values must not be in the field, but must be checked as if they were
  ([ADR-3](../adr/003-lossless.md)).
- **FR-EVENT-49.** The keys `CATEGORIES`, `RDATE` and `EXDATE` in `params` of an
  event must be thrown as `INVALID_VALUE`.
- **FR-EVENT-50.** Each value of `RDATE;VALUE=PERIOD` must give a `TimePeriod`
  in `include`, with `end` or with `duration` as in the file, and must be
  written back in the same form. It must not be reported.
- **FR-EVENT-51.** A key of `params` of an event, an alarm or a calendar whose
  property has no field, or whose field is absent, must be thrown as
  `INVALID_VALUE`. `VERSION` in `params` of a calendar is always allowed.
- **FR-EVENT-52.** The constructor must throw `INVALID_VALUE` for a name in
  `extra`, `params` or `components` that breaks
  [FR-ICS-16](ics.md#names-and-parameters) or is not in upper case, and for `CR`
  or `LF` in a raw `value`. Such data could add lines to the output.
- **FR-EVENT-64.** The constructors must throw `INVALID_VALUE` for a property
  with the name `BEGIN` or `END`, and for a component `VCALENDAR` inside
  `components` or `zones` at any depth.
- **FR-EVENT-65.** The constructor of `Calendar` must throw `INVALID_VALUE` for
  a `VEVENT` or a `VTIMEZONE` directly in `components`, because they belong to
  `events` and `zones`, and for an item of `zones` with a name other than
  `VTIMEZONE`.
- **FR-EVENT-66.** The constructors must throw `LIMIT_EXCEEDED` for components
  nested deeper than 100, counted as in [FR-ICS-34](ics.md#component-tree). The
  checks of a tree are recursive, and deeper data would end in a `RangeError` of
  the call stack.

Rules for `rule`, `include`, `exclude` and `recurrenceId` are in
[recurrence.md](recurrence.md).

## Event as a file

- **FR-EVENT-53.** `CalendarEvent.fromICS` must return the event of a calendar
  with exactly one `VEVENT`, and throw `EVENT_COUNT` for zero or several.
- **FR-EVENT-54.** `CalendarEvent.fromICS` must drop everything outside the
  `VEVENT`, including `METHOD` and `VTIMEZONE`, because an event does not hold
  them ([ADR-2](../adr/002-public-api.md)). `Calendar.fromICS` keeps it.
- **FR-EVENT-55.** `event.toICS()` must give the same text as
  `new Calendar({ events: [event.toJSON()] }).toICS()`: `VERSION`, the default
  `PRODID`, no `METHOD`, the needed time zones and the event.
- **FR-EVENT-56.** `event.toICS()` must throw `MISSING_PROPERTY` when `stamp` or
  `start` is absent.

An event in a zone that only its file defines, such as `FLE Standard Time`, has
to stay in its `Calendar`. Alone it can be read, but `event.toICS()` throws
`UNKNOWN_ZONE`.
