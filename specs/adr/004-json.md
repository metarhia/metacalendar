# ADR-4. JSON

Status: Accepted. Follows the comment in issue #2.

## Decision

- `json` is our own format: an object with named fields, the same shape as the
  model. It is the default.
- `jcal` is RFC 7265, media type `application/calendar+json`. It is only for
  exchange with other software.
- Both are lossless in the sense of [ADR-3](003-lossless.md).
- The own format has a `version` field in the calendar object.
- The own format is a contract for storage too: an application may keep the
  result of `toJSON()` and read it with any later release.

## Why

The research in issue #2 found that jCal is nested arrays without names:
convenient for conversion, not for application code. Calendar applications
exchange ICS, so our JSON goes between our own parts and into their storage, and we may choose
the shape. jCal remains the only standard JSON for exactly this data.

JSCalendar (RFC 8984) has named fields, but it is another data model, and
conversion from iCalendar needs rules for each property.

## Consequences

- The format in PR #4 (`VEVENT` keys and `parameters`) is replaced.
- The shape of `json` is a public contract and follows semantic versioning.
- What a released version wrote, every later release reads. Inside one `version`
  fields are only added, as optional ones. No field is removed or changes its
  type or meaning, and no check becomes stricter for data that an earlier
  release could write.
- `version` grows only when this rule has to be broken, in a major release. Its
  reader accepts the older versions and converts them while reading; there is no
  separate migration tool. The writer writes only the newest version.
- An old reader refuses a field it does not know (FR-JSON-17), so readers are
  updated before writers, and a release can not be rolled back after new fields
  are stored.
- The JSON of one event has no `version`, see [ADR-2](002-public-api.md). A
  release that adds version 2 must make the two shapes of an event
  distinguishable, for example by a `version` in the event whose absence means
  1.
