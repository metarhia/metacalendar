'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { toWall, fromWall, parseDateTime } = require('../lib/time.js');
const { SECOND, HOUR, DAY } = require('../lib/time.js');
const recurrence = require('../lib/recurrence.js');
const { KYIV } = require('../tools/testing.js');

const { parseRule, formatRule, checkRule, expand, Steps } = recurrence;

const INVALID = { name: 'CalendarError', code: 'INVALID_VALUE' };
const LIMIT = { name: 'CalendarError', code: 'LIMIT_EXCEEDED' };
const NEW_YORK = 'America/New_York';

const wall = (value) => {
  const text = value.includes('T') ? value : `${value}T09:00`;
  return toWall({ value: text.length === 16 ? `${text}:00` : text });
};

const createZone = (timeZone) => {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  const toLocal = (instant) => {
    const parts = {};
    for (const { type, value } of format.formatToParts(instant)) {
      parts[type] = Number(value);
    }
    const { year, month, day, hour, minute, second } = parts;
    return Date.UTC(year, month - 1, day, hour, minute, second);
  };
  const toInstant = (local) => {
    const offsets = [local - DAY, local + DAY].map(
      (instant) => toLocal(instant) - instant,
    );
    const instants = offsets.map((offset) => local - offset);
    const found = instants.find((instant) => toLocal(instant) === local);
    return found === undefined ? instants[0] : found;
  };
  return { toLocal, toInstant };
};

const ZONES = {
  [NEW_YORK]: createZone(NEW_YORK),
  [KYIV]: createZone(KYIV),
};

const same = (value) => value;

// Local times of the rule and DTSTART, as occurrence.js joins them
const series = (zone, start, raw, limit = Infinity, options = {}) => {
  const { toInstant, toLocal } = ZONES[zone];
  const rule = parseRule(raw);
  const first = wall(start);
  const instants = [toInstant(first)];
  const walls = expand({
    start: first,
    rule,
    toInstant,
    steps: new Steps(),
    ...options,
  });
  for (const item of walls) {
    const instant = toInstant(item);
    if (instant !== instants[0]) instants.push(instant);
    if (instants.length >= limit) break;
  }
  const locals = instants.slice(0, limit).map(toLocal);
  return locals.map((local) => fromWall(local, 'floating').value);
};

// '1997-09 2-4,9' and '1997-09-02T09:00' become a list of local times
const dates = (...items) => {
  const result = [];
  for (const item of items) {
    const [month, list] = item.split(' ');
    if (!list) {
      result.push(fromWall(wall(item), 'floating').value);
      continue;
    }
    for (const range of list.split(',')) {
      const [first, last = first] = range.split('-').map(Number);
      for (let day = first; day <= last; day++) {
        result.push(`${month}-${String(day).padStart(2, '0')}T09:00:00`);
      }
    }
  }
  return result;
};

const plain = (start, raw, options = {}) => {
  const walls = expand({
    start: wall(start),
    rule: parseRule(raw),
    toInstant: same,
    steps: new Steps(),
    ...options,
  });
  return Array.from(walls, (item) => fromWall(item, 'floating').value);
};

const checkSeries = (zone, cases) => {
  for (const [start, raw, expected, isInfinite = false] of cases) {
    const limit = isInfinite ? expected.length : Infinity;
    assert.deepStrictEqual(series(zone, start, raw, limit), expected, raw);
  }
};

const START = '1997-09-02';

test('FR-RECUR-12 FR-RECUR-36: RFC 5545 daily and yearly by day', () => {
  const january = dates('1998-01 1-31', '1999-01 1-31', '2000-01 1-31');
  const everyDay = 'BYDAY=SU,MO,TU,WE,TH,FR,SA';
  checkSeries(NEW_YORK, [
    [START, 'FREQ=DAILY;COUNT=10', dates('1997-09 2-11')],
    [
      START,
      'FREQ=DAILY;UNTIL=19971224T000000Z',
      dates('1997-09 2-30', '1997-10 1-31', '1997-11 1-30', '1997-12 1-23'),
    ],
    [
      START,
      'FREQ=DAILY;INTERVAL=2',
      dates(
        '1997-09 2,4,6,8,10,12,14,16,18,20,22,24,26,28,30',
        '1997-10 2,4,6,8,10,12,14,16,18,20,22,24,26,28,30',
        '1997-11 1,3,5,7,9,11,13,15,17,19,21,23,25,27,29',
        '1997-12 1,3',
      ),
      true,
    ],
    [
      START,
      'FREQ=DAILY;INTERVAL=10;COUNT=5',
      dates('1997-09 2,12,22', '1997-10 2,12'),
    ],
    [
      '1998-01-01',
      `FREQ=YEARLY;UNTIL=20000131T140000Z;BYMONTH=1;${everyDay}`,
      january,
    ],
    ['1998-01-01', 'FREQ=DAILY;UNTIL=20000131T140000Z;BYMONTH=1', january],
  ]);
});

