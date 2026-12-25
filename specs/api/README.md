# API

Public API of the package, the same as in `metacalendar.d.ts`. The milestone of
each part is in [plan.md](../plan.md). Error codes are in
[errors.md](errors.md).

## Exports

```ts
export const parser: {
  ics(text: string, options?: ReadOptions): Calendar;
  json(text: string, options?: ReadOptions): Calendar;
  jcal(text: string, options?: ReadOptions): Calendar;
};

export const serializer: {
  ics(calendar: Calendar): string;
  json(calendar: Calendar): string;
  jcal(calendar: Calendar): string;
};
```

An ICS text with several `VCALENDAR` objects is the error
`MULTIPLE_CALENDARS`.

## Values

```ts
export interface DateTime {
  readonly kind: 'date' | 'floating' | 'utc' | 'zoned';
  readonly value: string;
  readonly zone: string;
}

export interface TimePeriod {
  readonly start: DateTime;
  readonly end?: DateTime;
  readonly duration?: string;
}

export interface Property {
  name: string;
  params: Record<string, string[]>;
  value: string;
}

export interface Component {
  name: string;
  properties: Property[];
  components: Component[];
}

export interface Person {
  address: string;
  name?: string;
  params?: Record<string, string[]>;
}

export interface Attendee extends Person {
  role?: 'CHAIR' | 'REQ-PARTICIPANT' | 'OPT-PARTICIPANT' | 'NON-PARTICIPANT';
  status?: 'NEEDS-ACTION' | 'ACCEPTED' | 'DECLINED' | 'TENTATIVE' | 'DELEGATED';
  rsvp?: boolean;
}

export interface Alarm {
  action: string;
  trigger: string | DateTime;
  related?: 'START' | 'END';
  description?: string;
  params?: Record<string, Record<string, string[]>>;
  extra?: Property[];
  components?: Component[];
}

export interface Rule {
  freq:
    | 'SECONDLY'
    | 'MINUTELY'
    | 'HOURLY'
    | 'DAILY'
    | 'WEEKLY'
    | 'MONTHLY'
    | 'YEARLY';
  interval?: number;
  count?: number;
  until?: DateTime;
  weekStart?: string;
  bySecond?: number[];
  byMinute?: number[];
  byHour?: number[];
  byDay?: string[];
  byMonthDay?: number[];
  byYearDay?: number[];
  byWeekNo?: number[];
  byMonth?: number[];
  bySetPos?: number[];
}
```

`Property.value` is the raw text after unfolding, still escaped. `address` is
a URI such as `mailto:marcus@metarhia.com`. A string `trigger` is a duration
such as `-PT15M`.

## CalendarEvent

```ts
export interface EventData {
  version?: 1;
  uid: string;
  start?: DateTime;
  end?: DateTime;
  duration?: string;
  stamp?: DateTime;
  summary?: string;
  description?: string;
  location?: string;
  url?: string;
  status?: 'TENTATIVE' | 'CONFIRMED' | 'CANCELLED';
  transparent?: boolean;
  sequence?: number;
  categories?: string[];
  organizer?: Person;
  attendees?: Attendee[];
  alarms?: Alarm[];
  rule?: Rule;
  include?: (DateTime | TimePeriod)[];
  exclude?: DateTime[];
  recurrenceId?: DateTime;
  params?: Record<string, Record<string, string[]>>;
  extra?: Property[];
  components?: Component[];
}

export class CalendarEvent {
  constructor(data: EventData);
  static fromICS(text: string, options?: ReadOptions): CalendarEvent;
  static fromJSON(text: string, options?: ReadOptions): CalendarEvent;
  toICS(): string;
  toJSON(): EventData;
  occurrences(query: OccurrenceQuery): Generator<Occurrence>;
}
```

- The class has the fields of `EventData`. The constructor validates and throws
  `CalendarError`.
- `end` and `duration` exclude each other.
- `start` may be absent only in a calendar with `method` `REPLY`, `CANCEL`,
  `REFRESH` or `DECLINECOUNTER`.
  `Calendar` checks this; `toICS()` and `occurrences()` of a single event need
  `start`.
- `include` holds dates, or periods from `RDATE;VALUE=PERIOD`. A period has
  `end` or `duration`, not both.
