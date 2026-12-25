'use strict';

const { CalendarError } = require('./error.js');
const { parseText, formatText } = require('./value.js');
const time = require('./time.js');
const { expand, Steps } = require('./recurrence.js');
const { Zones, isSystemZone, buildZone } = require('./zone.js');
const { checkCalendar, parseDates, EVENT_PARAMS } = require('./schema.js');

const { DAY, SECOND, toWall, fromWall, createDateTime } = time;

const MAILTO = 'mailto:';
const ANSWERS = ['ACCEPTED', 'DECLINED', 'TENTATIVE'];

const REPLY_SEQUENCE = 'X-REPLY-SEQUENCE';
const REPLY_STAMP = 'X-REPLY-STAMP';
const REPLY_PARAMS = [REPLY_SEQUENCE, REPLY_STAMP];

const REQUIRED = {
  REQUEST: ['stamp', 'start', 'summary', 'organizer', 'attendees'],
  REPLY: ['stamp', 'organizer', 'attendees'],
  CANCEL: ['stamp', 'organizer'],
};

// A bit less than 20 years, see "Horizon" in the specification of time zones
const HORIZON = 20 * 365 * DAY;
// Changes of an offset are never closer, see lib/zone.js
const ZONE_STEP = 6 * DAY;

const invalid = (message) => new CalendarError('INVALID_VALUE', message);
const missing = (name) =>
  new CalendarError('MISSING_PROPERTY', `${name} is required`);
const unknownUid = () =>
  new CalendarError('UNKNOWN_UID', 'Calendar has no such event');
const notParticipant = () =>
  new CalendarError('NOT_PARTICIPANT', 'Address is not an attendee');

const isMail = (address) => address.toLowerCase().startsWith(MAILTO);

const sameAddress = (left, right) => {
  if (left === right) return true;
  if (!isMail(left) || !isMail(right)) return false;
  return left.toLowerCase() === right.toLowerCase();
};

const omit = (record, names) => {
  const result = {};
  for (const key of Object.keys(record)) {
    if (!names.includes(key)) result[key] = record[key];
  }
  return result;
};

const omitParams = ({ params = {}, ...person }, names) => {
  const rest = Object.assign(Object.create(null), omit(params, names));
  if (Object.keys(rest).length === 0) return person;
  return { ...person, params: rest };
};

const omitExtra = (event, names) => {
  const { extra = [] } = event;
  const rest = extra.filter(({ name }) => !names.includes(name));
  const result = omit(event, ['extra']);
  return rest.length === 0 ? result : { ...result, extra: rest };
};

const withAttendees = (event, attendees) => {
  if (attendees.length > 0) return { ...event, attendees };
  return omit(event, ['attendees']);
};

const forgetReplies = (event) => {
  const { attendees = [] } = event;
  const cleaned = attendees.map((item) => omitParams(item, REPLY_PARAMS));
  return withAttendees(event, cleaned);
};

const isAmong = ({ address }, addresses) =>
  addresses.some((item) => sameAddress(item, address));

const sequenceOf = ({ sequence = 0 }) => sequence;

const revisionOf = ({ sequence = 0, stamp }) => ({
  sequence,
  stamp: stamp ? toWall(stamp) : -Infinity,
});

const isNewer = (left, right) => {
  if (left.sequence !== right.sequence) return left.sequence > right.sequence;
  return left.stamp > right.stamp;
};

const isNewerEvent = (left, right) =>
  isNewer(revisionOf(left), revisionOf(right));

// Zones and steps of one call, so its work is limited as a whole
const createContext = ({ zones: components = [] }, steps = new Steps()) => ({
  zones: new Zones({ components, steps }),
  steps,
});

