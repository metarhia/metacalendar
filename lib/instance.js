'use strict';

const { invalid } = require('./error.js');
const { DAY, toWall, fromWall, parseDuration } = require('./time.js');
const { expand } = require('./recurrence.js');
const { isSameZone } = require('./schema.js');

const same = (value) => value;

const isDateOnly = ({ kind }) => kind === 'date';

// Reading and writing of local times in the zone of a date-time
const clockOf = ({ kind, zone }, zones) => {
  // A calendar may have a VTIMEZONE with the name UTC
  if (kind === 'utc') return { toInstant: same, toWall: same };
  return {
    toInstant: (wall) => zones.wallToInstant(wall, zone),
    toWall: (instant) => zones.instantToWall(instant, zone),
  };
};

const toMoment = (time, zones) => {
  const { kind, zone } = time;
  return { instant: zones.toInstant(time), kind, zone, wall: toWall(time) };
};

// Date-time of an instant with the kind and zone of a sample. A local time
// means the first pass of an overlap, so the second one is given in UTC.
const createAt = (instant, sample, zones, create = fromWall) => {
  const { kind, zone } = sample;
  const clock = clockOf(sample, zones);
  const wall = clock.toWall(instant);
  if (kind !== 'date' && clock.toInstant(wall) !== instant) {
    return create(instant, 'utc', 'UTC');
  }
  return create(wall, kind, zone);
};

// Original starts that the rule of an event gives between two instants
const expandSeries = function* ({ start, rule }, limits, { zones, steps }) {
  const { kind, zone } = start;
  const { toInstant } = clockOf(start, zones);
  const range = { start: toWall(start), isDate: isDateOnly(start), ...limits };
  for (const wall of expand({ rule, toInstant, steps, ...range })) {
    yield { instant: toInstant(wall), kind, zone, wall };
  }
};

const exactLength = (start, end, zones) => {
  const length = zones.toInstant(end) - zones.toInstant(start);
  if (length > 0) return length;
  // The start may be in a gap and move after the end
  if (isSameZone(start, end)) return toWall(end) - toWall(start);
  throw invalid('End must be after start');
};

const lengthOf = ({ start, end, duration }, zones) => {
  if (duration !== undefined) return parseDuration(duration);
  const isDate = isDateOnly(start);
  if (!end) return { days: isDate ? 1 : 0, exact: 0 };
  if (!isDate) return { days: 0, exact: exactLength(start, end, zones) };
  return { days: (toWall(end) - toWall(start)) / DAY, exact: 0 };
};

const addLength = ({ days, exact }, startsAt, wall, clock) => {
  if (days === 0) return startsAt + exact;
  const nominal = days * DAY;
  const end = clock.toInstant(wall + nominal) + exact;
  if (end > startsAt) return end;
  // A whole day may be in a gap, then the start is on the next day
  return clock.toInstant(clock.toWall(startsAt) + nominal) + exact;
};

// The instant when an event or a period ends
const endOf = (item, zones) => {
  const { start } = item;
  const length = lengthOf(item, zones);
  const startsAt = zones.toInstant(start);
  return addLength(length, startsAt, toWall(start), clockOf(start, zones));
};

// How a range, given by the moment of its RECURRENCE-ID, moves the original
// starts of its instances. Nothing moves without a range.
const createMove = (start, zones, range = null) => {
  const clock = clockOf(start, zones);
  const move = { start, clock, shift: 0, isMoved: false, isRounded: false };
  if (!range) return move;
  const isSame = isSameZone(range, start);
  const local = isSame ? range.wall : clock.toWall(range.instant);
  move.shift = toWall(start) - local;
  move.isRounded = isDateOnly(start) && !isDateOnly(range);
  move.isMoved = move.shift !== 0 || move.isRounded;
  return move;
};

const moveMoment = (move, moment) => {
  const { start, clock, shift, isMoved, isRounded } = move;
  const { instant } = moment;
  const isSame = isSameZone(moment, start);
  const local = isSame ? moment.wall : clock.toWall(instant);
  if (!isMoved) return { startsAt: instant, wall: local };
  const moved = local + shift;
  const wall = isRounded ? Math.round(moved / DAY) * DAY : moved;
  return { startsAt: clock.toInstant(wall), wall };
};

module.exports = {
  clockOf,
  toMoment,
  createAt,
  expandSeries,
  lengthOf,
  addLength,
  endOf,
  createMove,
  moveMoment,
};
