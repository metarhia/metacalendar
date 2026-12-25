'use strict';

const { SECOND, DAY, WEEKDAYS, wallOf, yearOf } = require('./time.js');
const { startOfDay, daysInMonth, fromWall } = require('./time.js');
const { formatDateTime } = require('./time.js');
const { createProperty } = require('./component.js');
const { Steps } = require('./recurrence.js');
const { HORIZON_YEARS, REGULAR_YEAR } = require('./zone.js');
const { findSystemZone, unknownZone } = require('./zone.js');

const LAST_YEAR = 9999;
// All calendars of a year occur in any 40 years, so after the regular year
// later ones add nothing
const REGULAR_YEARS = 40;
// A shorter series may be regular by accident
const MIN_RULE_YEARS = 4;
// Changes are read from this year, a year takes as long as so many steps
const FIRST_YEAR = 1800;
const YEAR_STEPS = 50;

const localStart = ({ start, from }) => start + from;

const timeOfDay = (wall) => wall - startOfDay(wall);

const listDays = (first, sign) => {
  const days = [];
  for (let day = first; day < first + 7; day++) days.push(sign * day);
  return days.join();
};

// Collects one date of each year and finds a rule that gives all of them
class YearlyPattern {
  #months = new Set();
  #weekdays = new Set();
  #weeks = new Set();
  #isLastWeek = true;
  #monthLength = 0;
  #days = { min: Infinity, max: 0 };
  // Counted from the end of the year, so a leap day does not matter
  #yearDays = { min: Infinity, max: 0 };

