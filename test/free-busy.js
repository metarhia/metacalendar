'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { parseRule } = require('../lib/recurrence.js');
const { checkCalendar } = require('../lib/schema.js');
const { freeBusy, toFreeBusy } = require('../lib/free-busy.js');
const ics = require('../lib/format/ics.js');

const KYIV = 'Europe/Kyiv';
const MARCUS = 'mailto:marcus@example.com';

const utc = (value) => ({ kind: 'utc', value, zone: 'UTC' });
const date = (value) => ({ kind: 'date', value, zone: '' });

const at = (text) => Date.parse(text);
const DAY_QUERY = { from: at('2026-01-05'), to: at('2026-01-06') };
const NOW = utc('2026-01-04T12:00:00');

let count = 0;
const createEvent = (start, end, fields = {}) => ({
  uid: `event-${count++}`,
  start: utc(`2026-01-05T${start}:00`),
  end: utc(`2026-01-${end.length > 5 ? end : `05T${end}`}:00`),
  summary: 'Secret',
  ...fields,
});

const TENTATIVE = { status: 'TENTATIVE' };
const CANCELLED = { status: 'CANCELLED' };

const property = (name, value, params = {}) => ({ name, params, value });

const createSource = (...properties) => ({
  components: [{ name: 'VFREEBUSY', properties, components: [] }],
});

const formatHour = (instant) => {
  const text = new Date(instant).toISOString();
  return `${text.slice(8, 10)}T${text.slice(11, 16)}`;
};

const toText = ({ type, startsAt, endsAt }) =>
  `${type} ${formatHour(startsAt)} ${formatHour(endsAt)}`;

const read = (data, query = DAY_QUERY) =>
  freeBusy(checkCalendar(data), query).map(toText);

const VECTORS = [
  [
    'FR-BUSY-14 AC-47: overlap',
    [createEvent('09:00', '10:00'), createEvent('09:30', '11:00')],
    ['BUSY 05T09:00 05T11:00'],
  ],
  [
    'FR-BUSY-14: touch',
    [createEvent('09:00', '10:00'), createEvent('10:00', '11:00')],
    ['BUSY 05T09:00 05T11:00'],
  ],
  [
    'FR-BUSY-15: busy inside tentative',
    [createEvent('09:00', '12:00', TENTATIVE), createEvent('10:00', '11:00')],
    [
      'BUSY-TENTATIVE 05T09:00 05T10:00',
      'BUSY 05T10:00 05T11:00',
      'BUSY-TENTATIVE 05T11:00 05T12:00',
    ],
  ],
  [
    'FR-BUSY-15: tentative inside busy',
    [createEvent('09:00', '10:00', TENTATIVE), createEvent('08:00', '11:00')],
    ['BUSY 05T08:00 05T11:00'],
  ],
  [
    'FR-BUSY-16: different types touch',
    [createEvent('09:00', '10:00', TENTATIVE), createEvent('10:00', '11:00')],
    ['BUSY-TENTATIVE 05T09:00 05T10:00', 'BUSY 05T10:00 05T11:00'],
  ],
  [
    'FR-BUSY-18: cut to the window',
    [createEvent('23:00', '06T01:00')],
    ['BUSY 05T23:00 06T00:00'],
  ],
  [
    'FR-BUSY-5 FR-BUSY-7: transparent and cancelled',
    [
      createEvent('09:00', '10:00', { transparent: true }),
      createEvent('11:00', '12:00', CANCELLED),
    ],
    [],
  ],
  [
    'FR-BUSY-15: several busy periods and several tentative ones',
    [
      createEvent('08:00', '10:00', TENTATIVE),
      createEvent('09:00', '09:30'),
      createEvent('09:45', '11:30'),
      createEvent('11:00', '13:00', TENTATIVE),
      createEvent('12:00', '12:10'),
    ],
    [
      'BUSY-TENTATIVE 05T08:00 05T09:00',
      'BUSY 05T09:00 05T09:30',
      'BUSY-TENTATIVE 05T09:30 05T09:45',
      'BUSY 05T09:45 05T11:30',
      'BUSY-TENTATIVE 05T11:30 05T12:00',
      'BUSY 05T12:00 05T12:10',
      'BUSY-TENTATIVE 05T12:10 05T13:00',
    ],
  ],
];