test('FR-RECUR-10 FR-RECUR-13 FR-RECUR-23: RFC 5545 weekly', () => {
  const fiveWeeks = dates('1997-09 2,4,9,11,16,18,23,25,30', '1997-10 2');
  checkSeries(NEW_YORK, [
    [
      START,
      'FREQ=WEEKLY;COUNT=10',
      dates('1997-09 2,9,16,23,30', '1997-10 7,14,21,28', '1997-11 4'),
    ],
    [
      START,
      'FREQ=WEEKLY;UNTIL=19971224T000000Z',
      dates(
        '1997-09 2,9,16,23,30',
        '1997-10 7,14,21,28',
        '1997-11 4,11,18,25',
        '1997-12 2,9,16,23',
      ),
    ],
    [
      START,
      'FREQ=WEEKLY;INTERVAL=2;WKST=SU',
      dates(
        '1997-09 2,16,30',
        '1997-10 14,28',
        '1997-11 11,25',
        '1997-12 9,23',
        '1998-01 6,20',
        '1998-02 3,17',
      ),
      true,
    ],
    [
      START,
      'FREQ=WEEKLY;UNTIL=19971007T000000Z;WKST=SU;BYDAY=TU,TH',
      fiveWeeks,
    ],
    [START, 'FREQ=WEEKLY;COUNT=10;WKST=SU;BYDAY=TU,TH', fiveWeeks],
    [
      '1997-09-01',
      'FREQ=WEEKLY;INTERVAL=2;UNTIL=19971224T000000Z;WKST=SU;BYDAY=MO,WE,FR',
      dates(
        '1997-09 1,3,5,15,17,19,29',
        '1997-10 1,3,13,15,17,27,29,31',
        '1997-11 10,12,14,24,26,28',
        '1997-12 8,10,12,22',
      ),
    ],
    [
      START,
      'FREQ=WEEKLY;INTERVAL=2;COUNT=8;WKST=SU;BYDAY=TU,TH',
      dates('1997-09 2,4,16,18,30', '1997-10 2,14,16'),
    ],
    [
      '1997-08-05',
      'FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO',
      dates('1997-08 5,10,19,24'),
    ],
    [
      '1997-08-05',
      'FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU',
      dates('1997-08 5,17,19,31'),
    ],
  ]);
});

test('FR-RECUR-17 FR-RECUR-18: RFC 5545 monthly', () => {
  checkSeries(NEW_YORK, [
    [
      '1997-09-05',
      'FREQ=MONTHLY;COUNT=10;BYDAY=1FR',
      dates(
        '1997-09 5',
        '1997-10 3',
        '1997-11 7',
        '1997-12 5',
        '1998-01 2',
        '1998-02 6',
        '1998-03 6',
        '1998-04 3',
        '1998-05 1',
        '1998-06 5',
      ),
    ],
    [
      '1997-09-05',
      'FREQ=MONTHLY;UNTIL=19971224T000000Z;BYDAY=1FR',
      dates('1997-09 5', '1997-10 3', '1997-11 7', '1997-12 5'),
    ],
    [
      '1997-09-07',
      'FREQ=MONTHLY;INTERVAL=2;COUNT=10;BYDAY=1SU,-1SU',
      dates(
        '1997-09 7,28',
        '1997-11 2,30',
        '1998-01 4,25',
        '1998-03 1,29',
        '1998-05 3,31',
      ),
    ],
    [
      '1997-09-22',
      'FREQ=MONTHLY;COUNT=6;BYDAY=-2MO',
      dates(
        '1997-09 22',
        '1997-10 20',
        '1997-11 17',
        '1997-12 22',
        '1998-01 19',
        '1998-02 16',
      ),
    ],
    [
      '1997-09-28',
      'FREQ=MONTHLY;BYMONTHDAY=-3',
      dates(
        '1997-09 28',
        '1997-10 29',
        '1997-11 28',
        '1997-12 29',
        '1998-01 29',
        '1998-02 26',
      ),
      true,
    ],
    [
      START,
      'FREQ=MONTHLY;COUNT=10;BYMONTHDAY=2,15',
      dates(
        '1997-09 2,15',
        '1997-10 2,15',
        '1997-11 2,15',
        '1997-12 2,15',
        '1998-01 2,15',
      ),
    ],
    [
      '1997-09-30',
      'FREQ=MONTHLY;COUNT=10;BYMONTHDAY=1,-1',
      dates(
        '1997-09 30',
        '1997-10 1,31',
        '1997-11 1,30',
        '1997-12 1,31',
        '1998-01 1,31',
        '1998-02 1',
      ),
    ],
    [
      '1997-09-10',
      'FREQ=MONTHLY;INTERVAL=18;COUNT=10;BYMONTHDAY=10,11,12,13,14,15',
      dates('1997-09 10-15', '1999-03 10-13'),
    ],
    [
      START,
      'FREQ=MONTHLY;INTERVAL=2;BYDAY=TU',
      dates(
        '1997-09 2,9,16,23,30',
        '1997-11 4,11,18,25',
        '1998-01 6,13,20,27',
        '1998-03 3,10,17,24,31',
      ),
      true,
    ],
    [
      START,
      'FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13',
      dates(
        // DTSTART, removed by EXDATE in the example
        START,
        '1998-02 13',
        '1998-03 13',
        '1998-11 13',
        '1999-08 13',
        '2000-10 13',
      ),
      true,
    ],
    [
      '1997-09-13',
      'FREQ=MONTHLY;BYDAY=SA;BYMONTHDAY=7,8,9,10,11,12,13',
      dates(
        '1997-09 13',
        '1997-10 11',
        '1997-11 8',
        '1997-12 13',
        '1998-01 10',
        '1998-02 7',
        '1998-03 7',
        '1998-04 11',
        '1998-05 9',
        '1998-06 13',
      ),
      true,
    ],
    [
      '2007-01-15',
      'FREQ=MONTHLY;BYMONTHDAY=15,30;COUNT=5',
      dates('2007-01 15,30', '2007-02 15', '2007-03 15,30'),
    ],
  ]);
});

