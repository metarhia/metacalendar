'use strict';

const { CalendarError } = require('./error.js');
const { SECOND, MINUTE, HOUR, DAY, wallOf, toWall } = require('./time.js');
const { fromWall, parseDateTime, formatDateTime } = require('./time.js');
const { parseDuration } = require('./time.js');
const { parseText, typeOf } = require('./value.js');
const { parseRule, expand, Steps } = require('./recurrence.js');

const YEAR = 366 * DAY;
const HORIZON_YEARS = 20;
const LAST_YEAR = 9999;
const END_OF_TIME = wallOf(LAST_YEAR + 2, 1, 1);
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

// The shortest time between two changes in the IANA data is 6 days and 23
// hours, so a step of 6 days and 18 hours does not miss any
const BLOCK_STEPS = 28;
const BLOCK = 189 * DAY;
const STEP = BLOCK / BLOCK_STEPS;
// IANA zones have no changes before 1844. After 2100 there are only yearly
// rules, they repeat with the Gregorian calendar: 400 years are 773 blocks.
const EARLY_BLOCK = Math.floor(wallOf(1800, 1, 1) / BLOCK);
const FAR_BLOCK = Math.ceil(wallOf(2100, 1, 1) / BLOCK);
const CYCLE_BLOCKS = 773;

// A shorter series may be regular by accident
const MIN_RULE_YEARS = 4;

// To expand a yearly rule takes much more time than its few steps show, so a
// zone with more rules than real ones have pays for each of them
const COMMON_RULES = 100;
const RULE_STEPS = 100;

const IANA_NAME = /^[A-Za-z]/;
// ICU accepts these names, but they are not IANA zones: BST is Asia/Dhaka
const ICU_NAMES = new Set(
  (
    'act aet agt art ast bet bst cat cnt cst ctt eat ' +
    'ect iet ist jst mit net nst plt pnt prt pst sst vst'
  ).split(' '),
);
const ICU_PREFIX = 'systemv/';

const LOCALE = 'en-US-u-ca-gregory-nu-latn';
const NUMERIC = 'numeric';
const FIELDS = {
  hourCycle: 'h23',
  day: NUMERIC,
  hour: NUMERIC,
  minute: NUMERIC,
  second: NUMERIC,
};
const LOCAL_TIME = /(\d+)\D+(\d+)\D+(\d+)\D+(\d+)/;
const UTC_OFFSET = /^([+-])([01]\d|2[0-3])([0-5]\d)([0-5]\d)?$/;

const unknownZone = () =>
  new CalendarError('UNKNOWN_ZONE', 'Time zone is not defined');

const missing = (message) => new CalendarError('MISSING_PROPERTY', message);

// Only valid names are kept, so the size is limited by the IANA data
const formatters = new Map();

const findFormatter = (name) => {
  if (!IANA_NAME.test(name)) return null;
  const key = name.toLowerCase();
  if (ICU_NAMES.has(key) || key.startsWith(ICU_PREFIX)) return null;
  const known = formatters.get(key);
  if (known) return known;
  try {
    const options = { ...FIELDS, timeZone: name };
    const formatter = new Intl.DateTimeFormat(LOCALE, options);
    formatters.set(key, formatter);
    return formatter;
  } catch {
    return null;
  }
};

const isSystemZone = (name) => findFormatter(name) !== null;

// The index of the first item that is greater than value
const upperBound = (list, value) => {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (list[middle] > value) high = middle;
    else low = middle + 1;
  }
  return low;
};

// Periods with one offset. The period i starts at the instant starts[i] and
// ends[i] is the latest wall time at the end of the periods from 0 to i.
class Offsets {
  constructor(offset) {
    this.starts = [-Infinity];
    this.offsets = [offset];
    this.ends = [];
  }

  append(start, offset) {
    const { starts, offsets, ends } = this;
    const last = offsets.length - 1;
    const previous = offsets[last];
    if (offset === previous) return;
    const end = start + previous;
    ends.push(last === 0 ? end : Math.max(end, ends[last - 1]));
    starts.push(start);
    offsets.push(offset);
  }

