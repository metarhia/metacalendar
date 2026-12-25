# Architecture

Internal contracts between the files in `lib/`. They are not public API. The
reasons are in [ADR-1](../specs/adr/001-layers.md), public types in the
[API](../specs/api/README.md).

## Rules

- A file requires only files above it in the table.
- Functions are pure, unless the contract says otherwise. Only `calendar.js`
  has classes, except the error, limits and zones.
- Data records are the plain types of the API: `Property`, `Component`,
  `DateTime`, `EventData`, `CalendarData`. An absent field is absent, not
  `undefined`.
- Dictionaries of `params` have no prototype.
- Wall time is a number: milliseconds of the local date and time as if it were
  UTC. An instant is a number: milliseconds since the epoch. Only
  `calendar.js` turns instants into `Date`.
- Messages of errors contain no values from the calendar.

| File             | Exports                                                                     |
| ---------------- | --------------------------------------------------------------------------- |
| `error.js`       | `CalendarError(code, message, line)`, `createReport(options)`               |
| `line.js`        | `readLines`, `parseLine`, `formatLine`, `isName`, `checkRaw`                |
| `value.js`       | `parseText`, `splitText`, `formatText`, `typeOf`, `PROPERTY_TYPES`, `isURI` |
| `component.js`   | `parseTree`, `formatTree`, `copyProperty`, `copyComponent`                  |
| `time.js`        | Date-time records, wall time, durations                                     |
| `recurrence.js`  | `parseRule`, `formatRule`, `checkRule`, `expand`, `Steps`                   |
| `zone.js`        | `Zones`, `isSystemZone`, `buildZone`                                        |
| `schema.js`      | `checkEvent`, `checkCalendar`                                               |
| `format/tree.js` | `readCalendar`, `writeCalendar`: between trees and `CalendarData`           |
| `format/ics.js`  | `parse(text, options): CalendarData`, `serialize(data): string`             |
| `format/json.js` | The same two, and `parseEvent(text, options): EventData`                    |
| `format/jcal.js` | `parse(text, options): CalendarData`, `serialize(data): string`             |
| `occurrence.js`  | `occurrences(data, query, options)`                                         |
| `free-busy.js`   | `freeBusy(data, query)`, `toFreeBusy(data, uid, query, now)`                |
| `scheduling.js`  | `request`, `reply`, `cancel`, `apply`, `sameAddress`                        |
| `calendar.js`    | `Calendar`, `CalendarEvent`, `parser`, `serializer`                         |

## Reading ICS

```ts
type Report = (code: string, message: string, line?: number) => void;
// Property and Component with the number of the first physical line
type PropertyNode = Property & { line: number };
type ComponentNode = {
  name: string;
  properties: PropertyNode[];
  components: ComponentNode[];
  line: number;
};

readLines(text: string, report: Report): Generator<{ text: string; line: number }>;
parseLine(text: string, line: number): PropertyNode;
formatLine(property: Property): string; // folded, ends with CRLF
isName(name: string): boolean; // grammar and upper case
checkRaw(value: string): void; // INVALID_VALUE for control characters

parseTree(text: string, options: ReadOptions, report: Report): ComponentNode;
formatTree(component: Component): string;
copyProperty(node: Property): Property; // without line, params copied
copyComponent(node: Component): Component; // the same, deep

parseText(raw: string): { text: string; valid: boolean };
splitText(raw: string): string[]; // raw items, split at unescaped commas
formatText(text: string): string;
typeOf(property: Property): string; // VALUE or default, '' if unknown
isURI(text: string): boolean;
```

`parseTree` applies the limits. `readCalendar(tree, report)` gives
`CalendarData`, `writeCalendar(data)` gives a `Component`. jCal uses the same
two functions, so the rules of fields exist once. The version field of own JSON
is added only by `format/json.js`.

`checkEvent(data)` and `checkCalendar(data)` validate and return a deep copy
with frozen date-times. They throw. `readCalendar` uses them after it has moved
bad properties to `extra`.

## Time

See `lib/time.js`. `parseDuration` gives `{ days, exact }`: nominal days and
exact milliseconds, both with the sign.

## Recurrence

```ts
class Steps {
  constructor(limit?: number); // 1 000 000
  take(count?: number): void; // LIMIT_EXCEEDED after the limit
}

parseRule(raw: string): Rule;
formatRule(rule: Rule): string;
checkRule(rule: Rule, start?: DateTime): Rule; // validated copy

expand(options: {
  start: number; // wall
  rule: Rule;
  toInstant: (wall: number) => number;
  until?: number; // instant, inclusive; from the rule
  before?: number; // instant, exclusive end of the search
  after?: number; // instant; may be used to skip periods without COUNT
  steps: Steps;
}): Generator<number>; // walls in order; the first may differ from start
```

`expand` gives only what the rule gives, not before `start`. `COUNT` counts
these and `DTSTART`, as [recurrence.md](../specs/features/recurrence.md) says.
`occurrence.js` adds `DTSTART`, `RDATE`, `EXDATE` and overrides. `parseRule`
does not know `DTSTART`; `readCalendar` removes the time parts for a `date`
start.

## Zones

```ts
class Zones {
  constructor(options: {
    components?: Component[]; // VTIMEZONE of the calendar
    order?: 'calendar' | 'system';
    zone?: string; // for date and floating
    steps?: Steps;
  });
  toInstant(time: DateTime): number;
  wallToInstant(wall: number, zone: string): number;
  instantToWall(instant: number, zone: string): number;
  add(time: DateTime, duration: string): number; // instant
}

isSystemZone(name: string): boolean;
// first and last are walls of the earliest and latest use
buildZone(name: string, first: number, last: number): Component;
```

## Occurrences

```ts
occurrences(
  data: CalendarData,
  query: { from: number; to: number; zone?; zones?; steps? },
): Generator<{
  event: EventData;
  recurrenceId?: DateTime;
  start: DateTime;
  end: DateTime;
  startsAt: number;
  endsAt: number;
}>;
```

`event` is the same object as in `data.events`, so `calendar.js` can map it to
its `CalendarEvent`. Free/busy takes the same query with `address`.

## Scheduling

Every function takes and returns `CalendarData`. `now` is a `utc` `DateTime`
given by `calendar.js`, so tests can fix it.

```ts
request(data, uid, now);
reply(data, uid, address, status, options, now);
cancel(data, uid, options, now);
apply(data, message); // the same data object when the message is stale
sameAddress(left: string, right: string): boolean;
```