test('FR-RECUR-11 FR-RECUR-17: RFC 5545 yearly', () => {
  const years = ['1997', '1998', '1999', '2000', '2001'];
  const summer = years.flatMap((year) => [`${year}-06-10`, `${year}-07-10`]);
  checkSeries(NEW_YORK, [
    ['1997-06-10', 'FREQ=YEARLY;COUNT=10;BYMONTH=6,7', dates(...summer)],
    [
      '1997-03-10',
      'FREQ=YEARLY;INTERVAL=2;COUNT=10;BYMONTH=1,2,3',
      dates(
        '1997-03-10',
        '1999-01-10',
        '1999-02-10',
        '1999-03-10',
        '2001-01-10',
        '2001-02-10',
        '2001-03-10',
        '2003-01-10',
        '2003-02-10',
        '2003-03-10',
      ),
    ],
    [
      '1997-01-01',
      'FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,200',
      dates(
        '1997-01-01',
        '1997-04-10',
        '1997-07-19',
        '2000-01-01',
        '2000-04-09',
        '2000-07-18',
        '2003-01-01',
        '2003-04-10',
        '2003-07-19',
        '2006-01-01',
      ),
    ],
    [
      '1997-05-19',
      'FREQ=YEARLY;BYDAY=20MO',
      dates('1997-05-19', '1998-05-18', '1999-05-17'),
      true,
    ],
    [
      '1997-05-12',
      'FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO',
      dates('1997-05-12', '1998-05-11', '1999-05-17'),
      true,
    ],
    [
      '1997-03-13',
      'FREQ=YEARLY;BYMONTH=3;BYDAY=TH',
      dates('1997-03 13,20,27', '1998-03 5,12,19,26', '1999-03 4,11,18,25'),
      true,
    ],
    [
      '1997-06-05',
      'FREQ=YEARLY;BYDAY=TH;BYMONTH=6,7,8',
      dates(
        '1997-06 5,12,19,26',
        '1997-07 3,10,17,24,31',
        '1997-08 7,14,21,28',
        '1998-06 4,11,18,25',
        '1998-07 2,9,16,23,30',
        '1998-08 6,13,20,27',
        '1999-06 3,10,17,24',
        '1999-07 1,8,15,22,29',
        '1999-08 5,12,19,26',
      ),
      true,
    ],
    [
      '1996-11-05',
      'FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8',
      dates('1996-11-05', '2000-11-07', '2004-11-02'),
      true,
    ],
  ]);
});

test('FR-RECUR-27 FR-RECUR-28: RFC 5545 BYSETPOS', () => {
  checkSeries(NEW_YORK, [
    [
      '1997-09-04',
      'FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3',
      dates('1997-09-04', '1997-10-07', '1997-11-06'),
    ],
    [
      '1997-09-29',
      'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-2',
      dates(
        '1997-09-29',
        '1997-10-30',
        '1997-11-27',
        '1997-12-30',
        '1998-01-29',
        '1998-02-26',
        '1998-03-30',
      ),
      true,
    ],
  ]);
});

