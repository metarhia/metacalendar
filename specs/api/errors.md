# Errors

```ts
export class CalendarError extends Error {
  readonly code: string;
  readonly line: number;
}
```

`line` is the number of the first physical line of the content line, from 1, or
0 when the input is not ICS text. For `MISSING_PROPERTY` it is the line of
`BEGIN` of the component. Messages may change, codes are a contract. A message
must not contain values from the calendar, see NFR-9.

| Code                 | Meaning                                                              | Tolerant |
| -------------------- | -------------------------------------------------------------------- | -------- |
| `LINE_ENDING`        | A line ends with `LF` without `CR`                                   | Reported |
| `LINE_LENGTH`        | A line is longer than 75 octets                                      | Reported |
| `BLANK_LINE`         | An empty line inside the text                                        | Reported |
| `MISSING_PROPERTY`   | A required property is absent                                        | Depends  |
| `INVALID_VALUE`      | The value does not match the type of the property                    | Depends  |
| `DUPLICATE_PROPERTY` | A property that may occur once occurs again                          | Reported |
| `INVALID_LINE`       | No `:`, bad name or bad parameters                                   | Depends  |
| `UNBALANCED`         | `BEGIN` and `END` do not match                                       | Thrown   |
| `NO_CALENDAR`        | The text has no `VCALENDAR`                                          | Thrown   |
| `MULTIPLE_CALENDARS` | More than one `VCALENDAR`                                            | Thrown   |
| `EVENT_COUNT`        | `CalendarEvent.fromICS` found zero or several events                 | Thrown   |
| `INVALID_FORMAT`     | The text is not JSON or has another shape or version                 | Thrown   |
| `UNKNOWN_ZONE`       | An instant or a `VTIMEZONE` is needed for a zone that is not defined | Thrown   |
| `ZONE_REQUIRED`      | A `date` or `floating` time without the option `zone`                | Thrown   |
| `LIMIT_EXCEEDED`     | A limit of size, depth, components or steps                          | Thrown   |
| `UNKNOWN_UID`        | A scheduling call names an event that is not there                   | Thrown   |
| `NOT_PARTICIPANT`    | A reply from an address that is not an attendee                      | Thrown   |
| `UNSUPPORTED_METHOD` | `apply` got a method other than the supported ones                   | Thrown   |

"Reported" means `onProblem` in the tolerant mode and an exception with
`strict: true`. "Depends" follows [ADR-9](../adr/009-tolerance.md). Writers and
constructors always throw. A wrong argument type from the caller is a
`TypeError`.
