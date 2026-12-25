'use strict';

const { CalendarError } = require('./error.js');
const { SECOND, MINUTE, HOUR, DAY } = require('./time.js');
const { wallOf, createDateTime } = require('./time.js');
const { checkDateTime, parseDateTime } = require('./time.js');
const { formatDateTime, toWall } = require('./time.js');

const WEEK = 7 * DAY;
const DEFAULT_STEPS = 1000000;
const END_OF_TIME = wallOf(10000, 1, 1);
// Local time and UTC differ by a day at most, and so does a gap
const OFFSET_MARGIN = 2 * DAY;
const GAP_MARGIN = 3 * DAY;

// Indexes are the same as in Date.prototype.getUTCDay
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const EPOCH_WEEKDAY = 4;
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const FREQUENCIES = [
  'SECONDLY',
  'MINUTELY',
  'HOURLY',
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'YEARLY',
];

// Work that the steps of the specification do not show. Ordinary rules have
// shorter lists, and yearly rules for a date in one month take nothing extra.
const FREE_ITEMS = 32;
const ITEMS_IN_STEP = 4;
const STEPS_IN_MONTH = 2;

const TIME_UNITS = { SECONDLY: SECOND, MINUTELY: MINUTE, HOURLY: HOUR };

const SCALARS = [
  ['INTERVAL', 'interval'],
  ['COUNT', 'count'],
];

const LISTS = [
  { name: 'BYSECOND', field: 'bySecond', min: 0, max: 60 },
  { name: 'BYMINUTE', field: 'byMinute', min: 0, max: 59 },
  { name: 'BYHOUR', field: 'byHour', min: 0, max: 23 },
  { name: 'BYMONTHDAY', field: 'byMonthDay', min: -31, max: 31 },
  { name: 'BYYEARDAY', field: 'byYearDay', min: -366, max: 366 },
  { name: 'BYWEEKNO', field: 'byWeekNo', min: -53, max: 53 },
  { name: 'BYMONTH', field: 'byMonth', min: 1, max: 12 },
  { name: 'BYSETPOS', field: 'bySetPos', min: -366, max: 366 },
];

// The order of parts in a written rule
const PARTS = new Map([
  ['FREQ', 'freq'],
  ...SCALARS,
  ['UNTIL', 'until'],
  ['WKST', 'weekStart'],
  ...LISTS.slice(0, 3).map(({ name, field }) => [name, field]),
  ['BYDAY', 'byDay'],
  ...LISTS.slice(3).map(({ name, field }) => [name, field]),
]);

const FIELDS = new Set(PARTS.values());
const TIME_FIELDS = ['bySecond', 'byMinute', 'byHour'];

const DAY_FREQUENCIES = {
  byMonthDay: FREQUENCIES.filter((freq) => freq !== 'WEEKLY'),
  byYearDay: ['SECONDLY', 'MINUTELY', 'HOURLY', 'YEARLY'],
  byWeekNo: ['YEARLY'],
};

const UNTIL_KINDS = {
  date: 'date',
  floating: 'floating',
  utc: 'utc',
  zoned: 'utc',
};

const UNSIGNED = /^\d+$/;
const SIGNED = /^[+-]?\d{1,3}$/;
const WEEKDAY = /^(-?[1-9]\d?)?(SU|MO|TU|WE|TH|FR|SA)$/;
const RAW_WEEKDAY = /^([+-]?\d{1,2})?([A-Z]{2})$/;

const invalid = (message) => new CalendarError('INVALID_VALUE', message);

class Steps {
  #limit = 0;
  #used = 0;

  constructor(limit = DEFAULT_STEPS) {
    this.#limit = limit;
  }

  take(count = 1) {
    if (this.#used + count > this.#limit) {
      throw new CalendarError('LIMIT_EXCEEDED', 'Too many recurrence steps');
    }
    this.#used += count;
  }
}

const checkPositive = (value, field) => {
  if (typeof value !== 'number') {
    throw new TypeError(`Rule ${field} must be a number`);
  }
  if (!Number.isSafeInteger(value) || value < 1) {
    throw invalid(`Rule ${field} must be a positive integer`);
  }
  return value;
};