- `params` holds unknown parameters of known properties. The key is the name of
  the property, such as `SUMMARY`.
- `toICS()` wraps the event into a `VCALENDAR`.

## Calendar

```ts
export interface CalendarData {
  version?: 1;
  product?: string;
  method?: string;
  events?: EventData[];
  zones?: Component[];
  params?: Record<string, Record<string, string[]>>;
  extra?: Property[];
  components?: Component[];
}

export class Calendar {
  constructor(data?: CalendarData);
  static fromICS(text: string, options?: ReadOptions): Calendar;
  static fromJSON(text: string, options?: ReadOptions): Calendar;
  toICS(): string;
  toJSON(): CalendarData;
  toInstant(time: DateTime, options?: ZoneOptions): Date;
  occurrences(query: OccurrenceQuery): Generator<Occurrence>;
  freeBusy(query: FreeBusyQuery): Period[];
  toFreeBusy(uid: string, query: FreeBusyQuery): Calendar;
  request(uid: string): Calendar;
  reply(
    uid: string,
    address: string,
    status: string,
    options?: ReplyOptions,
  ): Calendar;
  cancel(uid: string, options?: CancelOptions): Calendar;
  apply(message: Calendar): Calendar;
}
```

`version` is the version of the JSON format, not of iCalendar. It is only in the
result of `toJSON()` of a calendar or an event, not a field of the objects. `toFreeBusy`,
`request`, `reply` and `cancel` return a new calendar. `apply` returns a new
calendar too, or the source itself when the message is stale. None of them
changes the source.

`uid` of `toFreeBusy` becomes the `UID` of the component, and `address` its
`ORGANIZER`. `attendees` of `cancel` names the people who are uninvited; without
it the whole event, or the instance, is cancelled.

Dictionaries keyed by names from the input (`params`) are created without a
prototype, so a name such as `CONSTRUCTOR` is an ordinary key. Names in lower
case and `__proto__` are refused.

## Options and results

```ts
export interface ReadOptions {
  strict?: boolean;
  onProblem?: (error: CalendarError) => void;
  limits?: {
    length?: number;
    depth?: number;
    components?: number;
    items?: number;
  };
}

export interface ZoneOptions {
  zone?: string;
  zones?: 'calendar' | 'system';
}

export interface OccurrenceQuery extends ZoneOptions {
  from: Date;
  to: Date;
  steps?: number;
}

export interface FreeBusyQuery extends OccurrenceQuery {
  address?: string;
}

export interface ReplyOptions {
  recurrenceId?: DateTime;
  comment?: string;
}

export interface CancelOptions extends ReplyOptions {
  attendees?: string[];
}

export interface Occurrence {
  event: CalendarEvent;
  recurrenceId?: DateTime;
  start: DateTime;
  end: DateTime;
  startsAt: Date;
  endsAt: Date;
}

export interface Period {
  type: 'BUSY' | 'BUSY-TENTATIVE';
  startsAt: Date;
  endsAt: Date;
}
```

| Option              | Default                              | Unit                                               |
| ------------------- | ------------------------------------ | -------------------------------------------------- |
| `strict`            | `false`                              |                                                    |
| `limits.length`     | 10 485 760, JSON and jCal 20 971 520 | UTF-16 code units of input                         |
| `limits.depth`      | 8, at most 100                       | Nested components                                  |
| `limits.components` | 100 000                              | Components in one text                             |
| `limits.items`      | 800 000, JSON and jCal 2 500 000     | Line feeds and characters `,` `;` `[` `{` of input |
| `zone`              | none, required if floating           | IANA name                                          |
| `zones`             | `'calendar'`                         |                                                    |
| `steps`             | 1 000 000                            | Candidate dates and periods examined in one query  |

Each limit must be an integer from 0 up, and `limits.depth` at most 100. Any
other value, such as `NaN` or a string, is a `TypeError`: a limit that never
compares as exceeded would switch the protection off.

`address` leaves out the events that this attendee has declined.
`recurrenceId` of an occurrence is its original start and is present only for a
recurring event.

The window is half-open: an occurrence is returned when `startsAt < to` and
`endsAt > from`, or when it has no length and `from <= startsAt < to`.