  offsetAt(instant) {
    return this.offsets[upperBound(this.starts, instant) - 1];
  }

  toInstant(wall) {
    const { starts, offsets, ends } = this;
    const index = upperBound(ends, wall);
    const instant = wall - offsets[index];
    // In a gap the offset before it is used, RFC 5545, 3.3.5
    return instant < starts[index] ? wall - offsets[index - 1] : instant;
  }
}

const foldBlock = (index) => {
  if (index < EARLY_BLOCK) return EARLY_BLOCK;
  if (index < FAR_BLOCK) return index;
  return FAR_BLOCK + ((index - FAR_BLOCK) % CYCLE_BLOCKS);
};

class SystemZone {
  #formatter = null;
  #blocks = new Map();

  constructor(formatter) {
    this.#formatter = formatter;
  }

  offsetAt(instant) {
    const index = Math.floor(instant / BLOCK);
    const folded = foldBlock(index);
    const shift = (index - folded) * BLOCK;
    return this.#block(folded).offsetAt(instant - shift);
  }

  toInstant(wall) {
    const index = Math.floor(wall / BLOCK);
    const folded = foldBlock(index);
    const shift = (index - folded) * BLOCK;
    return this.#block(folded).toInstant(wall - shift) + shift;
  }

  // Changes of the offset, from is inclusive and to is exclusive
  changes(from, to) {
    const result = [];
    const last = Math.floor(to / BLOCK);
    for (let index = Math.floor(from / BLOCK); index <= last; index++) {
      const folded = foldBlock(index);
      const shift = (index - folded) * BLOCK;
      const { starts, offsets } = this.#block(folded);
      for (let i = 1; i < starts.length; i++) {
        const start = starts[i] + shift;
        const isInside = Math.floor(start / BLOCK) === index;
        if (!isInside || start < from || start >= to) continue;
        result.push({ start, from: offsets[i - 1], to: offsets[i] });
      }
    }
    return result;
  }

  #block(index) {
    const known = this.#blocks.get(index);
    if (known) return known;
    const block = this.#readBlock(index * BLOCK);
    this.#blocks.set(index, block);
    return block;
  }

  // One more step on each side: a wall time may be a day away from its instant
  #readBlock(start) {
    let time = start - STEP;
    let offset = this.#read(time);
    const block = new Offsets(offset);
    for (let i = 0; i <= BLOCK_STEPS; i++) {
      const next = start + i * STEP;
      const target = this.#read(next);
      while (offset !== target) {
        time = this.#findChange(time, next, offset);
        offset = this.#read(time);
        block.append(time, offset);
      }
      time = next;
    }
    return block;
  }

  #findChange(from, to, offset) {
    let low = from;
    let high = to;
    while (high - low > SECOND) {
      const half = Math.floor((high - low) / 2 / SECOND) * SECOND;
      const middle = low + half;
      if (this.#read(middle) === offset) low = middle;
      else high = middle;
    }
    return high;
  }

  // The offset is less than a day, so the day of the month is enough
  #read(instant) {
    const match = LOCAL_TIME.exec(this.#formatter.format(instant));
    const monthDay = new Date(instant).getUTCDate();
    const time = instant - Math.floor(instant / DAY) * DAY;
    let days = Number(match[1]) - monthDay;
    if (days > 1) days = -1;
    else if (days < -1) days = 1;
    const hours = Number(match[2]) * HOUR;
    const minutes = Number(match[3]) * MINUTE;
    const seconds = Number(match[4]) * SECOND;
    return days * DAY + hours + minutes + seconds - time;
  }
}

const parseOffset = (raw) => {
  const match = UTC_OFFSET.exec(raw);
  if (!match) {
    throw new CalendarError('INVALID_VALUE', 'UTC offset has a wrong form');
  }
  const [, sign, hours, minutes, seconds = 0] = match;
  const size =
    Number(hours) * HOUR + Number(minutes) * MINUTE + Number(seconds) * SECOND;
  return sign === '-' ? 0 - size : size;
};

