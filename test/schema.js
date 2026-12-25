'use strict';

const test = require('node:test');
const assert = require('node:assert');
const schema = require('../lib/schema.js');
const { createDateTime } = require('../lib/time.js');
const {
  KYIV,
  utc,
  zoned,
  floating,
  day,
  plain,
} = require('../tools/testing.js');

const { checkEvent, checkCalendar, parseDates } = schema;
const { isRecord, readExtraDates, isRange, revisionOf, isNewer } = schema;

const INVALID = { name: 'CalendarError', code: 'INVALID_VALUE', line: 0 };
const MISSING = { name: 'CalendarError', code: 'MISSING_PROPERTY', line: 0 };

const START = utc('2026-01-05T09:00:00');
const END = utc('2026-01-05T10:00:00');

const event = (fields) => ({ uid: '1', start: START, ...fields });
const alarm = (fields) => ({ action: 'AUDIO', trigger: 'PT0S', ...fields });
const property = (name, value = 'x', params = {}) => ({ name, params, value });

const refuse = (list, expected) => {
  for (const fields of list) {
    const text = JSON.stringify(fields);
    assert.throws(() => checkEvent(event(fields)), expected, text);
  }
};

const accept = (list) => {
  for (const fields of list) {
    const data = event(fields);
    assert.deepStrictEqual(plain(checkEvent(data)), plain(data));
  }
};

test('AC-16 FR-EVENT-7 FR-EVENT-8 FR-EVENT-10: required fields', () => {
  const data = { uid: '1', start: START, summary: 'Call' };
  assert.deepStrictEqual(checkEvent(data), data);
  assert.deepStrictEqual(checkEvent({ uid: '1' }), { uid: '1' });
  assert.throws(() => checkEvent({ start: START }), MISSING);
  assert.throws(() => checkEvent({ uid: '' }), INVALID);
});

test('FR-EVENT-7 AC-60: a calendar needs start of its events', () => {
  const events = [{ uid: '1' }];
  assert.throws(() => checkCalendar({ events }), MISSING);
  assert.throws(() => checkCalendar({ events, method: 'REQUEST' }), MISSING);
  for (const method of ['REPLY', 'CANCEL']) {
    const data = { method, events };
    assert.deepStrictEqual(checkCalendar(data), data);
  }
});

test('FR-EVENT-57: a rule needs start', () => {
  const data = { uid: '1', rule: { freq: 'DAILY' } };
  assert.throws(() => checkEvent(data), MISSING);
});

test('FR-EVENT-9: wrong types and unknown fields', () => {
  const list = [
    { title: 'x' },
    { uid: 1 },
    { start: '2026-01-05' },
    { start: { kind: 'date', value: '2026-01-05' } },
    { start: { ...START, offset: 0 } },
    { summary: null },
    { transparent: 'TRUE' },
    { sequence: '1' },
    { categories: 'Work' },
    { categories: [1] },
    { organizer: 'mailto:marcus@metarhia.com' },
    { organizer: { address: 'mailto:marcus@metarhia.com', role: 'CHAIR' } },
    { attendees: [{ name: 'Marcus' }] },
    { attendees: [{ address: 'mailto:marcus@metarhia.com', rsvp: 'TRUE' }] },
    { alarms: [alarm({ repeat: 2 })] },
    { rule: 'FREQ=DAILY' },
    { rule: { freq: 'DAILY', rscale: 'GREGORIAN' } },
    { params: [] },
    { params: { SUMMARY: { LANGUAGE: 'en' } } },
    { extra: [{ name: 'X-A', value: '1' }] },
    { components: [{ name: 'X-A', properties: [] }] },
  ];
  refuse(list, TypeError);
  for (const data of [null, [], 'text', undefined]) {
    assert.throws(() => checkEvent(data), TypeError);
    assert.throws(() => checkCalendar(data), TypeError);
  }
  const calendars = [{ name: 'x' }, { product: 1 }, { version: '1' }];
  for (const data of calendars) {
    assert.throws(() => checkCalendar(data), TypeError);
  }
});