const checkList = (list, field) => {
  if (!Array.isArray(list)) throw new TypeError(`Rule ${field} must be a list`);
  if (list.length === 0) throw invalid(`Rule ${field} is empty`);
};

const checkNumbers = (list, { field, min, max }) => {
  checkList(list, field);
  for (const value of list) {
    if (typeof value !== 'number') {
      throw new TypeError(`Rule ${field} must be a list of numbers`);
    }
    const isInside = value >= min && value <= max;
    const isZero = value === 0 && min < 0;
    if (!Number.isInteger(value) || !isInside || isZero) {
      throw invalid(`Rule ${field} is out of range`);
    }
  }
  return [...list];
};

const parseWeekday = (text) => {
  const match = WEEKDAY.exec(text);
  if (!match) throw invalid('Rule has a wrong weekday');
  const [, position = '0', name] = match;
  const number = Number(position);
  if (Math.abs(number) > 53) throw invalid('Rule byDay is out of range');
  return { weekday: WEEKDAYS.indexOf(name), number };
};

const checkWeekdays = (list, { freq, byWeekNo }) => {
  checkList(list, 'byDay');
  const isNumbered = freq === 'MONTHLY' || freq === 'YEARLY';
  const canHaveNumber = isNumbered && byWeekNo === undefined;
  for (const text of list) {
    if (typeof text !== 'string') {
      throw new TypeError('Rule byDay must be a list of strings');
    }
    const { number } = parseWeekday(text);
    if (number !== 0 && !canHaveNumber) {
      throw invalid('Rule byDay can not have a number here');
    }
  }
  return [...list];
};

const checkWeekStart = (weekStart) => {
  if (typeof weekStart !== 'string') {
    throw new TypeError('Rule weekStart must be a string');
  }
  if (!WEEKDAYS.includes(weekStart)) throw invalid('Rule weekStart is wrong');
  return weekStart;
};

const checkUntil = (until) => {
  checkDateTime(until);
  const { kind, value, zone } = until;
  if (kind === 'zoned') throw invalid('Rule until must be in UTC');
  return createDateTime(kind, value, zone);
};

const checkStart = (rule, { kind }) => {
  const { until } = rule;
  if (until !== undefined && until.kind !== UNTIL_KINDS[kind]) {
    throw invalid('Rule until does not match the kind of start');
  }
  if (kind !== 'date') return;
  for (const field of TIME_FIELDS) {
    if (rule[field] !== undefined) {
      throw invalid(`Rule ${field} can not be used with a date`);
    }
  }
};

const checkCombination = (rule) => {
  const { freq, count, until, bySetPos } = rule;
  if (count !== undefined && until !== undefined) {
    throw invalid('Rule has both count and until');
  }
  for (const [field, frequencies] of Object.entries(DAY_FREQUENCIES)) {
    if (rule[field] !== undefined && !frequencies.includes(freq)) {
      throw invalid(`Rule ${field} can not be used with this freq`);
    }
  }
  if (bySetPos === undefined) return;
  const isPart = (field) => field.startsWith('by') && field !== 'bySetPos';
  if (!Object.keys(rule).some(isPart)) {
    throw invalid('Rule bySetPos needs another part');
  }
};

const checkRule = (rule, start) => {
  if (typeof rule !== 'object' || rule === null) {
    throw new TypeError('Rule must be an object');
  }
  for (const field of Object.keys(rule)) {
    if (!FIELDS.has(field)) throw invalid('Rule has an unknown part');
  }
  const { freq, until, weekStart, byDay } = rule;
  if (freq === undefined) throw invalid('Rule has no freq');
  if (typeof freq !== 'string') {
    throw new TypeError('Rule freq must be a string');
  }
  if (!FREQUENCIES.includes(freq)) throw invalid('Rule freq is unknown');
  const result = { freq };
  for (const [, field] of SCALARS) {
    const value = rule[field];
    if (value !== undefined) result[field] = checkPositive(value, field);
  }
  if (until !== undefined) result.until = checkUntil(until);
  if (weekStart !== undefined) result.weekStart = checkWeekStart(weekStart);
  if (byDay !== undefined) result.byDay = checkWeekdays(byDay, rule);
  for (const part of LISTS) {
    const list = rule[part.field];
    if (list !== undefined) result[part.field] = checkNumbers(list, part);
  }
  checkCombination(result);
  if (start) checkStart(result, start);
  return result;
};

