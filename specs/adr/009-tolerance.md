# ADR-9. Tolerant reader, strict writer

Status: Accepted

## Decision

- The reader accepts common deviations: `LF` line endings, lines longer than 75
  octets, blank lines, missing `PRODID`, `VERSION` or `DTSTAMP`, an unknown
  escape in a text, a second value of a property that may occur once (the first
  wins, but a second `RRULE` is thrown), `TZID` on a `DATE`, `DTEND` equal to
  `DTSTART`. Each one is reported to `onProblem`. The full list is in
  [ics.md](../features/ics.md) and [events.md](../features/events.md).
- With `strict: true` the first deviation is thrown.
- Broken structure is always thrown: a line without `:`, `END` that does not
  match `BEGIN`, an event without `UID`, an event without `DTSTART` in a
  calendar whose `METHOD` is not `REPLY`, `CANCEL`, `REFRESH` or `DECLINECOUNTER`
  (RFC 5546, section 3.2).
- A known property with an invalid value goes to `extra` and is reported. For
  `UID`, `DTSTART`, `DTEND`, `DURATION`, `RRULE`, `RDATE`, `EXDATE` and
  `RECURRENCE-ID` it is thrown. A rule part that RFC 5545 tells to ignore is
  ignored and reported.
- The writer always follows RFC 5545: `CRLF`, folding at 75 octets, escaping.
  It throws
  instead of writing an invalid calendar. The one exception is an invalid URI in
  `extra`, which is written as it was read: it is common in files of Apple and
  does not change the time or the meaning of an event.

## Why

Real files deviate from the standard, and a user wants to see the event. But a
guess about the time of a meeting is worse than an error.

## Consequences

- All failures of data are `CalendarError` with a stable `code` and, when
  reading, the number of the line. A wrong argument or option is a `TypeError`.
  Nesting is limited to 100 levels in every input, so deep data does not
  overflow the call stack.
- What was read tolerantly may be refused by the writer until it is completed.
