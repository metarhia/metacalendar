'use strict';

const { CalendarError } = require('./error.js');
const { DAY, wallOf, toWall, fromWall } = require('./time.js');
const { parseDuration } = require('./time.js');
const { expand, Steps } = require('./recurrence.js');
const { Zones } = require('./zone.js');
const { isSameZone, parseDates } = require('./schema.js');

const START_OF_TIME = wallOf(0, 1, 1);
const END_OF_TIME = wallOf(10000, 1, 1);
// Offsets differ by two days at most, so do nominal and exact days
const OFFSET_MARGIN = 2 * DAY;
// Around an instant, to see a change of the offset that is near
const SAMPLES = [-2 * DAY, 2 * DAY, 6 * DAY];

const same = (value) => value;

const isCancelled = ({ status }) => status === 'CANCELLED';

const isRange = ({ params }) => params?.['RECURRENCE-ID']?.RANGE !== undefined;

const isDateOnly = ({ kind }) => kind === 'date';

// Reading and writing of local times in the zone of a date-time
const clockOf = ({ kind, zone }, zones) => {
  if (kind === 'utc') return { toInstant: same, toWall: same };
  return {
    toInstant: (wall) => zones.wallToInstant(wall, zone),
    toWall: (instant) => zones.instantToWall(instant, zone),
  };
};

const createTime = (wall, kind, zone) => {
  if (wall >= START_OF_TIME && wall < END_OF_TIME) {
    return fromWall(wall, kind, zone);
  }
  throw new CalendarError('INVALID_VALUE', 'Occurrence is out of range');
};

// Date-time of an instant with the kind and zone of a sample. A local time
// means the first pass of an overlap, so the second one is given in UTC.
const toTime = (instant, sample, zones) => {
  const { kind, zone } = sample;
  const clock = clockOf(sample, zones);
  const wall = clock.toWall(instant);
  if (kind !== 'date' && clock.toInstant(wall) !== instant) {
    return createTime(instant, 'utc', 'UTC');
  }
  return createTime(wall, kind, zone);
};

