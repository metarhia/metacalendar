'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { parseRule } = require('../lib/recurrence.js');
const { parseDateTime } = require('../lib/time.js');
const { checkCalendar } = require('../lib/schema.js');
const { occurrences } = require('../lib/occurrence.js');
const { KYIV, utc, zoned, floating, day } = require('../tools/testing.js');

const NEW_YORK = 'America/New_York';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const at = (text) => Date.parse(text);
const iso = (instant) => new Date(instant).toISOString().slice(0, 16) + 'Z';

const window = (from, to, options = {}) => ({
  from: at(from),
  to: at(to),
  ...options,
});

const query = (events, range, extra = {}) => [
  ...occurrences(checkCalendar({ events, ...extra }), range),
];

const startsOf = (events, range) =>
  query(events, range).map(({ startsAt }) => iso(startsAt));

const property = (name, value, params) => ({ name, params, value });

const createEvent = (rule, start, fields = {}) => {
  const event = { uid: 'series', start, ...fields };
  if (rule) event.rule = parseRule(rule);
  return event;
};

const START_OF_GAP = '2026-03-27T02:00:00';
const SPRING = window('2026-03-01', '2026-05-01');

const series = (fields = {}) =>
  createEvent('FREQ=WEEKLY;COUNT=5', zoned('2026-03-16T09:00:00'), {
    end: zoned('2026-03-16T10:00:00'),
    ...fields,
  });

const override = (original, start, end, fields = {}) => ({
  uid: 'series',
  recurrenceId: zoned(original),
  start: zoned(start),
  end: zoned(end),
  ...fields,
});

const RANGE = { params: { 'RECURRENCE-ID': { RANGE: ['THISANDFUTURE'] } } };

const moved = override(
  '2026-04-06T09:00:00',
  '2026-04-20T14:00:00',
  '2026-04-20T15:00:00',
);
const cancelled = (day) =>
  override(`${day}T09:00:00`, `${day}T09:00:00`, `${day}T10:00:00`, {
    status: 'CANCELLED',
  });
const range = override(
  '2026-03-23T09:00:00',
  '2026-03-23T11:00:00',
  '2026-03-23T11:30:00',
  RANGE,
);

const RFC_VECTORS = [
  [
    '1997-09-02',
    'FREQ=DAILY;INTERVAL=10;COUNT=5',
    '1997-09-02 1997-09-12 1997-09-22 1997-10-02 1997-10-12',
  ],
  [
    '1997-08-05',
    'FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU',
    '1997-08-05 1997-08-17 1997-08-19 1997-08-31',
  ],
  [
    '2007-01-15',
    'FREQ=MONTHLY;BYMONTHDAY=15,30;COUNT=5',
    '2007-01-15 2007-01-30 2007-02-15 2007-03-15 2007-03-30',
  ],
  [
    '1997-09-04',
    'FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3',
    '1997-09-04 1997-10-07 1997-11-06',
  ],
];

for (const [day, rule, expected] of RFC_VECTORS) {
  test(`FR-RECUR-30: RFC example ${rule}`, () => {
    const start = zoned(`${day}T09:00:00`, NEW_YORK);
    const found = query([createEvent(rule, start)], {
      from: at('1997-01-01'),
      to: at('2010-01-01'),
    });
    const values = found.map((item) => item.start.value);
    const days = expected.split(' ').map((item) => `${item}T09:00:00`);
    assert.deepStrictEqual(values, days);
  });
}

test('FR-RECUR-40 FR-RECUR-44: excluded start, Friday the 13th', () => {
  const start = zoned('1997-09-02T09:00:00', NEW_YORK);
  const event = createEvent('FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13', start, {
    exclude: [start],
  });
  const found = query([event], window('1997-01-01', '2000-11-01'));
  const days = found.map((item) => item.start.value.slice(0, 10));
  assert.deepStrictEqual(days, [
    '1998-02-13',
    '1998-03-13',
    '1998-11-13',
    '1999-08-13',
    '2000-10-13',
  ]);
  assert.deepStrictEqual(found[0].event.start, start);
});

test('AC-31 FR-RECUR-54: local time stays when the clock changes', () => {
  const start = zoned('2026-03-02T09:00:00', NEW_YORK);
  const event = createEvent('FREQ=WEEKLY', start);
  const found = startsOf([event], window('2026-03-01', '2026-03-15'));
  assert.deepStrictEqual(found, ['2026-03-02T14:00Z', '2026-03-09T13:00Z']);
});

test('AC-32: months without the day are left out', () => {
  const event = createEvent(
    'FREQ=MONTHLY;BYMONTHDAY=31',
    utc('2026-01-31T09:00:00'),
  );
  const found = startsOf([event], window('2026-01-01', '2027-01-01'));
  const months = found.map((text) => Number(text.slice(5, 7)));
  assert.deepStrictEqual(months, [1, 3, 5, 7, 8, 10, 12]);
});

