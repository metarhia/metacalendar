'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { Zones, isSystemZone } = require('../lib/zone.js');
const { indexZones, hasSameOffsets } = require('../lib/zone.js');
const { buildZone } = require('../lib/zone-builder.js');
const { Steps } = require('../lib/recurrence.js');
const { toWall, parseDuration } = require('../lib/time.js');
const { utc, zoned, floating, day } = require('../tools/testing.js');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const YEAR = 366 * DAY;

const NAMES = [
  'America/New_York',
  'Europe/Kyiv',
  'Africa/Casablanca',
  'Australia/Lord_Howe',
  'Asia/Kolkata',
  'America/Sao_Paulo',
  'Pacific/Apia',
  'Europe/Dublin',
];

const at = (text) => Date.parse(text);
const iso = (instant) => new Date(instant).toISOString().replace('.000Z', 'Z');

const property = (line) => {
  const position = line.indexOf(':');
  const [name, ...rest] = line.slice(0, position).split(';');
  const params = Object.create(null);
  for (const item of rest) {
    const [key, value] = item.split('=');
    params[key] = [value];
  }
  return { name, params, value: line.slice(position + 1) };
};

const observance = (name, ...lines) => ({
  name,
  properties: lines.map(property),
  components: [],
});

const timezone = (tzid, ...components) => ({
  name: 'VTIMEZONE',
  properties: [property(`TZID:${tzid}`)],
  components,
});

const fixed = (tzid, offset) =>
  timezone(
    tzid,
    observance(
      'STANDARD',
      'DTSTART:16010101T000000',
      `TZOFFSETFROM:${offset}`,
      `TZOFFSETTO:${offset}`,
    ),
  );

// RFC 5545, 3.6.5, the first example
const newYork = (tzid) =>
  timezone(
    tzid,
    observance(
      'DAYLIGHT',
      'DTSTART:19670430T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=-1SU;UNTIL=19730429T070000Z',
      'TZOFFSETFROM:-0500',
      'TZOFFSETTO:-0400',
    ),
    observance(
      'STANDARD',
      'DTSTART:19671029T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU;UNTIL=20061029T060000Z',
      'TZOFFSETFROM:-0400',
      'TZOFFSETTO:-0500',
    ),
    observance(
      'DAYLIGHT',
      'DTSTART:19740106T020000',
      'RDATE:19750223T020000',
      'TZOFFSETFROM:-0500',
      'TZOFFSETTO:-0400',
    ),
    observance(
      'DAYLIGHT',
      'DTSTART:19760425T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=-1SU;UNTIL=19860427T070000Z',
      'TZOFFSETFROM:-0500',
      'TZOFFSETTO:-0400',
    ),
    observance(
      'DAYLIGHT',
      'DTSTART:19870405T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU;UNTIL=20060402T070000Z',
      'TZOFFSETFROM:-0500',
      'TZOFFSETTO:-0400',
    ),
    observance(
      'DAYLIGHT',
      'DTSTART:20070311T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
      'TZOFFSETFROM:-0500',
      'TZOFFSETTO:-0400',
    ),
    observance(
      'STANDARD',
      'DTSTART:20071104T020000',
      'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
      'TZOFFSETFROM:-0400',
      'TZOFFSETTO:-0500',
    ),
  );

const formatters = new Map();

// The full local time of Intl, independent of the way the module reads it
const intlOffset = (name, instant) => {
  let formatter = formatters.get(name);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: name,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(name, formatter);
  }
  const fields = {};
  for (const { type, value } of formatter.formatToParts(instant)) {
    fields[type] = Number(value);
  }
  const { year, month, day, hour, minute, second } = fields;
  return Date.UTC(year, month - 1, day, hour, minute, second) - instant;
};

const offsetOf = (zones, name, instant) =>
  zones.instantToWall(instant, name) - instant;

// Weeks and days are nominal, the rest is exact, RFC 5545, 3.3.6
const add = (zones, time, duration) => {
  const { days, exact } = parseDuration(duration);
  const wall = toWall(time) + days * DAY;
  return zones.wallToInstant(wall, time.zone) + exact;
};

const valueOf = ({ properties }, key) => {
  const found = properties.find(({ name }) => name === key);
  return found && found.value;
};

