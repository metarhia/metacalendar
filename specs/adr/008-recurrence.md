# ADR-8. Recurrence

Status: Proposed

## Decision

- Occurrences are computed only by a query with a window `{ from, to }`. Both
  ends are required.
- The query is a synchronous generator, sorted by start.
- Changed instances (`RECURRENCE-ID`) are applied by the `Calendar`, because
  they are separate `VEVENT` components with the same `UID`.
- A query has a limit of steps, shared by all its events. Exceeding it is the
  error `LIMIT_EXCEEDED`, never a shorter result.
- The rule is kept as data and written back as a rule, not as a list of dates.

## Why

A rule without `COUNT` and `UNTIL` is infinite, and
`FREQ=MONTHLY;BYMONTHDAY=30;BYMONTH=2` never gives a date. Rules come from
strangers by mail, so expansion has to end on any input. A result cut without
an error looks like a free calendar.

## Consequences

- No function returns "all occurrences".
- `CalendarEvent.occurrences` sees only its own rule, `Calendar.occurrences`
  sees the changed instances too.
