'use strict';

const { CalendarError, invalid } = require('./error.js');
const { typeOf } = require('./value.js');
const { readZoneName } = require('./component.js');
const { SECOND, MINUTE, HOUR, DAY } = require('./time.js');
const { wallOf, toWall, startOfDay, parseDateTime } = require('./time.js');
const { parseRule, readUntil, expand, Steps } = require('./recurrence.js');

const YEAR = 366 * DAY;
// Local times of the year 9999 are before it in every zone
const END_OF_ONSETS = wallOf(10001, 1, 1);
// See "Horizon" in the specification of time zones
const HORIZON_YEARS = 20;
const HORIZON = HORIZON_YEARS * 365 * DAY;

// The shortest time between two changes in the IANA data is 6 days and 23
// hours, so a step of 6 days and 18 hours does not miss any
const BLOCK_STEPS = 28;
const BLOCK = 189 * DAY;
const STEP = BLOCK / BLOCK_STEPS;
// From this year IANA zones have only yearly rules or no changes
const REGULAR_YEAR = 2100;
// There are no changes before 1844. The yearly rules repeat with the Gregorian
// calendar: 400 years are 773 blocks.
const EARLY_BLOCK = Math.floor(wallOf(1800, 1, 1) / BLOCK);
const FAR_BLOCK = Math.ceil(wallOf(REGULAR_YEAR, 1, 1) / BLOCK);
const CYCLE_BLOCKS = 773;
const NO_CHANGES = [];
// In the caches of all zones together, one zone needs less than 1400
const MAX_BLOCKS = 4096;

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