test('AC-33 FR-RECUR-74: borders of the window', () => {
  const event = {
    uid: 'one',
    start: utc('2026-01-05T09:00:00'),
    end: utc('2026-01-05T10:00:00'),
  };
  const count = (from, to) =>
    query([event], window(`2026-01-05T${from}Z`, `2026-01-05T${to}Z`)).length;
  assert.strictEqual(count('10:00', '11:00'), 0);
  assert.strictEqual(count('08:00', '09:00'), 0);
  assert.strictEqual(count('09:59', '10:30'), 1);
  assert.strictEqual(count('09:30', '09:30'), 1);
  const empty = { uid: 'empty', start: utc('2026-01-05T09:00:00') };
  const countEmpty = (from, to) =>
    query([empty], window(`2026-01-05T${from}Z`, `2026-01-05T${to}Z`)).length;
  assert.strictEqual(countEmpty('09:00', '10:00'), 1);
  assert.strictEqual(countEmpty('08:00', '09:00'), 0);
  assert.strictEqual(countEmpty('09:00', '09:00'), 0);
});

test('AC-34 FR-RECUR-52: an all-day event needs a zone', () => {
  const event = { uid: 'day', start: day('2026-01-05') };
  const january = window('2026-01-01', '2026-02-01', { zone: NEW_YORK });
  const [item] = query([event], january);
  assert.strictEqual(iso(item.startsAt), '2026-01-05T05:00Z');
  assert.strictEqual(iso(item.endsAt), '2026-01-06T05:00Z');
  assert.deepStrictEqual({ ...item.end }, day('2026-01-06'));
  assert.throws(() => query([event], window('2026-01-01', '2026-02-01')), {
    code: 'ZONE_REQUIRED',
  });
});

test('FR-RECUR-51: days of an all-day series, the clock changes', () => {
  const zone = { zone: KYIV };
  const fields = [{ end: day('2026-03-30') }, { duration: 'P2D' }];
  for (const field of fields) {
    const start = day('2026-03-28');
    const event = createEvent('FREQ=DAILY;COUNT=2', start, field);
    const found = query([event], window('2026-03-01', '2026-04-01', zone));
    const ends = found.map((item) => [item.end.value, iso(item.endsAt)]);
    assert.deepStrictEqual(ends, [
      ['2026-03-30', '2026-03-29T21:00Z'],
      ['2026-03-31', '2026-03-30T21:00Z'],
    ]);
  }
});

test('AC-35 FR-RECUR-34: an excluded instance counts', () => {
  const event = createEvent('FREQ=DAILY;COUNT=5', utc('2026-01-05T12:00:00'), {
    exclude: [utc('2026-01-06T12:00:00')],
  });
  const found = startsOf([event], window('2026-01-01', '2026-02-01'));
  assert.deepStrictEqual(found, [
    '2026-01-05T12:00Z',
    '2026-01-07T12:00Z',
    '2026-01-08T12:00Z',
    '2026-01-09T12:00Z',
  ]);
});

test('AC-36 AC-63 FR-RECUR-57 FR-RECUR-89: a changed instance', () => {
  const event = createEvent('FREQ=DAILY;COUNT=5', utc('2026-01-05T12:00:00'));
  const changed = {
    uid: 'series',
    recurrenceId: utc('2026-01-07T12:00:00'),
    start: utc('2026-01-07T14:00:00'),
  };
  const single = { uid: 'single', start: utc('2026-01-20T12:00:00') };
  const data = checkCalendar({ events: [event, changed, single] });
  const found = [...occurrences(data, window('2026-01-01', '2026-02-01'))];
  assert.strictEqual(found.length, 6);
  assert.strictEqual(iso(found[2].startsAt), '2026-01-07T14:00Z');
  assert.strictEqual(found[2].event, data.events[1]);
  assert.strictEqual(found[2].recurrenceId.value, '2026-01-07T12:00:00');
  assert.strictEqual(found[1].event, data.events[0]);
  assert.strictEqual(found[1].recurrenceId.value, '2026-01-06T12:00:00');
  assert.strictEqual('recurrenceId' in found[5], false);
});

