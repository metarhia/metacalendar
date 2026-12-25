# ADR-7. Time zones

Status: Proposed

## Decision

The zone of a `TZID` is found in this order:

1. The `VTIMEZONE` with this `TZID` in the same calendar.
2. `Intl.DateTimeFormat`, when the name is an IANA zone.
3. Otherwise the error `UNKNOWN_ZONE`, but only when an instant is needed or the
   calendar is written as ICS or jCal. Reading and own JSON work without it.

The writer adds a `VTIMEZONE` for each zone it uses. It repeats the one that
was read, and builds a missing one from `Intl`.

## Why

RFC 5545 requires a `VTIMEZONE` for each `TZID` and gives the name itself no
global meaning. Outlook writes names such as `FLE Standard Time`. `Intl` has
the IANA data inside Node.js, so the package does not carry its own copy.

## Consequences

- Old `VTIMEZONE` data wins over newer rules in Node.js. The option
  `zones: 'system'` reverses the order for IANA names.
- A file with an unknown zone can be read and shown, but not written back until
  the caller adds a `VTIMEZONE` or changes the zone. RFC 5545 forbids a `TZID`
  without a definition.
- A table of Windows zone names is not included. It is needed only when a file
  has such a name without a `VTIMEZONE`.