  add(wall) {
    const date = new Date(wall);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const length = daysInMonth(year, month);
    const yearDay = Math.ceil((wallOf(year + 1, 1, 1) - wall) / DAY);
    this.#months.add(month);
    this.#weekdays.add(WEEKDAYS[date.getUTCDay()]);
    this.#weeks.add(Math.ceil(day / 7));
    if (day + 7 <= length) this.#isLastWeek = false;
    this.#monthLength = Math.max(this.#monthLength, length);
    const { min, max } = this.#days;
    this.#days = { min: Math.min(min, day), max: Math.max(max, day) };
    this.#yearDays = {
      min: Math.min(this.#yearDays.min, yearDay),
      max: Math.max(this.#yearDays.max, yearDay),
    };
  }

  // An empty string when there is no such rule
  toRule() {
    const { min, max } = this.#days;
    const isOneMonth = this.#months.size === 1;
    const [month] = this.#months;
    const inMonth = `FREQ=YEARLY;BYMONTH=${month}`;
    if (isOneMonth && min === max) return `${inMonth};BYMONTHDAY=${min}`;
    if (this.#weekdays.size !== 1) return '';
    const [weekday] = this.#weekdays;
    if (isOneMonth) {
      const [week] = this.#weeks;
      if (this.#isLastWeek) return `${inMonth};BYDAY=-1${weekday}`;
      if (this.#weeks.size === 1) return `${inMonth};BYDAY=${week}${weekday}`;
      if (max - min >= 7) return '';
      const first = Math.min(min, this.#monthLength - 6);
      return `${inMonth};BYMONTHDAY=${listDays(first, 1)};BYDAY=${weekday}`;
    }
    const { min: first, max: last } = this.#yearDays;
    if (last - first >= 7) return '';
    return `FREQ=YEARLY;BYYEARDAY=${listDays(first, -1)};BYDAY=${weekday}`;
  }
}

const isSameChange = (left, right) =>
  left.from === right.from &&
  left.to === right.to &&
  timeOfDay(localStart(left)) === timeOfDay(localStart(right));

const groupByYear = (changes) => {
  const years = new Map();
  for (const change of changes) {
    const year = yearOf(localStart(change));
    const list = years.get(year);
    if (list) list.push(change);
    else years.set(year, [change]);
  }
  return years;
};

// Finds the longest end of the list where each change repeats every year.
// Gives the changes of its first year with their rules.
const findYearly = (changes, endYear) => {
  const years = groupByYear(changes);
  const sample = years.get(endYear) || [];
  const patterns = sample.map(() => new YearlyPattern());
  let result = [];
  let year = endYear;
  while (sample.length > 0) {
    const list = years.get(year) || [];
    if (list.length !== sample.length) break;
    if (!list.every((change, i) => isSameChange(change, sample[i]))) break;
    patterns.forEach((pattern, i) => pattern.add(localStart(list[i])));
    const rules = patterns.map((pattern) => pattern.toRule());
    if (rules.includes('')) break;
    result = list.map((change, i) => ({ change, rule: rules[i] }));
    year--;
  }
  return endYear - year < MIN_RULE_YEARS ? [] : result;
};

const formatWall = (wall) => formatDateTime(fromWall(wall, 'floating'));

const formatOffset = (offset) => {
  const [, time] = formatWall(Math.abs(offset)).split('T');
  const text = time.endsWith('00') ? time.slice(0, 4) : time;
  return `${offset < 0 ? '-' : '+'}${text}`;
};

const createObservance = (name, { from, to }, start) => ({
  name,
  properties: [
    createProperty('DTSTART', formatWall(start)),
    createProperty('TZOFFSETFROM', formatOffset(from)),
    createProperty('TZOFFSETTO', formatOffset(to)),
  ],
  components: [],
});

// Intl does not name the offsets: of two that alternate the larger is DAYLIGHT
const createNaming = (changes) => {
  const pairs = new Set(changes.map(({ from, to }) => `${from},${to}`));
  return (offset, other) => {
    const isAlternating =
      pairs.has(`${offset},${other}`) && pairs.has(`${other},${offset}`);
    return isAlternating && offset > other ? 'DAYLIGHT' : 'STANDARD';
  };
};

const createObservances = (changes, endYear) => {
  const nameOf = createNaming(changes);
  const yearly = findYearly(changes, endYear);
  const end = yearly.length > 0 ? yearly[0].change.start : Infinity;
  const groups = new Map();
  for (const change of changes) {
    if (change.start >= end) break;
    const { from, to } = change;
    const wall = localStart(change);
    const key = `${from},${to}`;
    const group = groups.get(key);
    if (group) group.walls.push(wall);
    else groups.set(key, { change, walls: [wall] });
  }
  const result = [];
  for (const { change, walls } of groups.values()) {
    const name = nameOf(change.to, change.from);
    const observance = createObservance(name, change, walls[0]);
    if (walls.length > 1) {
      const dates = walls.slice(1).map(formatWall).join();
      observance.properties.push(createProperty('RDATE', dates));
    }
    result.push(observance);
  }
  for (const { change, rule } of yearly) {
    const name = nameOf(change.to, change.from);
    const observance = createObservance(name, change, localStart(change));
    observance.properties.push(createProperty('RRULE', rule));
    result.push(observance);
  }
  return result;
};

const buildZone = (name, first, last, steps = new Steps()) => {
  const zone = findSystemZone(name);
  if (!zone) throw unknownZone();
  const wall = wallOf(yearOf(first), 1, 1);
  const regular = Math.max(yearOf(first), REGULAR_YEAR) + REGULAR_YEARS;
  const lastYear = Math.min(yearOf(last), regular);
  const endYear = Math.min(lastYear + HORIZON_YEARS, LAST_YEAR);
  const years = endYear - Math.max(yearOf(first), FIRST_YEAR) + 1;
  steps.take(Math.max(years, 1) * YEAR_STEPS);
  const start = zone.toInstant(wall);
  const offset = zone.offsetAt(start);
  // The change that skips the start of the year is needed to convert it
  const isGap = start + offset !== wall;
  const from = isGap ? start - DAY : start + SECOND;
  const changes = zone
    .changes(from, wallOf(endYear + 1, 1, 1) + DAY)
    .filter((change) => yearOf(localStart(change)) <= endYear);
  const components = createObservances(changes, endYear);
  if (!isGap) {
    const other = changes.length > 0 ? changes[0].to : offset;
    const kind = createNaming(changes)(offset, other);
    const initial = { from: offset, to: offset };
    components.unshift(createObservance(kind, initial, wall));
  }
  const properties = [createProperty('TZID', name)];
  return { name: 'VTIMEZONE', properties, components };
};

module.exports = { buildZone };
