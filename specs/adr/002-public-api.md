# ADR-2. Public API

Status: Accepted. Follows the review of PR #4 and issue #3.

## Decision

- `CalendarEvent` and `Calendar` are classes, because they hold state and have
  behaviour: validation, occurrences, replies.
- Conversion is not in the classes. It lives in functions, one per format,
  collected in two tables:

  ```js
  module.exports = {
    Calendar,
    CalendarEvent,
    CalendarError,
    parser: { ics, json, jcal },
    serializer: { ics, json, jcal },
  };
  ```

- `parser` functions take a string and return a `Calendar`. `serializer`
  functions take a `Calendar` and return a string. Both tables are built in
  `lib/calendar.js` over the functions of `lib/format/`, which work with plain
  `CalendarData`.
- The class methods `fromICS`, `fromJSON` and `toICS` use the same format
  functions as the tables.
- The JSON of a single event is `EventData` with a `version`, because an
  application may store events one by one. `parser.json`
  reads only the JSON of a calendar.
- `toJSON()` returns a plain object, not a string.

## Why

The review of PR #4 offered three shapes: two functions, a class, and strategy
tables. A class with two static methods and no state is not needed, but an
event with occurrences and replies is a real entity. The tables let a caller
choose a format by name, for example from a content type.

`JSON.stringify` calls `toJSON()` and serializes what it returns. If it returned
a string, `JSON.stringify(event)` would encode the event twice. This differs
from issue #3, which suggests strings in both directions.

## Consequences

- A new format is one file and one key, the classes do not change.
- `JSON.stringify(event)` and `CalendarEvent.fromJSON(text)` are a pair.
- `CalendarEvent.fromICS` fails when the text has no event or more than one
  `VEVENT`. Such data is read with `Calendar.fromICS`.
- A `CalendarEvent` does not hold `VTIMEZONE` components. An event in a zone
  that `Intl` does not know has to stay in its `Calendar`.