const parseNumber = (text, pattern) => {
  if (!pattern.test(text)) throw invalid('Rule has a wrong number');
  // Adding zero turns -0 into 0
  return Number(text) + 0;
};

const normalizeWeekday = (text) => {
  const match = RAW_WEEKDAY.exec(text);
  if (!match) throw invalid('Rule has a wrong weekday');
  const [, position, name] = match;
  return position ? `${Number(position)}${name}` : name;
};

const parseUntil = (text) =>
  parseDateTime(text, text.length === 8 ? 'DATE' : 'DATE-TIME');

const PART_PARSERS = new Map([
  ['FREQ', (text) => text],
  ['WKST', (text) => text],
  ['INTERVAL', (text) => parseNumber(text, UNSIGNED)],
  ['COUNT', (text) => parseNumber(text, UNSIGNED)],
  ['UNTIL', parseUntil],
  ['BYDAY', (text) => text.split(',').map(normalizeWeekday)],
]);

for (const { name, min } of LISTS) {
  const pattern = min < 0 ? SIGNED : /^\d{1,2}$/;
  const parseItem = (item) => parseNumber(item, pattern);
  PART_PARSERS.set(name, (text) => text.split(',').map(parseItem));
}

const toUpperCase = (raw) =>
  raw.replace(/[a-z]+/g, (letters) => letters.toUpperCase());

const parseRule = (raw) => {
  const rule = {};
  for (const part of toUpperCase(raw).split(';')) {
    const position = part.indexOf('=');
    const name = part.slice(0, Math.max(position, 0));
    const parsePart = PART_PARSERS.get(name);
    if (!parsePart) throw invalid('Rule has an unknown part');
    const field = PARTS.get(name);
    if (rule[field] !== undefined) throw invalid('Rule has a part twice');
    rule[field] = parsePart(part.slice(position + 1));
  }
  return checkRule(rule);
};

const formatRule = (rule) => {
  const parts = [];
  for (const [name, field] of PARTS) {
    const value = rule[field];
    if (value === undefined) continue;
    const text = field === 'until' ? formatDateTime(value) : String(value);
    parts.push(`${name}=${text}`);
  }
  return parts.join(';');
};

const weekdayOf = (day) => new Date(day).getUTCDay();

const yearOf = (wall) => new Date(wall).getUTCFullYear();

const yearLengthOf = (year) => {
  const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return isLeap ? 366 : 365;
};

const monthLengthOf = (month, yearLength) =>
  month === 1 ? yearLength - 337 : MONTH_LENGTHS[month];

// Week 1 is the week with January 4: it has at least four days of the year
const weekYearStart = (year, weekStart) => {
  const day = wallOf(year, 1, 4);
  return day - ((weekdayOf(day) - weekStart + 7) % 7) * DAY;
};

const evenPeriods = (length, origin = 0) => ({
  indexOf: (wall) => Math.floor((wall - origin) / length),
  startOf: (index) => index * length + origin,
});

const monthPeriods = {
  indexOf: (wall) => yearOf(wall) * 12 + new Date(wall).getUTCMonth(),
  startOf: (index) => wallOf(Math.floor(index / 12), (index % 12) + 1, 1),
};

const yearPeriods = {
  indexOf: yearOf,
  startOf: (index) => wallOf(index, 1, 1),
};

const weekYearPeriods = (weekStart) => {
  const startOf = (index) => weekYearStart(index, weekStart);
  const indexOf = (wall) => {
    const year = yearOf(wall);
    if (wall < startOf(year)) return year - 1;
    return wall < startOf(year + 1) ? year : year + 1;
  };
  return { indexOf, startOf };
};

const periodsOf = ({ freq, byWeekNo }, weekStart) => {
  if (freq === 'WEEKLY') {
    const origin = ((weekStart - EPOCH_WEEKDAY + 7) % 7) * DAY;
    return evenPeriods(WEEK, origin);
  }
  if (freq === 'MONTHLY') return monthPeriods;
  if (freq === 'YEARLY') {
    return byWeekNo ? weekYearPeriods(weekStart) : yearPeriods;
  }
  return evenPeriods(TIME_UNITS[freq] || DAY);
};