const exactLength = (start, end, zones) => {
  const length = zones.toInstant(end) - zones.toInstant(start);
  if (length > 0) return length;
  // The start may be in a gap and move after the end
  if (isSameZone(start, end)) return toWall(end) - toWall(start);
  throw new CalendarError('INVALID_VALUE', 'End must be after start');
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

const isInside = (startsAt, endsAt, { from, to }) => {
  if (startsAt >= to) return false;
  return endsAt > startsAt ? endsAt > from : startsAt >= from;
};

const compareItems = (left, right) => {
  const byStart = left.startsAt - right.startsAt;
  if (byStart !== 0) return byStart;
  const byEnd = left.endsAt - right.endsAt;
  if (byEnd !== 0) return byEnd;
  const { uid } = left.event;
  const other = right.event.uid;
  if (uid !== other) return uid < other ? -1 : 1;
  return left.original - right.original;
};

// An index of date-times by instants. Two dates and two floating times are
// compared as local values, they may differ and mean the same instant.
const isSameTime = (left, right) => {
  const isLocal = left.kind === 'date' || left.kind === 'floating';
  return !isLocal || left.kind !== right.kind || left.wall === right.wall;
};

const findTime = (index, moment) => {
  const list = index.get(moment.instant);
  return list?.find((entry) => isSameTime(entry, moment));
};

const addTime = (index, moment) => {
  const list = index.get(moment.instant);
  if (list) list.push(moment);
  else index.set(moment.instant, [moment]);
};

const toMoment = (time, zones) => {
  const { kind, zone } = time;
  return { instant: zones.toInstant(time), kind, zone, wall: toWall(time) };
};

const isNewer = (left, right) => {
  const { sequence = 0, stamp } = left;
  const { sequence: otherSequence = 0, stamp: otherStamp } = right;
  if (sequence !== otherSequence) return sequence > otherSequence;
  if (!stamp || !otherStamp) return Boolean(stamp);
  return toWall(stamp) > toWall(otherStamp);
};

// The newest override for each original start
const selectNewest = (events, zones) => {
  const index = new Map();
  const result = [];
  for (const event of events) {
    const moment = toMoment(event.recurrenceId, zones);
    const known = findTime(index, moment);
    if (!known) {
      const entry = { ...moment, event };
      addTime(index, entry);
      result.push(entry);
    } else if (isNewer(event, known.event)) {
      known.event = event;
    }
  }
  return { index, list: result };
};

const readOverrides = (events, zones) => {
  const eventsOf = ({ list }) => list.map(({ event }) => event);
  const singles = events.filter((event) => !isRange(event));
  const single = selectNewest(singles, zones);
  const range = selectNewest(events.filter(isRange), zones);
  // An override of one instance is first, so it wins when both are equal
  const all = selectNewest([...eventsOf(single), ...eventsOf(range)], zones);
  const ranges = range.list.sort((a, b) => a.instant - b.instant);
  return { index: all.index, list: all.list, ranges };
};

// A property with additional parameters is in extra
const readExtra = ({ extra = [] }, name) =>
  extra
    .filter((property) => property.name === name)
    .flatMap((property) => parseDates(property));

const readExcluded = (event, zones) => {
  const { exclude = [] } = event;
  const index = new Map();
  for (const time of [...exclude, ...readExtra(event, 'EXDATE')]) {
    const moment = toMoment(time, zones);
    if (!findTime(index, moment)) addTime(index, moment);
  }
  return index;
};

const readPeriod = ({ start, end, duration }, zones) => {
  const moment = toMoment(start, zones);
  const { instant, wall } = moment;
  if (end) {
    return { ...moment, endsAt: instant + exactLength(start, end, zones) };
  }
  const length = parseDuration(duration);
  const endsAt = addLength(length, instant, wall, clockOf(start, zones));
  return { ...moment, endsAt };
};

// DTSTART and RDATE by instants, endsAt is known only for periods
const readFixed = (start, include, zones) => {
  const first = toMoment(start, zones);
  const fixed = new Map([[first.instant, { ...first, endsAt: -Infinity }]]);
  for (const item of include) {
    const moment = item.start
      ? readPeriod(item, zones)
      : { ...toMoment(item, zones), endsAt: -Infinity };
    const known = fixed.get(moment.instant);
    if (!known) fixed.set(moment.instant, moment);
    else known.endsAt = Math.max(known.endsAt, moment.endsAt);
  }
  return fixed;
};

// How instances from one original start to the next range become occurrences
const createPlan = (event, { zones, isHidden }, range = null) => {
  const { start } = event;
  const clock = clockOf(start, zones);
  const length = lengthOf(event, zones);
  const from = range ? range.instant : -Infinity;
  const plan = {
    event,
    clock,
    length,
    from,
    isHidden: isHidden(event),
    isRange: range !== null,
    shift: 0,
    isMoved: false,
    isRounded: false,
  };
  if (!range) return plan;
  const local = isSameZone(range, start)
    ? range.wall
    : clock.toWall(range.instant);
  plan.shift = toWall(start) - local;
  plan.isRounded = isDateOnly(start) && !isDateOnly(range);
  plan.isMoved = plan.shift !== 0 || plan.isRounded;
  return plan;
};

const moveMoment = (plan, moment) => {
  const { event, clock, shift, isMoved, isRounded } = plan;
  const { instant } = moment;
  const isSame = isSameZone(moment, event.start);
  const local = isSame ? moment.wall : clock.toWall(instant);
  if (!isMoved) return { startsAt: instant, wall: local };
  const moved = local + shift;
  const wall = isRounded ? Math.round(moved / DAY) * DAY : moved;
  return { startsAt: clock.toInstant(wall), wall };
};

// Limits of the difference between the move of an instant and plan.shift: the
// offset may change between the original and the new start
const moveLimits = ({ clock, shift, isMoved, isRounded }, instant) => {
  if (!isMoved) return { min: 0, max: 0 };
  const offsetsNear = (center) =>
    SAMPLES.map((distance) => {
      const time = Math.max(center + distance, START_OF_TIME);
      const point = Math.min(time, END_OF_TIME);
      return clock.toWall(point) - point;
    });
  const before = offsetsNear(instant);
  const after = offsetsNear(instant + shift);
  const rounding = isRounded ? DAY : 0;
  const min = Math.min(...before) - Math.max(...after) - rounding;
  const max = Math.max(...before) - Math.min(...after) + rounding;
  return { min, max };
};

// Original starts that may give an occurrence in the window
const originalWindow = (plan, { from, to }) => {
  const { length, shift } = plan;
  const { days, exact } = length;
  const margin = days === 0 ? 0 : OFFSET_MARGIN;
  const first = from - days * DAY - exact - margin - shift;
  const last = to - shift;
  const after = first - moveLimits(plan, first).max;
  const before = last - moveLimits(plan, last).min;
  return { after, before };
};

// Moved instances may change their order near a change of the offset. An item
// waits until no later instance can be before it.
const reorder = function* (items, plan) {
  let waiting = [];
  let knownDay = NaN;
  let min = 0;
  for (const item of items) {
    waiting.push(item);
    const day = Math.floor(item.original / DAY) * DAY;
    if (day !== knownDay) {
      knownDay = day;
      min = moveLimits(plan, day).min;
    }
    const bound = item.original + plan.shift + min;
    const ready = waiting.filter(({ startsAt }) => startsAt <= bound);
    if (ready.length === 0) continue;
    waiting = waiting.filter(({ startsAt }) => startsAt > bound);
    yield* ready.sort(compareItems);
  }
  yield* waiting.sort(compareItems);
};

const createItem = (event, original, recurrenceId, times, zones) => {
  const { startsAt, endsAt, endSample, isSameStart } = times;
  const start = isSameStart
    ? recurrenceId
    : toTime(startsAt, event.start, zones);
  const end = toTime(endsAt, endSample, zones);
  return { event, original, recurrenceId, start, end, startsAt, endsAt };
};

const toOccurrence = (item) => {
  const { event, recurrenceId, start, end, startsAt, endsAt } = item;
  if (!recurrenceId) return { event, start, end, startsAt, endsAt };
  return { event, recurrenceId, start, end, startsAt, endsAt };
};

// The original start with the kind and zone of the series
const toIdentity = (moment, start, zones) => {
  const { instant, kind, zone, wall } = moment;
  const own = fromWall(wall, kind, zone);
  if (!start || isSameZone(moment, start)) return own;
  const time = toTime(instant, start, zones);
  return zones.toInstant(time) === instant ? time : own;
};

const readOverride = (moment, seriesStart, context) => {
  const { zones } = context;
  const { event, instant } = moment;
  const { start, end } = event;
  const startsAt = zones.toInstant(start);
  const clock = clockOf(start, zones);
  const length = lengthOf(event, zones);
  const endsAt = addLength(length, startsAt, toWall(start), clock);
  if (!isInside(startsAt, endsAt, context)) return null;
  const recurrenceId = toIdentity(moment, seriesStart, zones);
  const endSample = end || start;
  const times = { startsAt, endsAt, endSample, isSameStart: false };
  return createItem(event, instant, recurrenceId, times, zones);
};

const readSeries = (event, overrides, context) => {
  const { zones } = context;
  const { start, rule, include = [] } = event;
  const dates = [...include, ...readExtra(event, 'RDATE')];
  const plans = [createPlan(event, context)];
  for (const range of overrides.ranges) {
    plans.push(createPlan(range.event, context, range));
  }
  return {
    event,
    isRecurring: rule !== undefined || dates.length > 0,
    fixed: readFixed(start, dates, zones),
    excluded: readExcluded(event, zones),
    overridden: overrides.index,
    plans,
  };
};

// Gives null for an instance that is removed or is not in the window
const readInstance = (series, plan, moment, context) => {
  const { zones } = context;
  const { excluded, overridden, isRecurring } = series;
  if (plan.isHidden || findTime(excluded, moment)) return null;
  if (findTime(overridden, moment)) return null;
  const { event, clock, length, isRange } = plan;
  const { startsAt, wall } = moveMoment(plan, moment);
  const isPeriod = !isRange && moment.endsAt > startsAt;
  const endsAt = isPeriod
    ? moment.endsAt
    : addLength(length, startsAt, wall, clock);
  if (!isInside(startsAt, endsAt, context)) return null;
  const hasIdentity = isRecurring || isRange;
  const recurrenceId = hasIdentity
    ? toIdentity(moment, series.event.start, zones)
    : null;
  const endSample = isPeriod ? event.start : event.end || event.start;
  // Most instances start at their original time: one record is enough
  const isSameStart =
    hasIdentity &&
    startsAt === moment.instant &&
    isSameZone(moment, event.start) &&
    isSameZone(recurrenceId, event.start) &&
    clock.toWall(startsAt) === moment.wall;
  const times = { startsAt, endsAt, endSample, isSameStart };
  return createItem(event, moment.instant, recurrenceId, times, zones);
};

const findPlan = (plans, instant) => {
  let low = 0;
  let high = plans.length;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (plans[middle].from <= instant) low = middle;
    else high = middle;
  }
  return plans[low];
};

