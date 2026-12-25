'use strict';

const { CalendarError } = require('./error.js');
const { fromWall } = require('./time.js');
const { checkEvent, checkCalendar } = require('./schema.js');
const { Zones } = require('./zone.js');
const { occurrences } = require('./occurrence.js');
const { freeBusy, toFreeBusy } = require('./free-busy.js');
const scheduling = require('./scheduling.js');
const formats = {
  ics: require('./format/ics.js'),
  json: require('./format/json.js'),
  jcal: require('./format/jcal.js'),
};

const JSON_VERSION = 1;
const ZONE_ORDERS = ['calendar', 'system'];

const getNow = () => fromWall(Date.now(), 'utc', 'UTC');

const readInstant = (date, name) => {
  if (!(date instanceof Date)) throw new TypeError(`${name} must be a Date`);
  const instant = date.getTime();
  if (Number.isNaN(instant)) throw new TypeError(`${name} is an invalid Date`);
  return instant;
};

const checkZoneOptions = ({ zone, zones }) => {
  if (zone !== undefined && typeof zone !== 'string') {
    throw new TypeError('Option zone must be a string');
  }
  if (zones !== undefined && !ZONE_ORDERS.includes(zones)) {
    throw new TypeError('Option zones must be calendar or system');
  }
};

const readQuery = (query) => {
  if (typeof query !== 'object' || query === null) {
    throw new TypeError('Query must be an object');
  }
  checkZoneOptions(query);
  const { steps, address } = query;
  if (steps !== undefined && !(Number.isSafeInteger(steps) && steps > 0)) {
    throw new TypeError('Option steps must be a positive integer');
  }
  if (address !== undefined && typeof address !== 'string') {
    throw new TypeError('Option address must be a string');
  }
  const from = readInstant(query.from, 'Option from');
  const to = readInstant(query.to, 'Option to');
  return { ...query, from, to };
};

const checkStrings = (args) => {
  for (const [name, value] of Object.entries(args)) {
    if (typeof value !== 'string') {
      throw new TypeError(`Argument ${name} must be a string`);
    }
  }
};

const toOccurrence = (item, event) => {
  const { recurrenceId, start, end } = item;
  const startsAt = new Date(item.startsAt);
  const endsAt = new Date(item.endsAt);
  if (!recurrenceId) return { event, start, end, startsAt, endsAt };
  return { event, recurrenceId, start, end, startsAt, endsAt };
};

const toPeriod = ({ type, startsAt, endsAt }) => ({
  type,
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
});

// Arguments are checked at the call, the search is lazy
const query = (data, options, getEvent) => {
  const iterator = occurrences(data, options);
  const generate = function* () {
    for (const item of iterator) yield toOccurrence(item, getEvent(item.event));
  };
  return generate();
};

class CalendarEvent {
  constructor(data) {
    Object.assign(this, checkEvent(data));
  }

  static fromICS(text, options) {
    const { events = [] } = formats.ics.parse(text, options);
    if (events.length !== 1) {
      throw new CalendarError('EVENT_COUNT', 'Exactly one event is expected');
    }
    return new CalendarEvent(events[0]);
  }

  static fromJSON(text, options) {
    return new CalendarEvent(formats.json.parseEvent(text, options));
  }

  toICS() {
    return formats.ics.serialize({ events: [this.toJSON()] });
  }

  toJSON() {
    return checkEvent({ ...this });
  }

  occurrences(options) {
    // Only a calendar hides cancelled events, FR-RECUR-62
    const { status, ...event } = this.toJSON();
    void status;
    const data = { events: [event] };
    return query(data, readQuery(options), () => this);
  }
}

class Calendar {
  constructor(data = {}) {
    const { version, events, ...fields } = checkCalendar(data);
    void version;
    Object.assign(this, fields);
    this.events = (events || []).map((event) => new CalendarEvent(event));
  }

  static fromICS(text, options) {
    return new Calendar(formats.ics.parse(text, options));
  }

  static fromJSON(text, options) {
    return new Calendar(formats.json.parse(text, options));
  }

  toICS() {
    return formats.ics.serialize(this.toJSON());
  }

  toJSON() {
    const { events, ...fields } = this;
    const plain = events.map((event) => ({ ...event }));
    const { version, ...data } = checkCalendar({ ...fields, events: plain });
    void version;
    return { version: JSON_VERSION, ...data };
  }

  toInstant(time, options = {}) {
    checkZoneOptions(options);
    const { zone, zones: order } = options;
    const zones = new Zones({ components: this.zones, order, zone });
    return new Date(zones.toInstant(time));
  }

  occurrences(options) {
    const data = this.toJSON();
    const { events = [] } = data;
    const sources = new Map();
    for (const [index, event] of events.entries()) {
      sources.set(event, this.events[index]);
    }
    return query(data, readQuery(options), (event) => sources.get(event));
  }

  freeBusy(options) {
    return freeBusy(this.toJSON(), readQuery(options)).map(toPeriod);
  }

  toFreeBusy(uid, options) {
    checkStrings({ uid });
    const data = toFreeBusy(this.toJSON(), uid, readQuery(options), getNow());
    return new Calendar(data);
  }

  request(uid) {
    checkStrings({ uid });
    return new Calendar(scheduling.request(this.toJSON(), uid, getNow()));
  }

  reply(uid, address, status, options = {}) {
    checkStrings({ uid, address, status });
    const data = this.toJSON();
    const now = getNow();
    return new Calendar(
      scheduling.reply(data, uid, address, status, options, now),
    );
  }

  cancel(uid, options = {}) {
    checkStrings({ uid });
    const data = scheduling.cancel(this.toJSON(), uid, options, getNow());
    return new Calendar(data);
  }

  apply(message) {
    if (!(message instanceof Calendar)) {
      throw new TypeError('Message must be a Calendar');
    }
    const source = this.toJSON();
    const data = scheduling.apply(source, message.toJSON());
    return data === source ? this : new Calendar(data);
  }
}

const parser = {};
const serializer = {};
for (const [name, format] of Object.entries(formats)) {
  parser[name] = (text, options) => new Calendar(format.parse(text, options));
  serializer[name] = (calendar) => {
    if (!(calendar instanceof Calendar)) {
      throw new TypeError('Calendar is expected');
    }
    return format.serialize(calendar.toJSON());
  };
}

module.exports = { Calendar, CalendarEvent, parser, serializer };