const findValue = ({ name, properties }, key) => {
  const property = properties.find((item) => item.name === key);
  if (!property) throw missing(`${name} has no ${key}`);
  return property;
};

const readOnset = (raw, property, offset) => {
  const type = typeOf(property) === 'DATE' ? 'DATE' : 'DATE-TIME';
  const time = parseDateTime(raw, type);
  // UTC is not allowed here, but it has only one meaning
  return time.kind === 'utc' ? toWall(time) : toWall(time) - offset;
};

const readUntil = ({ until }, offset) => {
  if (!until) return Infinity;
  return until.kind === 'utc' ? toWall(until) : toWall(until) - offset;
};

const readObservance = (component) => {
  const startProperty = findValue(component, 'DTSTART');
  const from = parseOffset(findValue(component, 'TZOFFSETFROM').value);
  const to = parseOffset(findValue(component, 'TZOFFSETTO').value);
  const first = readOnset(startProperty.value, startProperty, from);
  const start = first + from;
  const onsets = [first];
  const rules = [];
  for (const property of component.properties) {
    const { name, value } = property;
    if (name === 'RDATE') {
      for (const raw of value.split(',')) {
        onsets.push(readOnset(raw, property, from));
      }
    } else if (name === 'RRULE') {
      const rule = parseRule(value);
      rules.push({ rule, start, from, to, until: readUntil(rule, from) });
    }
  }
  return { from, to, onsets, rules };
};

const byInstant = (left, right) => left.instant - right.instant;

class CalendarZone {
  #onsets = [];
  #position = 0;
  #rules = [];
  #offsets = null;
  // All onsets before this instant are in #offsets
  #known = -Infinity;

  constructor(component) {
    let first = Infinity;
    let initial = 0;
    for (const item of component.components) {
      if (item.name !== 'STANDARD' && item.name !== 'DAYLIGHT') continue;
      const { from, to, onsets, rules } = readObservance(item);
      for (const instant of onsets) {
        this.#onsets.push({ instant, to });
        if (instant >= first) continue;
        first = instant;
        initial = from;
      }
      for (const rule of rules) this.#rules.push(rule);
    }
    if (first === Infinity) throw missing('VTIMEZONE has no observance');
    this.#onsets.sort(byInstant);
    this.#offsets = new Offsets(initial);
  }

  offsetAt(instant, steps) {
    if (instant >= this.#known) this.#extend(instant, steps);
    return this.#offsets.offsetAt(instant);
  }

  toInstant(wall, steps) {
    const last = wall + DAY;
    if (last >= this.#known) this.#extend(last, steps);
    return this.#offsets.toInstant(wall);
  }

  // The state changes only at the end: the limit of steps may be exceeded
  #extend(instant, steps = new Steps()) {
    const after = this.#known;
    const rules = this.#rules.filter(({ until }) => until >= after);
    const target = instant + YEAR;
    const isLast = rules.length === 0 || target >= END_OF_TIME;
    const before = isLast ? Infinity : target;
    const found = [];
    const extraRules = Math.max(rules.length - COMMON_RULES, 0);
    steps.take(extraRules * RULE_STEPS);
    for (const { rule, start, from, to, until } of rules) {
      const toInstant = (wall) => wall - from;
      const options = { start, rule, toInstant, until, before, after, steps };
      for (const wall of expand(options)) {
        const onset = wall - from;
        if (onset >= after) found.push({ instant: onset, to });
      }
    }
    let position = this.#position;
    while (position < this.#onsets.length) {
      const onset = this.#onsets[position];
      if (onset.instant >= before) break;
      found.push(onset);
      position++;
    }
    found.sort(byInstant);
    for (let i = 0; i < found.length; i++) {
      const onset = found[i];
      const isReplaced =
        i + 1 < found.length && found[i + 1].instant === onset.instant;
      if (!isReplaced) this.#offsets.append(onset.instant, onset.to);
    }
    this.#position = position;
    this.#rules = rules;
    this.#known = before;
  }
}

const UTC_ZONE = {
  offsetAt: () => 0,
  toInstant: (wall) => wall,
};

const readNames = (components) => {
  const result = new Map();
  for (const component of components) {
    if (component.name !== 'VTIMEZONE') continue;
    const property = component.properties.find(({ name }) => name === 'TZID');
    if (!property) continue;
    const { text } = parseText(property.value);
    if (!result.has(text)) result.set(text, component);
  }
  return result;
};

class Zones {
  #components = null;
  #isSystemFirst = false;
  #steps = undefined;
  #calendarZones = new Map();
  #systemZones = new Map();
  #default = null;