const SET_VECTORS = [
  [
    'FR-RECUR-30: series S',
    [series()],
    SPRING,
    '03-16T07 03-23T07 03-30T06 04-06T06 04-13T06',
  ],
  [
    'FR-RECUR-41: EXDATE in UTC',
    [series({ exclude: [utc('2026-03-23T07:00:00')] })],
    SPRING,
    '03-16T07 03-30T06 04-06T06 04-13T06',
  ],
  [
    'FR-RECUR-38 FR-RECUR-39: RDATE',
    [
      series({
        include: [zoned('2026-04-03T09:00:00'), zoned('2026-04-06T09:00:00')],
      }),
    ],
    window('2026-04-01', '2026-04-08'),
    '04-03T06 04-06T06',
  ],
  [
    'FR-RECUR-59: moved into the window',
    [series(), moved],
    window('2026-04-20', '2026-04-27'),
    '04-20T11',
  ],
  [
    'FR-RECUR-60: moved out of the window',
    [series(), moved],
    window('2026-04-06', '2026-04-13'),
    '',
  ],
  [
    'FR-RECUR-83: moved before other instances',
    [
      series(),
      override(
        '2026-04-13T09:00:00',
        '2026-03-18T12:00:00',
        '2026-03-18T13:00:00',
      ),
    ],
    window('2026-03-16', '2026-03-23'),
    '03-16T07 03-18T10',
  ],
  [
    'FR-RECUR-61: cancelled',
    [series(), cancelled('2026-03-30')],
    window('2026-03-23', '2026-04-13'),
    '03-23T07 04-06T06',
  ],
  [
    'FR-RECUR-68: range',
    [series(), range],
    SPRING,
    '03-16T07 03-23T09 03-30T08 04-06T08 04-13T08',
  ],
  [
    'FR-RECUR-71: cancelled inside a range',
    [range, cancelled('2026-04-06'), series()],
    SPRING,
    '03-16T07 03-23T09 03-30T08 04-13T08',
  ],
];

for (const [name, events, limits, expected] of SET_VECTORS) {
  test(`${name}, computed sets`, () => {
    const list = expected ? expected.split(' ') : [];
    const starts = list.map((text) => `2026-${text}:00Z`);
    assert.deepStrictEqual(startsOf(events, limits), starts);
  });
}

test('FR-RECUR-69 FR-RECUR-70 FR-RECUR-90: details of a range', () => {
  const found = query([series(), range], SPRING);
  const lengths = found.map((item) => (item.endsAt - item.startsAt) / HOUR);
  assert.deepStrictEqual(lengths, [1, 0.5, 0.5, 0.5, 0.5]);
  const { recurrenceId, start, event } = found[2];
  assert.deepStrictEqual({ ...recurrenceId }, zoned('2026-03-30T09:00:00'));
  assert.deepStrictEqual({ ...start }, zoned('2026-03-30T11:00:00'));
  assert.deepStrictEqual(event.params['RECURRENCE-ID'].RANGE, [
    'THISANDFUTURE',
  ]);
});

test('FR-RECUR-72 FR-RECUR-73: the latest range applies', () => {
  const second = override(
    '2026-04-06T09:00:00',
    '2026-04-06T15:00:00',
    '2026-04-06T16:00:00',
    RANGE,
  );
  const expected = [
    '2026-03-16T07:00Z',
    '2026-03-23T09:00Z',
    '2026-03-30T08:00Z',
  ];
  assert.deepStrictEqual(startsOf([second, series(), range], SPRING), [
    ...expected,
    '2026-04-06T12:00Z',
    '2026-04-13T12:00Z',
  ]);
  const stop = { ...second, status: 'CANCELLED' };
  const found = startsOf([stop, series(), range], SPRING);
  assert.deepStrictEqual(found, expected);
  const kept = override(
    '2026-04-13T09:00:00',
    '2026-04-13T09:00:00',
    '2026-04-13T10:00:00',
  );
  const withKept = startsOf([stop, series(), range, kept], SPRING);
  assert.deepStrictEqual(withKept, [...expected, '2026-04-13T06:00Z']);
});

test('FR-RECUR-71: one instance wins over a range with its start', () => {
  const one = override(
    '2026-03-23T09:00:00',
    '2026-03-23T18:00:00',
    '2026-03-23T19:00:00',
  );
  for (const events of [
    [series(), range, one],
    [one, range, series()],
  ]) {
    assert.deepStrictEqual(startsOf(events, SPRING), [
      '2026-03-16T07:00Z',
      '2026-03-23T16:00Z',
      '2026-03-30T08:00Z',
      '2026-04-06T08:00Z',
      '2026-04-13T08:00Z',
    ]);
  }
});

test('FR-RECUR-75: a range far away reaches the window', () => {
  const event = createEvent('FREQ=DAILY', utc('2020-01-01T09:00:00'));
  const far = {
    uid: 'series',
    recurrenceId: utc('2020-02-01T09:00:00'),
    start: utc('2020-07-01T10:00:00'),
    ...RANGE,
  };
  const limits = window('2026-01-01', '2026-01-03', { steps: 100 });
  assert.deepStrictEqual(startsOf([event, far], limits), [
    '2026-01-01T10:00Z',
    '2026-01-02T10:00Z',
  ]);
});