// Two date-times are the same instance when both scale and value are equal.
// The scale is the kind of local values, or common for all instants.
const pointOf = (dateTime, { zones }) => {
  const { kind, zone } = dateTime;
  const isLocal = kind === 'date' || kind === 'floating';
  if (isLocal) return { scale: kind, value: toWall(dateTime) };
  try {
    return { scale: 'instant', value: zones.toInstant(dateTime) };
  } catch (error) {
    if (error.code !== 'UNKNOWN_ZONE') throw error;
    return { scale: `zone ${zone}`, value: toWall(dateTime) };
  }
};

const findPoint = ({ recurrenceId }, context) =>
  recurrenceId ? pointOf(recurrenceId, context) : null;

const isSamePoint = (left, right) =>
  left.scale === right.scale && left.value === right.value;

// Date and floating values stay local, so their "instants" are walls
const wallToInstant = (wall, { kind, zone }, { zones }) =>
  kind === 'zoned' ? zones.wallToInstant(wall, zone) : wall;

const instantToWall = (instant, { kind, zone }, { zones }) =>
  kind === 'zoned' ? zones.instantToWall(instant, zone) : instant;

const toInstant = (dateTime, context) =>
  wallToInstant(toWall(dateTime), dateTime, context);

// Gives a date-time of the same kind and zone as the sample has. A zoned value
// can not name the second pass of an overlap, so it becomes UTC there.
const createAt = (instant, sample, context) => {
  const wall = instantToWall(instant, sample, context);
  if (wallToInstant(wall, sample, context) !== instant) {
    return fromWall(instant, 'utc', 'UTC');
  }
  return fromWall(wall, sample.kind, sample.zone);
};

const hasRange = ({ params }) => Boolean(params?.['RECURRENCE-ID']?.RANGE);

const setRange = (event, isRange) => {
  const params = Object.assign(Object.create(null), event.params);
  const own = Object.assign(Object.create(null), params['RECURRENCE-ID']);
  if (isRange) own.RANGE = ['THISANDFUTURE'];
  else delete own.RANGE;
  if (Object.keys(own).length > 0) params['RECURRENCE-ID'] = own;
  else delete params['RECURRENCE-ID'];
  if (Object.keys(params).length > 0) return { ...event, params };
  return omit(event, ['params']);
};

const dropAbsentParams = (event) => {
  if (!event.params) return event;
  const params = Object.create(null);
  for (const name of Object.keys(event.params)) {
    const { field } = EVENT_PARAMS[name];
    if (event[field] !== undefined) params[name] = event.params[name];
  }
  if (Object.keys(params).length > 0) return { ...event, params };
  return omit(event, ['params']);
};

const keyOf = (point) => (point ? `${point.scale} ${point.value}` : '');

// Events of one uid with their keys. An entry is changed only by replacing
// its event, so the source stays as it was.
class Store {
  #entries = [];
  // Of several components with one key the newest is used
  #index = new Map();

  constructor(data, uid) {
    const { events = [] } = data;
    this.context = createContext(data);
    this.isChanged = false;
    for (const event of events) {
      const isOther = event.uid !== uid;
      const point = isOther ? null : findPoint(event, this.context);
      const entry = { event, point, isOther, isAdded: false };
      this.#entries.push(entry);
      if (isOther) continue;
      const found = this.find(point);
      if (found && !isNewerEvent(event, found.event)) continue;
      this.#index.set(keyOf(point), entry);
    }
  }

  get entries() {
    return this.#entries;
  }

  get own() {
    return this.#entries.filter(({ isOther }) => !isOther);
  }

  // The series when point is null
  find(point) {
    return this.#index.get(keyOf(point)) ?? null;
  }

  replace(entry, event, isAdded = entry.isAdded) {
    entry.event = event;
    entry.isAdded = isAdded;
    this.isChanged = true;
  }

  add(event, point, isAdded) {
    const entry = { event, point, isOther: false, isAdded };
    this.#entries.push(entry);
    this.#index.set(keyOf(point), entry);
    this.isChanged = true;
  }