const linesOf = ({ name, properties }) => [
  name,
  ...properties.map((item) => `${item.name}:${item.value}`),
];

const fails = (code) => ({ name: 'CalendarError', code });

test('FR-ZONE-1: utc does not depend on zones', () => {
  const components = [fixed('UTC', '+0300')];
  const zones = new Zones({ components, zone: 'Asia/Kolkata' });
  const instant = zones.toInstant(utc('2026-01-05T07:00:00'));
  assert.strictEqual(iso(instant), '2026-01-05T07:00:00Z');
});

test('FR-ZONE-2: zoned uses its own zone', () => {
  const zones = new Zones({ zone: 'Asia/Kolkata' });
  const instant = zones.toInstant(zoned('2026-01-05T09:00:00', 'Europe/Kyiv'));
  assert.strictEqual(iso(instant), '2026-01-05T07:00:00Z');
});

test('FR-ZONE-3 FR-ZONE-4: floating and date use the option', () => {
  const zones = new Zones({ zone: 'America/New_York' });
  const start = zones.toInstant(floating('2026-01-05T09:00:00'));
  assert.strictEqual(iso(start), '2026-01-05T14:00:00Z');
  const midnight = zones.toInstant(day('2026-01-05'));
  assert.strictEqual(iso(midnight), '2026-01-05T05:00:00Z');
  const wall = zones.wallToInstant(at('2026-01-05T09:00:00Z'), '');
  assert.strictEqual(wall, start);
});

test('FR-ZONE-5 FR-ZONE-6 FR-ZONE-49 AC-29: option is required', () => {
  const zones = new Zones({ components: [fixed('Office', '+0330')] });
  const required = fails('ZONE_REQUIRED');
  const local = floating('2026-01-05T09:00:00');
  assert.throws(() => zones.toInstant(local), required);
  assert.throws(() => zones.toInstant(day('2026-01-05')), required);
  assert.throws(() => add(zones, day('2026-01-05'), 'P1D'), required);
  assert.throws(() => zones.instantToWall(0, ''), required);
});

test('FR-ZONE-8 FR-ZONE-9 AC-28: order of lookup', () => {
  const components = [fixed('America/New_York', '+0500')];
  const time = zoned('2026-01-05T09:00:00', 'America/New_York');
  const own = new Zones({ components });
  assert.strictEqual(iso(own.toInstant(time)), '2026-01-05T04:00:00Z');
  const system = new Zones({ components, order: 'system' });
  assert.strictEqual(iso(system.toInstant(time)), '2026-01-05T14:00:00Z');
});

test('FR-ZONE-9 AC-27: name that is not IANA', () => {
  const time = zoned('2026-01-05T09:00:00', 'Office');
  for (const order of ['calendar', 'system']) {
    const zones = new Zones({ components: [fixed('Office', '+0330')], order });
    assert.strictEqual(iso(zones.toInstant(time)), '2026-01-05T05:30:00Z');
  }
});

test('FR-ZONE-8 FR-ZONE-10 AC-29: unknown names', () => {
  const zones = new Zones({ components: [fixed('Office', '+0330')] });
  for (const name of ['Nowhere', 'office', 'Office ']) {
    const time = zoned('2026-01-05T09:00:00', name);
    assert.throws(() => zones.toInstant(time), fails('UNKNOWN_ZONE'));
  }
});

test('FR-ZONE-10: escaped text of TZID', () => {
  const zones = new Zones({ components: [fixed('Kyiv\\, Office', '+0200')] });
  const time = zoned('2026-01-05T09:00:00', 'Kyiv, Office');
  assert.strictEqual(iso(zones.toInstant(time)), '2026-01-05T07:00:00Z');
});

test('FR-ZONE-11 FR-ZONE-12: names that are not IANA zones', () => {
  const wrong = [
    '',
    '+02:00',
    '-0500',
    'GMT+02:00',
    '/Europe/Kyiv',
    '/example.org/Europe/Kyiv',
    'FLE Standard Time',
    '__proto__',
    'constructor',
    'BST',
    'IST',
    'SystemV/PST8',
  ];
  for (const name of wrong) assert.strictEqual(isSystemZone(name), false);
  for (const name of [...NAMES, 'UTC', 'EST', 'Etc/GMT+2']) {
    assert.strictEqual(isSystemZone(name), true);
  }
});