test('FR-RECUR-69 FR-RECUR-83: a range moves into a gap in order', () => {
  // 03:00 to 03:59 on 29 March do not exist and move one hour forward
  const event = createEvent('FREQ=MINUTELY;INTERVAL=20', zoned(START_OF_GAP));
  const later = override(START_OF_GAP, '2026-03-29T02:00:00', undefined, RANGE);
  delete later.end;
  const limits = window('2026-03-28T23:00Z', '2026-03-29T04:00Z');
  const found = query([event, later], limits);
  const times = found.map(({ startsAt }) => startsAt);
  const sorted = [...times].sort((a, b) => a - b);
  assert.deepStrictEqual(times, sorted);
  const expected = [
    '2026-03-29T00:00Z',
    '2026-03-29T00:20Z',
    '2026-03-29T00:40Z',
    '2026-03-29T01:00Z',
    '2026-03-29T01:00Z',
    '2026-03-29T01:20Z',
    '2026-03-29T01:20Z',
    '2026-03-29T01:40Z',
    '2026-03-29T01:40Z',
    '2026-03-29T02:00Z',
  ];
  assert.deepStrictEqual(times.slice(0, 10).map(iso), expected);
});

test('FR-RECUR-69: a range from a date to a time, and back', () => {
  const zone = { zone: KYIV };
  const days = createEvent('FREQ=DAILY;COUNT=3', day('2026-03-28'));
  const toTime = {
    uid: 'series',
    recurrenceId: day('2026-03-29'),
    start: zoned('2026-03-29T09:00:00'),
    duration: 'PT1H',
    ...RANGE,
  };
  const limits = window('2026-03-01', '2026-05-01', zone);
  const timed = query([days, toTime], limits);
  const values = timed.map((item) => item.start.value);
  assert.deepStrictEqual(values, [
    '2026-03-28',
    '2026-03-29T09:00:00',
    '2026-03-30T09:00:00',
  ]);
  const toDate = {
    uid: 'series',
    recurrenceId: zoned('2026-03-23T09:00:00'),
    start: day('2026-03-24'),
    ...RANGE,
  };
  const dated = query([series(), toDate], limits);
  assert.deepStrictEqual(
    dated.map((item) => item.start.value),
    [
      '2026-03-16T09:00:00',
      '2026-03-24',
      '2026-03-31',
      '2026-04-07',
      '2026-04-14',
    ],
  );
});

test('FR-RECUR-58 FR-RECUR-90: RECURRENCE-ID in UTC', () => {
  const event = { ...moved, recurrenceId: utc('2026-04-06T06:00:00') };
  const found = query([series(), event], SPRING);
  assert.strictEqual(found.length, 5);
  const { recurrenceId } = found[4];
  assert.deepStrictEqual({ ...recurrenceId }, zoned('2026-04-06T09:00:00'));
});

test('FR-RECUR-62: a cancelled series', () => {
  const event = series({ status: 'CANCELLED' });
  assert.deepStrictEqual(startsOf([event], SPRING), []);
  // An override that is not cancelled is newer than the message
  const found = startsOf([event, moved, range], SPRING);
  assert.deepStrictEqual(found, ['2026-03-23T09:00Z', '2026-04-20T11:00Z']);
});

test('FR-RECUR-63 FR-RECUR-90: an override without its instance', () => {
  const alone = query([moved], SPRING);
  assert.strictEqual(alone.length, 1);
  assert.deepStrictEqual(alone[0].recurrenceId, moved.recurrenceId);
  const other = override(
    '2026-04-07T09:00:00',
    '2026-04-08T09:00:00',
    '2026-04-08T10:00:00',
  );
  const found = startsOf([series(), other], SPRING);
  assert.strictEqual(found.length, 6);
  assert.strictEqual(found[4], '2026-04-08T06:00Z');
});

test('FR-RECUR-64: the newest of two overrides', () => {
  const create = (hour, fields) =>
    override(
      '2026-03-23T09:00:00',
      `2026-03-23T${hour}:00:00`,
      `2026-03-23T${hour}:30:00`,
      fields,
    );
  const early = utc('2026-01-01T00:00:00');
  const late = utc('2026-01-02T00:00:00');
  const cases = [
    [
      create(12, { sequence: 2, stamp: early }),
      create(13, { sequence: 1, stamp: late }),
    ],
    [
      create(12, { sequence: 1, stamp: late }),
      create(13, { sequence: 1, stamp: early }),
    ],
  ];
  for (const [newer, older] of cases) {
    for (const pair of [
      [newer, older],
      [older, newer],
    ]) {
      const found = startsOf([series(), ...pair], SPRING);
      assert.strictEqual(found.length, 5);
      assert.strictEqual(found[1], '2026-03-23T10:00Z');
    }
  }
});

test('FR-RECUR-65: rule and dates of an override', () => {
  const event = {
    ...moved,
    rule: parseRule('FREQ=DAILY'),
    include: [zoned('2026-04-22T09:00:00')],
    exclude: [moved.start],
  };
  const found = startsOf([event], SPRING);
  assert.deepStrictEqual(found, ['2026-04-20T11:00Z']);
});