  // Overrides that are older than the series and are not in keys
  removeOld(sequence, keys) {
    const isKept = ({ event, point, isOther }) =>
      isOther ||
      point === null ||
      sequenceOf(event) >= sequence ||
      keys.has(keyOf(point));
    const entries = [];
    for (const entry of this.#entries) {
      if (isKept(entry)) entries.push(entry);
      else this.#index.delete(keyOf(entry.point));
    }
    this.#entries = entries;
  }

  // The component that an instance without an override gets its data from:
  // the last range before it, or the series
  findBase(point) {
    let base = null;
    for (const entry of this.#index.values()) {
      if (!entry.point || !hasRange(entry.event)) continue;
      const { scale, value } = entry.point;
      if (scale !== point.scale) continue;
      if (value > point.value) continue;
      if (!base || value > base.point.value) base = entry;
    }
    return base || this.find(null);
  }
}

const readDates = ({ extra = [] }, name) =>
  extra
    .filter((item) => item.name === name)
    .flatMap((item) => parseDates(item));

const isRuleInstance = ({ start, rule }, point, context) => {
  if (!rule) return false;
  const { value } = point;
  const walls = expand({
    start: toWall(start),
    rule,
    toInstant: (wall) => wallToInstant(wall, start, context),
    after: value,
    before: value + 1,
    steps: context.steps,
  });
  for (const wall of walls) {
    if (wallToInstant(wall, start, context) === value) return true;
  }
  return false;
};

const scaleOf = ({ kind }) =>
  kind === 'date' || kind === 'floating' ? kind : 'instant';

// Values of RDATE with this start, or null when it is not an instance
const findInstance = (series, point, context) => {
  const { start, include = [], exclude = [] } = series;
  if (!start || scaleOf(start) !== point.scale) return null;
  const isMatch = (item) =>
    isSamePoint(pointOf(item.start ?? item, context), point);
  const excluded = exclude.concat(readDates(series, 'EXDATE'));
  if (excluded.some(isMatch)) return null;
  const dates = include.concat(readDates(series, 'RDATE')).filter(isMatch);
  const isInstance =
    isMatch(start) ||
    dates.length > 0 ||
    isRuleInstance(series, point, context);
  return isInstance ? dates : null;
};

const periodEnd = ({ start, end, duration }, { zones }) => {
  if (end) return end.kind === 'floating' ? toWall(end) : zones.toInstant(end);
  if (start.kind !== 'floating') return zones.add(start, duration);
  const { days, exact } = time.parseDuration(duration);
  return toWall(start) + days * DAY + exact;
};

const findLongest = (dates, context) => {
  let longest = null;
  for (const item of dates) {
    if (!item.start) continue;
    const isLonger =
      !longest || periodEnd(item, context) > periodEnd(longest, context);
    if (isLonger) longest = item;
  }
  return longest;
};

const SERIES_FIELDS = ['rule', 'include', 'exclude', 'end', 'duration'];

// An override for an instance that has none, with unchanged data
const createOverride = (store, point) => {
  const { context } = store;
  const series = store.find(null).event;
  const dates = findInstance(series, point, context);
  if (!dates) throw invalid('RECURRENCE-ID is not an instance');
  const base = store.findBase(point).event;
  const recurrenceId = createAt(point.value, series.start, context);
  let instant = point.value;
  if (base !== series) {
    const { start } = base;
    const wallOf = (value) => instantToWall(value, start, context);
    const from = wallOf(toInstant(base.recurrenceId, context));
    const wall = wallOf(point.value) + toWall(start) - from;
    instant = wallToInstant(wall, start, context);
  }
  const start = createAt(instant, base.start, context);
  const length = {};
  const period = base === series ? findLongest(dates, context) : null;
  if (period) {
    if (period.end) length.end = period.end;
    else length.duration = period.duration;
  } else if (base.end) {
    const size = toInstant(base.end, context) - toInstant(base.start, context);
    length.end = createAt(instant + size, base.end, context);
  } else if (base.duration !== undefined) {
    length.duration = base.duration;
  }
  const data = omitExtra(omit(base, SERIES_FIELDS), ['RDATE', 'EXDATE']);
  const event = { ...data, start, ...length, recurrenceId };
  return forgetReplies(setRange(dropAbsentParams(event), false));
};

