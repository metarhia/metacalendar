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

| File              | Exports                                                                         |
| ----------------- | ------------------------------------------------------------------------------- |
| `error.js`        | `CalendarError` and its makers, `readLimits`, `createReport`                    |
| `line.js`         | `readLines`, `parseLine`, `formatLine`, checks of names and raw values          |
| `value.js`        | Escaping, `splitText`, types of properties, `isURI`, `sameAddress`              |
| `component.js`    | `parseTree`, `formatTree`, `createProperty`, copies, `readZoneName`             |
| `time.js`         | Date-time records, wall time, durations, calendar arithmetic                    |
| `heap.js`         | `Heap`: a queue with the least item first                                       |
| `recurrence.js`   | `parseRule`, `formatRule`, `checkRule`, `expand`, `Steps`, tables of rule parts |
| `zone.js`         | `Zones`, `isSystemZone`, `indexZones`, `hasSameOffsets`                         |
| `zone-builder.js` | `buildZone`: a `VTIMEZONE` from `Intl`                                          |
| `zone-use.js`     | `ZoneUses`, `wallsOf`: which zones a calendar uses, and when                    |
| `schema.js`       | `checkEvent`, `checkCalendar`, and helpers for the files below                  |
| `format/tree.js`  | `readCalendar`, `writeCalendar`: between trees and `CalendarData`               |
| `format/ics.js`   | `parse(text, options): CalendarData`, `serialize(data): string`                 |
| `format/json.js`  | The same two, `parseEvent(text, options): EventData`, `readJSON`                |
| `format/jcal.js`  | `parse(text, options): CalendarData`, `serialize(data): string`                 |
| `instance.js`     | Time, length and shift of one instance                                          |
| `occurrence.js`   | `occurrences(data, query, options)`                                             |
| `free-busy.js`    | `freeBusy(data, query)`, `toFreeBusy(data, uid, query, now)`                    |
| `scheduling.js`   | `request`, `reply`, `cancel`, `apply`                                           |
| `calendar.js`     | `Calendar`, `CalendarEvent`, `parser`, `serializer`                             |

`checkCalendar` and `checkEvent` run once for data from outside: in the parsers,
in the constructors, and before a calendar is used, because its fields can be
changed. `serialize`, `writeCalendar`, `occurrences`, `freeBusy` and
`scheduling.js` expect checked data. `adopt` in `calendar.js` gives such data a
class without a second check and is not exported.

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
toName(text: string): string; // in upper case, '' if it is not a name
checkRaw(value: string): void; // INVALID_VALUE for control characters

parseTree(
  text: string,
  options: ReadOptions,
  report: Report,
  close?: (node: ComponentNode) => unknown,
): ComponentNode;
formatTree(component: Component): string;
copyProperty(node: Property): Property; // without line, params copied
copyComponent(node: Component): Component; // the same, deep

parseText(raw: string): { text: string; valid: boolean };
splitText(raw: string): string[]; // raw items, split at unescaped commas
formatText(text: string): string;
typeOf(property: Property): string; // VALUE or default, '' if unknown
isURI(text: string): boolean;
```

`close(node)` is called for each component directly inside `VCALENDAR` when its
`END` is read, and its result takes the place of the node. `format/ics.js` uses
it to read each `VEVENT` at once, so the tree of the whole text is never held.

`parseTree` applies the limits. `readCalendar(tree, report)` gives
`CalendarData`, `writeCalendar(data)` gives a `Component`. jCal uses the same
two functions, so the rules of fields exist once.

`parse` of every format returns `CalendarData` without `version`. `serialize` of
`format/json.js` and `Calendar.toJSON` add it. `checkCalendar` accepts it and
leaves it out.

`checkEvent(data)` and `checkCalendar(data)` validate and return a deep copy
with frozen date-times. They throw. `readCalendar` uses `checkEvent` after it
has moved bad properties to `extra`.

`schema.js` also exports helpers, so that a rule exists once:

- lists of values and tables of parameters: `STATUSES`, `ROLES`,
  `PARTICIPATION`, `PERSON_PARAMS`, `CALENDAR_PARAMS`, `EVENT_PARAMS`,
  `ALARM_PARAMS`, `MAX_INTEGER`;
- checks of one value: `checkURI`, `checkUid`, `checkUTC`, `checkLength`,
  `checkTrigger`;
- `readType` and `parseDates` for raw properties, `isSameZone` for two
  date-times, `needsStart` for a method, and `locate`, which gives an error the
  number of a line.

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
  isDate?: boolean; // start is a date, so walls are given as days
  toInstant: (wall: number) => number;
  before?: number; // instant, exclusive end of the search
  after?: number; // instant; may be used to skip periods without COUNT
  steps: Steps;
}): Generator<number>; // walls in the order of their instants
```

`expand` gives only what the rule gives, not before `start`, so the first wall
may differ from `start`. The order is that of instants: a wall inside a gap may
come after a greater one. Walls with the same instant are given once.

`COUNT` counts these and `DTSTART`, as
[recurrence.md](../specs/features/recurrence.md) says.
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
}

isSystemZone(name: string): boolean; // an IANA name that Intl knows
// first and last are walls of the earliest and latest use
buildZone(name: string, first: number, last: number): Component;
```

In `wallToInstant` and `instantToWall` the name `''` means the option `zone`, as
in `date` and `floating` date-times. Without the option it is `ZONE_REQUIRED`.

## Occurrences

```ts
occurrences(
  data: CalendarData,
  query: { from: number; to: number; zone?; zones?; steps? },
  options?: {
    isHidden?(event: EventData): boolean; // used by free/busy
    keepCancelled?: boolean; // used by CalendarEvent
  },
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
```