test('FR-RECUR-49 FR-RECUR-50: exact and nominal ends', () => {
  const start = zoned('2026-03-27T22:00:00');
  const read = (fields) => {
    const event = createEvent('FREQ=DAILY;COUNT=3', start, fields);
    return query([event], SPRING);
  };
  const exact = read({ end: zoned('2026-03-28T22:00:00') });
  assert.deepStrictEqual(
    exact.map((item) => [iso(item.endsAt), item.end.value]),
    [
      ['2026-03-28T20:00Z', '2026-03-28T22:00:00'],
      ['2026-03-29T20:00Z', '2026-03-29T23:00:00'],
      ['2026-03-30T19:00Z', '2026-03-30T22:00:00'],
    ],
  );
  const nominal = read({ duration: 'P1D' }).map((item) => iso(item.endsAt));
  assert.deepStrictEqual(nominal, [
    '2026-03-28T20:00Z',
    '2026-03-29T19:00Z',
    '2026-03-30T19:00Z',
  ]);
});

test('FR-RECUR-53: end has its own zone', () => {
  const event = createEvent(
    'FREQ=DAILY;COUNT=2',
    zoned('2026-01-05T09:00:00'),
    {
      end: zoned('2026-01-05T09:00:00', NEW_YORK),
    },
  );
  const found = query([event], window('2026-01-01', '2026-02-01'));
  assert.strictEqual(iso(found[1].endsAt), '2026-01-06T14:00Z');
  const { end } = found[1];
  assert.deepStrictEqual({ ...end }, zoned('2026-01-06T09:00:00', NEW_YORK));
});

test('FR-EVENT-24: end is not after start', () => {
  const event = {
    uid: 'flight',
    start: zoned('2026-01-05T09:00:00', NEW_YORK),
    end: zoned('2026-01-05T16:00:00'),
  };
  const january = window('2026-01-01', '2026-02-01');
  assert.throws(() => query([event], january), { code: 'INVALID_VALUE' });
  const other = { ...event, end: zoned('2026-01-05T16:01:00') };
  const [item] = query([other], january);
  assert.strictEqual(item.endsAt - item.startsAt, 60 * 1000);
});

test('FR-RECUR-55: an end in the second pass of an overlap', () => {
  const start = zoned('2026-10-25T02:30:00');
  const event = { uid: 'night', start, duration: 'PT2H' };
  const [item] = query([event], window('2026-10-24', '2026-10-26'));
  assert.deepStrictEqual({ ...item.end }, utc('2026-10-25T01:30:00'));
  assert.deepStrictEqual({ ...item.start }, start);
});

test('FR-RECUR-55: a start in the second pass of an overlap', () => {
  const start = zoned('2026-10-20T03:30:00');
  const event = { uid: 'night', start, include: [utc('2026-10-25T01:30:00')] };
  const found = query([event], window('2026-10-20', '2026-10-26'));
  assert.deepStrictEqual({ ...found[1].start }, utc('2026-10-25T01:30:00'));
  const original = { ...found[1].recurrenceId };
  assert.deepStrictEqual(original, utc('2026-10-25T01:30:00'));
});

test('FR-RECUR-20 FR-RECUR-56: a start in a gap', () => {
  const event = createEvent('FREQ=DAILY;COUNT=3', zoned('2026-03-28T03:30:00'));
  const found = query([event], SPRING);
  const values = found.map((item) => item.start.value);
  assert.deepStrictEqual(values, [
    '2026-03-28T03:30:00',
    '2026-03-29T04:30:00',
    '2026-03-30T03:30:00',
  ]);
  const identity = found[1].recurrenceId.value;
  assert.strictEqual(identity, '2026-03-29T03:30:00');
});

test('FR-RECUR-41: floating values are compared as local', () => {
  // 03:30 does not exist and is the same instant as 04:30
  const event = createEvent(
    'FREQ=DAILY;COUNT=3',
    floating('2026-03-28T03:30:00'),
    { exclude: [floating('2026-03-29T04:30:00')] },
  );
  const limits = { ...SPRING, zone: KYIV };
  assert.strictEqual(startsOf([event], limits).length, 3);
  event.exclude = [floating('2026-03-29T03:30:00')];
  assert.strictEqual(startsOf([event], limits).length, 2);
  event.exclude = [utc('2026-03-29T01:30:00')];
  assert.strictEqual(startsOf([event], limits).length, 2);
});

test('FR-RECUR-42 FR-RECUR-35: dates outside the rule', () => {
  const event = series({
    include: [zoned('2026-04-30T09:00:00')],
    exclude: [zoned('2026-03-17T09:00:00')],
  });
  const found = startsOf([event], SPRING);
  assert.strictEqual(found.length, 6);
  assert.strictEqual(found[5], '2026-04-30T06:00Z');
});