// Time zones

const LATEST_USE = ['DTSTART', 'RDATE', 'RECURRENCE-ID'];
const TIME_FIELDS = {
  start: 'DTSTART',
  end: 'DTEND',
  recurrenceId: 'RECURRENCE-ID',
};

const readWalls = ({ value }) => {
  const walls = [];
  for (const raw of value.split(',')) {
    try {
      const [first] = raw.split('/');
      walls.push(toWall(time.parseDateTime(first)));
    } catch {
      // A value that is not a date-time shows no time of use
    }
  }
  return walls;
};

// Gives a copy with the names of zones that rename(zone, walls, name) returns,
// where name is the name of the property
const mapZones = (event, rename) => {
  const mapTime = (value, name) => {
    if (value.kind !== 'zoned') return value;
    const zone = rename(value.zone, [toWall(value)], name);
    return createDateTime('zoned', value.value, zone);
  };
  const mapDate = (item, name) => {
    if (!item.start) return mapTime(item, name);
    const result = { ...item, start: mapTime(item.start, name) };
    if (item.end) result.end = mapTime(item.end, name);
    return result;
  };
  const mapProperty = (property) => {
    const { name, params } = property;
    if (!params.TZID) return property;
    const walls = readWalls(property);
    const TZID = params.TZID.map((zone) => rename(zone, walls, name));
    const copy = Object.assign(Object.create(null), params, { TZID });
    return { ...property, params: copy };
  };
  const mapComponent = (component) => {
    const { name, properties, components } = component;
    return {
      name,
      properties: properties.map(mapProperty),
      components: components.map(mapComponent),
    };
  };
  const mapRest = (record) => {
    const result = { ...record };
    const { extra, components } = record;
    if (extra) result.extra = extra.map(mapProperty);
    if (components) result.components = components.map(mapComponent);
    return result;
  };
  const result = mapRest(event);
  for (const field of Object.keys(TIME_FIELDS)) {
    if (!event[field]) continue;
    result[field] = mapTime(event[field], TIME_FIELDS[field]);
  }
  const { include, exclude, alarms } = event;
  if (include) result.include = include.map((item) => mapDate(item, 'RDATE'));
  if (exclude) result.exclude = exclude.map((item) => mapDate(item, 'EXDATE'));
  if (alarms) result.alarms = alarms.map(mapRest);
  return result;
};

const findUses = (events) => {
  const uses = new Map();
  const visit = (zone, walls, name) => {
    const use = uses.get(zone) ?? { first: Infinity, last: -Infinity };
    const isLatest = LATEST_USE.includes(name);
    for (const wall of walls) {
      use.first = Math.min(use.first, wall);
      if (isLatest) use.last = Math.max(use.last, wall);
    }
    uses.set(zone, use);
    return zone;
  };
  for (const event of events) mapZones(event, visit);
  return uses;
};

const readZoneName = ({ properties }) => {
  const property = properties.find(({ name }) => name === 'TZID');
  return property ? parseText(property.value).text : '';
};

// Zones by name, the first of several with one name is used
const readZones = ({ zones = [] }) => {
  const result = new Map();
  for (const component of zones) {
    const name = readZoneName(component);
    if (name !== '' && !result.has(name)) result.set(name, component);
  }
  return result;
};

const renameZone = (component, zone) => {
  const properties = component.properties.map((property) => {
    if (property.name !== 'TZID') return property;
    return { ...property, value: formatText(zone) };
  });
  return { ...component, properties };
};

