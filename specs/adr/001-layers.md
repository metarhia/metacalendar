# ADR-1. Layers

Status: Accepted

## Decision

| Layer      | File                | Responsible for                                              |
| ---------- | ------------------- | ------------------------------------------------------------ |
| Lines      | `lib/line.js`       | Folding, line endings, name, parameters, raw value           |
| Values     | `lib/value.js`      | Conversion between raw text and typed values                 |
| Components | `lib/component.js`  | Tree of components and properties                            |
| Time       | `lib/time.js`       | Date-time and duration values                                |
| Recurrence | `lib/recurrence.js` | Expansion of rules into occurrences                          |
| Zones      | `lib/zone.js`       | Offsets from `VTIMEZONE` and `Intl`, building of `VTIMEZONE` |
| Formats    | `lib/format/*.js`   | One file per format: `ics`, `json`, `jcal`                   |
| Scheduling | `lib/scheduling.js` | Messages, free/busy; functions that the model calls          |
| Model      | `lib/calendar.js`   | `Calendar` and `CalendarEvent`                               |

A layer uses only the layers above it in the table. A format converts between
text and plain `CalendarData`; it does not know the classes. Recurrence gets the
conversion from local time to an instant as an argument, because zones use
recurrence for their own rules. Scheduling works with `CalendarData` too, so the
model may call it. `lib/error.js` is used by all layers. The entry point
`metacalendar.js` only exports.

## Why

The prototype in PR #4 converts text to JSON in one pass and guesses the type
of a value from its characters. A `:` or `;` inside a value breaks it. The type
of a value depends on the property and its `VALUE` parameter, so lines, values
and components have to be separate steps.

## Consequences

- Each layer is tested without the others.
- A component that has no model, such as `VTODO`, still works as a tree.
