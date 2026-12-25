# ICS

Reading and writing of iCalendar text,
[RFC 5545](https://www.rfc-editor.org/rfc/rfc5545).
Section numbers without a document name are sections of this RFC. The fields of
an event are in [events.md](events.md), error codes are in
[errors.md](../api/errors.md). The rule behind the page is
[ADR-9](../adr/009-tolerance.md): the reader is tolerant, the writer is strict.

"Reported" means a call of `onProblem`, or an exception with `strict: true`.
"Thrown" means an exception in both modes.

## Input

- **FR-ICS-1.** `parser.ics` must check `limits.length` before any other work
  and throw `LIMIT_EXCEEDED` when the text is longer.
- **FR-ICS-2.** One byte order mark U+FEFF at the start of the text must be
  skipped without a report.
- **FR-ICS-3.** Text whose first content line is not `BEGIN:VCALENDAR`,
  including empty text and an HTML page, must be thrown as `NO_CALENDAR`. This
  must be checked before any problem of a line is reported, so such text gives
  `NO_CALENDAR` with `strict: true` too.
- **FR-ICS-4.** A second `BEGIN:VCALENDAR`, after the first calendar or inside
  it, must be thrown as `MULTIPLE_CALENDARS`.
- **FR-ICS-5.** `onProblem` must be called synchronously, in the order in which
  the problems are found. A problem of an absent property comes at the `END` of
  its component, and that of `DTSTART` at the end of the calendar.
  Problems of the values of an event are found when its `END` is read, so they
  come before the problems of later lines. Problems of the properties of the
  calendar come last. An exception
  from `onProblem` must reach the caller of the parser.
- **FR-ICS-6.** With `strict: true` the first problem must be thrown and
  `onProblem` must not be called.

The input is a string, so the caller decodes UTF-8 (section 3.1.4). Some old
programs fold in the middle of a UTF-8 sequence, and section 3.1 asks a reader
to restore it. That is possible only on bytes, before decoding. A caller that
meets such files must unfold the bytes first.

## Lines

A content line is one property. It may take several physical lines.

- **FR-ICS-7.** `CRLF` must end a physical line (section 3.1).
- **FR-ICS-8.** `LF` without `CR` must end a physical line too. It must be
  reported as `LINE_ENDING` once per text, for the first such line.
- **FR-ICS-9.** Text that ends without a line break must be read, and the last
  line must count as a line with a wrong ending for FR-ICS-8.
- **FR-ICS-10.** `CR` without `LF` must be thrown as `INVALID_LINE`.
- **FR-ICS-11.** Unfolding must remove a line break together with exactly one
  space or tab after it (section 3.1). Further spaces belong to the value.
- **FR-ICS-12.** Unfolding must happen before a line is split into its parts.
  A fold may be inside a name, a parameter or an escape sequence.
- **FR-ICS-13.** A physical line longer than 75 octets in UTF-8, without the
  line break and with the leading space, must be reported as `LINE_LENGTH`.
- **FR-ICS-14.** An empty content line must be skipped and reported as
  `BLANK_LINE`.
- **FR-ICS-15.** `line` of an error must be the first physical line of the
  content line, also when the reason is in a later physical line.

This text is one line `DESCRIPTION:This is a long description`:

```text
DESCRIPTION:This is a lo
 ng description
```

## Names and parameters

```text
name *(";" param-name "=" param-value *("," param-value)) ":" value
```

- **FR-ICS-16.** A name of a property, parameter or component must have only
  ASCII letters, digits and `-`. Any other name must be thrown as
  `INVALID_LINE`.
- **FR-ICS-17.** Names must be compared without case and kept in upper case
  (section 3.1).
- **FR-ICS-18.** The value must start after the first `:` that is outside
  double quotes. A `:` or `;` in the value must not change the parameters.
- **FR-ICS-19.** A line without such a `:` must be thrown as `INVALID_LINE`.
- **FR-ICS-20.** Inside double quotes `:`, `;` and `,` must be parts of the
  parameter value. The quotes themselves must not be in the result.
- **FR-ICS-21.** A parameter without `=`, a quote that is not closed, a quote
  inside an unquoted value and text after a closing quote must be thrown as
  `INVALID_LINE`.
- **FR-ICS-22.** A list in a parameter must become an array of strings, in the
  same order. One value must be an array of one string.
- **FR-ICS-23.** A parameter name that repeats in one line must give one key
  with the values of all its occurrences.
- **FR-ICS-24.** An empty parameter value, such as `CN=`, must be read as an
  empty string.
- **FR-ICS-25.** A control character other than a tab inside a parameter must
  be thrown as `INVALID_LINE`.
- **FR-ICS-26.** The case of a parameter value must be kept in `params`.

`ATTENDEE;MEMBER="mailto:a@x.org","mailto:b@x.org":mailto:c@x.org` gives
`params` equal to `{ "MEMBER": ["mailto:a@x.org", "mailto:b@x.org"] }`.

### Caret encoding

Section 3.2 forbids a double quote in a parameter value, and a line break
cannot be there either.
[RFC 6868](https://www.rfc-editor.org/rfc/rfc6868) adds an encoding for them.

| In the file | In the model               |
| ----------- | -------------------------- |
| `^n`        | Line feed                  |
| `^'`        | `"`                        |
| `^^`        | `^`                        |
| `^x`, other | `^x`, both characters stay |

- **FR-ICS-27.** The reader must decode the caret sequences of the table in
  one pass from left to right, in quoted and unquoted values. `^^n` gives `^n`.
- **FR-ICS-28.** The reader must keep an unknown caret sequence, and a caret
  at the end of the value, unchanged and without a report.
- **FR-ICS-29.** The writer must encode `^`, `"` and line breaks in every
  parameter value. `CRLF`, `CR` and `LF` must each become one `^n`.
- **FR-ICS-30.** `Property.params` must hold decoded values, while
  `Property.value` holds the raw text.

## Component tree

- **FR-ICS-31.** `BEGIN` and `END` must build a tree of `Component` records.
  Component names must be compared without case.
- **FR-ICS-32.** An `END` that does not match the open `BEGIN`, a component
  that is not closed, and any other line after `END:VCALENDAR` must be thrown
  as `UNBALANCED`.
- **FR-ICS-33.** `BEGIN` or `END` with parameters must be thrown as
  `INVALID_LINE`.
- **FR-ICS-34.** More nested components than `limits.depth` must be thrown as
  `LIMIT_EXCEEDED`. `VCALENDAR` has depth 1.
- **FR-ICS-35.** More components than `limits.components` must be thrown as
  `LIMIT_EXCEEDED`. `VCALENDAR` is counted.
- **FR-ICS-89.** `limits.length`, `limits.depth`, `limits.components` and
  `limits.items` must be integers from 0 up, and `limits.depth` at most 100. Another value must be a
  `TypeError` before any reading, in every format.
- **FR-ICS-90.** A text of any format with more items than `limits.items` must be
  thrown as `LIMIT_EXCEEDED` before it is read. The number of items is the
  number of line feeds and of the characters `,`, `;`, `[` and `{` anywhere in
  the text, because each line, parameter and value takes memory, however short.
- **FR-ICS-36.** A limit must be checked when a component begins, before the
  rest of the text is read.

The children of `VCALENDAR` go to three places:

| Component      | Field of `Calendar`                                            |
| -------------- | -------------------------------------------------------------- |
| `VEVENT`       | `events`, see [events.md](events.md)                           |
| `VTIMEZONE`    | `zones` as a tree, see [time-zones.md](time-zones.md)          |
| Any other name | `components` as a tree: `VTODO`, `VJOURNAL`, `VFREEBUSY`, `X-` |

- **FR-ICS-37.** A component in `components` or `zones` must keep all its
  properties, parameters, raw values and nested components, in the order of
  the file.
- **FR-ICS-38.** The reader and the writer must not check which properties a
  component in `components` of the calendar has, nor their types. They check
  only names, nesting and control characters.

## Values

### Types

Each property has a default type. `VALUE` may name another one (sections 3.2.20
and 3.3).

| Default type  | Properties                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEXT`        | `CALSCALE`, `METHOD`, `PRODID`, `VERSION`, `CATEGORIES`, `CLASS`, `COMMENT`, `DESCRIPTION`, `LOCATION`, `RESOURCES`, `STATUS`, `SUMMARY`, `TRANSP`, `TZID`, `TZNAME`, `CONTACT`, `RELATED-TO`, `UID`, `ACTION`, `REQUEST-STATUS`, `NAME`, `COLOR` |
| `DATE-TIME`   | `DTSTART`, `DTEND`, `DUE`, `RECURRENCE-ID`, `EXDATE`, `RDATE`, `COMPLETED`, `CREATED`, `DTSTAMP`, `LAST-MODIFIED`                                                                                                                                 |
| `DURATION`    | `DURATION`, `TRIGGER`                                                                                                                                                                                                                             |
| `URI`         | `ATTACH`, `TZURL`, `URL`                                                                                                                                                                                                                          |
| `CAL-ADDRESS` | `ATTENDEE`, `ORGANIZER`                                                                                                                                                                                                                           |
| `INTEGER`     | `PERCENT-COMPLETE`, `PRIORITY`, `REPEAT`, `SEQUENCE`                                                                                                                                                                                              |
| `FLOAT`       | `GEO`, two values with `;` between them                                                                                                                                                                                                           |
| `PERIOD`      | `FREEBUSY`                                                                                                                                                                                                                                        |
| `RECUR`       | `RRULE`                                                                                                                                                                                                                                           |
| `UTC-OFFSET`  | `TZOFFSETFROM`, `TZOFFSETTO`                                                                                                                                                                                                                      |
| No default    | `REFRESH-INTERVAL`, `SOURCE`, `IMAGE`, `CONFERENCE`; they always have `VALUE` ([RFC 7986](https://www.rfc-editor.org/rfc/rfc7986), section 5)                                                                                                     |

These properties allow another type:

| Property                                   | Other types      |
| ------------------------------------------ | ---------------- |
| `DTSTART`, `DTEND`, `DUE`, `RECURRENCE-ID` | `DATE`           |
| `EXDATE`                                   | `DATE`           |
| `RDATE`                                    | `DATE`, `PERIOD` |
| `TRIGGER`                                  | `DATE-TIME`      |
| `ATTACH`                                   | `BINARY`         |

- **FR-ICS-39.** The type must come from `VALUE`, otherwise from the first
  table. It must never be guessed from the characters of the value.
- **FR-ICS-40.** Names of types must be compared without case.
- **FR-ICS-41.** A `VALUE` that a field of the model does not allow must be an
  invalid value for FR-ICS-52.
- **FR-ICS-42.** A property that is not in the first table must be kept with
  its raw value and all its parameters, `VALUE` included, whatever the type is.

### TEXT

| In the file  | In the model |
| ------------ | ------------ |
| `\\`         | `\`          |
| `\;`         | `;`          |
| `\,`         | `,`          |
| `\n` or `\N` | Line feed    |

- **FR-ICS-43.** The reader must decode the sequences of the table in one pass
  from left to right (section 3.3.11). `\\n` gives `\n`, not a line feed.
- **FR-ICS-44.** A backslash before any other character, or at the end, must
  stay in the text. The property must stay in its field, and the reader must
  report `INVALID_VALUE`.
- **FR-ICS-45.** A `;` without a backslash, and a `,` without a backslash in a
  property with one value, must be read as plain characters and reported as
  `INVALID_VALUE`.
- **FR-ICS-46.** The writer must escape `\`, `;`, `,` and line breaks. It must
  not escape `:` or `"`. `CRLF`, `CR` and `LF` must each become one `\n`.
- **FR-ICS-47.** Escaping must be applied only to `TEXT`. A comma in a `URI`
  or a semicolon in a `CAL-ADDRESS` must stay as it is.

### Several values

- **FR-ICS-48.** `CATEGORIES`, `RESOURCES`, `EXDATE`, `RDATE` and `FREEBUSY`
  must be read as lists that are split at `,`. In `TEXT` a comma after a
  backslash must not split.
- **FR-ICS-49.** Values of one property on one line and on several lines must
  give the same array, in the order of the file.
- **FR-ICS-50.** The writer must put all categories on one line, and each
  `EXDATE` and `RDATE` value on its own line.

### Dates and invalid values

- **FR-ICS-51.** `DATE` and `DATE-TIME` must become the record of
  [ADR-6](../adr/006-date-time.md): with `Z` it is `utc`, with `TZID` it is
  `zoned`, with neither it is `floating`.
- **FR-ICS-52.** An invalid value of a known property must go with its line to
  `extra` and be reported as `INVALID_VALUE`. For `UID`, `DTSTART`, `DTEND`,
  `DURATION`, `RRULE`, `RDATE`, `EXDATE` and `RECURRENCE-ID` of an event it must
  be thrown.
- **FR-ICS-87.** `CREATED`, `COMPLETED`, `LAST-MODIFIED` and `DTSTAMP` must be
  in UTC (sections 3.8.2.1, 3.8.7.1, 3.8.7.2, 3.8.7.3). Any other form must be
  an invalid value for FR-ICS-52. Trees are not checked, see FR-ICS-38.
- **FR-ICS-53.** A date that does not exist, such as `20260230`, an hour above
  23, a minute above 59, a second above 60 and a time with an offset, such as
  `T230000-0800`, must be invalid values (sections 3.3.4, 3.3.5, 3.3.12).
- **FR-ICS-54.** The second 60 must be read as 59, as section 3.3.5 advises
  for software without leap seconds.
- **FR-ICS-55.** A `DATE` value without `VALUE=DATE`, such as
  `DTSTART:20260105`, must be an invalid value.
- **FR-ICS-56.** `TZID` with a `Z` value must be an invalid value, because the
  two contradict each other (section 3.2.19). An empty `TZID` and a `TZID` with
  several values must be invalid too.
- **FR-ICS-57.** `TZID` with a `DATE` value must be ignored and reported as
  `INVALID_VALUE`. The date has one meaning without it, so nothing is thrown.
- **FR-ICS-58.** A control character other than a tab in the value of any
  property must be an invalid value. A property without a model field stays in
  `extra`, and the problem must be reported.

## Calendar properties

| Property   | Field     | Reader, when absent               | Writer, when absent             |
| ---------- | --------- | --------------------------------- | ------------------------------- |
| `VERSION`  | None      | `MISSING_PROPERTY` reported       | Always `2.0`                    |
| `PRODID`   | `product` | `MISSING_PROPERTY` reported       | `-//Metarhia//metacalendar//EN` |
| `METHOD`   | `method`  | Nothing                           | Not written                     |
| `CALSCALE` | `extra`   | Nothing, it is Gregorian by 3.7.1 | Not written                     |

- **FR-ICS-59.** The reader and the writer must treat the calendar properties
  as the table says. `VERSION` and `PRODID` are required by section 3.6.
- **FR-ICS-60.** A `VERSION` other than `2.0`, and a `CALSCALE` other than
  `GREGORIAN`, must be invalid values for FR-ICS-52.
- **FR-ICS-61.** `METHOD` must be a name by the grammar of FR-ICS-16. It must
  be kept in upper case.
- **FR-ICS-62.** Every other property of the calendar, such as `NAME` or
  `X-WR-CALNAME`, must be kept in `extra` with its parameters.
- **FR-ICS-63.** Parameters of `VERSION`, `PRODID` and `METHOD` must be kept in
  `params` of the calendar under the name of the property, and written back.
- **FR-ICS-64.** A calendar without any component must be read, and reported
  as `MISSING_PROPERTY`. Section 3.6 requires at least one component.
- **FR-ICS-65.** When a property that may occur once is repeated in a calendar,
  an event or an alarm, the first one must be used. The others must go to
  `extra` and be reported as `DUPLICATE_PROPERTY`. A second `RRULE` is
  different, see [recurrence.md](recurrence.md).

## What is tolerated

| Deviation                                           | Result                                                       | Code                 |
| --------------------------------------------------- | ------------------------------------------------------------ | -------------------- |
| `LF`, or no line break at the end                   | Read                                                         | `LINE_ENDING`        |
| A line longer than 75 octets                        | Read                                                         | `LINE_LENGTH`        |
| An empty line                                       | Skipped                                                      | `BLANK_LINE`         |
| No `VERSION`, `PRODID` or `DTSTAMP`                 | The field is absent                                          | `MISSING_PROPERTY`   |
| No components                                       | An empty calendar                                            | `MISSING_PROPERTY`   |
| Wrong escaping in `TEXT`                            | Read literally                                               | `INVALID_VALUE`      |
| `TZID` with a `DATE`                                | `TZID` is ignored                                            | `INVALID_VALUE`      |
| An invalid value outside FR-ICS-52                  | The property is in `extra`                                   | `INVALID_VALUE`      |
| A repeated single property                          | The first is used, the others are in `extra`                 | `DUPLICATE_PROPERTY` |
| `DTEND` equal to `DTSTART`                          | `end` is absent, see [events.md](events.md#end-and-duration) | `INVALID_VALUE`      |
| A time part in a rule with a `DATE` start           | The part is ignored, see [recurrence.md](recurrence.md)      | `INVALID_VALUE`      |
| `UNTIL` with a time and a `DATE` start              | The last day, see FR-ICS-91                                  | `INVALID_VALUE`      |
| `RECURRENCE-ID` with a midnight for a `DATE` series | The day, see FR-ICS-92                                       | `INVALID_VALUE`      |
| `\;` in a parameter without quotes                  | A semicolon, see FR-ICS-93                                   | `INVALID_LINE`       |
| An alarm without an action or trigger               | The alarm is kept as a tree                                  | `MISSING_PROPERTY`   |
| An alarm without another required property          | It is read, see [events.md](events.md#alarms)                | `MISSING_PROPERTY`   |

- **FR-ICS-85.** The reader must check that an event has a `DTSTART` after the
  whole calendar is read, because `METHOD` may follow the events. The rule is
  FR-EVENT-7 in [events.md](events.md#validation).
- **FR-ICS-66.** Every row of the table must give this result without
  `strict`, and an exception with this code with `strict: true`.
- **FR-ICS-91.** With a `DATE` start, an `UNTIL` in UTC must become the date of
  the nearest midnight, and a local one its own date. A time that ends with
  `:59:59` is the last second of a day, so it must give that day. Exchange
  writes the midnight of the last day in the zone of the author. The nearest
  midnight is wrong only for zones more than 12 hours from UTC.
- **FR-ICS-92.** A local or zoned midnight in `RECURRENCE-ID` must become a
  `date` when the series in the same text has a `DATE` start, or, without the
  series, when the override itself has one.
- **FR-ICS-93.** In a parameter without quotes, `\;` must be read as `;` when no
  name of a parameter with `=` follows. Otherwise the backslash is an ordinary
  character, as in section 3.1.
- **FR-ICS-94.** The writer must write a property in `extra` whose only fault is
  an invalid URI as it was read. Apple writes `URL;VALUE=URI:` without a value
  and `ATTACH;VALUE=URI:Chord`, and a refusal would lose the whole event.

Unknown names, caret sequences and `X-` data are not deviations. They are never
reported.

## Writer

- **FR-ICS-67.** Every physical line, the last one included, must end with
  `CRLF`.
- **FR-ICS-68.** No physical line may be longer than 75 octets in UTF-8
  without the line break. The space at the start of a continuation is counted.
- **FR-ICS-69.** A fold must be `CRLF` and one space. It must be placed as
  late as FR-ICS-68 allows, and never inside a UTF-8 sequence.
- **FR-ICS-70.** Names of components, properties and parameters must be
  written in upper case.
- **FR-ICS-71.** A parameter value with `:`, `;` or `,` must be in double
  quotes, each value of a list in its own pair (section 3.1.1). Other values
  must be without quotes.
- **FR-ICS-72.** `VALUE` must be written when the type is not the default one
  or the property has no default type. It must not be written for a model
  field that has the default type.
- **FR-ICS-73.** A raw `value` from `extra` or a tree must be written without
  escaping it again.
- **FR-ICS-74.** Text that UTF-8 cannot encode, such as half of a surrogate
  pair, and control characters other than a tab must be thrown as
  `INVALID_VALUE`. Line breaks are allowed where FR-ICS-29 and FR-ICS-46
  encode them.
- **FR-ICS-75.** The writer must throw `MISSING_PROPERTY` for a calendar
  without components and for an event without `stamp`. It must not take the
  time from the clock.
- **FR-ICS-76.** The writer must throw `INVALID_VALUE` when `extra` of a
  calendar, an event or an alarm has a known property that is invalid. It must
  throw `DUPLICATE_PROPERTY` when a property occurs more often than sections
  3.6, 3.6.1 and 3.6.6 allow, counting the field and `extra` together.
- **FR-ICS-88.** Before it writes, the writer must check the tree of the output
  by the rules of the reader with `strict: true`, and throw the first problem
  with its code. This finds what fields and `extra` break only together.
- **FR-ICS-77.** The writer must return the whole text or throw. It must not
  change the calendar.
- **FR-ICS-78.** The same calendar must always give the same text.

The writer adds a `VTIMEZONE` for each used zone and throws `UNKNOWN_ZONE` for a
zone that it cannot build, see [ADR-7](../adr/007-time-zones.md) and
[time-zones.md](time-zones.md).

### Order

RFC 5545 does not order the properties (section 3.5). A fixed order makes files
easy to read and compare.

- **FR-ICS-79.** A calendar must be written as `VERSION`, `PRODID`, `METHOD`,
  `extra`, then time zones, events and other components.
- **FR-ICS-80.** An event must be written as `UID`, `DTSTAMP`, `DTSTART`,
  `DTEND` or `DURATION`, `RECURRENCE-ID`, `RRULE`, `RDATE`, `EXDATE`,
  `SEQUENCE`, `STATUS`, `TRANSP`, `SUMMARY`, `DESCRIPTION`, `LOCATION`, `URL`,
  `CATEGORIES`, `ORGANIZER`, `ATTENDEE`, `extra`, then alarms and other
  components.
- **FR-ICS-81.** Items of one array must be written in the order of the array.
- **FR-ICS-82.** Parameters must be written as `VALUE`, `TZID`, `CN`, `ROLE`,
  `PARTSTAT`, `RSVP`, then those of `params` in their order.
- **FR-ICS-86.** An alarm must be written as `ACTION`, `TRIGGER`,
  `DESCRIPTION`, `extra`, then its components.

## Round trip

- **FR-ICS-83.** Text that is read without a report, written and read again
  must give an equal `toJSON()` both times. Zones that the writer adds are
  excepted.
- **FR-ICS-84.** Text that is read without a report must be accepted by the
  writer, or refused only with `UNKNOWN_ZONE`, or with
  `INVALID_VALUE` for an `end` that FR-EVENT-24 refuses.