test('FR-EVENT-11..14: values of simple fields', () => {
  const invalid = [
    { stamp: zoned('2026-01-05T09:00:00') },
    { stamp: day('2026-01-05') },
    { status: 'confirmed' },
    { status: 'NEEDS-ACTION' },
    { sequence: -1 },
    { sequence: 1.5 },
    { sequence: NaN },
    { sequence: 2147483648 },
    { url: 'metarhia.com' },
    { organizer: { address: 'marcus@metarhia.com' } },
    { attendees: [{ address: 'marcus@metarhia.com' }] },
  ];
  refuse(invalid, INVALID);
  accept([
    { stamp: START },
    { status: 'TENTATIVE' },
    { status: 'CANCELLED', sequence: 2147483647 },
    { url: 'https://metarhia.com/a?b=1;c=2,3' },
    { sequence: 0, transparent: false, summary: '' },
  ]);
});

test('FR-EVENT-6 FR-JSON-5 FR-JSON-6: empty is the same as absent', () => {
  const empty = {
    ...{ categories: [], attendees: [], alarms: [], include: [], exclude: [] },
    ...{ params: {}, extra: [], components: [], summary: undefined },
    organizer: { address: 'mailto:marcus@metarhia.com', params: {} },
  };
  const result = checkEvent(event(empty));
  assert.deepStrictEqual(Object.keys(result), ['uid', 'start', 'organizer']);
  assert.deepStrictEqual(Object.keys(result.organizer), ['address']);
  const params = { SUMMARY: {} };
  const extra = [];
  assert.ok(!('params' in checkEvent(event({ summary: 'x', params }))));
  assert.deepStrictEqual(checkCalendar({ events: [], extra }), {});
});

test('FR-EVENT-15: data is copied and date-times are frozen', () => {
  const data = event({
    start: { ...START },
    categories: ['Work'],
    params: { SUMMARY: { LANGUAGE: ['en'] } },
    summary: 'Call',
    extra: [property('X-A', '1', { 'X-B': ['2'] })],
    components: [{ name: 'X-C', properties: [], components: [] }],
  });
  const before = plain(data);
  const result = checkEvent(data);
  assert.ok(Object.isFrozen(result.start));
  data.start.value = '';
  data.categories.push('Other');
  data.params.SUMMARY.LANGUAGE.push('uk');
  data.extra[0].params['X-B'].push('3');
  data.components[0].components.push(data.components[0]);
  assert.deepStrictEqual(plain(result), before);
});

test('FR-JSON-4: keys are in the order of the API', () => {
  const address = 'mailto:marcus@metarhia.com';
  const params = { CUTYPE: ['INDIVIDUAL'] };
  const attendee = { rsvp: true, status: 'ACCEPTED', role: 'CHAIR', params };
  const data = {
    rule: { byMonthDay: [1], byDay: ['MO'], byHour: [9], freq: 'DAILY' },
    attendees: [{ ...attendee, name: 'Marcus', address }],
    summary: 'Call',
    stamp: START,
    duration: 'PT1H',
    start: START,
    uid: '1',
  };
  const result = checkEvent(data);
  const keys = ['uid', 'start', 'duration', 'stamp', 'summary'];
  assert.deepStrictEqual(Object.keys(result), [...keys, 'attendees', 'rule']);
  const person = ['address', 'name', 'params', 'role', 'status', 'rsvp'];
  assert.deepStrictEqual(Object.keys(result.attendees[0]), person);
  const rule = ['freq', 'byHour', 'byDay', 'byMonthDay'];
  assert.deepStrictEqual(Object.keys(result.rule), rule);
});

test('AC-17 FR-EVENT-16..18: date-time records', () => {
  refuse(
    [
      { start: utc('2026-02-30T09:00:00') },
      { start: utc('2026-01-05') },
      { start: day('20260105') },
      { start: { ...START, kind: 'local' } },
      { start: { ...START, zone: '' } },
      { start: zoned('2026-01-05T09:00:00', '') },
      { start: { ...day('2026-01-05'), zone: KYIV } },
    ],
    INVALID,
  );
  accept([{ start: zoned('2026-01-05T09:00:00', 'Nowhere') }]);
});

