'use strict';

const { CalendarError } = require('./error.js');
const { SECOND, DAY, toWall, fromWall, parseDuration } = require('./time.js');
const { checkDateTime, formatDateTime } = require('./time.js');
const { formatText } = require('./value.js');
const { checkUid, checkURI, parseDates } = require('./schema.js');
const { occurrences } = require('./occurrence.js');
const { sameAddress } = require('./scheduling.js');

const BUSY = 'BUSY';
const TENTATIVE = 'BUSY-TENTATIVE';

const byStart = (left, right) => left.startsAt - right.startsAt;

const hasDeclined = ({ attendees = [] }, address) =>
  attendees.some(
    (attendee) =>
      attendee.status === 'DECLINED' && sameAddress(attendee.address, address),
  );

const createFilter = (address) => {
  const known = new Map();
  return (event) => {
    if (event.transparent) return true;
    if (address === undefined) return false;
    const result = known.get(event) ?? hasDeclined(event, address);
    known.set(event, result);
    return result;
  };
};

const readPeriod = ({ start, end, duration }) => {
  if (start.kind !== 'utc') {
    throw new CalendarError('INVALID_VALUE', 'FREEBUSY must be in UTC');
  }
  const startsAt = toWall(start);
  if (end) return { startsAt, endsAt: toWall(end) };
  const { days, exact } = parseDuration(duration);
  return { startsAt, endsAt: startsAt + days * DAY + exact };
};

const readType = ({ params }) => {
  const [type = BUSY] = params.FBTYPE ?? [];
  const name = type.toUpperCase();
  // Every other type, also an unknown one, means that the time is busy
  return name === TENTATIVE || name === 'FREE' ? name : BUSY;
};

const readComponents = ({ components = [] }) => {
  const result = [];
  for (const { name, properties } of components) {
    if (name !== 'VFREEBUSY') continue;
    for (const property of properties) {
      if (property.name !== 'FREEBUSY') continue;
      const type = readType(property);
      for (const item of parseDates(property)) {
        const { startsAt, endsAt } = readPeriod(item);
        if (type !== 'FREE') result.push({ type, startsAt, endsAt });
      }
    }
  }
  return result;
};

// Joins sorted periods of one type that overlap or touch
const join = (periods) => {
  const result = [];
  let last = null;
  for (const { type, startsAt, endsAt } of periods) {
    if (last && startsAt <= last.endsAt) {
      last.endsAt = Math.max(last.endsAt, endsAt);
      continue;
    }
    last = { type, startsAt, endsAt };
    result.push(last);
  }
  return result;
};

// Both lists are joined, so one pass is enough
const subtract = (periods, others) => {
  const result = [];
  let position = 0;
  for (const { type, startsAt, endsAt } of periods) {
    while (position < others.length && others[position].endsAt <= startsAt) {
      position++;
    }
    let start = startsAt;
    for (let i = position; i < others.length; i++) {
      const other = others[i];
      if (other.startsAt >= endsAt) break;
      if (other.startsAt > start) {
        result.push({ type, startsAt: start, endsAt: other.startsAt });
      }
      start = other.endsAt;
    }
    if (start < endsAt) result.push({ type, startsAt: start, endsAt });
  }
  return result;
};

const freeBusy = (data, query) => {
  const { from, to, address } = query;
  const isHidden = createFilter(address);
  const lists = { [BUSY]: [], [TENTATIVE]: [] };
  const add = (type, period) => {
    const startsAt = Math.max(period.startsAt, from);
    const endsAt = Math.min(period.endsAt, to);
    if (startsAt < endsAt) lists[type].push({ type, startsAt, endsAt });
  };
  for (const item of occurrences(data, query, { isHidden })) {
    if (item.startsAt === item.endsAt) continue;
    add(item.event.status === 'TENTATIVE' ? TENTATIVE : BUSY, item);
  }
  for (const period of readComponents(data)) add(period.type, period);
  const busy = join(lists[BUSY].sort(byStart));
  const tentative = join(lists[TENTATIVE].sort(byStart));
  return [...busy, ...subtract(tentative, busy)].sort(byStart);
};

const roundDown = (instant) => Math.floor(instant / SECOND) * SECOND;
const roundUp = (instant) => Math.ceil(instant / SECOND) * SECOND;

const formatInstant = (instant) => {
  const time = fromWall(instant, 'utc', 'UTC');
  // The window may be out of the years that a date-time can have
  checkDateTime(time);
  return formatDateTime(time);
};

const createProperty = (name, value) => ({
  name,
  params: Object.create(null),
  value,
});

const writePeriod = ({ type, startsAt, endsAt }) => {
  const start = formatInstant(roundDown(startsAt));
  const end = formatInstant(roundUp(endsAt));
  const property = createProperty('FREEBUSY', `${start}/${end}`);
  property.params.FBTYPE = [type];
  return property;
};

const toFreeBusy = (data, uid, query, now) => {
  const { from, to, address } = query;
  const properties = [
    createProperty('UID', formatText(checkUid(uid))),
    createProperty('DTSTAMP', formatDateTime(now)),
  ];
  if (address !== undefined) {
    properties.push(createProperty('ORGANIZER', checkURI(address)));
  }
  const periods = freeBusy(data, query);
  properties.push(
    createProperty('DTSTART', formatInstant(roundDown(from))),
    createProperty('DTEND', formatInstant(roundUp(to))),
  );
  for (const period of periods) properties.push(writePeriod(period));
  return { components: [{ name: 'VFREEBUSY', properties, components: [] }] };
};

module.exports = { freeBusy, toFreeBusy };