// Fills the parts that select days from DTSTART
const completeDays = (rule, start) => {
  const { freq, byWeekNo, byDay, byMonthDay, byYearDay } = rule;
  if (byDay || byMonthDay || byYearDay) return rule;
  const date = new Date(start);
  const weekday = [WEEKDAYS[date.getUTCDay()]];
  const monthDay = [date.getUTCDate()];
  if (freq === 'WEEKLY' || byWeekNo) return { ...rule, byDay: weekday };
  if (freq === 'MONTHLY') return { ...rule, byMonthDay: monthDay };
  if (freq !== 'YEARLY') return rule;
  const { byMonth = [date.getUTCMonth() + 1] } = rule;
  return { ...rule, byMonth, byMonthDay: monthDay };
};

const same = (wall) => wall;

const toSet = (list) => (list ? new Set(list) : null);

// A position from 1 may be named from the end too, -1 is the last one
const hasPosition = (positions, position, length) =>
  positions.has(position) || positions.has(position - length - 1);

const codeOf = (weekday, number) => number * 7 + weekday;

const toCodes = (byDay) => {
  const codes = new Set();
  for (const text of byDay) {
    const { weekday, number } = parseWeekday(text);
    codes.add(codeOf(weekday, number));
  }
  return codes;
};

// Gives days from `first` to `next` that match the rule, as offsets from
// `first`. Fields of a date are counted and not read from a Date for each day:
// a year has to be cheap, because it is one step.
const createDayScanner = (rule) => {
  const { freq, byDay } = rule;
  const months = toSet(rule.byMonth);
  const weeks = toSet(rule.byWeekNo);
  const yearDays = toSet(rule.byYearDay);
  const monthDays = toSet(rule.byMonthDay);
  const codes = byDay ? toCodes(byDay) : null;
  const isInsideMonth = freq === 'MONTHLY' || months !== null;

  const hasWeekday = (weekday, position, length) => {
    if (codes.has(weekday)) return true;
    const fromStart = Math.ceil(position / 7);
    if (codes.has(codeOf(weekday, fromStart))) return true;
    const fromEnd = Math.ceil((length - position + 1) / 7);
    return codes.has(codeOf(weekday, -fromEnd));
  };

  return (first, next) => {
    const days = [];
    const total = (next - first) / DAY;
    // BYWEEKNO is only for YEARLY, and then the period is a year of weeks
    const weekCount = total / 7;
    const date = new Date(first);
    const weekday = date.getUTCDay();
    let year = date.getUTCFullYear();
    let month = date.getUTCMonth();
    let monthDay = date.getUTCDate();
    let yearLength = yearLengthOf(year);
    let yearDay = (first - wallOf(year, 1, 1)) / DAY + 1;
    let index = 0;
    while (index < total) {
      const monthLength = monthLengthOf(month, yearLength);
      const left = monthLength - monthDay + 1;
      const end = Math.min(index + left, total);
      const from = !months || months.has(month + 1) ? index : end;
      for (let i = from; i < end; i++) {
        const passed = i - index;
        const inMonth = monthDay + passed;
        const inYear = yearDay + passed;
        if (monthDays && !hasPosition(monthDays, inMonth, monthLength)) {
          continue;
        }
        if (yearDays && !hasPosition(yearDays, inYear, yearLength)) continue;
        if (codes) {
          const position = isInsideMonth ? inMonth : inYear;
          const length = isInsideMonth ? monthLength : yearLength;
          if (!hasWeekday((weekday + i) % 7, position, length)) continue;
        }
        const week = Math.floor(i / 7) + 1;
        if (weeks && !hasPosition(weeks, week, weekCount)) continue;
        days.push(i * DAY);
      }
      index = end;
      monthDay = 1;
      yearDay += left;
      month++;
      if (month === 12) {
        month = 0;
        year++;
        yearDay = 1;
        yearLength = yearLengthOf(year);
      }
    }
    return days;
  };
};