test('FR-RECUR-19 FR-RECUR-36: RFC 5545 inside a day', () => {
  const times = [];
  for (const day of ['1997-09-02', '1997-09-03']) {
    for (let hour = 9; hour <= 16; hour++) {
      for (const minute of ['00', '20', '40']) {
        times.push(`${day}T${String(hour).padStart(2, '0')}:${minute}`);
      }
    }
  }
  const hours = 'BYHOUR=9,10,11,12,13,14,15,16';
  checkSeries(NEW_YORK, [
    [
      // The RFC prints 15:00 too, but UNTIL is 13:00 in New York
      START,
      'FREQ=HOURLY;INTERVAL=3;UNTIL=19970902T170000Z',
      dates('1997-09-02T09:00', '1997-09-02T12:00'),
    ],
    [
      START,
      'FREQ=MINUTELY;INTERVAL=15;COUNT=6',
      dates(
        '1997-09-02T09:00',
        '1997-09-02T09:15',
        '1997-09-02T09:30',
        '1997-09-02T09:45',
        '1997-09-02T10:00',
        '1997-09-02T10:15',
      ),
    ],
    [
      START,
      'FREQ=MINUTELY;INTERVAL=90;COUNT=4',
      dates(
        '1997-09-02T09:00',
        '1997-09-02T10:30',
        '1997-09-02T12:00',
        '1997-09-02T13:30',
      ),
    ],
    [START, `FREQ=DAILY;${hours};BYMINUTE=0,20,40`, dates(...times), true],
    [START, `FREQ=MINUTELY;INTERVAL=20;${hours}`, dates(...times), true],
  ]);
});

test('RFC 5545, 3.3.10: several parts together', () => {
  const raw =
    'FREQ=YEARLY;INTERVAL=2;BYMONTH=1;BYDAY=SU;BYHOUR=8,9;BYMINUTE=30';
  const expected = [];
  const sundays = ['1997-01 5,12,19,26', '1999-01 3,10,17,24,31'];
  for (const date of dates(...sundays)) {
    expected.push(date.replace('09:00', '08:30'));
    expected.push(date.replace('09:00', '09:30'));
  }
  const result = series(NEW_YORK, '1997-01-05T08:30', raw, expected.length);
  assert.deepStrictEqual(result, expected);
});

test('FR-RECUR-19 to FR-RECUR-22: computed rules, gaps and overlaps', () => {
  checkSeries(KYIV, [
    [
      '2026-03-28T03:30',
      'FREQ=DAILY;COUNT=3',
      dates('2026-03-28T03:30', '2026-03-29T04:30', '2026-03-30T03:30'),
    ],
    [
      '2026-03-28T03:00',
      'FREQ=DAILY;BYHOUR=3,4;COUNT=6',
      dates(
        '2026-03-28T03:00',
        '2026-03-28T04:00',
        '2026-03-29T04:00',
        '2026-03-30T03:00',
        '2026-03-30T04:00',
        '2026-03-31T03:00',
      ),
    ],
    [
      '2026-10-24T03:30',
      'FREQ=DAILY;COUNT=3',
      dates('2026-10-24T03:30', '2026-10-25T03:30', '2026-10-26T03:30'),
    ],
    [
      '2026-10-25T01:00',
      'FREQ=HOURLY;COUNT=5',
      dates(
        '2026-10-25T01:00',
        '2026-10-25T02:00',
        '2026-10-25T03:00',
        '2026-10-25T04:00',
        '2026-10-25T05:00',
      ),
    ],
  ]);
  const { toInstant } = ZONES[KYIV];
  const first = toInstant(wall('2026-10-25T03:30'));
  assert.strictEqual(first, Date.UTC(2026, 9, 25, 0, 30));
});

test('FR-RECUR-22: order and COUNT follow instants after a gap', () => {
  // 03:45 does not exist and means 04:45, which is after 04:30
  checkSeries(KYIV, [
    [
      '2026-03-29T02:15',
      'FREQ=MINUTELY;INTERVAL=45;COUNT=3',
      dates('2026-03-29T02:15', '2026-03-29T04:00', '2026-03-29T04:30'),
    ],
  ]);
});