test('FR-ZONE-14: option is looked up only in Intl', () => {
  const unknown = fails('UNKNOWN_ZONE');
  const components = [fixed('Office', '+0330'), fixed('Europe/Kyiv', '+0900')];
  assert.throws(() => new Zones({ components, zone: 'Office' }), unknown);
  assert.throws(() => new Zones({ zone: '+02:00' }), unknown);
  const zones = new Zones({ components, zone: 'Europe/Kyiv' });
  const instant = zones.toInstant(floating('2026-01-05T09:00:00'));
  assert.strictEqual(iso(instant), '2026-01-05T07:00:00Z');
});

test('FR-ZONE-16 FR-ZONE-17 FR-ZONE-19: example of RFC 5545', () => {
  const zones = new Zones({ components: [newYork('Office')] });
  const cases = [
    ['1967-04-30T06:59:59Z', -5],
    ['1967-04-30T07:00:00Z', -4],
    ['1974-01-06T06:59:59Z', -5],
    ['1974-01-06T07:00:00Z', -4],
    ['1975-02-23T06:59:59Z', -5],
    ['1975-02-23T07:00:00Z', -4],
    ['2007-03-11T06:59:59Z', -5],
    ['2007-03-11T07:00:00Z', -4],
    ['2007-11-04T05:59:59Z', -4],
    ['2007-11-04T06:00:00Z', -5],
    ['2126-07-01T00:00:00Z', -4],
  ];
  // The order of queries must not matter
  for (const list of [cases, [...cases].reverse()]) {
    for (const [instant, hours] of list) {
      const offset = offsetOf(zones, 'Office', at(instant));
      assert.strictEqual(offset, hours * HOUR, instant);
    }
  }
  const from = at('1967-05-01T00:00:00Z');
  const to = at('2037-01-01T00:00:00Z');
  for (let instant = from; instant < to; instant += 13 * HOUR) {
    const expected = intlOffset('America/New_York', instant);
    assert.strictEqual(offsetOf(zones, 'Office', instant), expected);
  }
});

test('FR-ZONE-18: UNTIL is an inclusive instant', () => {
  const build = (until) =>
    timezone(
      'Office',
      observance(
        'STANDARD',
        'DTSTART:20001029T020000',
        'TZOFFSETFROM:-0400',
        'TZOFFSETTO:-0500',
      ),
      observance(
        'DAYLIGHT',
        'DTSTART:20010401T020000',
        `RRULE:FREQ=YEARLY;UNTIL=${until}`,
        'TZOFFSETFROM:-0500',
        'TZOFFSETTO:-0400',
      ),
      observance(
        'STANDARD',
        'DTSTART:20011028T020000',
        'TZOFFSETFROM:-0400',
        'TZOFFSETTO:-0500',
      ),
    );
  const cases = [
    ['20020401T070000Z', -4],
    ['20020401T065959Z', -5],
  ];
  for (const [until, hours] of cases) {
    const zones = new Zones({ components: [build(until)] });
    const offset = offsetOf(zones, 'Office', at('2002-06-01T00:00:00Z'));
    assert.strictEqual(offset, hours * HOUR);
  }
});

test('FR-ZONE-16: rule with COUNT', () => {
  const lines = ['TZOFFSETFROM:+0000', 'TZOFFSETTO:+0100'];
  const component = timezone(
    'Office',
    observance(
      'DAYLIGHT',
      'DTSTART:20010401T000000',
      'RRULE:FREQ=YEARLY;COUNT=3',
      ...lines,
    ),
    observance(
      'STANDARD',
      'DTSTART:20011001T000000',
      'RRULE:FREQ=YEARLY',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0000',
    ),
  );
  const zones = new Zones({ components: [component] });
  for (let year = 2001; year < 2010; year++) {
    const offset = offsetOf(zones, 'Office', Date.UTC(year, 5, 1));
    assert.strictEqual(offset, year < 2004 ? HOUR : 0);
  }
});

test('FR-ZONE-20: before the first onset', () => {
  const zones = new Zones({ components: [newYork('Office')] });
  const offset = offsetOf(zones, 'Office', at('1950-07-01T00:00:00Z'));
  assert.strictEqual(offset, -5 * HOUR);
});