const createOffset = ({ zones }, name) => {
  const offsetAt = (instant) => zones.instantToWall(instant, name) - instant;
  return offsetAt;
};

// Each side is { context, name }. Compares the offsets at regular instants
// and at both sides of each change between them.
const isSameZone = (left, right, first, last) => {
  const from = left.context.zones.wallToInstant(first, left.name);
  if (right.context.zones.wallToInstant(first, right.name) !== from) {
    return false;
  }
  const leftAt = createOffset(left.context, left.name);
  const rightAt = createOffset(right.context, right.name);
  const isSameAt = (instant) => leftAt(instant) === rightAt(instant);
  if (!isSameAt(from)) return false;
  const end = Math.max(from, last) + HORIZON;
  let instant = from;
  while (instant < end) {
    const next = Math.min(instant + ZONE_STEP, end);
    if (!isSameAt(next)) return false;
    const offset = leftAt(instant);
    if (leftAt(next) !== offset) {
      let low = instant;
      let high = next;
      while (high - low > SECOND) {
        const half = Math.floor((high - low) / 2 / SECOND) * SECOND;
        const middle = low + half;
        if (leftAt(middle) === offset) low = middle;
        else high = middle;
      }
      if (!isSameAt(low) || !isSameAt(high)) return false;
    }
    instant = next;
  }
  return true;
};

// Finds the zones that the events of a message need in the calendar.
// Returns all zones of the result and the new names.
const adoptZones = (data, message, events, contexts) => {
  const known = readZones(data);
  const given = readZones(message);
  const uses = findUses(events);
  const { zones = [], events: stored = [] } = data;
  const result = [...zones];
  const names = new Map();
  let taken = null;
  const isTaken = (name) => {
    if (!taken) taken = findUses([...stored, data]);
    return isSystemZone(name) || taken.has(name) || uses.has(name);
  };
  const add = (name, component) => {
    known.set(name, component);
    result.push(component);
  };
  for (const [name, use] of uses) {
    const own = known.get(name);
    const other = given.get(name);
    const isSystem = isSystemZone(name);
    if (!own && !isSystem) {
      if (other) add(name, other);
      continue;
    }
    if (!other && (!own || !isSystem)) continue;
    if (own && other && JSON.stringify(own) === JSON.stringify(other)) continue;
    const first = Number.isFinite(use.first) ? use.first : 0;
    const last = Math.max(first, use.last);
    const source = { context: contexts.message, name };
    const isSame = (target, context) =>
      isSameZone(source, { context, name: target }, first, last);
    if (isSame(name, contexts.source)) continue;
    const component = other ?? buildZone(name, first, last);
    for (let number = 2; !names.has(name); number++) {
      const next = `${name}-${number}`;
      if (known.has(next)) {
        const added = { zones: [known.get(next)] };
        const context = createContext(added, contexts.message.steps);
        // The same zone may be there from an earlier message
        if (isSame(next, context)) names.set(name, next);
      } else if (!isTaken(next)) {
        add(next, renameZone(component, next));
        names.set(name, next);
      }
    }
  }
  return { zones: result, names };
};

// Building of messages

const createMessage = (data, method, events) => {
  const uses = findUses(events);
  const zones = [];
  for (const [name, component] of readZones(data)) {
    if (uses.has(name)) zones.push(component);
  }
  return checkCalendar({ method, events, zones });
};

const openStore = (data, uid) => {
  const store = new Store(data, uid);
  if (store.own.length === 0) throw unknownUid();
  return store;
};