test('FR-RECUR-33 FR-RECUR-36: computed rules, COUNT and UNTIL', () => {
  checkSeries(KYIV, [
    [
      '2026-01-05',
      'FREQ=WEEKLY;UNTIL=20260119T070000Z',
      dates('2026-01 5,12,19'),
    ],
    ['2026-01-05', 'FREQ=WEEKLY;UNTIL=20260119T065959Z', dates('2026-01 5,12')],
    [
      '2026-01-07',
      'FREQ=MONTHLY;BYMONTHDAY=13;COUNT=3',
      dates('2026-01 7,13', '2026-02 13'),
    ],
  ]);
});

test('FR-RECUR-14 FR-RECUR-16 FR-RECUR-18: computed rules, days', () => {
  checkSeries(KYIV, [
    [
      '2026-01-31',
      'FREQ=MONTHLY;COUNT=4',
      dates('2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31'),
    ],
    [
      '2024-02-29',
      'FREQ=YEARLY;COUNT=3',
      dates('2024-02-29', '2028-02-29', '2032-02-29'),
    ],
    [
      '2026-01-13',
      'FREQ=YEARLY;BYMONTHDAY=13;COUNT=4',
      dates('2026-01-13', '2026-02-13', '2026-03-13', '2026-04-13'),
    ],
    [
      '2026-01-14',
      'FREQ=YEARLY;BYWEEKNO=3,4;COUNT=4',
      dates('2026-01-14', '2026-01-21', '2027-01-20', '2027-01-27'),
    ],
  ]);
});

test('FR-RECUR-24 to FR-RECUR-26: computed rules, year of weeks', () => {
  checkSeries(KYIV, [
    [
      '2026-12-31',
      'FREQ=YEARLY;BYWEEKNO=53;BYDAY=TH;COUNT=3',
      dates('2026-12-31', '2032-12-30', '2037-12-31'),
    ],
    [
      '2024-12-30',
      'FREQ=YEARLY;BYWEEKNO=1;BYDAY=MO;COUNT=4',
      dates('2024-12-30', '2025-12-29', '2027-01-04', '2028-01-03'),
    ],
    [
      '2024-12-30',
      'FREQ=YEARLY;INTERVAL=2;BYWEEKNO=1;BYDAY=MO;COUNT=3',
      dates('2024-12-30', '2027-01-04', '2029-01-01'),
    ],
  ]);
});

test('FR-RECUR-27 FR-RECUR-29: computed rules, BYSETPOS', () => {
  checkSeries(KYIV, [
    [
      '2026-01-05',
      'FREQ=WEEKLY;BYDAY=MO,WE,FR;BYSETPOS=-1;COUNT=4',
      dates('2026-01 5,9,16,23'),
    ],
    [
      '2026-01-02',
      'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1,-1;COUNT=4',
      dates('2026-01 2,30', '2026-02 2,27'),
    ],
  ]);
});

test('FR-RECUR-15: YEARLY without other parts uses the month', () => {
  const expected = dates('2026-05-07', '2027-05-07', '2028-05-07');
  assert.deepStrictEqual(plain('2026-05-07', 'FREQ=YEARLY;COUNT=3'), expected);
});

test('FR-RECUR-30 FR-RECUR-31: only the rule, not before start', () => {
  const raw = 'FREQ=MONTHLY;BYMONTHDAY=1,13;COUNT=3';
  const expected = dates('2026-01-13', '2026-02-01');
  assert.deepStrictEqual(plain('2026-01-07', raw), expected);
  const single = 'FREQ=MONTHLY;BYMONTHDAY=13;COUNT=1';
  assert.deepStrictEqual(plain('2026-01-07', single), []);
  assert.deepStrictEqual(plain('2026-01-13', single), dates('2026-01-13'));
});

test('FR-RECUR-36: inclusive until, exclusive before', () => {
  const raw = 'FREQ=DAILY;UNTIL=20260107T090000Z';
  assert.deepStrictEqual(plain('2026-01-05', raw), dates('2026-01 5-7'));
  const earlier = 'FREQ=DAILY;UNTIL=20260107T085959Z';
  assert.deepStrictEqual(plain('2026-01-05', earlier), dates('2026-01 5,6'));
  const before = wall('2026-01-07');
  const second = dates('2026-01 5,6');
  assert.deepStrictEqual(plain('2026-01-05', 'FREQ=DAILY', { before }), second);
  const early = { before: wall('2026-01-05') };
  assert.deepStrictEqual(plain('2026-01-05', 'FREQ=DAILY', early), []);
});