test('AC-62 FR-RECUR-46 FR-RECUR-53: a period of RDATE', () => {
  const event = {
    uid: 'period',
    start: utc('2026-01-05T09:00:00'),
    end: zoned('2026-01-05T12:00:00'),
    include: [{ start: utc('2026-01-06T15:00:00'), duration: 'PT2H' }],
  };
  const found = query([event], window('2026-01-01', '2026-02-01'));
  assert.deepStrictEqual(
    found.map((item) => [iso(item.startsAt), iso(item.endsAt)]),
    [
      ['2026-01-05T09:00Z', '2026-01-05T10:00Z'],
      ['2026-01-06T15:00Z', '2026-01-06T17:00Z'],
    ],
  );
  assert.strictEqual(found[0].end.zone, KYIV);
  assert.strictEqual(found[1].end.zone, 'UTC');
  assert.strictEqual(found[1].recurrenceId.value, '2026-01-06T15:00:00');
});

test('FR-RECUR-47 FR-RECUR-48: the longest period with one start', () => {
  const start = zoned('2026-03-23T09:00:00');
  const include = [
    { start, duration: 'PT3H' },
    { start, end: zoned('2026-03-23T14:00:00') },
    start,
    { start, duration: 'PT2H' },
  ];
  const found = query([series({ include })], SPRING);
  assert.strictEqual(found.length, 5);
  assert.strictEqual(found[1].endsAt - found[1].startsAt, 5 * HOUR);
  const short = [{ start, duration: 'PT10M' }];
  const [, second] = query([series({ include: short })], SPRING);
  assert.strictEqual(second.endsAt - second.startsAt, HOUR / 6);
  const removed = series({ include, exclude: [start] });
  assert.strictEqual(query([removed], SPRING).length, 4);
});

test('FR-RECUR-87: RDATE and EXDATE in extra', () => {
  const params = { TZID: [KYIV], 'X-SOURCE': ['import'] };
  const extra = [
    property('EXDATE', '20260316T090000,20260330T090000', params),
    property('RDATE', '20260403T090000', params),
    property('RDATE', '20260404T060000Z/PT4H', {
      VALUE: ['PERIOD'],
      'X-SOURCE': ['import'],
    }),
    property('EXRULE', 'FREQ=DAILY', {}),
  ];
  const found = query([series({ extra })], SPRING);
  const days = found.map((item) => item.start.value.slice(5, 10));
  assert.deepStrictEqual(days, ['03-23', '04-03', '04-04', '04-06', '04-13']);
  assert.strictEqual(found[2].endsAt - found[2].startsAt, 4 * HOUR);
  const single = { uid: 'x', start: utc('2026-03-20T09:00:00'), extra };
  const [first] = query([single], SPRING);
  assert.strictEqual(first.recurrenceId.value, '2026-03-20T09:00:00');
});

test('FR-RECUR-91: an event without start', () => {
  for (const status of ['CONFIRMED', 'CANCELLED']) {
    const data = { method: 'CANCEL', events: [{ uid: 'x', status }] };
    const iterator = occurrences(checkCalendar(data), SPRING);
    assert.throws(() => iterator.next(), { code: 'MISSING_PROPERTY' });
  }
});

test('FR-RECUR-76: a wrong window', () => {
  const cases = [
    {},
    { from: 0 },
    { to: 0 },
    { from: NaN, to: 1 },
    { from: 0, to: Infinity },
    { from: 1, to: 0 },
  ];
  for (const limits of cases) {
    assert.throws(() => occurrences({}, limits), TypeError);
  }
  assert.deepStrictEqual([...occurrences({}, { from: 0, to: 0 })], []);
});

test('FR-RECUR-78: errors of zones come at the first call', () => {
  const first = createEvent('FREQ=DAILY', utc('2026-01-05T09:00:00'));
  const january = window('2026-01-01', '2026-02-01');
  const others = [
    [{ uid: 'a', start: zoned('2030-01-05T09:00:00', 'Nowhere') }, january],
    [{ uid: 'a', start: floating('2030-01-05T09:00:00') }, january],
    [
      {
        uid: 'a',
        start: utc('2030-01-05T09:00:00'),
        exclude: [zoned('2030-01-05T09:00:00', 'Nowhere')],
      },
      january,
    ],
  ];
  const codes = ['UNKNOWN_ZONE', 'ZONE_REQUIRED', 'UNKNOWN_ZONE'];
  for (const [index, [event, limits]] of others.entries()) {
    const data = checkCalendar({ events: [first, event] });
    const iterator = occurrences(data, limits);
    assert.throws(() => iterator.next(), { code: codes[index] });
  }
  const start = () => occurrences({}, { ...january, zone: 'Nowhere' }).next();
  assert.throws(start, { code: 'UNKNOWN_ZONE' });
});

test('AC-37 FR-RECUR-80: the limit is an error', () => {
  const event = createEvent('FREQ=DAILY', utc('2026-01-01T09:00:00'));
  const limits = window('2026-01-01', '2026-04-11', { steps: 10 });
  const iterator = occurrences(checkCalendar({ events: [event] }), limits);
  const found = [];
  const run = () => {
    for (const item of iterator) found.push(item);
  };
  assert.throws(run, { code: 'LIMIT_EXCEEDED' });
  assert.strictEqual(found.length <= 10, true);
});

