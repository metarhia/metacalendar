'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { Zones } = require('../lib/zone.js');
const { DAY, HOUR, parseDateTime, toWall } = require('../lib/time.js');
const instance = require('../lib/instance.js');
const { KYIV } = require('../tools/testing.js');
const { clockOf, toMoment, createAt, endOf } = instance;
const { createMove, moveMoment } = instance;

const local = (raw) => parseDateTime(raw, 'DATE-TIME', KYIV);
const date = (raw) => parseDateTime(raw, 'DATE');
const at = (text) => Date.parse(text);

const zones = new Zones({ zone: KYIV });

test('Clock of a UTC time does not use a VTIMEZONE with this name', () => {
  const observance = {
    name: 'STANDARD',
    properties: [
      { name: 'DTSTART', params: {}, value: '19700101T000000' },
      { name: 'TZOFFSETFROM', params: {}, value: '+0500' },
      { name: 'TZOFFSETTO', params: {}, value: '+0500' },
    ],
    components: [],
  };
  const properties = [{ name: 'TZID', params: {}, value: 'UTC' }];
  const zone = { name: 'VTIMEZONE', properties, components: [observance] };
  const own = new Zones({ components: [zone] });
  const noon = at('2026-01-05T12:00Z');
  const utc = clockOf(parseDateTime('20260105T120000Z'), own);
  assert.strictEqual(utc.toInstant(noon), noon);
  assert.strictEqual(utc.toWall(noon), noon);
  const zoned = parseDateTime('20260105T120000', 'DATE-TIME', 'UTC');
  assert.strictEqual(clockOf(zoned, own).toInstant(noon), noon - 5 * HOUR);
});

test('The second pass of an overlap is given in UTC', () => {
  const sample = local('20261025T000000');
  const first = createAt(at('2026-10-25T00:30Z'), sample, zones);
  assert.deepStrictEqual(first, local('20261025T033000'));
  const second = createAt(at('2026-10-25T01:30Z'), sample, zones);
  assert.deepStrictEqual(second, parseDateTime('20261025T013000Z'));
});

test('End of events and periods', () => {
  const ends = [
    [{ start: date('20260329') }, '2026-03-29T21:00Z'],
    [{ start: date('20260329'), end: date('20260331') }, '2026-03-30T21:00Z'],
    [{ start: local('20260328T120000') }, '2026-03-28T10:00Z'],
    // A nominal day and exact hours, with a change of the clock
    [{ start: local('20260328T120000'), duration: 'P1D' }, '2026-03-29T09:00Z'],
    [
      { start: local('20260328T120000'), duration: 'PT24H' },
      '2026-03-29T10:00Z',
    ],
    // The start is in a gap: 03:30 is read as 04:30
    [
      { start: local('20260329T033000'), end: local('20260329T041000') },
      '2026-03-29T02:10Z',
    ],
  ];
  for (const [item, expected] of ends) {
    assert.strictEqual(endOf(item, zones), at(expected));
  }
  const start = local('20260105T120000');
  const end = parseDateTime('20260105T090000Z');
  const run = () => endOf({ start, end }, zones);
  assert.throws(run, { code: 'INVALID_VALUE' });
});

test('A range moves the original starts', () => {
  const original = toMoment(local('20260330T033000'), zones);
  const still = createMove(local('20260328T033000'), zones);
  assert.strictEqual(moveMoment(still, original).startsAt, original.instant);

  // The original start of the range is in a gap, its wall time counts
  const range = toMoment(local('20260329T033000'), zones);
  const move = createMove(local('20260329T100000'), zones, range);
  const { startsAt, wall } = moveMoment(move, original);
  assert.strictEqual(startsAt, at('2026-03-30T07:00Z'));
  assert.strictEqual(wall, toWall(local('20260330T100000')));

  const allDay = createMove(date('20260329'), zones, range);
  const moved = moveMoment(allDay, original);
  assert.strictEqual(moved.wall % DAY, 0);
  assert.strictEqual(moved.wall, toWall(date('20260330')));
});