test('FR-ZONE-18: expansion with a fixed offset', () => {
  const toInstant = (local) => local + 5 * HOUR;
  const start = wall('2007-03-11T02:00');
  const expected = ['2007-03-11', '2008-03-09', '2009-03-08'];
  // The same instant in UTC and in the local time of the rule
  for (const until of ['20090308T070000Z', '20090308T020000']) {
    const rule = parseRule(`FREQ=YEARLY;BYMONTH=3;BYDAY=2SU;UNTIL=${until}`);
    const walls = expand({ start, rule, toInstant, steps: new Steps() });
    assert.deepStrictEqual(
      [...walls],
      expected.map((date) => wall(`${date}T02:00`)),
    );
  }
});

test('leap second is the last second of a minute', () => {
  const raw = 'FREQ=MINUTELY;BYSECOND=59,60;COUNT=3';
  const expected = dates(
    '2026-01-05T09:00:59',
    '2026-01-05T09:01:59',
    '2026-01-05T09:02:59',
  );
  assert.deepStrictEqual(plain('2026-01-05T09:00:59', raw), expected);
});

test('FR-RECUR-81: periods before the window take no steps', () => {
  const after = wall('2026-01-05T09:00');
  const before = after + 60 * SECOND;
  const steps = new Steps(200);
  const options = { after, before, steps };
  const result = plain('2016-01-05T09:00', 'FREQ=SECONDLY', options);
  assert.strictEqual(result.length, 60);
  assert.strictEqual(result[0], '2026-01-05T09:00:00');
});

test('FR-RECUR-81: skipping keeps INTERVAL, COUNT and positions', () => {
  const after = wall('2026-01-01');
  const before = wall('2027-01-01');
  const rules = [
    'FREQ=WEEKLY;INTERVAL=3;BYDAY=TU,SU',
    'FREQ=MONTHLY;INTERVAL=7;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=2,-1',
    'FREQ=YEARLY;INTERVAL=29;BYWEEKNO=1,53;WKST=SU',
    'FREQ=HOURLY;INTERVAL=35',
    'FREQ=DAILY;INTERVAL=11;COUNT=960',
  ];
  for (const raw of rules) {
    const all = plain(START, raw, { before });
    const isInside = (value) => toWall({ value }) >= after;
    const expected = all.filter(isInside);
    assert.ok(expected.length > 0 && expected.length < all.length);
    const result = plain(START, raw, { after, before }).filter(isInside);
    assert.deepStrictEqual(result, expected, raw);
  }
});

test('FR-RECUR-79 FR-RECUR-80: a step for a period and a candidate', () => {
  const raw = 'FREQ=DAILY;COUNT=10';
  const steps = new Steps(20);
  assert.strictEqual(plain(START, raw, { steps }).length, 10);
  assert.throws(() => steps.take(), LIMIT);
  assert.throws(() => plain(START, raw, { steps: new Steps(19) }), LIMIT);
  const shared = new Steps(30);
  plain(START, raw, { steps: shared });
  assert.throws(() => plain(START, raw, { steps: shared }), LIMIT);
});

test('FR-RECUR-79 NFR-4: hidden work takes steps', () => {
  const before = wall('1997-12-31');
  const count = (raw) => {
    let used = 0;
    const steps = { take: (value = 1) => void (used += value) };
    plain(START, raw, { before, steps });
    return used;
  };
  const numbers = (length) => Array.from({ length }, (_, i) => i + 1).join();
  assert.strictEqual(count('FREQ=YEARLY'), 2);
  assert.strictEqual(count('FREQ=YEARLY;BYMONTH=9;BYDAY=2TU'), 2);
  const long = `FREQ=YEARLY;BYYEARDAY=${numbers(366)};BYDAY=53MO`;
  assert.ok(count(long) > 50);
  assert.ok(count('FREQ=YEARLY;BYDAY=53MO') > 10);
});

test('FR-RECUR-79: default limit', () => {
  const steps = new Steps();
  steps.take(1000000);
  assert.throws(() => steps.take(), LIMIT);
  assert.throws(() => plain(START, 'FREQ=SECONDLY'), LIMIT);
});

test('FR-RECUR-82: a rule that never matches ends', () => {
  const never = [
    'FREQ=MONTHLY;BYMONTHDAY=30;BYMONTH=2',
    'FREQ=YEARLY;BYMONTHDAY=30;BYMONTH=2',
    'FREQ=YEARLY;BYMONTHDAY=30;BYMONTH=2;COUNT=5',
    'FREQ=MONTHLY;BYDAY=6MO',
    'FREQ=YEARLY;BYWEEKNO=53;BYMONTH=6',
  ];
  for (const raw of never) assert.deepStrictEqual(plain(START, raw), [], raw);
  const before = wall('1998-09-02');
  const secondly = 'FREQ=SECONDLY;BYMONTHDAY=30;BYMONTH=2';
  assert.deepStrictEqual(plain(START, secondly, { before }), []);
  const steps = new Steps(1000);
  assert.throws(() => plain(START, never[0], { steps }), LIMIT);
  // The last year that a date-time can have
  const last = dates('9998-12-31', '9999-12-31');
  assert.deepStrictEqual(plain('9998-12-31', 'FREQ=YEARLY'), last);
  const huge = `FREQ=YEARLY;INTERVAL=${Number.MAX_SAFE_INTEGER}`;
  assert.deepStrictEqual(plain(START, huge), dates(START));
});