for (const [name, events, expected] of VECTORS) {
  test(`${name}, in any order FR-BUSY-17`, () => {
    assert.deepStrictEqual(read({ events }), expected);
    const reversed = [...events].reverse();
    assert.deepStrictEqual(read({ events: reversed }), expected);
  });
}

test('FR-BUSY-1 AC-47: a period has no data of events', () => {
  const data = { events: [createEvent('09:00', '10:00')] };
  const [period] = freeBusy(data, DAY_QUERY);
  assert.deepStrictEqual(period, {
    type: 'BUSY',
    startsAt: at('2026-01-05T09:00Z'),
    endsAt: at('2026-01-05T10:00Z'),
  });
});

test('AC-48 FR-BUSY-6 FR-BUSY-8 FR-BUSY-9: status and transparency', () => {
  const events = [
    createEvent('08:00', '09:00', { transparent: true }),
    createEvent('10:00', '11:00', CANCELLED),
    createEvent('12:00', '13:00', TENTATIVE),
  ];
  const tentative = 'BUSY-TENTATIVE 05T12:00 05T13:00';
  assert.deepStrictEqual(read({ events }), [tentative]);
  const confirmed = { status: 'CONFIRMED', transparent: false };
  events.push(createEvent('14:00', '15:00', confirmed));
  const expected = [tentative, 'BUSY 05T14:00 05T15:00'];
  assert.deepStrictEqual(read({ events }), expected);
});

test('FR-BUSY-10 FR-BUSY-19: periods without length', () => {
  const events = [
    { uid: 'moment', start: utc('2026-01-05T09:00:00') },
    createEvent('00:00', '01:00', { start: utc('2026-01-04T23:00:00') }),
  ];
  events[1].end = utc('2026-01-05T00:00:00');
  assert.deepStrictEqual(read({ events }), []);
  const source = createSource(
    property('FREEBUSY', '20260104T230000Z/20260105T000000Z'),
    property('FREEBUSY', '20260106T000000Z/PT1H'),
  );
  assert.deepStrictEqual(read(source), []);
});

test('FR-BUSY-11 FR-BUSY-12: all-day events', () => {
  const events = [{ uid: 'day', start: date('2026-01-05') }];
  const query = { from: at('2026-01-01'), to: at('2026-02-01') };
  const expected = ['BUSY 04T22:00 05T22:00'];
  assert.deepStrictEqual(read({ events }, { ...query, zone: KYIV }), expected);
  const code = 'ZONE_REQUIRED';
  assert.throws(() => read({ events }, query), { code });
  const free = [{ ...events[0], transparent: true }];
  assert.deepStrictEqual(read({ events: free }, query), []);
});

test('each occurrence is judged by its own event', () => {
  const series = {
    uid: 'series',
    start: utc('2026-01-05T09:00:00'),
    duration: 'PT1H',
    rule: parseRule('FREQ=HOURLY;INTERVAL=2;COUNT=4'),
  };
  const free = {
    uid: 'series',
    recurrenceId: utc('2026-01-05T11:00:00'),
    start: utc('2026-01-05T11:00:00'),
    duration: 'PT1H',
    transparent: true,
  };
  assert.deepStrictEqual(read({ events: [series, free] }), [
    'BUSY 05T09:00 05T10:00',
    'BUSY 05T13:00 05T14:00',
    'BUSY 05T15:00 05T16:00',
  ]);
  const params = { 'RECURRENCE-ID': { RANGE: ['THISANDFUTURE'] } };
  const later = { ...free, params };
  const only = ['BUSY 05T09:00 05T10:00'];
  assert.deepStrictEqual(read({ events: [series, later] }), only);
  const hidden = { ...series, transparent: true };
  const opaque = { ...later, transparent: false, status: 'TENTATIVE' };
  assert.deepStrictEqual(read({ events: [hidden, opaque] }), [
    'BUSY-TENTATIVE 05T11:00 05T12:00',
    'BUSY-TENTATIVE 05T13:00 05T14:00',
    'BUSY-TENTATIVE 05T15:00 05T16:00',
  ]);
});

