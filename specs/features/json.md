# JSON

Two formats with different purposes, see [ADR-4](../adr/004-json.md):

| Name   | Standard                                           | Use                                    |
| ------ | -------------------------------------------------- | -------------------------------------- |
| `json` | Our own, the types of the [API](../api/README.md)  | Storage and exchange between our parts |
| `jcal` | [RFC 7265](https://www.rfc-editor.org/rfc/rfc7265) | Exchange with other software           |

Fields of an event are in [events.md](events.md), error codes are in
[errors.md](../api/errors.md). `line` of every error on this page is 0.

## Own format

The root is a `CalendarData` object with `version`. This is a complete example,
a weekly meeting in Kyiv with one cancelled date:

```json
{
  "version": 1,
  "product": "-//Metarhia//metacalendar//EN",
  "events": [
    {
      "uid": "5fc53010-1267-4f8e-bc28-1d7ae55a7c99",
      "start": {
        "kind": "zoned",
        "value": "2026-01-05T09:00:00",
        "zone": "Europe/Kyiv"
      },
      "duration": "PT45M",
      "stamp": { "kind": "utc", "value": "2025-12-25T10:00:00", "zone": "UTC" },
      "summary": "Weekly planning",
      "description": "Agenda:\n1. Plan, 2. Risks",
      "location": "Room 5",
      "status": "CONFIRMED",
      "transparent": false,
      "sequence": 2,
      "categories": ["Work", "Planning"],
      "organizer": {
        "address": "mailto:marcus@metarhia.com",
        "name": "Marcus Aurelius"
      },
      "attendees": [
        {
          "address": "mailto:marcus@metarhia.com",
          "name": "Marcus Aurelius",
          "role": "CHAIR",
          "status": "ACCEPTED"
        },
        {
          "address": "mailto:lucius@metarhia.com",
          "name": "Verus, Lucius",
          "params": { "CUTYPE": ["INDIVIDUAL"] },
          "role": "REQ-PARTICIPANT",
          "status": "NEEDS-ACTION",
          "rsvp": true
        }
      ],
      "alarms": [
        {
          "action": "DISPLAY",
          "trigger": "-PT15M",
          "description": "Weekly planning"
        }
      ],
      "rule": {
        "freq": "WEEKLY",
        "until": {
          "kind": "utc",
          "value": "2026-03-30T06:00:00",
          "zone": "UTC"
        },
        "byDay": ["MO"]
      },
      "exclude": [
        {
          "kind": "zoned",
          "value": "2026-01-19T09:00:00",
          "zone": "Europe/Kyiv"
        }
      ],
      "params": { "SUMMARY": { "LANGUAGE": ["en"] } },
      "extra": [
        { "name": "CLASS", "params": {}, "value": "PRIVATE" },
        { "name": "X-ROOM-NOTE", "params": {}, "value": "Projector\\, board" }
      ]
    }
  ]
}
```

The event in ICS, without the time zone:

```text
BEGIN:VEVENT
UID:5fc53010-1267-4f8e-bc28-1d7ae55a7c99
DTSTAMP:20251225T100000Z
DTSTART;TZID=Europe/Kyiv:20260105T090000
DURATION:PT45M
RRULE:FREQ=WEEKLY;UNTIL=20260330T060000Z;BYDAY=MO
EXDATE;TZID=Europe/Kyiv:20260119T090000
SEQUENCE:2
STATUS:CONFIRMED
TRANSP:OPAQUE
SUMMARY;LANGUAGE=en:Weekly planning
DESCRIPTION:Agenda:\n1. Plan\, 2. Risks
LOCATION:Room 5
CATEGORIES:Work,Planning
ORGANIZER;CN=Marcus Aurelius:mailto:marcus@metarhia.com
ATTENDEE;CN=Marcus Aurelius;ROLE=CHAIR;PARTSTAT=ACCEPTED:mailto:marcus@meta
 rhia.com
ATTENDEE;CN="Verus, Lucius";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP
 =TRUE;CUTYPE=INDIVIDUAL:mailto:lucius@metarhia.com
CLASS:PRIVATE
X-ROOM-NOTE:Projector\, board
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:-PT15M
DESCRIPTION:Weekly planning
END:VALARM
END:VEVENT
```

`description` is plain text. `value` in `extra` is the raw text of ICS, so it
still has the backslash.

### Writing

- **FR-JSON-1.** `calendar.toJSON()` and `event.toJSON()` must return new plain
  objects of the types `CalendarData` and `EventData`. A change of the result
  must not change the source.
- **FR-JSON-2.** `serializer.json(calendar)` must return the same string as
  `JSON.stringify(calendar)`.
- **FR-JSON-3.** `calendar.toJSON()` must always have `version` equal to 1, as
  the first key. So must `event.toJSON()`. The events
  inside a calendar must not have it, because the version of the calendar is
  theirs too; there `version` equal to 1 is accepted and dropped.
- **FR-JSON-4.** Keys must be in the order of the API types.
- **FR-JSON-5.** An absent field must be omitted. `null`, `undefined`, and
  optional arrays and `params` that are empty must not be written.
- **FR-JSON-6.** `false`, `0` and `''` must be written, because they are not
  the same as absence.
- **FR-JSON-7.** A date-time must be an object with `kind`, `value` and `zone`,
  all three always present.
- **FR-JSON-8.** `Property` and `Component` must always have all their fields,
  with an empty object or array when there is nothing inside.
- **FR-JSON-9.** The own format must accept an event without `stamp`, an event
  in an unknown zone, and a calendar without `product` or without events. No
  default may be added.
- **FR-JSON-49.** A `TimePeriod` in `include` must be an object with `start` and
  either `end` or `duration`. An item with the key `kind` is a `DateTime`.

### Reading

- **FR-JSON-10.** `parser.json` must accept an object with `version` equal to
  the number 1. Any other or absent `version` must be thrown as
  `INVALID_FORMAT`.
- **FR-JSON-11.** `CalendarEvent.fromJSON` must read the JSON of one event:
  `EventData` with `version` by the rule of FR-JSON-10. The JSON of a calendar must be thrown as
  `INVALID_FORMAT`, because its keys are unknown there.
- **FR-JSON-12.** Text that is not JSON, a root that is not an object, and a
  value of a wrong JSON type, `null` included, must be thrown as
  `INVALID_FORMAT`.
- **FR-JSON-13.** A value of the right type that breaks a rule of
  [events.md](events.md#validation) must be thrown with the code of that rule.
- **FR-JSON-14.** There are no tolerated deviations in this format: `strict`
  must not change the result, and `onProblem` must not be called.
- **FR-JSON-15.** `limits.length` must be checked before `JSON.parse`.
  `limits.depth` and `limits.components` must count calendars, events, alarms,
  zones and components as in [ics.md](ics.md#component-tree).
- **FR-JSON-16.** `CalendarEvent.fromJSON(JSON.stringify(event))` and
  `Calendar.fromJSON(JSON.stringify(calendar))` must give an equal object.

### Versions and unknown keys

- **FR-JSON-17.** An unknown key in any object with a fixed set of fields must
  be thrown as `INVALID_FORMAT`. Dropping it in silence would lose data.
- **FR-JSON-51.** A reader must accept every `version` from 1 to its own and
  return data of the newest shape. Writers must write only the newest `version`.
- **FR-JSON-52.** Data written by a released version must be read by every later
  release. `test/fixtures/json/` keeps one sample of each release that changed
  the shape; each must be read and give an equal `toJSON()`, apart from
  `version`.

The number in `version` grows when an old reader would misunderstand the data,
for example when a field changes its type. A new optional field does not change
it. An old reader refuses text with the new field by FR-JSON-17, so readers have
to be updated before writers. Applications keep their own data in `extra` as
`X-` properties.

### Safety

- **FR-JSON-18.** Keys of `params` must match the grammar of names
  [FR-ICS-16](ics.md#names-and-parameters) and be in upper case, otherwise
  `INVALID_VALUE` must be thrown. This refuses `__proto__` and `constructor`.
- **FR-JSON-19.** The key `__proto__` anywhere else must be thrown as an
  unknown key by FR-JSON-17.
- **FR-JSON-20.** No input may change `Object.prototype` or the prototype of a
  returned object. Every `params` object must be created without a prototype,
  also in the result of `toJSON()`. Fields must be read only when they are own
  properties.
- **FR-JSON-21.** A message of an error must not contain a part of the input,
  also when the cause is an error of `JSON.parse`.
- **FR-JSON-22.** Raw values with `CR` or `LF` must be refused by
  [FR-EVENT-52](events.md#unknown-data), so JSON cannot add lines to ICS.

## jCal

jCal has no field names of ours. It is a direct image of the component tree in
nested arrays. The media type is `application/calendar+json`. Section numbers
below are sections of RFC 7265.

### Structure

```text
component: [name, [property, ...], [component, ...]]
property:  [name, { parameter: value }, type, value, ...]
```

- **FR-JSON-23.** Names of components, properties, parameters and types must be
  written in lower case (sections 3.3, 3.4, 3.5). They must be read without
  case.
- **FR-JSON-24.** The root must be one array that starts with `"vcalendar"`.
  Any other name must be thrown as `NO_CALENDAR`.
- **FR-JSON-25.** An array of calendars (section 3.2) must be read when it has
  one calendar. An empty one must be thrown as `NO_CALENDAR`, a longer one as
  `MULTIPLE_CALENDARS`.
- **FR-JSON-26.** A component that is not an array of three items, a property
  with fewer than four items, and an item of a wrong JSON type must be thrown as
  `INVALID_FORMAT`. One exception: a `period` given as one string with `/`, such
  as `"2006-01-02T15:00:00/PT2H"`, must be read. Section 3.6.9 has an array, but
  the example B.2 of the same RFC has a string. The writer must always write a
  valid period as an array.
- **FR-JSON-27.** Properties and components must be written in the
  [order of ICS](ics.md#order).
- **FR-JSON-28.** `VERSION`, `PRODID`, `DTSTAMP` and time zones must be written,
  and missing or repeated properties and unknown zones refused, exactly as the
  ICS writer does.

### Parameters

- **FR-JSON-29.** One value must be written as a string and several values as
  an array of strings (section 3.5.2). Both forms must be read.
- **FR-JSON-30.** Parameter values must be written without quotes and without
  caret encoding (sections 3.1 and 3.5.2).
- **FR-JSON-31.** `VALUE` must not be in the parameters (section 3.5.1). A key
  `value` in the input must be thrown as `INVALID_FORMAT`.
- **FR-JSON-32.** The type must be the one of `VALUE`, else the default type of
  the property from [ics.md](ics.md#types), else `unknown` (section 3.5.1).
- **FR-JSON-33.** On reading, a type that is neither `unknown` nor the default
  one must become the parameter `VALUE` of a raw property. `unknown` must
  add no `VALUE` (section 5.2).

`REFRESH-INTERVAL`, `SOURCE`, `IMAGE` and `CONFERENCE` have no default type, so
FR-JSON-33 always restores their `VALUE`.

### Values

| Type          | In ICS                            | In jCal                                                   | Section |
| ------------- | --------------------------------- | --------------------------------------------------------- | ------- |
| `text`        | `Plan\, risks`                    | `"Plan, risks"`                                           | 3.6.11  |
| `date`        | `20260105`                        | `"2026-01-05"`                                            | 3.6.4   |
| `date-time`   | `20260105T070000Z`                | `"2026-01-05T07:00:00Z"`                                  | 3.6.5   |
| `time`        | `123000`                          | `"12:30:00"`                                              | 3.6.12  |
| `duration`    | `PT45M`                           | `"PT45M"`                                                 | 3.6.6   |
| `period`      | `20260105T070000Z/PT1H`           | `["2026-01-05T07:00:00Z", "PT1H"]`                        | 3.6.9   |
| `recur`       | `FREQ=WEEKLY;COUNT=5;BYDAY=MO,WE` | `{ "freq": "WEEKLY", "count": 5, "byday": ["MO", "WE"] }` | 3.6.10  |
| `utc-offset`  | `+0200`                           | `"+02:00"`                                                | 3.6.14  |
| `boolean`     | `TRUE`                            | `true`                                                    | 3.6.2   |
| `integer`     | `5`                               | `5`                                                       | 3.6.8   |
| `float`       | `50.45`                           | `50.45`                                                   | 3.6.7   |
| `uri`         | The same text                     | A string                                                  | 3.6.13  |
| `cal-address` | The same text                     | A string                                                  | 3.6.3   |
| `binary`      | Base64                            | The same Base64 string                                    | 3.6.1   |
| `unknown`     | The raw text                      | The raw text as a string                                  | 5       |

- **FR-JSON-34.** Values must be converted as the table says, in both
  directions, also for properties in `extra` and in trees.
- **FR-JSON-35.** `CATEGORIES`, `RESOURCES`, `EXDATE`, `RDATE` and `FREEBUSY`
  must give one item of the property array for each value (section 3.4).
- **FR-JSON-36.** `GEO` must be one array of two numbers, and `REQUEST-STATUS`
  one array of two or three strings (section 3.4.1).
- **FR-JSON-37.** The zone of a `date-time` must be the parameter `tzid`, and
  the value must have no suffix. A `utc` value must end with `Z` and have no
  `tzid`.
- **FR-JSON-38.** In `recur` a part with one value must be written without an
  array. Both forms must be read (section 3.6.10). `until` must have the form of
  `date` or `date-time`.
- **FR-JSON-39.** A property with an unknown default type and without `VALUE`
  must have the type `unknown` and its raw text unchanged (section 5.1).
- **FR-JSON-40.** A property with a type outside the table, such as
  `VALUE=X-SIZE`, must have this type in lower case and its raw text as a
  string.
- **FR-JSON-41.** `ENCODING=BASE64` with a type other than `BINARY` must be
  removed and the value decoded (section 3.1). With `BINARY` both stay.
- **FR-JSON-42.** Numbers must be written to ICS without an exponent. An
  `integer` with a fraction must be an invalid value.
- **FR-JSON-43.** After the conversion to raw properties the rules of
  [ics.md](ics.md) must apply: an invalid value is reported or thrown by
  FR-ICS-52, and a missing `DTSTAMP` is reported. The basic form of ICS, such as
  `"20260106T000000Z"` in place of `"2026-01-06T00:00:00Z"`, must be thrown as
  `INVALID_VALUE` for every property, also in `extra` and in trees, and in
  `until` of a rule. It is right in ICS and wrong in jCal, so the rules of ICS
  would not find it.
- **FR-JSON-50.** A raw value in `extra` or in a tree that does not match its
  type must be written as one string with the raw text. The type must be
  `unknown` when it is the default type of the property, and the type of `VALUE`
  otherwise: `DUE:tomorrow` gives `["due", {}, "unknown", "tomorrow"]`, and
  `X-A;VALUE=INTEGER:many` gives `["x-a", {}, "integer", "many"]`. The reader
  must restore the raw text, except for the forms of FR-JSON-47.
- **FR-JSON-44.** The limits of `ReadOptions` must work for jCal as in
  FR-JSON-15.

An unknown property may have a separator that jCal does not know about:
`X-PAIR;VALUE=TEXT:a;b` is two parts, not the text `a;b`. RFC 7265 does not
cover this, so there is a rule of our own.

- **FR-JSON-45.** In a `TEXT` value of a property without a known type, each
  part after a plain `,` must be a separate item, and parts after a plain `;`
  must be an inner array, as in `REQUEST-STATUS`. The reader must restore the
  separators.

### Example

```json
[
  "vcalendar",
  [
    ["version", {}, "text", "2.0"],
    ["prodid", {}, "text", "-//Metarhia//metacalendar//EN"]
  ],
  [
    [
      "vevent",
      [
        ["uid", {}, "text", "5fc53010-1267-4f8e-bc28-1d7ae55a7c99"],
        ["dtstamp", {}, "date-time", "2025-12-25T10:00:00Z"],
        ["dtstart", {}, "date", "2026-01-05"],
        ["dtend", {}, "date", "2026-01-07"],
        ["rrule", {}, "recur", { "freq": "YEARLY", "count": 5 }],
        ["summary", { "language": "en" }, "text", "Team days, winter"],
        ["categories", {}, "text", "Work", "Travel"],
        [
          "attendee",
          { "cn": "Verus, Lucius", "partstat": "ACCEPTED" },
          "cal-address",
          "mailto:lucius@metarhia.com"
        ],
        ["geo", {}, "float", [50.45, 30.52]],
        ["x-room-note", {}, "unknown", "Projector\\, board"]
      ],
      []
    ]
  ]
]
```

### Round trip

- **FR-JSON-46.** A calendar that the ICS writer accepts must be equal after
  `parser.jcal(serializer.jcal(calendar))`, compared by `toJSON()`, with the
  exceptions of FR-JSON-47.
- **FR-JSON-47.** Only these things may change on the way through jCal:
  - a time zone or a default `PRODID` that the writer adds;
  - the form of a number: `+5` becomes `5`, `1.0` becomes `1`, and a `FLOAT`
    keeps only the digits that a JavaScript number can hold;
  - the encoding of FR-JSON-41;
  - the case of type names, of `TRUE` and `FALSE`, and of the names of rule
    parts;
  - a `VALUE` equal to the default type, and `VALUE=UNKNOWN`, which are left
    out;
  - equivalent escapes, such as `\N` and `\n`, or `\x` and `\\x`;
  - a raw value that has the jCal form under an explicit `VALUE`, which gets the
    form of ICS: `X-A;VALUE=DATE:2026-01-05` becomes `X-A;VALUE=DATE:20260105`.
    The same applies to `DATE-TIME`, `TIME`, `UTC-OFFSET` and `PERIOD`.
- **FR-JSON-48.** ICS that is read without a report and converted to jCal and
  back must give the same dates, texts, parameters and order of repeated
  properties as the source. Excepted are the case changed by FR-EVENT-5,
  FR-EVENT-32, FR-ICS-61 and the field `action` of an alarm, the second 60 of
  FR-ICS-54, and what FR-JSON-47 allows.
