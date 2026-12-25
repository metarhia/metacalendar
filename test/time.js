'use strict';

const test = require('node:test');
const assert = require('node:assert');
const time = require('../lib/time.js');

const { failure } = require('../tools/testing.js');

const INVALID = failure('INVALID_VALUE');

test('time: parse and format date-time', () => {
  const cases = [
    ['20260105', 'DATE', '', 'date', '2026-01-05', ''],
    ['20260105T090000', 'DATE-TIME', '', 'floating', '2026-01-05T09:00:00', ''],
    ['20260105T070000Z', 'DATE-TIME', '', 'utc', '2026-01-05T07:00:00', 'UTC'],
    ['20260105T090000', 'DATE-TIME', 'X', 'zoned', '2026-01-05T09:00:00', 'X'],
  ];
  for (const [raw, type, tzid, kind, value, zone] of cases) {
    const result = time.parseDateTime(raw, type, tzid);
    assert.deepStrictEqual(result, { kind, value, zone });
    assert.ok(Object.isFrozen(result));
    assert.strictEqual(time.formatDateTime(result), raw);
    time.checkDateTime(result);
    const copy = time.fromWall(time.toWall(result), kind, zone);
    assert.deepStrictEqual(copy, result);
  }
});

test('time: leap second is read as 59', () => {
  const { value } = time.parseDateTime('20161231T235960Z');
  assert.strictEqual(value, '2016-12-31T23:59:59');
});

test('time: invalid date-time', () => {
  const cases = [
    ['20260230', 'DATE'],
    ['20260105', 'DATE-TIME'],
    ['20260105T240000', 'DATE-TIME'],
    ['20260105T096000', 'DATE-TIME'],
    ['20260105T090061', 'DATE-TIME'],
    ['20260105T230000-0800', 'DATE-TIME'],
    ['20260105T090000Z', 'DATE-TIME', 'Europe/Kyiv'],
  ];
  for (const args of cases) {
    assert.throws(() => time.parseDateTime(...args), INVALID);
  }
  const record = { kind: 'utc', value: '2026-01-05T09:00:00', zone: '' };
  assert.throws(() => time.checkDateTime(record), INVALID);
});

test('time: years below 100', () => {
  const start = time.parseDateTime('00500301', 'DATE');
  assert.strictEqual(
    time.fromWall(time.toWall(start), 'date').value,
    '0050-03-01',
  );
});

test('time: duration', () => {
  const { DAY, HOUR, MINUTE, SECOND } = time;
  const cases = [
    ['P1W', 7, 0],
    ['P2D', 2, 0],
    ['P15DT5H0M20S', 15, 5 * HOUR + 20 * SECOND],
    ['-PT15M', 0, -15 * MINUTE],
    ['+PT24H', 0, DAY],
    ['PT0S', 0, 0],
  ];
  for (const [text, days, exact] of cases) {
    assert.deepStrictEqual(time.parseDuration(text), { days, exact });
  }
  for (const text of ['', 'P', 'PT', 'P1DT', 'P1Y', 'PT1H5S', 'P1W2D', '1D']) {
    assert.throws(() => time.parseDuration(text), INVALID);
  }
});

test('time: calendar helpers', () => {
  const { WEEKDAYS, END_OF_TIME, DAY, HOUR, wallOf } = time;
  const wall = wallOf(2026, 1, 5, 9);
  assert.strictEqual(WEEKDAYS[new Date(wall).getUTCDay()], 'MO');
  assert.strictEqual(time.yearOf(wall), 2026);
  assert.strictEqual(time.yearOf(END_OF_TIME - 1), 9999);
  assert.strictEqual(time.yearOf(END_OF_TIME), 10000);
  assert.strictEqual(time.startOfDay(wall), wallOf(2026, 1, 5));
  assert.strictEqual(time.startOfDay(-HOUR), -DAY);
});

test('time: lengths of months', () => {
  for (const year of [4, 2000, 2024]) assert.ok(time.isLeapYear(year));
  for (const year of [1900, 2026, 2100]) assert.ok(!time.isLeapYear(year));
  for (const year of [1900, 2000, 2024, 2026]) {
    for (let month = 1; month <= 12; month++) {
      const last = new Date(time.wallOf(year, month + 1, 0)).getUTCDate();
      assert.strictEqual(time.daysInMonth(year, month), last);
    }
  }
});
