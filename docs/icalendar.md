# The iCalendar format

This is the research asked for in
[issue #2](https://github.com/metarhia/metacalendar/issues/2): a short guide to
the format with minimal examples. It describes the format, not this package,
which has [no code yet](../specs/plan.md).

**Still open.** The issue also asks to send a real event from Google Calendar
to another mail system and to study the attachment. That is not done. All
examples here are written by hand from the RFC texts. No file from Google,
Outlook or Apple was analysed. The task is in
[milestone M1](../specs/plan.md#m1-ics-core).

## Formats

| Format     | Standard | Media type                    | What it is for                                  |
| ---------- | -------- | ----------------------------- | ----------------------------------------------- |
| ICS        | RFC 5545 | `text/calendar`               | Files, mail invitations, exchange of calendars  |
| jCal       | RFC 7265 | `application/calendar+json`   | The same data as JSON, for exchange over HTTP   |
| xCal       | RFC 6321 | `application/calendar+xml`    | The same data as XML, for systems built on XML  |
| JSCalendar | RFC 8984 | `application/jscalendar+json` | Another data model in JSON, not a form of ICS   |
| Our JSON   | None     | None                          | Application code and exchange between our parts |

Other documents that matter:

- RFC 5546 (iTIP): how invitations, replies and cancellations work.
- RFC 6047 (iMIP): how to send them by mail.
- RFC 7986: newer properties, such as `COLOR`, `IMAGE` and `CONFERENCE`.

Issue #2 asks if formats other than JSON are needed. The answer is in
[ADR-4](../specs/adr/004-json.md) and [ADR-5](../specs/adr/005-xml.md): ICS for
exchange, our JSON for code, jCal as the standard JSON, no XML for now.

## One event in four forms

The event is one hour long. Its title is `Plan, budget`. The comma is there to
show escaping.

### ICS

```ics
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Metarhia//Example//EN
BEGIN:VEVENT
UID:5d2c1f0e-8a4b-4c7d-9e6f-0a1b2c3d4e5f
DTSTAMP:20260101T120000Z
DTSTART:20260105T070000Z
DTEND:20260105T080000Z
SUMMARY:Plan\, budget
END:VEVENT
END:VCALENDAR
```

Each line of a real file ends with `CRLF`. This page cannot show that.

This is close to the smallest valid calendar. RFC 5545 requires:

- `VERSION` and `PRODID` in the calendar, and at least one component;
- `UID` and `DTSTAMP` in the event;
- `DTSTART` in the event, if the calendar has no `METHOD`.

### jCal

A component is an array: name, properties, components. A property is an array:
name, parameters, value type, value. Names are in lower case. Dates have
separators. Nothing is escaped, except by the rules of JSON.

```json
[
  "vcalendar",
  [
    ["version", {}, "text", "2.0"],
    ["prodid", {}, "text", "-//Metarhia//Example//EN"]
  ],
  [
    [
      "vevent",
      [
        ["uid", {}, "text", "5d2c1f0e-8a4b-4c7d-9e6f-0a1b2c3d4e5f"],
        ["dtstamp", {}, "date-time", "2026-01-01T12:00:00Z"],
        ["dtstart", {}, "date-time", "2026-01-05T07:00:00Z"],
        ["dtend", {}, "date-time", "2026-01-05T08:00:00Z"],
        ["summary", {}, "text", "Plan, budget"]
      ],
      []
    ]
  ]
]
```

### xCal

Names are in lower case. The type of a value is an element.

```xml
<?xml version="1.0" encoding="utf-8"?>
<icalendar xmlns="urn:ietf:params:xml:ns:icalendar-2.0">
  <vcalendar>
    <properties>
      <version><text>2.0</text></version>
      <prodid><text>-//Metarhia//Example//EN</text></prodid>
    </properties>
    <components>
      <vevent>
        <properties>
          <uid><text>5d2c1f0e-8a4b-4c7d-9e6f-0a1b2c3d4e5f</text></uid>
          <dtstamp><date-time>2026-01-01T12:00:00Z</date-time></dtstamp>
          <dtstart><date-time>2026-01-05T07:00:00Z</date-time></dtstart>
          <dtend><date-time>2026-01-05T08:00:00Z</date-time></dtend>
          <summary><text>Plan, budget</text></summary>
        </properties>
      </vevent>
    </components>
  </vcalendar>
</icalendar>
```

### Our JSON

This is the planned shape from the [API](../specs/api/README.md). Fields have
names, so code can read `events[0].summary`. Here `version` is the version of
our JSON, not of iCalendar. The JSON of a single event is the object
inside `events` with a `version` of its own, see
[ADR-2](../specs/adr/002-public-api.md).

```json
{
  "version": 1,
  "product": "-//Metarhia//Example//EN",
  "events": [
    {
      "uid": "5d2c1f0e-8a4b-4c7d-9e6f-0a1b2c3d4e5f",
      "stamp": { "kind": "utc", "value": "2026-01-01T12:00:00", "zone": "UTC" },
      "start": { "kind": "utc", "value": "2026-01-05T07:00:00", "zone": "UTC" },
      "end": { "kind": "utc", "value": "2026-01-05T08:00:00", "zone": "UTC" },
      "summary": "Plan, budget"
    }
  ]
}
```

## Structure

A calendar is a tree of components. A component starts with `BEGIN:NAME` and
ends with `END:NAME`. It has properties, and may have other components.

| Component   | What it is                                         |
| ----------- | -------------------------------------------------- |
| `VCALENDAR` | The root                                           |
| `VEVENT`    | An event                                           |
| `VTODO`     | A task                                             |
| `VJOURNAL`  | A note for a date                                  |
| `VFREEBUSY` | Busy time without details                          |
| `VTIMEZONE` | Rules of a time zone, in `STANDARD` and `DAYLIGHT` |
| `VALARM`    | A reminder, inside `VEVENT` or `VTODO`             |

Common properties of an event:

| Property              | Meaning                                                                           |
| --------------------- | --------------------------------------------------------------------------------- |
| `UID`                 | Identifier of the event, the same in all its versions                             |
| `DTSTAMP`             | With `METHOD`: when the message was made. Without: when the data was last revised |
| `DTSTART`             | Start                                                                             |
| `DTEND` or `DURATION` | End or length, never both                                                         |
| `SUMMARY`             | Title                                                                             |
| `DESCRIPTION`         | Longer text                                                                       |
| `LOCATION`            | Place                                                                             |
| `STATUS`              | `TENTATIVE`, `CONFIRMED` or `CANCELLED`                                           |
| `TRANSP`              | `TRANSPARENT` if the event does not make a person busy                            |
| `SEQUENCE`            | Number of the revision, from 0                                                    |

Names that start with `X-` are extensions. A program that does not know a
property has to ignore it, not fail. A good program also keeps it, see
[ADR-3](../specs/adr/003-lossless.md).

## Content lines

```ics
ATTENDEE;CN="Aurelius, Marcus";RSVP=TRUE:mailto:marcus@example.com
```

- The name is `ATTENDEE`.
- Parameters follow. Each one starts with `;`.
- The value starts after the first `:` that is not inside double quotes. Other
  `:` characters belong to the value.
- A parameter value with `:`, `;` or `,` must be in double quotes. It cannot
  contain a double quote itself.
- A parameter may have several values: `MEMBER="mailto:a@x.y","mailto:b@x.y"`.
- Names of properties, parameters and components are not case-sensitive.

Some properties may repeat. An event has one `ATTENDEE` line for each person.

## Folding

A line should not be longer than 75 octets, without the line break. A longer
line is split: `CRLF` and one space or tab go into any place between two
characters.

```ics
DESCRIPTION:This is a lo
 ng description
  that exists on a long line.
```

To read it, remove each `CRLF` together with the one space or tab after it.
Nothing is added instead. The third line has two spaces, so one of them stays
in the text: `This is a long description that exists on a long line.`

- The limit is in octets of UTF-8. The letter `я` takes two.
- Unfold first, then look for `:` and `;`. A fold may be in the middle of a
  name or a parameter.

## Value types

The type depends on the property. The `VALUE` parameter can choose another
type that the property allows, for example `DTSTART;VALUE=DATE:20260105`. The
type cannot be guessed from the characters of the value.

| Type                          | Example                     | Notes                              |
| ----------------------------- | --------------------------- | ---------------------------------- |
| `TEXT`                        | `Plan\, budget`             | The only type with `\` escapes     |
| `DATE`                        | `20260105`                  |                                    |
| `DATE-TIME`                   | `20260105T070000Z`          | Three forms, see below             |
| `DURATION`                    | `PT1H30M`, `-PT15M`, `P1W`  | No months and years                |
| `PERIOD`                      | `20260105T070000Z/PT1H`     | Start and end, or start and length |
| `RECUR`                       | `FREQ=WEEKLY;BYDAY=MO`      | See [recurrence](#recurrence)      |
| `CAL-ADDRESS`                 | `mailto:marcus@example.com` | A URI                              |
| `URI`                         | `https://example.com/a?b=1` | Not escaped                        |
| `UTC-OFFSET`                  | `+0200`                     |                                    |
| `INTEGER`, `FLOAT`, `BOOLEAN` | `5`, `1.5`, `TRUE`          |                                    |
| `BINARY`                      | Base64                      | With `ENCODING=BASE64`             |

`TIME` exists too, but no standard property has it as the default type.

Escapes in `TEXT`:

| Character  | In ICS                   |
| ---------- | ------------------------ |
| `\`        | `\\`                     |
| `;`        | `\;`                     |
| `,`        | `\,`                     |
| Line break | `\n` or `\N`             |
| `:`        | `:`, must not be escaped |

In a property with a list, such as `CATEGORIES:Work,Plan\, budget`, a plain
comma separates values. This line has two values: `Work` and `Plan, budget`.

## Times

| Form      | Example                                    | Meaning                     |
| --------- | ------------------------------------------ | --------------------------- |
| Date      | `DTSTART;VALUE=DATE:20260105`              | A whole day, without a zone |
| Floating  | `DTSTART:20260105T090000`                  | 9:00 wherever the reader is |
| UTC       | `DTSTART:20260105T070000Z`                 | One instant                 |
| With zone | `DTSTART;TZID=Europe/Kyiv:20260105T090000` | 9:00 in Kyiv                |

- `DTEND` is not included. A whole-day event on January 5 ends on January 6.
- Without `DTEND` and `DURATION`, a date event lasts one day, and an event with
  a time has no length.
- `DTEND` has the same value type as `DTSTART`.
- An offset such as `20260105T090000+0200` is not allowed.
- Each `TZID` needs a `VTIMEZONE` with the same name in the same calendar. The
  name itself has no meaning in RFC 5545. It is often an IANA name, but it does
  not have to be. See [ADR-7](../specs/adr/007-time-zones.md).
- When clocks go back, a local time happens twice. The first one is meant.
- When clocks go forward, a local time may not exist. It is read with the
  offset before the change.

How the package should store these forms is in
[ADR-6](../specs/adr/006-date-time.md).

## Recurrence

One event with a rule describes many occurrences:

```ics
DTSTART;TZID=Europe/Kyiv:20260105T090000
RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4
EXDATE;TZID=Europe/Kyiv:20260119T090000
```

The rule gives January 5, 12, 19 and 26. `EXDATE` removes January 19. Three
occurrences stay: `COUNT` is applied before `EXDATE`.

- `RRULE` is the rule. `RDATE` adds dates. `EXDATE` removes dates.
- `DTSTART` is the first occurrence and is counted by `COUNT`. It should match
  the rule. If it does not, the result is undefined.
- `UNTIL` is included. If `DTSTART` is in UTC or has a zone, `UNTIL` must be in
  UTC. `UNTIL` and `COUNT` exclude each other.
- Without `UNTIL` and `COUNT` the rule never ends.
- A date that does not exist, such as February 30, is skipped. It is not moved.
- To keep 9:00 after the clocks change, `DTSTART` has to have a zone. In UTC
  the local time moves by an hour.

A changed occurrence is a separate `VEVENT` with the same `UID` and with
`RECURRENCE-ID`. That is the start the occurrence had by the rule, not the new
start:

```ics
RECURRENCE-ID;TZID=Europe/Kyiv:20260112T090000
DTSTART;TZID=Europe/Kyiv:20260112T140000
```

## Invitations

An invitation is a calendar with a `METHOD` (RFC 5546):

```ics
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Metarhia//Example//EN
METHOD:REQUEST
BEGIN:VEVENT
UID:5d2c1f0e-8a4b-4c7d-9e6f-0a1b2c3d4e5f
DTSTAMP:20260101T120000Z
DTSTART:20260105T070000Z
DTEND:20260105T080000Z
SEQUENCE:0
SUMMARY:Plan\, budget
ORGANIZER:mailto:marcus@example.com
ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:lucius@example.com
END:VEVENT
END:VCALENDAR
```

| `METHOD`  | From      | To        | Meaning                       |
| --------- | --------- | --------- | ----------------------------- |
| `REQUEST` | Organizer | Attendees | Invite, or change the event   |
| `REPLY`   | Attendee  | Organizer | Accept, decline, or tentative |
| `CANCEL`  | Organizer | Attendees | Cancel all or a part          |

RFC 5546 has five more methods: `PUBLISH`, `ADD`, `REFRESH`, `COUNTER` and
`DECLINECOUNTER`.

- A `REPLY` has exactly one `ATTENDEE`: the one who replies, with the answer in
  `PARTSTAT`. It may have no `DTSTART`.
- Messages come in any order. For one `UID` and `RECURRENCE-ID`, a higher
  `SEQUENCE` is newer. If
  they are equal, a later `DTSTAMP` is newer.
- In a mail, the part is `text/calendar`. It must have the parameter `method`
  with the same value as `METHOD`. With characters outside ASCII it must also
  have `charset=UTF-8`:

  ```http
  Content-Type: text/calendar; method=REQUEST; charset=UTF-8
  ```

- Anybody can write any address into `ORGANIZER`. Check the sender of the mail
  before a message changes a calendar.

What the package should do with messages is in
[ADR-11](../specs/adr/011-scheduling.md).

## Traps

| Trap                                            | What goes wrong                                        |
| ----------------------------------------------- | ------------------------------------------------------ |
| Split a line by every `:`                       | `URL` and `mailto:` values are cut                     |
| Look for `:` without looking at quotes          | `CN="Team: A"` breaks the line                         |
| Parse before unfolding                          | A part of a value looks like a new property            |
| Add a space when unfolding                      | Words get spaces inside                                |
| Fold by characters, not octets                  | Lines are too long, or a character is cut in two       |
| Unescape by several replacements in a row       | `\\n` is a backslash and `n`, but becomes a line break |
| Guess the type from the value                   | Text with `;` looks like a list                        |
| Keep one value for each name                    | Only the last attendee is left                         |
| Write a line break as it is                     | Text from a user becomes a new property                |
| Treat `DTEND` as the last day                   | A whole-day event is one day longer                    |
| Convert a zoned time to UTC and store only that | A recurring event moves when the clocks change         |
| Expand a rule without a limit                   | The program does not stop                              |
| Drop unknown properties                         | The event is damaged when it is sent back              |

The [notes on the prototype](prototype-review.md) show many of these with input
and output. The rules for our reader and writer are in
[ics.md](../specs/features/ics.md) and
[ADR-9](../specs/adr/009-tolerance.md).