test('FR-ZONE-21: offsets with seconds', () => {
  const zones = new Zones({ components: [fixed('Old', '-045602')] });
  const instant = zones.toInstant(zoned('1880-01-01T00:00:00', 'Old'));
  assert.strictEqual(iso(instant), '1880-01-01T04:56:02Z');
});

test('FR-ZONE-22: broken VTIMEZONE', () => {
  const lines = [
    'DTSTART:20200101T000000',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0200',
  ];
  const name = 'Europe/Kyiv';
  const broken = [timezone(name)];
  for (const line of lines) {
    const rest = lines.filter((item) => item !== line);
    broken.push(timezone(name, observance('STANDARD', ...rest)));
  }
  const time = zoned('2026-01-05T09:00:00', name);
  for (const component of broken) {
    // Without a need for an instant there is no error
    const zones = new Zones({ components: [component] });
    assert.throws(() => zones.toInstant(time), fails('MISSING_PROPERTY'));
    const system = new Zones({ components: [component], order: 'system' });
    assert.strictEqual(iso(system.toInstant(time)), '2026-01-05T07:00:00Z');
  }
  for (const offset of ['0200', '+2', '+2400', '+0260', 'x']) {
    const zones = new Zones({ components: [fixed(name, offset)] });
    assert.throws(() => zones.toInstant(time), fails('INVALID_VALUE'));
  }
});

const everySecond = () =>
  timezone(
    'Office',
    observance(
      'STANDARD',
      'DTSTART:19700101T000000',
      'RRULE:FREQ=SECONDLY',
      'TZOFFSETFROM:+0000',
      'TZOFFSETTO:+0100',
    ),
  );

test('FR-ZONE-23: limit of candidates', () => {
  const time = zoned('2026-01-05T09:00:00', 'Office');
  const zones = new Zones({ components: [everySecond()] });
  for (let i = 0; i < 2; i++) {
    assert.throws(() => zones.toInstant(time), fails('LIMIT_EXCEEDED'));
  }
});

test('FR-ZONE-23: steps are shared with the query', () => {
  const components = [newYork('Office')];
  const time = zoned('2026-01-05T09:00:00', 'Office');
  const steps = new Steps(10);
  const zones = new Zones({ components, steps });
  assert.throws(() => zones.toInstant(time), fails('LIMIT_EXCEEDED'));
  const enough = new Zones({ components, steps: new Steps(1000) });
  const instant = enough.toInstant(time);
  assert.strictEqual(iso(instant), '2026-01-05T14:00:00Z');
});

test('FR-ZONE-23: each call without a query has its own limit', () => {
  const hourly = observance(
    'STANDARD',
    'DTSTART:19700101T000000',
    'RRULE:FREQ=HOURLY',
    'TZOFFSETFROM:+0000',
    'TZOFFSETTO:+0000',
  );
  const component = timezone('Office', hourly);
  const zones = new Zones({ components: [component] });
  for (let year = 1970; year < 2130; year += 10) {
    const instant = Date.UTC(year, 0, 1);
    assert.strictEqual(zones.wallToInstant(instant, 'Office'), instant);
  }
});

test('FR-ZONE-23: very many observances', () => {
  const build = (count) => {
    const item = observance(
      'STANDARD',
      'DTSTART:20200101T000000',
      'RRULE:FREQ=YEARLY',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0100',
    );
    const components = [timezone('Office', ...new Array(count).fill(item))];
    return new Zones({ components });
  };
  const instant = at('2026-01-05T09:00:00Z');
  const wall = build(100).instantToWall(instant, 'Office');
  assert.strictEqual(wall, instant + HOUR);
  const zones = build(50000);
  const run = () => zones.instantToWall(instant, 'Office');
  assert.throws(run, fails('LIMIT_EXCEEDED'));
});

test('FR-ZONE-24 FR-ZONE-25 FR-ZONE-48: offsets of Intl', () => {
  for (const name of NAMES) {
    const zones = new Zones();
    const to = Date.UTC(2050, 0, 1);
    for (let time = Date.UTC(1880, 0, 1); time < to; time += 5.3 * DAY) {
      const instant = Math.floor(time / 1000) * 1000;
      const expected = intlOffset(name, instant);
      assert.strictEqual(offsetOf(zones, name, instant), expected, name);
    }
  }
});