const request = (data, uid, now) => {
  const store = openStore(data, uid);
  const series = store.find(null);
  if (series?.event.status === 'CANCELLED') {
    throw invalid('Cancelled event can not be requested');
  }
  const events = [];
  const cancelled = [];
  for (const { event } of store.own) {
    if (event.status !== 'CANCELLED') {
      events.push(event);
      continue;
    }
    if (!series || hasRange(event)) {
      throw invalid('Cancelled event can not be requested');
    }
    cancelled.push(event);
  }
  const prepare = (event) => {
    if (!event.organizer) throw missing('ORGANIZER');
    if (!event.attendees) throw missing('ATTENDEE');
    const cleaned = forgetReplies(omitExtra(event, ['REQUEST-STATUS']));
    const { summary = '' } = event;
    const result = { ...cleaned, stamp: now, summary };
    if (event.recurrenceId || cancelled.length === 0) return result;
    const { exclude = [] } = event;
    result.exclude = [...exclude];
    for (const { recurrenceId } of cancelled) {
      if (scaleOf(recurrenceId) !== scaleOf(event.start)) continue;
      result.exclude.push(recurrenceId);
    }
    const sequence = Math.max(...[event, ...cancelled].map(sequenceOf));
    if (sequence > 0) result.sequence = sequence;
    return result;
  };
  return createMessage(data, 'REQUEST', events.map(prepare));
};

const createComment = (comment) => {
  if (typeof comment !== 'string') {
    throw new TypeError('Comment must be a string');
  }
  const value = formatText(comment);
  return { name: 'COMMENT', params: Object.create(null), value };
};

// Events that a reply or a cancellation is about, with the RECURRENCE-ID
// that they have in the message
const selectEvents = (store, recurrenceId) => {
  if (recurrenceId !== undefined) {
    time.checkDateTime(recurrenceId);
    const point = pointOf(recurrenceId, store.context);
    const entry = store.find(point);
    if (entry) return [{ ...entry.event, recurrenceId }];
    if (!store.find(null)) throw invalid('RECURRENCE-ID is not an instance');
    return [{ ...createOverride(store, point), recurrenceId }];
  }
  const series = store.find(null);
  if (series) return [series.event];
  const events = store.own.map(({ event }) => event);
  const zones = new Set(events.map((event) => event.recurrenceId.zone));
  if (zones.size === 1) return events;
  return events.map((event) => {
    const { kind } = event.recurrenceId;
    const data = omit(event, ['start', 'end']);
    if (kind !== 'zoned') return data;
    const instant = toInstant(event.recurrenceId, store.context);
    return { ...data, recurrenceId: fromWall(instant, 'utc', 'UTC') };
  });
};

const createAnswer = (event, fields, comment) => {
  const { uid, organizer, start, summary, recurrenceId } = event;
  if (!organizer) throw missing('ORGANIZER');
  const result = { uid, organizer, start, summary, recurrenceId, ...fields };
  if (comment !== undefined) result.extra = [createComment(comment)];
  for (const key of Object.keys(result)) {
    if (result[key] === undefined) delete result[key];
  }
  return result;
};

const reply = (data, uid, address, status, options, now) => {
  const { recurrenceId, comment } = options ?? {};
  if (!ANSWERS.includes(status)) throw invalid('Status is not an answer');
  const store = openStore(data, uid);
  const events = [];
  for (const event of selectEvents(store, recurrenceId)) {
    const { attendees = [], sequence, start, end } = event;
    const attendee = attendees.find((item) => isAmong(item, [address]));
    if (!attendee) continue;
    const names = [...REPLY_PARAMS, 'PARTSTAT', 'RSVP'];
    const person = omit(omitParams(attendee, names), ['rsvp']);
    const fields = { stamp: now, sequence };
    fields.attendees = [{ ...person, status }];
    // Only one VTIMEZONE is allowed in a REPLY
    const zone = event.recurrenceId?.zone ?? start?.zone;
    if (start?.zone !== zone) fields.start = undefined;
    else if (end?.zone === zone) fields.end = end;
    events.push(createAnswer(event, fields, comment));
  }
  if (events.length === 0) throw notParticipant();
  return createMessage(data, 'REPLY', events);
};

