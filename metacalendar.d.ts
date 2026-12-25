export class CalendarError extends Error {
  readonly code: string;
  readonly line: number;
}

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

export interface CalendarEvent extends Omit<EventData, 'version'> {}

export class CalendarEvent {
  constructor(data: EventData);
  static fromICS(text: string, options?: ReadOptions): CalendarEvent;
  static fromJSON(text: string, options?: ReadOptions): CalendarEvent;
  toICS(): string;
  toJSON(): EventData;
  occurrences(query: OccurrenceQuery): Generator<Occurrence>;
}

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
  product?: string;
  method?: string;
  events: CalendarEvent[];
  zones?: Component[];
  params?: Record<string, Record<string, string[]>>;
  extra?: Property[];
  components?: Component[];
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