test('FR-ZONE-24: near changes and far years', () => {
  const zones = new Zones();
  const cases = [
    ['America/New_York', '1883-11-18T17:00:00Z'],
    ['America/New_York', '2026-03-08T07:00:00Z'],
    ['Pacific/Apia', '2011-12-30T10:00:00Z'],
    ['Australia/Lord_Howe', '2026-04-04T15:00:00Z'],
    ['Europe/Dublin', '1971-10-31T02:00:00Z'],
    ['America/New_York', '2699-11-01T06:00:00Z'],
    ['Europe/Kyiv', '9999-10-31T01:00:00Z'],
  ];
  for (const [name, text] of cases) {
    const change = at(text);
    for (const shift of [-DAY, -1000, 0, 1000, DAY]) {
      const instant = change + shift;
      const expected = intlOffset(name, instant);
      assert.strictEqual(offsetOf(zones, name, instant), expected, name);
    }
  }
});

test('FR-ZONE-26 FR-ZONE-27 AC-25 AC-26: gaps and overlaps', () => {
  const cases = [
    ['2007-03-11T02:30:00', 'America/New_York', '2007-03-11T07:30:00Z'],
    ['2007-11-04T01:30:00', 'America/New_York', '2007-11-04T05:30:00Z'],
    ['2026-03-29T03:30:00', 'Europe/Kyiv', '2026-03-29T01:30:00Z'],
    ['2026-10-25T03:30:00', 'Europe/Kyiv', '2026-10-25T00:30:00Z'],
    ['2026-01-05T09:00:00', 'Europe/Kyiv', '2026-01-05T07:00:00Z'],
    ['2026-01-05T09:00:00', 'America/New_York', '2026-01-05T14:00:00Z'],
    ['2026-07-06T09:00:00', 'America/New_York', '2026-07-06T13:00:00Z'],
    ['2026-03-08T02:30:00', 'America/New_York', '2026-03-08T07:30:00Z'],
    ['2026-11-01T01:30:00', 'America/New_York', '2026-11-01T05:30:00Z'],
    ['2026-11-01T02:00:00', 'America/New_York', '2026-11-01T07:00:00Z'],
    ['2011-12-29T23:59:59', 'Pacific/Apia', '2011-12-30T09:59:59Z'],
    ['2011-12-30T12:00:00', 'Pacific/Apia', '2011-12-30T22:00:00Z'],
    ['2011-12-31T00:00:00', 'Pacific/Apia', '2011-12-30T10:00:00Z'],
  ];
  const zones = new Zones();
  const office = new Zones({ components: [newYork('Office')] });
  for (const [value, name, expected] of cases) {
    assert.strictEqual(iso(zones.toInstant(zoned(value, name))), expected);
    if (name !== 'America/New_York') continue;
    const time = zoned(value, 'Office');
    assert.strictEqual(iso(office.toInstant(time)), expected);
  }
});

test('FR-ZONE-28: midnight in a gap', () => {
  const zones = new Zones({ zone: 'America/Sao_Paulo' });
  const instant = zones.toInstant(day('2018-11-04'));
  assert.strictEqual(iso(instant), '2018-11-04T03:00:00Z');
  const wall = zones.instantToWall(instant, 'America/Sao_Paulo');
  assert.strictEqual(iso(wall), '2018-11-04T01:00:00Z');
});

test('FR-ZONE-29 FR-ZONE-30 FR-ZONE-31: durations', () => {
  const zones = new Zones();
  const cases = [
    ['2026-03-28T22:00:00', 'P1D', '2026-03-29T19:00:00Z'],
    ['2026-03-28T22:00:00', 'PT24H', '2026-03-29T20:00:00Z'],
    ['2026-03-28T22:00:00', 'P1W', '2026-04-04T19:00:00Z'],
    ['2026-03-28T22:00:00', 'P1DT1H', '2026-03-29T20:00:00Z'],
    ['2026-03-29T22:00:00', '-P1D', '2026-03-28T20:00:00Z'],
    ['2026-03-29T22:00:00', '-PT24H', '2026-03-28T19:00:00Z'],
    // Nominal days first: 03:00 is in the gap, then an hour back
    ['2026-03-30T03:00:00', '-P1DT1H', '2026-03-29T00:00:00Z'],
  ];
  for (const [value, duration, expected] of cases) {
    const instant = add(zones, zoned(value, 'Europe/Kyiv'), duration);
    assert.strictEqual(iso(instant), expected, duration);
  }
  const wrong = () => add(zones, utc('2026-01-01T00:00:00'), 'P1Y');
  assert.throws(wrong, fails('INVALID_VALUE'));
});