test('FR-RECUR-1 FR-RECUR-85: parts in any order, FREQ is first', () => {
  const rule = parseRule('byday=+1mo,-01SU;COUNT=3;WKST=SU;FREQ=MONTHLY');
  const expected = {
    freq: 'MONTHLY',
    count: 3,
    weekStart: 'SU',
    byDay: ['1MO', '-1SU'],
  };
  assert.deepStrictEqual(rule, expected);
  const raw = 'FREQ=MONTHLY;COUNT=3;WKST=SU;BYDAY=1MO,-1SU';
  assert.strictEqual(formatRule(rule), raw);
});

test('FR-RECUR-1: lists of parts', () => {
  const raw =
    'BYSETPOS=1;BYMONTH=1;BYWEEKNO=1;BYYEARDAY=1;BYMONTHDAY=1;BYDAY=MO;' +
    'BYHOUR=1;BYMINUTE=1;BYSECOND=1;WKST=SU;COUNT=2;INTERVAL=2;FREQ=YEARLY';
  const rule = parseRule(raw);
  const fields = recurrence.RULE_FIELDS.filter((field) => field !== 'until');
  assert.deepStrictEqual(Object.keys(rule), fields);
  const names = formatRule(rule)
    .replace(/=[^;]+/g, '')
    .split(';');
  const isNumeric = (name) => name !== 'BYDAY' && name.startsWith('BY');
  assert.deepStrictEqual(recurrence.RULE_LISTS, names.filter(isNumeric));
  assert.deepStrictEqual(recurrence.RULE_NUMBERS, ['INTERVAL', 'COUNT']);
});

test('FR-RECUR-1: every part is read and written', () => {
  const rules = [
    'FREQ=YEARLY;INTERVAL=2;UNTIL=20300101;WKST=SU;BYSECOND=0,60;' +
      'BYMINUTE=0,59;BYHOUR=0,23;BYDAY=MO,SU;BYMONTHDAY=1,-31;' +
      'BYYEARDAY=366,-366;BYWEEKNO=53,-53;BYMONTH=1,12;BYSETPOS=366,-366',
    'FREQ=DAILY;UNTIL=20260119T070000Z',
    'FREQ=DAILY;UNTIL=20260119T090000',
    'FREQ=YEARLY;BYDAY=53MO,-53TU',
  ];
  for (const raw of rules) {
    const rule = parseRule(raw);
    assert.strictEqual(formatRule(rule), raw);
    assert.deepStrictEqual(checkRule(rule), rule);
  }
  const { until } = parseRule(rules[1]);
  assert.deepStrictEqual(until, parseDateTime('20260119T070000Z'));
});