test('AC-38: a rule that gives no dates', () => {
  const event = createEvent(
    'FREQ=MONTHLY;BYMONTHDAY=30;BYMONTH=2',
    utc('2020-02-01T09:00:00'),
  );
  const year = window('2026-01-01', '2027-01-01');
  assert.deepStrictEqual(startsOf([event], year), []);
});

test('AC-64 FR-RECUR-79: events share the steps', () => {
  const start = utc('2026-01-01T09:00:00');
  const create = (index) => ({
    ...createEvent('FREQ=DAILY', start),
    uid: `event-${index}`,
  });
  const limits = window('2026-01-01', '2026-01-11', { steps: 30 });
  const events = [0, 1, 2, 3, 4].map(create);
  assert.strictEqual(startsOf([events[0]], limits).length, 10);
  assert.throws(() => query(events, limits), { code: 'LIMIT_EXCEEDED' });
});

test('FR-RECUR-81: an old secondly rule', () => {
  const event = createEvent('FREQ=SECONDLY', zoned('2016-01-01T09:00:00'));
  const limits = window('2026-01-01T00:00Z', '2026-01-01T00:01Z');
  assert.strictEqual(startsOf([event], limits).length, 60);
});

test('FR-RECUR-77 FR-RECUR-82: computed on demand', () => {
  const event = createEvent('FREQ=DAILY', utc('2026-01-01T09:00:00'));
  const other = { ...event, uid: 'other', start: utc('2026-01-01T10:00:00') };
  const data = checkCalendar({ events: [event, other] });
  const limits = window('2026-01-01', '9999-01-01', { steps: 100 });
  const iterator = occurrences(data, limits);
  for (let i = 0; i < 20; i++) {
    const { value } = iterator.next();
    const hours = i % 2 === 0 ? 9 : 10;
    const expected = at('2026-01-01') + Math.floor(i / 2) * DAY + hours * HOUR;
    assert.strictEqual(value.startsAt, expected);
  }
  assert.strictEqual(iterator.return().done, true);
});

test('FR-RECUR-83 FR-RECUR-84: order and equal times', () => {
  const start = utc('2026-01-05T09:00:00');
  const create = (uid, duration) => ({ uid, start, duration });
  const events = [
    create('b', 'PT1H'),
    create('é', 'PT1H'),
    create('a', 'PT2H'),
    create('B', 'PT1H'),
    create('b', 'PT1H'),
  ];
  const limits = window('2026-01-01', '2026-02-01');
  const uids = query(events, limits).map(({ event }) => event.uid);
  assert.deepStrictEqual(uids, ['B', 'b', 'b', 'é', 'a']);
});

test('FR-RECUR-83 FR-RECUR-84: one series, equal times', () => {
  const same = override(
    '2026-04-06T09:00:00',
    '2026-03-30T09:00:00',
    '2026-03-30T10:00:00',
  );
  const found = query([same, series()], SPRING);
  const originals = found.map((item) => item.recurrenceId.value.slice(5, 10));
  assert.deepStrictEqual(originals, [
    '03-16',
    '03-23',
    '03-30',
    '04-06',
    '04-13',
  ]);
  assert.strictEqual(found[2].startsAt, found[3].startsAt);
});

test('FR-RECUR-83: many events and changes are sorted and complete', () => {
  const events = [];
  let expected = 0;
  for (let i = 0; i < 40; i++) {
    const hour = String(i % 24).padStart(2, '0');
    const uid = `event-${i}`;
    const start = zoned(`2026-03-${10 + (i % 15)}T${hour}:00:00`);
    const count = 20 + i;
    events.push({ ...createEvent(`FREQ=DAILY;COUNT=${count}`, start), uid });
    const shift = {
      uid,
      recurrenceId: start,
      start: zoned(`2026-03-${10 + (i % 7)}T03:15:00`),
      ...RANGE,
    };
    if (i % 3 === 0) events.push(shift);
    expected += count;
  }
  const found = query(events, window('2026-01-01', '2027-01-01'));
  assert.strictEqual(found.length, expected);
  for (let i = 1; i < found.length; i++) {
    assert.strictEqual(found[i - 1].startsAt <= found[i].startsAt, true);
  }
});

test('FR-RECUR-54: VTIMEZONE of the calendar and option zones', () => {
  const zone = {
    name: 'VTIMEZONE',
    properties: [property('TZID', NEW_YORK, {})],
    components: [
      {
        name: 'STANDARD',
        properties: [
          property('DTSTART', '19700101T000000', {}),
          property('TZOFFSETFROM', '+0500', {}),
          property('TZOFFSETTO', '+0500', {}),
        ],
        components: [],
      },
    ],
  };
  const event = { uid: 'x', start: zoned('2026-01-05T09:00:00', NEW_YORK) };
  const january = window('2026-01-01', '2026-02-01');
  const [own] = query([event], january, { zones: [zone] });
  assert.strictEqual(iso(own.startsAt), '2026-01-05T04:00Z');
  const system = { ...january, zones: 'system' };
  const [other] = query([event], system, { zones: [zone] });
  assert.strictEqual(iso(other.startsAt), '2026-01-05T14:00Z');
});