const cancel = (data, uid, options, now) => {
  const { recurrenceId, comment, attendees: addresses } = options ?? {};
  if (addresses !== undefined) {
    if (!Array.isArray(addresses)) {
      throw new TypeError('Attendees must be an array');
    }
    if (addresses.length === 0) throw invalid('List of attendees is empty');
  }
  const store = openStore(data, uid);
  const last = Math.max(...store.own.map(({ event }) => sequenceOf(event)));
  const fields = { stamp: now, sequence: last + 1 };
  const selected = selectEvents(store, recurrenceId).map(forgetReplies);
  if (!addresses) {
    fields.status = 'CANCELLED';
    const events = selected.map((event) => {
      const { attendees } = event;
      return createAnswer(event, { ...fields, attendees }, comment);
    });
    return createMessage(data, 'CANCEL', events);
  }
  const invited = selected.flatMap(({ attendees = [] }) => attendees);
  for (const address of addresses) {
    if (!invited.some((item) => isAmong(item, [address]))) {
      throw notParticipant();
    }
  }
  const events = [];
  for (const event of selected) {
    const { attendees: all = [] } = event;
    const attendees = all.filter((item) => isAmong(item, addresses));
    // Without an attendee it would cancel the event for everybody
    if (attendees.length === 0) continue;
    events.push(createAnswer(event, { ...fields, attendees }, comment));
  }
  return createMessage(data, 'CANCEL', events);
};

// Applying of messages

const applyRequest = (store, events, context) => {
  const points = events.map((event) => findPoint(event, context));
  const keys = new Set(points.map(keyOf));
  let hasNewSeries = false;
  events.forEach((event, index) => {
    const point = points[index];
    const entry = store.find(point);
    if (entry && !isNewerEvent(event, entry.event)) return;
    if (!entry && point && !hasNewSeries) {
      const series = store.find(null);
      const isStale = series && sequenceOf(event) < sequenceOf(series.event);
      if (isStale) return;
    }
    const data = forgetReplies(omitExtra(event, ['REQUEST-STATUS']));
    if (entry) store.replace(entry, data, true);
    else store.add(data, point, true);
    if (point) return;
    hasNewSeries = true;
    // The message has the entire series, so other old overrides are obsolete
    store.removeOld(sequenceOf(event), keys);
  });
};

const applyCancelTo = (event, message) => {
  const { attendees: removed = [], stamp } = message;
  const sequence = sequenceOf(message);
  const isUninvited = message.status === undefined && removed.length > 0;
  if (!isUninvited) return { ...event, status: 'CANCELLED', sequence, stamp };
  const { attendees = [] } = event;
  const addresses = removed.map(({ address }) => address);
  const rest = attendees.filter((item) => !isAmong(item, addresses));
  return { ...withAttendees(event, rest), sequence, stamp };
};

const applyCancel = (store, events, context) => {
  for (const message of events) {
    const point = findPoint(message, context);
    if (!point) {
      for (const entry of store.own) {
        if (!isNewerEvent(message, entry.event)) continue;
        store.replace(entry, applyCancelTo(entry.event, message));
      }
      continue;
    }
    const change = (event) => {
      const result = applyCancelTo(event, message);
      return hasRange(message) ? setRange(result, true) : result;
    };
    const entry = store.find(point);
    if (entry) {
      if (!isNewerEvent(message, entry.event)) continue;
      store.replace(entry, change(entry.event));
    } else if (store.find(null)) {
      const base = store.findBase(point).event;
      if (sequenceOf(message) < sequenceOf(base)) continue;
      store.add(change(createOverride(store, point)), point, false);
    } else {
      const { start = message.recurrenceId } = message;
      const data = omitExtra(omit(message, ['alarms']), ['REQUEST-STATUS']);
      const event = forgetReplies({ ...data, start });
      store.add(change(event), point, true);
    }
  }
};