test('FR-RECUR-2 to FR-RECUR-5 FR-RECUR-32: invalid rules', () => {
  const rules = [
    '',
    'FREQ',
    'FREQ=',
    'COUNT=3',
    'FREQ=HOURS',
    'FREQ=DAILY;',
    'FREQ=DAILY;FREQ=DAILY',
    'FREQ=DAILY;COUNT=3;COUNT=3',
    'RSCALE=GREGORIAN;FREQ=DAILY',
    'FREQ=DAILY;X-PART=1',
    'FREQ=DAILY;INTERVAL=0',
    'FREQ=DAILY;INTERVAL=-1',
    'FREQ=DAILY;INTERVAL=1.5',
    'FREQ=DAILY;COUNT=0',
    'FREQ=DAILY;COUNT=99999999999999999999',
    'FREQ=DAILY;COUNT=3;UNTIL=20260119',
    'FREQ=DAILY;UNTIL=20260230',
    'FREQ=DAILY;UNTIL=TOMORROW',
    'FREQ=DAILY;WKST=XX',
    'FREQ=DAILY;WKST=1MO',
    'FREQ=DAILY;BYSECOND=61',
    'FREQ=DAILY;BYMINUTE=60',
    'FREQ=DAILY;BYHOUR=24',
    'FREQ=DAILY;BYHOUR=-1',
    'FREQ=DAILY;BYHOUR=',
    'FREQ=DAILY;BYHOUR=1,,2',
    'FREQ=DAILY;BYHOUR=1 ',
    'FREQ=DAILY;BYDAY=1MO',
    'FREQ=WEEKLY;BYDAY=1MO',
    'FREQ=MONTHLY;BYDAY=0MO',
    'FREQ=MONTHLY;BYDAY=54MO',
    'FREQ=MONTHLY;BYDAY=XX',
    'FREQ=MONTHLY;BYMONTHDAY=0',
    'FREQ=MONTHLY;BYMONTHDAY=32',
    'FREQ=MONTHLY;BYMONTHDAY=-32',
    'FREQ=WEEKLY;BYMONTHDAY=1',
    'FREQ=DAILY;BYYEARDAY=1',
    'FREQ=WEEKLY;BYYEARDAY=1',
    'FREQ=MONTHLY;BYYEARDAY=1',
    'FREQ=YEARLY;BYYEARDAY=0',
    'FREQ=YEARLY;BYYEARDAY=367',
    'FREQ=MONTHLY;BYWEEKNO=1',
    'FREQ=YEARLY;BYWEEKNO=54',
    'FREQ=YEARLY;BYWEEKNO=20;BYDAY=1MO',
    'FREQ=YEARLY;BYMONTH=13',
    'FREQ=YEARLY;BYMONTH=-1',
    'FREQ=YEARLY;BYMONTH=1;BYSETPOS=0',
    'FREQ=YEARLY;BYMONTH=1;BYSETPOS=367',
    'FREQ=YEARLY;BYSETPOS=1',
  ];
  for (const raw of rules) assert.throws(() => parseRule(raw), INVALID, raw);
});

test('FR-RECUR-2: invalid rules as data', () => {
  const rules = [
    {},
    { freq: 'daily' },
    { freq: 'DAILY', rscale: 'GREGORIAN' },
    { freq: 'DAILY', count: 1.5 },
    { freq: 'DAILY', byHour: [] },
    { freq: 'DAILY', byHour: [NaN] },
    { freq: 'MONTHLY', byDay: ['+1MO'] },
    { freq: 'MONTHLY', byDay: ['MO,TU'] },
  ];
  for (const rule of rules) assert.throws(() => checkRule(rule), INVALID);
  const types = [
    null,
    'FREQ=DAILY',
    { freq: 1 },
    { freq: 'DAILY', count: '3' },
    { freq: 'DAILY', byHour: 9 },
    { freq: 'DAILY', byHour: ['9'] },
    { freq: 'DAILY', byDay: [1] },
    { freq: 'DAILY', weekStart: 1 },
    { freq: 'DAILY', until: '20260119' },
  ];
  for (const rule of types) assert.throws(() => checkRule(rule), TypeError);
});

test('checkRule returns a copy without absent fields', () => {
  const until = { kind: 'date', value: '2026-01-19', zone: '' };
  const rule = { byDay: ['MO'], until, count: undefined, freq: 'WEEKLY' };
  const copy = checkRule(rule);
  assert.deepStrictEqual(copy, { freq: 'WEEKLY', until, byDay: ['MO'] });
  assert.notStrictEqual(copy.byDay, rule.byDay);
  assert.ok(Object.isFrozen(copy.until));
});

test('FR-RECUR-7: time parts with a date start', () => {
  const start = parseDateTime('20260105', 'DATE');
  for (const part of ['BYHOUR=9', 'BYMINUTE=0', 'BYSECOND=0']) {
    const rule = parseRule(`FREQ=DAILY;${part}`);
    assert.throws(() => checkRule(rule, start), INVALID);
    checkRule(rule, parseDateTime('20260105T090000'));
  }
});

test('FR-RECUR-37: kind of UNTIL', () => {
  const starts = {
    date: parseDateTime('20260105', 'DATE'),
    floating: parseDateTime('20260105T090000'),
    utc: parseDateTime('20260105T070000Z'),
    zoned: parseDateTime('20260105T090000', 'DATE-TIME', KYIV),
  };
  const untils = {
    date: '20260119',
    floating: '20260119T090000',
    utc: '20260119T070000Z',
  };
  const valid = {
    date: 'date',
    floating: 'floating',
    utc: 'utc',
    zoned: 'utc',
  };
  for (const [kind, start] of Object.entries(starts)) {
    for (const [name, until] of Object.entries(untils)) {
      const rule = parseRule(`FREQ=WEEKLY;UNTIL=${until}`);
      if (valid[kind] === name) checkRule(rule, start);
      else assert.throws(() => checkRule(rule, start), INVALID);
    }
  }
  const rule = { freq: 'DAILY', until: starts.zoned };
  assert.throws(() => checkRule(rule), INVALID);
});
