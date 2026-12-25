# Notes on the prototype

[PR #4](https://github.com/metarhia/metacalendar/pull/4) by axbuglak is the
first code for this package. It is open, and changes are requested. It converts
one sample from ICS to JSON and back, and both of its tests pass. These notes
are for whoever continues the work. They describe the code at commit `fadd647`.

Every result below was reproduced on Node.js 24. Nothing described as expected
is implemented yet: these are targets from the
[specifications](../specs/README.md).

In the tables:

- `↵` is a line break;
- `BEGIN:VEVENT` and `END:VEVENT` around the input, and `VEVENT` in the output,
  are left out when they do not matter;
- a number such as 3.1 is a section of RFC 5545.

## In short

Most defects have three causes. Separate layers
([ADR-1](../specs/adr/001-layers.md)) answer all three.

1. **The type is guessed from the characters.** A `;` in a value turns it into
   an object, whatever the property is.
2. **Lines are not unfolded first.** The reader looks at indentation instead. It
   takes the first non-zero indentation as the normal one. The tests indent the
   whole sample by three spaces, so they pass. In a real file the first folded
   line sets the indentation, is read as a property, and all lines after it are
   read as its continuation.
3. **Names are keys of an object.** A key holds one value, and some keys, such
   as `constructor`, already exist in every object.

One result of the second cause: the reader cannot read what the writer wrote.
A `SUMMARY` of 100 letters `x` is folded by `toICS`, and `toJSON` then throws a
`TypeError`.

## Reading: `toJSON`

| Id  | Input                                                        | Actual                                                                    | Expected                                                             | RFC 5545       | Covered by                                                                                                                                                           |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | `URL:https://example.com/a`                                  | `"URL":"https"`                                                           | The value is all text after the first `:` outside quotes             | 3.1            | [ics](../specs/features/ics.md), [ADR-1](../specs/adr/001-layers.md)                                                                                                 |
| R2  | `EXDATE:20250101T000000Z` ↵ `EXDATE:20250102T000000Z`        | Only the second date                                                      | Both. The same for `ATTENDEE`                                        | 3.1.2, 3.8.5.1 | [ics](../specs/features/ics.md), [recurrence](../specs/features/recurrence.md), [scheduling](../specs/features/scheduling.md), [ADR-3](../specs/adr/003-lossless.md) |
| R3  | `DESCRIPTION:one\; two`                                      | `"DESCRIPTION":{}`, the text is lost                                      | `one; two`                                                           | 3.3.11         | [ics](../specs/features/ics.md), [events](../specs/features/events.md), [ADR-1](../specs/adr/001-layers.md)                                                          |
| R4  | `GEO:37.386013;-122.082932`                                  | `"GEO":{}`, the numbers are lost                                          | Both numbers are kept                                                | 3.8.1.6        | [ics](../specs/features/ics.md), [ADR-3](../specs/adr/003-lossless.md)                                                                                               |
| R5  | `SUMMARY:a\, b\nc`                                           | The text still has `\,` and `\n`                                          | `a, b`, a line break, `c`                                            | 3.3.11         | [events](../specs/features/events.md), [json](../specs/features/json.md)                                                                                             |
| R6  | `ATTENDEE;CN="Doe: J; X":mailto:a@x.y`                       | `CN` is `"Doe`, the value is `J; X"`                                      | `CN` is `Doe: J; X`, the value is `mailto:a@x.y`                     | 3.1, 3.2       | [ics](../specs/features/ics.md)                                                                                                                                      |
| R7  | `ATTENDEE;MEMBER="mailto:a@x.y","mailto:b@x.y":mailto:c@x.y` | `MEMBER` is `"mailto`                                                     | `MEMBER` has two values                                              | 3.1.1, 3.2.11  | [ics](../specs/features/ics.md), [ADR-3](../specs/adr/003-lossless.md)                                                                                               |
| R8  | `SUMMARY:calen` ↵ ` dar`                                     | `TypeError`                                                               | `calendar`                                                           | 3.1            | [ics](../specs/features/ics.md)                                                                                                                                      |
| R9  | `DESCRIPTION:Meet` ↵ `  at 10:30` ↵ `UID:1`                  | `"DESCRIPTION":"Meet"`, `"at 10":"30 UID:1 END:VEVENT"`                   | `Meet at 10:30` and `UID` 1                                          | 3.1            | [ics](../specs/features/ics.md)                                                                                                                                      |
| R10 | R8, all lines indented by two more spaces                    | `calen dar`                                                               | A fold adds no space. An indented file is not valid iCalendar        | 3.1            | [ics](../specs/features/ics.md)                                                                                                                                      |
| R11 | `RRULE:FREQ=WEEKLY;BYDAY=MO,` ↵ ` WE`, indented as in R10    | `"RRULE":"[object Object] WE"`                                            | The rule with `MO` and `WE`. The same for a property with parameters | 3.1, 3.3.10    | [ics](../specs/features/ics.md), [recurrence](../specs/features/recurrence.md)                                                                                       |
| R12 | `begin:vevent` ↵ `summary:a` ↵ `end:vevent`                  | Three properties, no event                                                | An event: names are not case-sensitive                               | 3.1            | [ics](../specs/features/ics.md)                                                                                                                                      |
| R13 | `ENDPOINT:x` ↵ `SUMMARY:a`                                   | The event is closed, `SUMMARY` goes to the root                           | An unknown property is kept. Only `BEGIN` and `END` are special      | 3.1, 3.8.8.1   | [ics](../specs/features/ics.md), [ADR-3](../specs/adr/003-lossless.md)                                                                                               |
| R14 | `BEGIN:VEVENT` ↵ `UID:1` ↵ `END:VCALENDAR`, or no `END`      | Accepted silently                                                         | Error `UNBALANCED`                                                   | 3.4, 3.6       | [ics](../specs/features/ics.md), [ADR-9](../specs/adr/009-tolerance.md)                                                                                              |
| R15 | `SUMMARY`                                                    | `TypeError` about `trim`, without a line number                           | Error `INVALID_LINE` with the line number                            | 3.1            | [errors](../specs/api/errors.md), [ADR-9](../specs/adr/009-tolerance.md)                                                                                             |
| R16 | `DESCRIPTION: padded` with a space at the end                | `padded`                                                                  | Spaces belong to the value                                           | 3.1            | [ics](../specs/features/ics.md), [ADR-3](../specs/adr/003-lossless.md)                                                                                               |
| R17 | `constructor:a=1;b=2`                                        | The property is lost, and the global `Object` gets the fields `a` and `b` | A property with this name is data like any other                     | 3.1            | [ics](../specs/features/ics.md)                                                                                                                                      |
| R18 | `__proto__:a=1;b=2`                                          | Every object in the process gets the fields `a` and `b`                   | Error `INVALID_LINE`: `_` is not allowed in a name                   | 3.1            | [ics](../specs/features/ics.md), [ADR-9](../specs/adr/009-tolerance.md)                                                                                              |
| R19 | 20 000 nested components                                     | `RangeError`: the call stack is exceeded                                  | Error `LIMIT_EXCEEDED`                                               | Not in the RFC | [ics](../specs/features/ics.md), [errors](../specs/api/errors.md)                                                                                                    |

R17 and R18 are security problems, because calendars come from strangers by
mail. The [API](../specs/api/README.md) answers them: properties are items of an
array, and `params` are created without a prototype.

## Writing: `toICS`

The input here is the JSON of the prototype.

| Id  | Input                                         | Actual                                                | Expected                                                                        | RFC 5545       | Covered by                                                               |
| --- | --------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------ |
| W1  | Any                                           | Lines end with `LF`                                   | `CRLF`                                                                          | 3.1            | [ics](../specs/features/ics.md), [ADR-9](../specs/adr/009-tolerance.md)  |
| W2  | `DESCRIPTION` of 200 letters `x`              | The first line has 92 octets, the second has 80       | At most 75 octets. Now 80 characters of the value are counted, without the name | 3.1            | [ics](../specs/features/ics.md), [ADR-9](../specs/adr/009-tolerance.md)  |
| W3  | `SUMMARY` of 79 letters `я`                   | One line of 166 octets                                | The limit counts octets, not characters                                         | 3.1            | [ics](../specs/features/ics.md)                                          |
| W4  | W2 with the parameter `LANGUAGE`              | One line of 224 octets                                | Every long line is folded                                                       | 3.1            | [ics](../specs/features/ics.md)                                          |
| W5  | 79 letters `a`, a space, `b`                  | The space is lost: each part is trimmed               | The text is the same after unfolding                                            | 3.1            | [ics](../specs/features/ics.md), [ADR-3](../specs/adr/003-lossless.md)   |
| W6  | 79 letters `x` and an emoji                   | The emoji is cut in two and is broken in UTF-8        | A fold only between characters                                                  | 3.1            | [ics](../specs/features/ics.md)                                          |
| W7  | `"SUMMARY":"a, b; c\\d"`                      | `SUMMARY:a, b; c\d`                                   | `SUMMARY:a\, b\; c\\d`                                                          | 3.3.11         | [ics](../specs/features/ics.md), [ADR-9](../specs/adr/009-tolerance.md)  |
| W8  | `"SUMMARY":"a\nATTENDEE:mailto:b@x.y"`        | Two lines: the text adds an attendee                  | One line, with `\n` in the text                                                 | 3.3.11         | [ics](../specs/features/ics.md), [ADR-9](../specs/adr/009-tolerance.md)  |
| W9  | Parameter `CN` with `Doe: J; X`               | `ATTENDEE;CN=Doe: J; X:mailto:a@x.y`                  | `ATTENDEE;CN="Doe: J; X":mailto:a@x.y`                                          | 3.1.1          | [ics](../specs/features/ics.md)                                          |
| W10 | `"SEQUENCE":0`                                | Nothing is written                                    | `SEQUENCE:0`                                                                    | 3.8.7.4        | [events](../specs/features/events.md), [json](../specs/features/json.md) |
| W11 | `"SUMMARY":null`                              | `TypeError`                                           | Error `INVALID_FORMAT`                                                          | Not in the RFC | [json](../specs/features/json.md), [errors](../specs/api/errors.md)      |
| W12 | `"CATEGORIES":["A","B"]`                      | Two components `CATEGORIES`, each with a property `0` | `CATEGORIES:A,B`. An array of values has no form in this JSON                   | 3.8.1.2        | [json](../specs/features/json.md), [ADR-4](../specs/adr/004-json.md)     |
| W13 | `SUMMARY` with a parameter and an empty value | `SUMMARY:parameters=[object Object];value=`           | `SUMMARY;LANGUAGE=en:`                                                          | 3.1            | [ics](../specs/features/ics.md)                                          |
| W14 | `SUMMARY` with `"parameters":{}`              | `SUMMARY;:x`                                          | `SUMMARY:x`                                                                     | 3.1            | [ics](../specs/features/ics.md)                                          |
| W15 | The result of R3                              | `DESCRIPTION`, a line without `:`                     | `DESCRIPTION:one\; two`                                                         | 3.1            | [ics](../specs/features/ics.md), [ADR-3](../specs/adr/003-lossless.md)   |

W8 is a security problem too. A title typed by a user can add properties to the
event.

## Outside the scope of the prototype

The prototype converts text and does not claim more. Validation, time zones,
occurrences, invitations and busy time are new work, not defects. They are
described in [events](../specs/features/events.md),
[time zones](../specs/features/time-zones.md),
[recurrence](../specs/features/recurrence.md),
[scheduling](../specs/features/scheduling.md) and
[free/busy](../specs/features/free-busy.md).

The checklist of the PR has two open items: `CHANGELOG.md` and the typings.

## Comments of the maintainer

All four are from tshemsedinov, on `lib/calendar.js`.

| Line | Comment                                                                                                                             | Answer in the decisions                                                                                                                            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6    | Extract the function from the class: it uses no `this`                                                                              | [ADR-1](../specs/adr/001-layers.md): conversion is in separate layers and files. [ADR-2](../specs/adr/002-public-api.md): it is not in the classes |
| 8    | Split the function into three, by type: string, array, object                                                                       | [ADR-1](../specs/adr/001-layers.md) splits by step instead: lines, values, components. The type of a JSON value no longer decides what is written  |
| 56   | A class with two static methods is not needed, two functions are enough                                                             | [ADR-2](../specs/adr/002-public-api.md) agrees: conversion is functions. The classes stay because they get state and behaviour                     |
| 114  | Three shapes to choose from: two functions; a class with `fromJSON`, `fromICS`, `toJSON`, `toICS`; tables `parser` and `serializer` | [ADR-2](../specs/adr/002-public-api.md) takes the class and the tables together                                                                    |

One difference was a separate question. In
[ADR-2](../specs/adr/002-public-api.md) `toJSON()` returns an object, because
`JSON.stringify` calls it. The comment only gives the name of the method, and
issue #3 suggests strings. The maintainer accepted the object, see Q3 in the [plan](../specs/plan.md#answered-questions).

ADR-1 and ADR-2 are accepted. The status of every decision is in the [list](../specs/adr/README.md).

## What to keep

- **The conclusion of the research** in
  [issue #2](https://github.com/metarhia/metacalendar/issues/2). axbuglak found
  that jCal is nested arrays, hard to use in application code, and proposed our
  own JSON. [ADR-4](../specs/adr/004-json.md) is built on it. The shape of the
  JSON changes, the idea stays.
- **The sample data of the tests.** It is example 2 of RFC 6321 and RFC 7265
  (appendix B.2) with a changed description. It has a time zone, a rule, an
  added period, a changed occurrence and a folded line with `:`. That is a lot
  in one small file.
- **The form of the tests**: one sample, compared in both directions.
- **Reading of `CRLF`**: input with `CRLF` line ends is accepted today. Keep it
  in the tests.

Change the sample before it becomes a fixture:

- Remove the indentation of three spaces. It hides R8 and R9.
- Escape the commas in `DESCRIPTION`. The RFC examples have `\,` and `\n` there,
  the sample does not. Section 3.3.11 requires the escape.
- Fold by the RFC. The words at the folds have only the one space that belongs
  to the fold, so they join after correct unfolding.
- Remember that `DTSTART` of both zone parts does not match its rule. April 4,
  2000 is a Tuesday and October 26, 2000 is a Thursday, but the rules say
  Sunday. The RFC examples have the same dates. By section 3.8.5.3 the result is
  then undefined, so do not take expected offsets for the year 2000 from it.
- `RDATE` in the sample is a `PERIOD`. It is a good test for `include`,
  which holds dates and periods in the [API](../specs/api/README.md).

## How to continue

Whether to continue the PR or to start new code by layers is question Q1 in the
[plan](../specs/plan.md#open-questions). In both cases, each defect above can
become a test in the milestone of its layer.