// Looks for a change between two instants with different offsets. Gives the
// first second after it.
const findChange = (offsetAt, from, to) => {
  const offset = offsetAt(from);
  let low = from;
  let high = to;
  while (high - low > SECOND) {
    const half = Math.floor((high - low) / 2 / SECOND) * SECOND;
    const middle = low + half;
    if (offsetAt(middle) === offset) low = middle;
    else high = middle;
  }
  return high;
};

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
  // Only valid names are kept, so the size is limited by the IANA data
  static #zones = new Map();
  static #blockCount = 0;

  #formatter = null;
  #blocks = new Map();
  // Few in a zone, so they stay when the blocks are cleared
  #changes = new Map();

  constructor(name) {
    const options = { ...FIELDS, timeZone: name };
    this.#formatter = new Intl.DateTimeFormat(LOCALE, options);
  }

  // Gives null for a name that is not an IANA zone
  static find(name) {
    if (!IANA_NAME.test(name)) return null;
    const key = name.toLowerCase();
    if (ICU_NAMES.has(key) || key.startsWith(ICU_PREFIX)) return null;
    const known = SystemZone.#zones.get(key);
    if (known) return known;
    try {
      const zone = new SystemZone(name);
      SystemZone.#zones.set(key, zone);
      return zone;
    } catch {
      return null;
    }
  }

  // The limit is common for all zones
  static #countBlock() {
    if (SystemZone.#blockCount === MAX_BLOCKS) {
      for (const zone of SystemZone.#zones.values()) zone.#blocks.clear();
      SystemZone.#blockCount = 0;
    }
    SystemZone.#blockCount++;
  }

  offsetAt(instant) {
    const { block, shift } = this.#locate(Math.floor(instant / BLOCK));
    return block.offsetAt(instant - shift);
  }

  toInstant(wall) {
    const { block, shift } = this.#locate(Math.floor(wall / BLOCK));
    return block.toInstant(wall - shift) + shift;
  }

  // Changes of the offset, from is inclusive and to is exclusive
  changes(from, to) {
    const result = [];
    const last = Math.floor(to / BLOCK);
    for (let index = Math.floor(from / BLOCK); index <= last; index++) {
      const folded = foldBlock(index);
      const shift = (index - folded) * BLOCK;
      for (const change of this.#changesOf(folded)) {
        const start = change.start + shift;
        if (start < from || start >= to) continue;
        result.push({ ...change, start });
      }
    }
    return result;
  }

  // Changes inside of one block
  #changesOf(index) {
    const known = this.#changes.get(index);
    if (known) return known;
    const { starts, offsets } = this.#locate(index).block;
    const found = [];
    for (let i = 1; i < starts.length; i++) {
      const start = starts[i];
      if (Math.floor(start / BLOCK) !== index) continue;
      found.push({ start, from: offsets[i - 1], to: offsets[i] });
    }
    const changes = found.length > 0 ? found : NO_CHANGES;
    this.#changes.set(index, changes);
    return changes;
  }

  // The cached block that has the same changes, and how much it is earlier
  #locate(index) {
    const folded = foldBlock(index);
    const shift = (index - folded) * BLOCK;
    const known = this.#blocks.get(folded);
    if (known) return { block: known, shift };
    const block = this.#readBlock(folded * BLOCK);
    SystemZone.#countBlock();
    this.#blocks.set(folded, block);
    return { block, shift };
  }

  // One more step on each side: a wall time may be a day away from its instant
  #readBlock(start) {
    const offsetAt = (instant) => this.#read(instant);
    let time = start - STEP;
    let offset = this.#read(time);
    const block = new Offsets(offset);
    for (let i = 0; i <= BLOCK_STEPS; i++) {
      const next = start + i * STEP;
      const target = this.#read(next);
      while (offset !== target) {
        time = findChange(offsetAt, time, next);
        offset = this.#read(time);
        block.append(time, offset);
      }
      time = next;
    }
    return block;
  }

  // The offset is less than a day, so the day of the month is enough
  #read(instant) {
    const match = LOCAL_TIME.exec(this.#formatter.format(instant));
    const monthDay = new Date(instant).getUTCDate();
    const time = instant - startOfDay(instant);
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
  if (!match) throw invalid('UTC offset has a wrong form');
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

const readObservance = (component) => {
  const startProperty = findValue(component, 'DTSTART');
  const from = parseOffset(findValue(component, 'TZOFFSETFROM').value);
  const to = parseOffset(findValue(component, 'TZOFFSETTO').value);
  const first = readOnset(startProperty.value, startProperty, from);
  const start = first + from;
  const toInstant = (wall) => wall - from;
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
      const until = readUntil(rule, toInstant);
      rules.push({ rule, start, toInstant, to, until });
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
    const isLast = rules.length === 0 || target >= END_OF_ONSETS;
    const before = isLast ? Infinity : target;
    const found = [];
    const extraRules = Math.max(rules.length - COMMON_RULES, 0);
    steps.take(extraRules * RULE_STEPS);
    for (const { rule, start, toInstant, to } of rules) {
      const options = { start, rule, toInstant, before, after, steps };
      for (const wall of expand(options)) {
        const onset = toInstant(wall);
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

// Zones by name, the first of several with one name is used
const indexZones = (components) => {
  const result = new Map();
  for (const component of components) {
    if (component.name !== 'VTIMEZONE') continue;
    const name = readZoneName(component);
    if (name !== '' && !result.has(name)) result.set(name, component);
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
    this.#components = indexZones(components);
    this.#isSystemFirst = order === 'system';
    this.#steps = steps;
    if (zone === undefined) return;
    this.#default = this.#findSystem(zone);
    if (!this.#default) throw unknownZone();
  }

  toInstant(time) {
    const wall = toWall(time);
    return time.kind === 'utc' ? wall : this.wallToInstant(wall, time.zone);
  }

  // An empty name of a zone means the option zone, as in a floating date-time
  wallToInstant(wall, zone) {
    return this.#find(zone).toInstant(wall, this.#steps);
  }

  instantToWall(instant, zone) {
    return instant + this.#find(zone).offsetAt(instant, this.#steps);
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
    const zone = SystemZone.find(name);
    this.#systemZones.set(name, zone);
    return zone;
  }
}

const findSystemZone = (name) => SystemZone.find(name);

const isSystemZone = (name) => findSystemZone(name) !== null;

const createOffset = ({ zones, name }) => {
  const offsetAt = (instant) => zones.instantToWall(instant, name) - instant;
  return offsetAt;
};

// Compares two zones from the wall time `first` to the horizon after `last`.
// Each side is { zones, name }. The offsets are compared at regular instants
// and at both sides of each change between them. Each instant is a step.
const hasSameOffsets = (left, right, first, last, steps = new Steps()) => {
  const from = left.zones.wallToInstant(first, left.name);
  if (right.zones.wallToInstant(first, right.name) !== from) return false;
  const leftAt = createOffset(left);
  const rightAt = createOffset(right);
  const isSameAt = (instant) => leftAt(instant) === rightAt(instant);
  if (!isSameAt(from)) return false;
  const end = Math.max(from, last) + HORIZON;
  let instant = from;
  while (instant < end) {
    steps.take();
    const next = Math.min(instant + STEP, end);
    if (!isSameAt(next)) return false;
    if (leftAt(next) !== leftAt(instant)) {
      const change = findChange(leftAt, instant, next);
      if (!isSameAt(change - SECOND) || !isSameAt(change)) return false;
    }
    instant = next;
  }
  return true;
};

module.exports = {
  HORIZON_YEARS,
  REGULAR_YEAR,
  UTC_OFFSET,
  unknownZone,
  findSystemZone,
  isSystemZone,
  indexZones,
  hasSameOffsets,
  Zones,
};