const readFixedItems = (series, context) => {
  const items = [];
  for (const moment of series.fixed.values()) {
    const plan = findPlan(series.plans, moment.instant);
    const item = readInstance(series, plan, moment, context);
    if (item) items.push(item);
  }
  return items;
};

const expandRule = function* (series, plan, limits, context) {
  const { event, fixed } = series;
  const { start, rule } = event;
  const { kind, zone } = start;
  const { zones, steps } = context;
  const { toInstant } = clockOf(start, zones);
  const options = { start: toWall(start), rule, toInstant, steps, ...limits };
  for (const wall of expand(options)) {
    const instant = toInstant(wall);
    if (instant < plan.from || fixed.has(instant)) continue;
    const moment = { instant, kind, zone, wall, endsAt: -Infinity };
    const item = readInstance(series, plan, moment, context);
    if (item) yield item;
  }
};

const readStreams = (series, context) => {
  const { event, plans } = series;
  const streams = [];
  if (!event.rule) return streams;
  for (let i = 0; i < plans.length; i++) {
    const plan = plans[i];
    if (plan.isHidden) continue;
    const next = i + 1 < plans.length ? plans[i + 1].from : Infinity;
    const window = originalWindow(plan, context);
    const after = Math.max(window.after, plan.from);
    const before = Math.min(window.before, next);
    if (before <= after) continue;
    const items = expandRule(series, plan, { after, before }, context);
    streams.push(plan.isMoved ? reorder(items, plan) : items);
  }
  return streams;
};