const readLastReply = ({ params = {} }) => {
  const { [REPLY_SEQUENCE]: sequences, [REPLY_STAMP]: stamps } = params;
  if (!sequences || !stamps) return null;
  const sequence = Number(sequences[0]);
  if (!Number.isSafeInteger(sequence)) return null;
  try {
    return { sequence, stamp: toWall(time.parseDateTime(stamps[0])) };
  } catch {
    return null;
  }
};

const isRepliedLater = (attendee, message) => {
  const last = readLastReply(attendee);
  return last !== null && !isNewer(revisionOf(message), last);
};

const applyReply = (store, events, context) => {
  for (const message of events) {
    const point = findPoint(message, context);
    const [{ address, status = 'NEEDS-ACTION' }] = message.attendees;
    const entry = store.find(point);
    if (!entry && !store.find(null)) {
      if (!point) throw unknownUid();
      throw invalid('RECURRENCE-ID is not an instance');
    }
    const base = entry || store.findBase(point);
    if (sequenceOf(message) < sequenceOf(base.event)) continue;
    const event = entry ? entry.event : createOverride(store, point);
    const { attendees = [] } = event;
    const isSender = (item) => sameAddress(item.address, address);
    const attendee = attendees.find(isSender);
    if (!attendee) throw notParticipant();
    if (isRepliedLater(attendee, message)) continue;
    const changed = attendees.map((item) => {
      if (!isSender(item)) return item;
      const person = omitParams(item, ['PARTSTAT']);
      const params = Object.assign(Object.create(null), person.params);
      params[REPLY_SEQUENCE] = [String(sequenceOf(message))];
      params[REPLY_STAMP] = [time.formatDateTime(message.stamp)];
      return { ...person, status, params };
    });
    const result = { ...event, attendees: changed };
    if (entry) store.replace(entry, result);
    else store.add(result, point, false);
  }
};

const METHODS = {
  REQUEST: applyRequest,
  REPLY: applyReply,
  CANCEL: applyCancel,
};

const FIELD_NAMES = {
  stamp: 'DTSTAMP',
  start: 'DTSTART',
  summary: 'SUMMARY',
  organizer: 'ORGANIZER',
  attendees: 'ATTENDEE',
};

const checkMessage = ({ method, events = [] }) => {
  const isSupported = method !== undefined && Object.hasOwn(METHODS, method);
  if (!isSupported || events.length === 0) {
    throw new CalendarError('UNSUPPORTED_METHOD', 'Message can not be applied');
  }
  const [{ uid }] = events;
  for (const event of events) {
    if (event.uid !== uid) throw invalid('Message has several events');
    for (const field of REQUIRED[method]) {
      if (event[field] === undefined) throw missing(FIELD_NAMES[field]);
    }
    if (method === 'REPLY' && event.attendees.length > 1) {
      throw invalid('Reply has several attendees');
    }
  }
};

const apply = (data, message) => {
  checkMessage(message);
  const { method, events } = message;
  const [{ uid }] = events;
  const store = new Store(data, uid);
  if (method !== 'REQUEST' && store.own.length === 0) throw unknownUid();
  const context = createContext(message);
  const series = events.filter(({ recurrenceId }) => !recurrenceId);
  const overrides = events.filter(({ recurrenceId }) => recurrenceId);
  METHODS[method](store, series.concat(overrides), context);
  if (!store.isChanged) return data;
  const added = store.entries.filter(({ isAdded }) => isAdded);
  const contexts = { source: store.context, message: context };
  const addedEvents = added.map(({ event }) => event);
  const { zones, names } = adoptZones(data, message, addedEvents, contexts);
  const rename = (zone) => names.get(zone) ?? zone;
  const result = store.entries.map(({ event, isAdded }) =>
    isAdded && names.size > 0 ? mapZones(event, rename) : event,
  );
  const calendar = { ...data, events: result };
  if (zones.length > 0) calendar.zones = zones;
  return calendar;
};

module.exports = { request, reply, cancel, apply, sameAddress };