test('FR-ZONE-32: a day in UTC', () => {
  const zones = new Zones();
  const instant = add(zones, utc('2026-03-28T22:00:00'), 'P1D');
  assert.strictEqual(iso(instant), '2026-03-29T22:00:00Z');
});

const checkBuilt = (name, first, last) => {
  const component = buildZone(name, first, last);
  const zones = new Zones({ components: [component] });
  const system = new Zones();
  const { name: root, properties } = component;
  assert.strictEqual(root, 'VTIMEZONE');
  assert.deepStrictEqual(linesOf({ name: '', properties }), [
    '',
    `TZID:${name}`,
  ]);
  const jan = Date.UTC(new Date(first).getUTCFullYear(), 0, 1);
  const end = new Date(last);
  end.setUTCFullYear(end.getUTCFullYear() + 20);
  const start = system.wallToInstant(jan, name);
  assert.strictEqual(zones.wallToInstant(jan, name), start);
  const check = (instant) => {
    const expected = intlOffset(name, instant);
    const label = `${name} ${iso(instant)}`;
    assert.strictEqual(offsetOf(zones, name, instant), expected, label);
    return expected;
  };
  let previous = check(start);
  for (let instant = start; instant < end.getTime(); instant += DAY) {
    const offset = check(instant);
    if (offset === previous) continue;
    previous = offset;
    const from = Math.max(start, instant - DAY - 3 * HOUR);
    for (let near = from; near < instant + 3 * HOUR; near += HOUR / 2) {
      check(near);
    }
  }
  return component;
};

test('FR-ZONE-40: built zones are equal to Intl', () => {
  for (const name of NAMES) {
    checkBuilt(name, Date.UTC(2026, 5, 1), Date.UTC(2026, 5, 1));
    checkBuilt(name, Date.UTC(1990, 5, 1), Date.UTC(2012, 5, 1));
  }
});

test('FR-ZONE-40: the start of the year is in a gap', () => {
  // These islands skipped a day at the turn of the year 1995
  const first = Date.UTC(1995, 5, 1);
  checkBuilt('Pacific/Kiritimati', first, first);
  checkBuilt('Pacific/Enderbury', first, first);
});