const groupByUid = (events) => {
  const groups = new Map();
  for (const event of events) {
    if (!event.start) {
      throw new CalendarError('MISSING_PROPERTY', 'DTSTART is required');
    }
    const { uid, recurrenceId } = event;
    let group = groups.get(uid);
    if (!group) {
      group = { series: [], overrides: [] };
      groups.set(uid, group);
    }
    if (recurrenceId) group.overrides.push(event);
    else group.series.push(event);
  }
  return groups.values();
};

const readGroup = ({ series, overrides }, context) => {
  const { zones, isHidden } = context;
  const isVisible = (event) => !isHidden(event);
  const hasVisible = overrides.some(isVisible);
  // A range gives other instances of a hidden series
  const hasRange = overrides.some(
    (event) => isRange(event) && isVisible(event),
  );
  const active = series.filter(
    (event) => !isCancelled(event) && (hasRange || isVisible(event)),
  );
  const items = [];
  const streams = [];
  if (active.length === 0 && !hasVisible) return { items, streams };
  const selected = readOverrides(overrides, zones);
  const seriesStart = series.length > 0 ? series[0].start : null;
  for (const moment of selected.list) {
    if (isHidden(moment.event)) continue;
    const item = readOverride(moment, seriesStart, context);
    if (item) items.push(item);
  }
  for (const event of active) {
    const data = readSeries(event, selected, context);
    for (const item of readFixedItems(data, context)) items.push(item);
    for (const stream of readStreams(data, context)) streams.push(stream);
  }
  return { items, streams };
};

const siftDown = (heap, position) => {
  const head = heap[position];
  let index = position;
  while (true) {
    let child = index * 2 + 1;
    if (child >= heap.length) break;
    const right = child + 1;
    if (right < heap.length) {
      if (compareItems(heap[right].item, heap[child].item) < 0) child = right;
    }
    if (compareItems(head.item, heap[child].item) <= 0) break;
    heap[index] = heap[child];
    index = child;
  }
  heap[index] = head;
};

const merge = function* (streams) {
  const heap = [];
  for (const stream of streams) {
    const { value, done } = stream.next();
    if (!done) heap.push({ item: value, stream });
  }
  for (let i = (heap.length >>> 1) - 1; i >= 0; i--) siftDown(heap, i);
  while (heap.length > 0) {
    const head = heap[0];
    yield head.item;
    const { value, done } = head.stream.next();
    if (!done) {
      head.item = value;
    } else {
      const last = heap.pop();
      if (heap.length === 0) return;
      heap[0] = last;
    }
    siftDown(heap, 0);
  }
};

const generate = function* (events, context) {
  const items = [];
  const streams = [];
  for (const group of groupByUid(events)) {
    const result = readGroup(group, context);
    for (const item of result.items) items.push(item);
    for (const stream of result.streams) streams.push(stream);
  }
  items.sort(compareItems);
  streams.push(items.values());
  for (const item of merge(streams)) yield toOccurrence(item);
};

// An event for which options.isHidden is true gives nothing, but an override
// still replaces its instance. Options are checked at the call.
const occurrences = (data, query, options = {}) => {
  const { events = [], zones: components = [] } = data;
  const { from, to, zone, zones: order } = query;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) {
    throw new TypeError('Window must have from and to in order');
  }
  const { isHidden: isIgnored = isCancelled } = options;
  const isHidden = (event) => isCancelled(event) || isIgnored(event);
  const steps = new Steps(query.steps);
  const zoneReader = new Zones({ components, order, zone, steps });
  const context = { from, to, zones: zoneReader, steps, isHidden };
  return generate(events, context);
};

module.exports = { occurrences };
