# ADR-11. Scheduling

Status: Accepted

## Decision

- The library builds and applies iTIP messages (RFC 5546): `REQUEST`, `REPLY`,
  `CANCEL`. A message is a `Calendar` with a `method`.
- It does not send or receive anything. The mail subsystem
  [metamail](https://github.com/metarhia/metamail) or the application does.
- It does not check who sent a message. The caller compares the authenticated
  sender with the organizer or attendee before applying it.

- A stale message changes nothing: `apply` returns the source calendar itself,
  so the caller can compare with `===`.

## Why

Issue #2 asks to study an event sent by mail, and the Roadmap has a mail
subsystem, so we assume that invitations are the main use. Transport,
credentials and trust differ between applications.

## Consequences

- Documentation shows how to attach a message to a mail (RFC 6047), but there
  is no code for it here.
- `metamail` does not depend on this package, nor the reverse.