test('FR-RECUR-36: UNTIL is inclusive', () => {
  const start = zoned('2026-01-05T09:00:00');
  const january = window('2026-01-01', '2026-02-01');
  const count = (until) =>
    query([createEvent(`FREQ=WEEKLY;UNTIL=${until}`, start)], january).length;
  assert.strictEqual(count('20260119T070000Z'), 3);
  assert.strictEqual(count('20260119T065959Z'), 2);
});

test('FR-RECUR-54: a duration that leaves the calendar', () => {
  const start = parseDateTime('20260105T090000Z');
  const event = { uid: 'x', start, duration: 'P9999999D' };
  const january = window('2026-01-01', '2026-02-01');
  assert.throws(() => query([event], january), { code: 'INVALID_VALUE' });
});

test('FR-RECUR-53 FR-RECUR-90: a range in the zone of an RDATE', () => {
  const event = {
    uid: 'series',
    start: zoned('2026-01-05T09:00:00'),
    include: [zoned('2026-01-07T09:00:00', NEW_YORK)],
  };
  const later = {
    uid: 'series',
    recurrenceId: zoned('2026-01-06T09:00:00', NEW_YORK),
    start: zoned('2026-01-06T09:00:00', NEW_YORK),
    ...RANGE,
  };
  const found = query([event, later], window('2026-01-01', '2026-02-01'));
  const { start, recurrenceId } = found[2];
  assert.deepStrictEqual({ ...start }, zoned('2026-01-07T09:00:00', NEW_YORK));
  assert.deepStrictEqual({ ...recurrenceId }, zoned('2026-01-07T16:00:00'));
});

test('FR-RECUR-62: a cancelled series is kept only with the option', () => {
  const start = zoned('2026-01-05T09:00:00');
  const rule = 'FREQ=WEEKLY;COUNT=3';
  const event = createEvent(rule, start, { status: 'CANCELLED' });
  const january = window('2026-01-01', '2026-02-01');
  const read = (options) => [
    ...occurrences({ events: [event] }, january, options),
  ];
  assert.strictEqual(read().length, 0);
  assert.strictEqual(read({ isHidden: () => false }).length, 0);
  const kept = read({ keepCancelled: true });
  assert.strictEqual(kept.length, 3);
  assert.strictEqual(kept[0].event, event);
  const isHidden = () => true;
  assert.strictEqual(read({ keepCancelled: true, isHidden }).length, 0);
});

test('FR-RECUR-94 FR-RECUR-54: short periods with a date', () => {
  const start = day('2026-01-05');
  const range = window('2026-01-01', '2026-01-20', { zone: KYIV });
  const cases = [
    ['FREQ=HOURLY;INTERVAL=6;COUNT=3', ['05', '06', '07']],
    ['FREQ=HOURLY;INTERVAL=30;UNTIL=20260110', ['05', '06', '07', '08', '10']],
    ['FREQ=MINUTELY;INTERVAL=2880;COUNT=3', ['05', '07', '09']],
  ];
  for (const [rule, days] of cases) {
    const event = { uid: '1', start, rule: parseRule(rule) };
    const items = query([event], range);
    const expected = days.map((number) => day(`2026-01-${number}`));
    const starts = items.map((item) => item.start);
    assert.deepStrictEqual(starts, expected, rule);
    assert.deepStrictEqual(
      items.map((item) => item.recurrenceId),
      expected,
    );
  }
});

test('NFR-4: many instances around a change of the offset', () => {
  const { zones } = checkCalendar({
    zones: [
      {
        name: 'VTIMEZONE',
        properties: [property('TZID', 'Far', {})],
        components: [
          {
            name: 'STANDARD',
            properties: [
              property('DTSTART', '20260110T000000', {}),
              property('TZOFFSETFROM', '-2300', {}),
              property('TZOFFSETTO', '+2300', {}),
            ],
            components: [],
          },
        ],
      },
    ],
  });
  const start = zoned('2026-01-09T00:00:00', 'Far');
  const event = { uid: '1', start, rule: parseRule('FREQ=SECONDLY') };
  const later = zoned('2026-01-09T00:00:01', 'Far');
  const all = { uid: '1', recurrenceId: start, start: later, ...RANGE };
  const range = window('2026-01-01', '2026-02-01', { steps: 600000 });
  // Quadratic work takes minutes here
  for (const events of [[event], [event, all]]) {
    const begin = Date.now();
    const data = checkCalendar({ events, zones });
    let previous = -Infinity;
    const read = () => {
      for (const { startsAt } of occurrences(data, range)) {
        if (startsAt < previous) throw new Error('Wrong order');
        previous = startsAt;
      }
    };
    assert.throws(read, { code: 'LIMIT_EXCEEDED' });
    assert.ok(Date.now() - begin < 30000);
  }
});
