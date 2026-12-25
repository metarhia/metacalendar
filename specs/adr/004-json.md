# ADR-4. JSON

Status: Proposed. Follows the comment in issue #2.

## Decision

- `json` is our own format: an object with named fields, the same shape as the
  model. It is the default.
- `jcal` is RFC 7265, media type `application/calendar+json`. It is only for
  exchange with other software.
- Both are lossless in the sense of [ADR-3](003-lossless.md).
- The own format has a `version` field in the calendar object.

## Why

The research in issue #2 found that jCal is nested arrays without names:
convenient for conversion, not for application code. Calendar applications
exchange ICS, so our JSON goes only between our own parts, and we may choose
the shape. jCal remains the only standard JSON for exactly this data.

JSCalendar (RFC 8984) has named fields, but it is another data model, and
conversion from iCalendar needs rules for each property.

## Consequences

- The format in PR #4 (`VEVENT` keys and `parameters`) is replaced.
- The shape of `json` is a public contract and follows semantic versioning.