test('FR-ZONE-41 FR-ZONE-44 FR-ZONE-45: yearly rules', () => {
  const time = Date.UTC(2026, 0, 5, 9);
  const { components } = buildZone('Europe/Kyiv', time, time);
  assert.deepStrictEqual(components.map(linesOf), [
    [
      'STANDARD',
      'DTSTART:20260101T000000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0200',
    ],
    [
      'DAYLIGHT',
      'DTSTART:20260329T030000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0300',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
    ],
    [
      'STANDARD',
      'DTSTART:20261025T040000',
      'TZOFFSETFROM:+0300',
      'TZOFFSETTO:+0200',
      'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
    ],
  ]);
  const built = buildZone('America/New_York', time, time);
  const rules = built.components.map((item) => valueOf(item, 'RRULE'));
  assert.deepStrictEqual(rules, [
    undefined,
    'FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  ]);
});

test('FR-ZONE-41: rules after changes that are not regular', () => {
  const first = Date.UTC(2000, 0, 1);
  const name = 'America/New_York';
  const component = checkBuilt(name, first, Date.UTC(2026, 0, 1));
  const rules = component.components.filter((item) => valueOf(item, 'RRULE'));
  const starts = rules.map((item) => valueOf(item, 'DTSTART'));
  assert.deepStrictEqual(starts, ['20070311T020000', '20071104T020000']);
  const zones = new Zones({ components: [component] });
  const later = Date.UTC(2150, 6, 1);
  assert.strictEqual(offsetOf(zones, name, later), -4 * HOUR);
});

test('FR-ZONE-42: single onsets', () => {
  const time = Date.UTC(2026, 0, 1);
  const { components } = buildZone('Africa/Casablanca', time, time);
  let count = 0;
  for (const item of components) {
    assert.strictEqual(valueOf(item, 'RRULE'), undefined);
    const dates = valueOf(item, 'RDATE');
    count += dates ? dates.split(',').length + 1 : 1;
  }
  // Zone data decides how many changes there are: Morocco stops in 2026c
  const options = { timeZone: 'Africa/Casablanca', timeZoneName: 'longOffset' };
  const format = new Intl.DateTimeFormat('en-US', options);
  const offsetAt = (instant) =>
    format.formatToParts(instant).find(({ type }) => type === 'timeZoneName')
      .value;
  let expected = 1;
  let previous = offsetAt(time);
  const end = Date.UTC(2046, 0, 1);
  for (let instant = time; instant <= end; instant += DAY) {
    const offset = offsetAt(instant);
    if (offset !== previous) expected++;
    previous = offset;
  }
  assert.ok(expected > 3);
  // The rest of the horizon year may add more
  assert.ok(count >= expected);
});

test('FR-ZONE-43: zone without changes', () => {
  const time = Date.UTC(2026, 5, 1);
  const cases = [
    ['Asia/Kolkata', '+0530'],
    ['UTC', '+0000'],
    ['America/Sao_Paulo', '-0300'],
  ];
  for (const [name, offset] of cases) {
    const { components } = buildZone(name, time, time);
    assert.deepStrictEqual(components.map(linesOf), [
      [
        'STANDARD',
        'DTSTART:20260101T000000',
        `TZOFFSETFROM:${offset}`,
        `TZOFFSETTO:${offset}`,
      ],
    ]);
  }
});

test('FR-ZONE-44: southern summer at the start of the year', () => {
  const time = Date.UTC(2026, 5, 1);
  const { components } = buildZone('Australia/Lord_Howe', time, time);
  const names = components.map((item) => [
    item.name,
    valueOf(item, 'TZOFFSETTO'),
  ]);
  assert.deepStrictEqual(names, [
    ['DAYLIGHT', '+1100'],
    ['STANDARD', '+1030'],
    ['DAYLIGHT', '+1100'],
  ]);
});

test('FR-ZONE-45 FR-ZONE-46: form of observances', () => {
  for (const name of NAMES) {
    const last = Date.UTC(2020, 0, 1);
    const { components } = buildZone(name, Date.UTC(1880, 0, 1), last);
    for (const item of components) {
      assert.match(valueOf(item, 'DTSTART'), /^\d{8}T\d{6}$/);
      assert.match(valueOf(item, 'TZOFFSETFROM'), /^[+-]\d{4}(\d\d)?$/);
      const rule = valueOf(item, 'RRULE');
      const dates = valueOf(item, 'RDATE');
      assert.ok(rule === undefined || dates === undefined);
      if (rule) assert.ok(!rule.includes('UNTIL'));
      for (const { params } of item.properties) {
        assert.strictEqual(Object.getPrototypeOf(params), null);
        assert.deepStrictEqual(Object.keys(params), []);
      }
    }
  }
});

test('FR-ZONE-47: the last years', () => {
  const last = Date.UTC(9999, 5, 1);
  const { components } = buildZone('Europe/Kyiv', last, last);
  for (const item of components) {
    assert.match(valueOf(item, 'DTSTART'), /^9999\d{4}T\d{6}$/);
  }
});

test('FR-ZONE-37: unknown zone can not be built', () => {
  assert.throws(() => buildZone('Nowhere', 0, 0), fails('UNKNOWN_ZONE'));
  assert.throws(() => buildZone('+02:00', 0, 0), fails('UNKNOWN_ZONE'));
});

test('FR-ZONE-10: the first of zones with one name is used', () => {
  const first = fixed('Kyiv\\, Office', '+0200');
  const other = { ...fixed('Other', '+0200'), name: 'VTODO' };
  const nameless = { ...first, properties: [] };
  const second = fixed('Kyiv\\, Office', '+0300');
  const zones = indexZones([nameless, other, first, second]);
  assert.deepStrictEqual([...zones], [['Kyiv, Office', first]]);
});

test('zone: comparison of offsets', () => {
  const name = 'America/New_York';
  const system = { zones: new Zones(), name };
  const own = { zones: new Zones({ components: [newYork('Office')] }) };
  const office = { ...own, name: 'Office' };
  const last = at('2026-06-01T00:00:00Z');
  const check = (left, right, first) => [
    hasSameOffsets(left, right, at(first), last),
    hasSameOffsets(right, left, at(first), last),
  ];
  const from = '1975-06-01T00:00:00Z';
  assert.deepStrictEqual(check(system, office, from), [true, true]);
  // The example has no changes before 1967
  const early = '1950-01-01T00:00:00Z';
  assert.deepStrictEqual(check(system, office, early), [false, false]);
  // Rules of the USA and Canada differ from 1974 to 1975
  const toronto = { zones: new Zones(), name: 'America/Toronto' };
  assert.deepStrictEqual(check(system, toronto, from), [true, true]);
  const winter = '1973-12-01T00:00:00Z';
  assert.deepStrictEqual(check(system, toronto, winter), [false, false]);
  // A change that is an hour later
  const late = newYork('Late');
  const properties = late.components[5].properties.map((item) =>
    item.name === 'DTSTART' ? property('DTSTART:20070311T030000') : item,
  );
  late.components[5] = { ...late.components[5], properties };
  const moved = { zones: new Zones({ components: [late] }), name: 'Late' };
  assert.deepStrictEqual(check(office, moved, from), [false, false]);
});

test('zone: the cache of blocks has a limit', () => {
  const { prototype } = Intl.DateTimeFormat;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'format');
  let reads = 0;
  const counter = {
    get format() {
      reads++;
      return Reflect.apply(descriptor.get, this, []);
    },
  };
  const zones = new Zones();
  const readAgain = () => {
    const before = reads;
    zones.instantToWall(0, NAMES[0]);
    return reads - before;
  };
  const counted = Object.getOwnPropertyDescriptor(counter, 'format');
  Object.defineProperty(prototype, 'format', counted);
  try {
    readAgain();
    assert.strictEqual(readAgain(), 0);
    // More than 1300 blocks of 189 days in each zone
    const to = Date.UTC(2500, 0, 1);
    for (const name of NAMES.slice(1, 5)) {
      for (let time = Date.UTC(1800, 0, 1); time < to; time += 189 * DAY) {
        zones.instantToWall(time, name);
      }
    }
    assert.ok(readAgain() > 0);
    assert.strictEqual(readAgain(), 0);
  } finally {
    Object.defineProperty(prototype, 'format', descriptor);
  }
});

test('zone: repeated conversions are fast', () => {
  const component = buildZone('Europe/Kyiv', 0, Date.UTC(2026, 0, 1));
  const components = [{ ...component, properties: [property('TZID:Office')] }];
  const zones = new Zones({ components });
  const begin = Date.now();
  for (const name of ['Office', 'Europe/Kyiv']) {
    for (let i = 0; i < 300000; i++) {
      const wall = (i % 50) * YEAR + i * 1000;
      zones.wallToInstant(wall, name);
    }
  }
  assert.ok(Date.now() - begin < 5000);
});

test('zone: a wide range is built once for all names of a zone', () => {
  const first = Date.UTC(1700, 0, 1);
  const last = Date.UTC(9999, 0, 1);
  const names = ['america/', 'America/', 'AMERICA/'].flatMap((prefix) =>
    ['New_York', 'Chicago', 'Denver', 'Santiago', 'Havana', 'Nuuk'].map(
      (city) => prefix + city,
    ),
  );
  const { prototype } = Intl.DateTimeFormat;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'format');
  let reads = 0;
  const counter = {
    get format() {
      reads++;
      return Reflect.apply(descriptor.get, this, []);
    },
  };
  const { get } = Object.getOwnPropertyDescriptor(counter, 'format');
  for (const name of names) buildZone(name, first, last);
  Object.defineProperty(prototype, 'format', { ...descriptor, get });
  try {
    for (const name of names) buildZone(name, first, last);
  } finally {
    Object.defineProperty(prototype, 'format', descriptor);
  }
  // Only the blocks with the start of the range may be read again
  assert.ok(reads < names.length * 100);
});