test('AC-17 FR-EVENT-20..24: end of an event', () => {
  const date = day('2026-01-05');
  const clock = floating('2026-01-05T09:00:00');
  refuse(
    [
      { end: END, duration: 'PT1H' },
      { end: day('2026-01-06') },
      { start: date, end: END },
      { end: floating('2026-01-05T10:00:00') },
      { start: clock, end: END },
      { end: START },
      { start: date, end: date },
      { start: END, end: START },
    ],
    INVALID,
  );
  accept([
    { end: END },
    { start: date, end: day('2026-01-06') },
    { end: zoned('2026-01-05T09:00:00') },
    {
      start: zoned('2026-01-05T09:00:00'),
      end: zoned('2026-01-05T08:00:00', 'Europe/London'),
    },
  ]);
});

test('FR-EVENT-25..27 FR-EVENT-59: duration of an event', () => {
  const start = day('2026-01-05');
  refuse(
    [
      ...['P1Y', 'P1M', 'PT0S', '-PT1H', 'P', 'PT', '1H'].map((duration) => ({
        duration,
      })),
      { start, duration: 'PT24H' },
      { start, duration: 'P1DT1H' },
    ],
    INVALID,
  );
  accept([
    { duration: 'PT60M' },
    { duration: 'P1DT1H' },
    { start, duration: 'P2D' },
    { start, duration: 'P1W' },
  ]);
  const data = { uid: '1', duration: 'PT1H' };
  assert.deepStrictEqual(checkEvent(data), data);
  const ended = { uid: '1', end: day('2026-01-06') };
  assert.deepStrictEqual(checkEvent(ended), ended);
});

test('FR-EVENT-60..63 FR-RECUR-86: periods', () => {
  const other = zoned('2026-01-05T12:00:00');
  const periods = [
    { start: day('2026-01-05'), duration: 'P1D' },
    { start: START },
    { start: START, end: END, duration: 'PT1H' },
    { start: START, end: other },
    { start: START, end: START },
    { start: END, end: START },
    { start: START, duration: 'PT0S' },
  ];
  refuse(
    periods.map((period) => ({ include: [period] })),
    INVALID,
  );
  accept([
    { include: [{ start: START, end: END }, END] },
    { include: [{ start: START, duration: 'PT60M' }] },
  ]);
});

test('FR-RECUR-43: include and exclude have the type of start', () => {
  const start = day('2026-01-05');
  refuse(
    [
      { include: [start] },
      { exclude: [START, start] },
      { start, include: [START] },
      { start, exclude: [START] },
      { start, include: [{ start: START, end: END }] },
    ],
    INVALID,
  );
  refuse([{ exclude: [{ start: START, end: END }] }], TypeError);
  accept([
    { start, include: [start], exclude: [start] },
    { exclude: [zoned('2026-01-05T09:00:00')] },
  ]);
});

test('FR-RECUR-88: raw RDATE and EXDATE in extra are checked', () => {
  const params = { 'X-A': ['1'] };
  refuse(
    [
      { extra: [property('EXDATE', 'tomorrow', params)] },
      { extra: [property('RDATE', '20260106T090000Z,x', params)] },
      { extra: [property('RDATE', '20260106', { VALUE: ['DATE'] })] },
      { extra: [property('EXDATE', '20260106', { VALUE: ['TEXT'] })] },
      { extra: [property('EXDATE', '20260106T090000', { TZID: [''] })] },
    ],
    INVALID,
  );
  const value = '20260106T090000Z/PT1H';
  accept([{ extra: [property('RDATE', value, { VALUE: ['PERIOD'] })] }]);
});

test('FR-RECUR-7 FR-RECUR-37 FR-EVENT-6: rule is checked with start', () => {
  const start = day('2026-01-05');
  refuse(
    [
      { start, rule: { freq: 'DAILY', byHour: [9] } },
      { start, rule: { freq: 'DAILY', until: START } },
      { rule: { freq: 'DAILY', until: start } },
      { rule: { freq: 'DAILY', count: 1, until: START } },
    ],
    INVALID,
  );
  const rule = { freq: 'DAILY', byDay: [], count: undefined };
  const result = checkEvent(event({ rule }));
  assert.deepStrictEqual(result.rule, { freq: 'DAILY' });
});

