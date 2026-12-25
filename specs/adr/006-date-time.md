# ADR-6. Date and time values

Status: Accepted

## Decision

A date-time in the model is a frozen record:

```js
{ kind: 'zoned', value: '2026-01-05T09:00:00', zone: 'Europe/Kyiv' }
```

| `kind`     | `value`               | `zone`    | ICS                              |
| ---------- | --------------------- | --------- | -------------------------------- |
| `date`     | `2026-01-05`          | `''`      | `;VALUE=DATE:20260105`           |
| `floating` | `2026-01-05T09:00:00` | `''`      | `:20260105T090000`               |
| `utc`      | `2026-01-05T07:00:00` | `'UTC'`   | `:20260105T070000Z`              |
| `zoned`    | `2026-01-05T09:00:00` | zone name | `;TZID=Europe/Kyiv:20260105T...` |

In the public API a JavaScript `Date` is only an instant: the window of a query
and the result of a conversion. Inside `lib/` it is also the calculator of the
Gregorian calendar for wall times, always through its UTC methods.

## Why

`Date` is one instant. It cannot hold "January 5", "9:00 wherever you are" or
"9:00 in Kyiv after the rules change". An event stored as `Date` moves by an
hour when daylight saving starts. `Temporal` has the right types, but it is not
in all Node.js versions we support.

## Consequences

- Conversion to an instant always names a zone; for `date` and `floating` the
  caller gives it.
- When every supported Node.js has `Temporal`, conversion methods can be added
  without a change of the record.