// Years with the same calendar have the same days, also when a year of weeks
// takes days of the years around it
const createDaySelector = (rule, { startOf }, scanDays) => {
  const select = (index) => scanDays(startOf(index), startOf(index + 1));
  if (rule.freq !== 'YEARLY') return select;
  const cache = new Map();
  const months = rule.byMonth ? new Set(rule.byMonth).size : 12;
  const extraSteps = (months - 1) * STEPS_IN_MONTH;
  return (year, steps) => {
    let key = weekdayOf(wallOf(year, 1, 1));
    for (let i = year - 1; i <= year + 1; i++) {
      key = key * 2 + (yearLengthOf(i) - 365);
    }
    const known = cache.get(key);
    if (known) return known;
    steps.take(extraSteps);
    const days = select(year);
    cache.set(key, days);
    return days;
  };
};

const toOffsets = (values, unit) => {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  return sorted.map((value) => value * unit);
};

// There are no leap seconds in wall time, RFC 5545, 3.3.5
const readSeconds = ({ bySecond }) =>
  bySecond && bySecond.map((second) => Math.min(second, 59));

// Times that a rule adds to each selected day, or to a period inside a day.
// Up to 86 400 of them, so they are computed by index and not collected.
const createTimes = (rule, start) => {
  const rank = FREQUENCIES.indexOf(rule.freq);
  const date = new Date(start);
  const { byHour = [date.getUTCHours()] } = rule;
  const { byMinute = [date.getUTCMinutes()] } = rule;
  const bySecond = readSeconds(rule) || [date.getUTCSeconds()];
  const hours = rank > 2 ? toOffsets(byHour, HOUR) : [0];
  const minutes = rank > 1 ? toOffsets(byMinute, MINUTE) : [0];
  const seconds = rank > 0 ? toOffsets(bySecond, SECOND) : [0];
  const perHour = minutes.length * seconds.length;
  const at = (index) => {
    const hour = hours[Math.floor(index / perHour)];
    const minute = minutes[Math.floor((index % perHour) / seconds.length)];
    return hour + minute + seconds[index % seconds.length];
  };
  return { length: hours.length * perHour, at };
};

// For periods inside a day. Gives the start of the period when all limits
// allow it, otherwise the start of the next day, hour, minute or second.
const createTimeFilter = (rule, scanDays) => {
  const rank = FREQUENCIES.indexOf(rule.freq);
  const hours = toSet(rule.byHour);
  const minutes = rank < 2 ? toSet(rule.byMinute) : null;
  const seconds = rank < 1 ? toSet(readSeconds(rule)) : null;
  let knownDay = NaN;
  let isKnownDay = false;
  return (wall) => {
    const time = ((wall % DAY) + DAY) % DAY;
    const day = wall - time;
    if (day !== knownDay) {
      knownDay = day;
      isKnownDay = scanDays(day, day + DAY).length > 0;
    }
    if (!isKnownDay) return day + DAY;
    const hour = Math.floor(time / HOUR);
    if (hours && !hours.has(hour)) return day + (hour + 1) * HOUR;
    const minute = Math.floor(time / MINUTE);
    if (minutes && !minutes.has(minute % 60)) {
      return day + (minute + 1) * MINUTE;
    }
    const second = Math.floor(time / SECOND);
    if (seconds && !seconds.has(second % 60)) return wall + SECOND;
    return wall;
  };
};

// Walls that match the rule, in order: from the period of `from`, before `end`
const createCandidates = (rule, start) => {
  const { freq, interval = 1, weekStart = 'MO' } = rule;
  const firstWeekday = WEEKDAYS.indexOf(weekStart);
  const complete = completeDays(rule, start);
  const periods = periodsOf(rule, firstWeekday);
  const scanDays = createDayScanner(complete);
  const selectDays = createDaySelector(complete, periods, scanDays);
  const times = createTimes(rule, start);
  const positions = toSet(rule.bySetPos);
  const isInsideDay = Object.hasOwn(TIME_UNITS, freq);
  const admit = isInsideDay ? createTimeFilter(rule, scanDays) : same;
  const { indexOf, startOf } = periods;
  const whole = [0];

  return function* candidates(from, end, steps) {
    const first = indexOf(start);
    const last = indexOf(end - 1);
    const passed = Math.floor((indexOf(from) - first) / interval);
    let index = first + Math.max(passed, 0) * interval;
    while (index <= last) {
      steps.take();
      const base = startOf(index);
      const admitted = admit(base);
      if (admitted !== base) {
        const distance = indexOf(admitted) - index;
        index += Math.ceil(distance / interval) * interval;
        continue;
      }
      const days = isInsideDay ? whole : selectDays(index, steps);
      const total = days.length * times.length;
      for (let i = 0; i < days.length; i++) {
        const day = base + days[i];
        if (day + DAY <= from) continue;
        for (let j = 0; j < times.length; j++) {
          const wall = day + times.at(j);
          if (wall >= end) return;
          steps.take();
          const position = i * times.length + j + 1;
          if (positions && !hasPosition(positions, position, total)) continue;
          yield wall;
        }
      }
      index += interval;
    }
  };
};