test('FR-EVENT-35 FR-EVENT-46: params of a person', () => {
  const address = 'mailto:marcus@metarhia.com';
  const attendees = [
    { address, name: 'Marcus', params: { CN: ['M'] } },
    { address, role: 'CHAIR', params: { ROLE: ['CHAIR'] } },
    { address, status: 'ACCEPTED', params: { PARTSTAT: ['X-A'] } },
    { address, rsvp: false, params: { RSVP: ['TRUE'] } },
    { address, params: { VALUE: ['CAL-ADDRESS'] } },
  ];
  refuse(
    attendees.map((attendee) => ({ attendees: [attendee] })),
    INVALID,
  );
  refuse([{ attendees: [{ address, role: 'BOSS' }] }], INVALID);
  accept([{ attendees: [{ address, params: { ROLE: ['X-BOSS'] } }] }]);
});

test('FR-EVENT-46 FR-EVENT-47 FR-EVENT-49 FR-EVENT-51: params', () => {
  const x = { 'X-A': ['1'] };
  const address = 'mailto:marcus@metarhia.com';
  refuse(
    [
      { summary: 'x', params: { SUMMARY: { VALUE: ['TEXT'] } } },
      { params: { DTSTART: { TZID: [KYIV] } } },
      { params: { SUMMARY: x } },
      { params: { CLASS: x } },
      { organizer: { address }, params: { ORGANIZER: x } },
      { attendees: [{ address }], params: { ATTENDEE: x } },
      { categories: ['x'], params: { CATEGORIES: x } },
      { include: [START], params: { RDATE: x } },
      { exclude: [START], params: { EXDATE: x } },
    ],
    INVALID,
  );
  accept([{ summary: '', transparent: false, params: { TRANSP: x } }]);
  assert.throws(() => checkCalendar({ params: { PRODID: x } }), INVALID);
  assert.throws(() => checkCalendar({ params: { CALSCALE: x } }), INVALID);
  const params = { VERSION: x };
  assert.deepStrictEqual(plain(checkCalendar({ params })), { params });
});

test('FR-EVENT-52: names and raw values', () => {
  const component = (name, fields) => ({
    ...{ name, properties: [], components: [] },
    ...fields,
  });
  refuse(
    [
      { extra: [property('x-a')] },
      { extra: [property('X_A')] },
      { extra: [property('')] },
      { extra: [property('X-A:1\r\nX-B')] },
      { extra: [property('X-A', 'a\nb')] },
      { extra: [property('X-A', 'a\rb')] },
      { extra: [property('X-A', 'a', { 'x-b': ['1'] })] },
      { extra: [property('END', 'VEVENT')] },
      { extra: [property('BEGIN', 'VALARM')] },
      { components: [component('x-a')] },
      { components: [component('VCALENDAR')] },
      { components: [component('X-A', { properties: [property('x')] })] },
      { components: [component('X-A', { components: [component('a b')] })] },
      { summary: 'x', params: { SUMMARY: { language: ['en'] } } },
      { params: { summary: {} } },
    ],
    INVALID,
  );
  const calendars = [
    { method: 'request' },
    { method: 'A B' },
    { version: 2 },
    { zones: [component('VTODO')] },
    { components: [component('VEVENT')] },
    { components: [component('VTIMEZONE')] },
    { extra: [property('END', 'VCALENDAR')] },
  ];
  for (const data of calendars) {
    assert.throws(() => checkCalendar(data), INVALID);
  }
});

test('FR-EVENT-38 FR-EVENT-39 FR-EVENT-46 FR-EVENT-51: alarms', () => {
  const invalid = [
    { action: 'display' },
    { trigger: '15M' },
    { trigger: zoned('2026-01-05T09:00:00') },
    { trigger: START, related: 'END' },
    { related: 'MIDDLE' },
    { params: { TRIGGER: { RELATED: ['END'] } } },
    { params: { DESCRIPTION: { LANGUAGE: ['en'] } } },
    { trigger: START, params: { TRIGGER: { TZID: [KYIV] } } },
    { extra: [property('x')] },
  ];
  refuse(
    invalid.map((fields) => ({ alarms: [alarm(fields)] })),
    INVALID,
  );
  refuse([{ alarms: [{ trigger: 'PT0S' }] }], MISSING);
  refuse([{ alarms: [{ action: 'AUDIO' }] }], MISSING);
  accept([
    { alarms: [alarm(), alarm({ trigger: START, action: 'X-LAMP' })] },
    { alarms: [alarm({ trigger: '-PT15M', related: 'END' })] },
  ]);
});

