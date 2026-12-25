# ADR-3. Lossless round trip

Status: Accepted

## Decision

- Properties the model does not know, and `X-` properties, are kept in `extra`
  of the calendar or the event, with their parameters.
- Unknown parameters of a known property are kept too, in `params` of the
  person, the alarm, the event or the calendar.
- When a property that may repeat (`CATEGORIES`, `RDATE`, `EXDATE`) has a
  parameter without a field, the whole property goes to `extra`, because
  `params` is keyed by the name of the property. Reading `include` and `exclude`
  then does not show it, but `occurrences` takes it into account.
- Components without a model (`VTODO`, `VJOURNAL`, `X-` components) are kept in
  `components` of the parent as a tree.
- A property that may repeat is always an array, even with one value.
- Reading and writing keeps the meaning, not the bytes: folding, the case of
  names, the order of properties and the split of list values into lines may
  change. All `CATEGORIES` are written on one line, each `RDATE` and `EXDATE`
  value on its own. The order of the values of one field and of the properties
  in `extra` stays; `extra` is written after the fields.
- A known property with an invalid value, and a repeated property that may occur
  once, are kept in `extra` too, see [ADR-9](009-tolerance.md).

## Why

Google, Apple and Microsoft put their own properties into events. A library
that drops them damages the event when it is sent back. In PR #4 a second
`ATTENDEE` or `EXDATE` replaces the first one.

## Consequences

- A test compares the trees before and after a round trip of the tree layer,
  and `toJSON()` before and after a round trip of a format, not the text.
- Applications may use `extra` before the library supports a property. When a
  property gets a model field, it leaves `extra`; that is a breaking change
  after 1.0.