  constructor({ components = [], order = 'calendar', zone, steps } = {}) {
    this.#components = readNames(components);
    this.#isSystemFirst = order === 'system';
    this.#steps = steps;
    if (zone === undefined) return;
    this.#default = this.#findSystem(zone);
    if (!this.#default) throw unknownZone();
  }

  toInstant(time) {
    return this.#zoneOf(time).toInstant(toWall(time), this.#steps);
  }

  // An empty name of a zone means the option zone, as in a floating date-time
  wallToInstant(wall, zone) {
    return this.#find(zone).toInstant(wall, this.#steps);
  }

  instantToWall(instant, zone) {
    return instant + this.#find(zone).offsetAt(instant, this.#steps);
  }

  // Weeks and days are nominal, the rest is exact, RFC 5545, 3.3.6
  add(time, duration) {
    const { days, exact } = parseDuration(duration);
    const wall = toWall(time) + days * DAY;
    return this.#zoneOf(time).toInstant(wall, this.#steps) + exact;
  }

  #zoneOf({ kind, zone }) {
    return kind === 'utc' ? UTC_ZONE : this.#find(zone);
  }

  #find(name) {
    if (name === '') {
      if (this.#default) return this.#default;
      throw new CalendarError('ZONE_REQUIRED', 'Option zone is required');
    }
    const zone = this.#isSystemFirst
      ? this.#findSystem(name) || this.#findCalendar(name)
      : this.#findCalendar(name) || this.#findSystem(name);
    if (!zone) throw unknownZone();
    return zone;
  }

  #findCalendar(name) {
    const known = this.#calendarZones.get(name);
    if (known) return known;
    const component = this.#components.get(name);
    if (!component) return null;
    const zone = new CalendarZone(component);
    this.#calendarZones.set(name, zone);
    return zone;
  }

  #findSystem(name) {
    const known = this.#systemZones.get(name);
    if (known !== undefined) return known;
    const formatter = findFormatter(name);
    const zone = formatter ? new SystemZone(formatter) : null;
    this.#systemZones.set(name, zone);
    return zone;
  }
}

const yearOf = (wall) => new Date(wall).getUTCFullYear();

const localStart = ({ start, from }) => start + from;

const timeOfDay = (wall) => wall - Math.floor(wall / DAY) * DAY;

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
    const length = new Date(wallOf(year, month + 1, 0)).getUTCDate();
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

const formatOffset = (offset) => {
  const size = Math.abs(offset);
  const time = formatDateTime(fromWall(size, 'floating')).split('T')[1];
  const text = time.endsWith('00') ? time.slice(0, 4) : time;
  return `${offset < 0 ? '-' : '+'}${text}`;
};

const formatWall = (wall) => formatDateTime(fromWall(wall, 'floating'));

const createProperty = (name, value) => ({
  name,
  params: Object.create(null),
  value,
});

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

const buildZone = (name, first, last) => {
  const formatter = findFormatter(name);
  if (!formatter) throw unknownZone();
  const zone = new SystemZone(formatter);
  const wall = wallOf(yearOf(first), 1, 1);
  const endYear = Math.min(yearOf(last) + HORIZON_YEARS, LAST_YEAR);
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

module.exports = { Zones, isSystemZone, buildZone };