test('FR-RECUR-66 FR-RECUR-67: RANGE', () => {
  const recurrenceId = START;
  const withRange = (...RANGE) => ({
    recurrenceId,
    params: { 'RECURRENCE-ID': { RANGE } },
  });
  accept([withRange('THISANDFUTURE')]);
  refuse([withRange('THISANDPRIOR'), withRange('', '')], INVALID);
});

test('AC-52 FR-JSON-18 FR-JSON-20: params have no prototype', () => {
  const params = JSON.parse('{"SUMMARY":{"CONSTRUCTOR":["1"]}}');
  const extra = [property('X-A', '1', { CONSTRUCTOR: ['1'] })];
  const result = checkEvent(event({ summary: 'x', params, extra }));
  const all = [result.params, result.params.SUMMARY, result.extra[0].params];
  for (const item of all) assert.strictEqual(Object.getPrototypeOf(item), null);
  for (const name of ['__proto__', 'constructor', 'prototype']) {
    const names = JSON.parse(`{"${name}":["1"]}`);
    refuse([{ extra: [property('X-A', '1', names)] }], INVALID);
  }
  assert.ok(!('CONSTRUCTOR' in {}));
});

test('FR-JSON-20: inherited fields are not read', () => {
  const data = Object.create({ summary: 'inherited' });
  data.uid = '1';
  assert.deepStrictEqual(checkEvent(data), { uid: '1' });
});

test('parseDates: lists, zones and periods', () => {
  const dates = parseDates(
    property('EXDATE', '20260105T090000,20260106T090000', { TZID: ['Office'] }),
  );
  assert.deepStrictEqual(dates, [
    createDateTime('zoned', '2026-01-05T09:00:00', 'Office'),
    createDateTime('zoned', '2026-01-06T09:00:00', 'Office'),
  ]);
  const value = '20260105T090000Z/20260105T100000Z';
  const params = { VALUE: ['period'] };
  const [period] = parseDates(property('RDATE', value, params));
  assert.deepStrictEqual(period, { start: START, end: END });
});

test('schema: records', () => {
  for (const value of [{}, Object.create(null)]) assert.ok(isRecord(value));
  for (const value of [null, undefined, [], 'a', 1]) {
    assert.ok(!isRecord(value));
  }
});

test('schema: fields and parts of a rule have one order', () => {
  const rule = { byMonth: [1], byDay: ['MO'], byHour: [9], freq: 'YEARLY' };
  const { rule: checked, ...fields } = checkEvent({
    summary: 'a',
    rule,
    start: START,
    uid: '1',
  });
  assert.deepStrictEqual(Object.keys(fields), ['uid', 'start', 'summary']);
  const parts = ['freq', 'byHour', 'byDay', 'byMonth'];
  assert.deepStrictEqual(Object.keys(checked), parts);
});

test('schema: dates in extra', () => {
  const params = { 'X-A': ['1'], VALUE: ['DATE'] };
  const extra = [
    property('EXDATE', '20260105,20260106', params),
    property('RDATE', '20260107', params),
    property('EXDATE', '20260108', params),
  ];
  const dates = readExtraDates({ extra }, 'EXDATE');
  const values = dates.map(({ value }) => value);
  assert.deepStrictEqual(values, ['2026-01-05', '2026-01-06', '2026-01-08']);
  assert.deepStrictEqual(readExtraDates({}, 'EXDATE'), []);
});

test('schema: override of a range', () => {
  const params = { 'RECURRENCE-ID': { RANGE: ['THISANDFUTURE'] } };
  assert.ok(isRange({ params }));
  assert.ok(!isRange({ params: { 'RECURRENCE-ID': {} } }));
  assert.ok(!isRange({}));
});

test('schema: the newer revision', () => {
  const revisions = [
    {},
    { stamp: START },
    { stamp: END },
    { sequence: 1 },
    { sequence: 1, stamp: START },
  ].map(revisionOf);
  revisions.forEach((left, i) => {
    revisions.forEach((right, j) => {
      assert.strictEqual(isNewer(left, right), i > j);
    });
  });
});