// Tells whether a wall time does not exist. After a gap of an hour the wall
// time is an hour ahead, so both 03:30 and 04:30 may mean the same instant.
const createGapFilter = (toInstant) => {
  let knownDay = NaN;
  let gap = 0;
  return (wall, instant) => {
    const day = Math.floor(wall / DAY) * DAY;
    if (day !== knownDay) {
      knownDay = day;
      gap = GAP_MARGIN - (toInstant(day + GAP_MARGIN) - toInstant(day));
    }
    return gap > 0 && toInstant(wall + gap) - instant < gap;
  };
};

// Orders walls by instants. Only walls inside a gap can be out of order, they
// wait for the first wall after the gap that is not earlier.
const orderByInstant = function* (walls, start, toInstant) {
  const isInGap = createGapFilter(toInstant);
  let waiting = [];
  for (const wall of walls) {
    if (wall < start) continue;
    const instant = toInstant(wall);
    const item = { wall, instant };
    if (isInGap(wall, instant)) {
      waiting.push(item);
      continue;
    }
    if (waiting.length > 0) {
      yield* waiting.filter((held) => held.instant < instant);
      waiting = waiting.filter((held) => held.instant > instant);
    }
    yield item;
  }
  yield* waiting;
};

// Limits of the difference between an instant and its wall time around it
const shiftsAround = (instant, toInstant) => {
  const second = Math.floor(instant / SECOND) * SECOND;
  const before = second - OFFSET_MARGIN;
  const after = second + OFFSET_MARGIN;
  const shifts = [toInstant(before) - before, toInstant(after) - after];
  return { min: Math.min(...shifts), max: Math.max(...shifts) };
};

const countItems = (rule) => {
  let count = rule.byDay ? rule.byDay.length : 0;
  for (const { field } of LISTS) {
    if (rule[field]) count += rule[field].length;
  }
  return count;
};

const readUntil = ({ until }, toInstant) => {
  if (!until) return Infinity;
  const wall = toWall(until);
  return until.kind === 'utc' ? wall : toInstant(wall);
};

const expand = function* (options) {
  const { start, rule, toInstant, steps } = options;
  const { before = Infinity, after = -Infinity } = options;
  const { until = readUntil(rule, toInstant) } = options;
  const { count = Infinity } = rule;
  const first = toInstant(start);
  // With COUNT=1 only DTSTART is left, no reason to look for more
  const last = count === 1 ? first : until;
  const end = Math.min(before, last + 1);
  if (end <= first) return;

  let from = start;
  if (count === Infinity && after > first) {
    const instant = Math.min(after, END_OF_TIME);
    const { max } = shiftsAround(instant, toInstant);
    from = Math.max(start, instant - max);
  }
  let endWall = END_OF_TIME;
  if (end < END_OF_TIME + DAY) {
    const { min } = shiftsAround(end, toInstant);
    endWall = Math.min(endWall, end - min);
  }

  const extraItems = Math.max(countItems(rule) - FREE_ITEMS, 0);
  steps.take(Math.ceil(extraItems / ITEMS_IN_STEP));
  const candidates = createCandidates(rule, start);
  const walls = candidates(from, endWall, steps);
  let left = count - 1;
  let previous = NaN;
  for (const { wall, instant } of orderByInstant(walls, start, toInstant)) {
    if (instant >= end) return;
    if (instant < first || instant === previous) continue;
    previous = instant;
    if (instant !== first) left--;
    yield wall;
    if (left === 0) return;
  }
};

module.exports = { parseRule, formatRule, checkRule, expand, Steps };