test('AC-69 FR-BUSY-13 FR-BUSY-33 FR-BUSY-34 FR-BUSY-35: address', () => {
  const create = (start, end, status) =>
    createEvent(start, end, {
      attendees: [
        { address: 'mailto:other@example.com', status: 'DECLINED' },
        { address: MARCUS, status },
      ],
    });
  const events = [
    create('09:00', '10:00', 'DECLINED'),
    create('11:00', '12:00', 'TENTATIVE'),
    createEvent('13:00', '14:00'),
  ];
  const others = ['BUSY 05T11:00 05T12:00', 'BUSY 05T13:00 05T14:00'];
  const all = ['BUSY 05T09:00 05T10:00', ...others];
  assert.deepStrictEqual(read({ events }), all);
  for (const address of [MARCUS, 'MAILTO:Marcus@Example.COM']) {
    const query = { ...DAY_QUERY, address };
    assert.deepStrictEqual(read({ events }, query), others);
    const [component] = toFreeBusy({ events }, 'busy', query, NOW).components;
    const names = component.properties.map(({ name }) => name);
    const written = names.filter((name) => name === 'FREEBUSY');
    assert.strictEqual(written.length, 2);
  }
  const address = 'mailto:nobody@example.com';
  assert.deepStrictEqual(read({ events }, { ...DAY_QUERY, address }), all);
});

test('FR-BUSY-4: errors of the query', () => {
  const rule = parseRule('FREQ=HOURLY');
  const events = [createEvent('00:00', '00:30', { rule })];
  const limit = { ...DAY_QUERY, steps: 5 };
  assert.throws(() => read({ events }, limit), { code: 'LIMIT_EXCEEDED' });
  const zone = { ...DAY_QUERY, zone: 'Nowhere' };
  assert.throws(() => read({}, zone), { code: 'UNKNOWN_ZONE' });
  assert.throws(() => read({}, { from: 1, to: 0 }), TypeError);
  assert.throws(() => toFreeBusy({}, 'busy', {}, NOW), TypeError);
});

test('FR-BUSY-21 FR-BUSY-22 FR-BUSY-23 FR-BUSY-25: VFREEBUSY', () => {
  const source = createSource(
    property('DTSTART', '20260105T000000Z'),
    property('DTEND', '20260106T000000Z'),
    property('FREEBUSY', '20260105T080000Z/PT1H,20260105T100000Z/PT2H'),
    property('FREEBUSY', '20260105T113000Z/20260105T130000Z', {
      FBTYPE: ['BUSY-TENTATIVE'],
    }),
  );
  source.components.push({
    name: 'VFREEBUSY',
    properties: [property('FREEBUSY', '20260105T200000Z/P2D')],
    components: [],
  });
  const declined = { address: MARCUS, status: 'DECLINED' };
  source.events = [createEvent('09:00', '10:00', { attendees: [declined] })];
  assert.deepStrictEqual(read(source), [
    'BUSY 05T08:00 05T12:00',
    'BUSY-TENTATIVE 05T12:00 05T13:00',
    'BUSY 05T20:00 06T00:00',
  ]);
  // FR-BUSY-36
  assert.deepStrictEqual(read(source, { ...DAY_QUERY, address: MARCUS }), [
    'BUSY 05T08:00 05T09:00',
    'BUSY 05T10:00 05T12:00',
    'BUSY-TENTATIVE 05T12:00 05T13:00',
    'BUSY 05T20:00 06T00:00',
  ]);
});

test('FR-BUSY-21: types of FBTYPE', () => {
  const types = {
    BUSY: 'BUSY',
    'busy-tentative': 'BUSY-TENTATIVE',
    'BUSY-UNAVAILABLE': 'BUSY',
    'X-OTHER': 'BUSY',
    FREE: '',
  };
  const value = '20260105T090000Z/20260105T100000Z';
  for (const [name, type] of Object.entries(types)) {
    const source = createSource(
      property('FREEBUSY', value, { FBTYPE: [name] }),
    );
    const expected = type ? [`${type} 05T09:00 05T10:00`] : [];
    assert.deepStrictEqual(read(source), expected);
  }
  const source = createSource(
    property('FREEBUSY', value, { FBTYPE: ['FREE'] }),
  );
  source.events = [createEvent('09:00', '09:30')];
  assert.deepStrictEqual(read(source), ['BUSY 05T09:00 05T09:30']);
});

test('FR-BUSY-24: wrong periods', () => {
  const values = [
    '20260105T090000/20260105T100000',
    '20260105T090000Z/20260105T100000',
    '20260105T090000Z/20260105T090000Z',
    '20260105T090000Z/20260105T080000Z',
    '20260105T090000Z/-PT1H',
    '20260105T090000Z/PT0S',
    '20260105T090000Z',
    '20260105/20260106',
    '',
  ];
  for (const value of values) {
    const source = createSource(property('FREEBUSY', value));
    assert.throws(() => read(source), { code: 'INVALID_VALUE' });
  }
  const zoned = property('FREEBUSY', '20260105T090000/PT1H', { TZID: [KYIV] });
  const code = 'INVALID_VALUE';
  assert.throws(() => read(createSource(zoned)), { code });
});

test('FR-BUSY-26 to FR-BUSY-31, FR-BUSY-37 to FR-BUSY-40: writing', () => {
  const data = checkCalendar({
    method: 'PUBLISH',
    events: [
      createEvent('10:00', '11:00'),
      createEvent('09:00', '10:30', TENTATIVE),
    ],
  });
  const before = JSON.stringify(data);
  const query = { ...DAY_QUERY, address: MARCUS };
  const result = toFreeBusy(data, 'busy,1', query, NOW);
  assert.strictEqual(JSON.stringify(data), before);
  assert.deepStrictEqual(Object.keys(result), ['components']);
  assert.strictEqual(result.components.length, 1);
  const [{ name, properties, components }] = result.components;
  assert.strictEqual(name, 'VFREEBUSY');
  assert.deepStrictEqual(components, []);
  const lines = properties.map((item) => {
    const { FBTYPE: type } = item.params;
    return `${item.name}${type ? `;FBTYPE=${type}` : ''}:${item.value}`;
  });
  assert.deepStrictEqual(lines, [
    'UID:busy\\,1',
    'DTSTAMP:20260104T120000Z',
    'ORGANIZER:mailto:marcus@example.com',
    'DTSTART:20260105T000000Z',
    'DTEND:20260106T000000Z',
    'FREEBUSY;FBTYPE=BUSY-TENTATIVE:20260105T090000Z/20260105T100000Z',
    'FREEBUSY;FBTYPE=BUSY:20260105T100000Z/20260105T110000Z',
  ]);
  const plain = toFreeBusy(data, 'busy', DAY_QUERY, NOW).components[0];
  const names = plain.properties.map((item) => item.name);
  assert.strictEqual(names.includes('ORGANIZER'), false);
});

test('FR-BUSY-39 FR-BUSY-40: wrong arguments', () => {
  const code = 'INVALID_VALUE';
  assert.throws(() => toFreeBusy({}, '', DAY_QUERY, NOW), { code });
  const query = { ...DAY_QUERY, address: 'marcus@example.com' };
  assert.throws(() => toFreeBusy({}, 'busy', query, NOW), { code });
  const far = { from: 0, to: 8.64e15 };
  assert.throws(() => toFreeBusy({}, 'busy', far, NOW), { code });
});

test('FR-BUSY-26 FR-BUSY-32: rounding of the window', () => {
  const data = { events: [createEvent('09:00', '10:00')] };
  const from = at('2026-01-05T09:10:00.400Z');
  const to = at('2026-01-05T09:20:00.400Z');
  const { components } = toFreeBusy(data, 'busy', { from, to }, NOW);
  const values = components[0].properties.slice(2).map(({ value }) => value);
  assert.deepStrictEqual(values, [
    '20260105T091000Z',
    '20260105T092001Z',
    '20260105T091000Z/20260105T092001Z',
  ]);
});

test('AC-49 AC-50 FR-BUSY-20 FR-BUSY-32: round trip in ICS', () => {
  const data = {
    events: [
      createEvent('09:00', '12:00', TENTATIVE),
      createEvent('10:00', '11:00'),
    ],
  };
  const text = ics.serialize(toFreeBusy(data, 'busy', DAY_QUERY, NOW));
  assert.strictEqual(text.match(/BEGIN:VFREEBUSY/g).length, 1);
  assert.strictEqual(text.includes('VEVENT'), false);
  assert.strictEqual(text.includes('VTIMEZONE'), false);
  assert.strictEqual(text.match(/FREEBUSY;FBTYPE=/g).length, 3);
  const copy = ics.parse(text, {});
  const periods = freeBusy(data, DAY_QUERY);
  assert.deepStrictEqual(freeBusy(copy, DAY_QUERY), periods);
  assert.strictEqual(ics.serialize(copy), text);
});
