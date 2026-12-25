'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { ZoneUses, wallsOf } = require('../lib/zone-use.js');

const ZONE = 'Europe/Kyiv';
const DAY = Date.UTC(2026, 0, 5);
const TIME = Date.UTC(2026, 0, 5, 9, 30);

test('zone-use: walls of a raw property', () => {
  const cases = [
    ['20260105T093000', [TIME]],
    ['20260105', [DAY]],
    ['20260105,20260105T093000', [DAY, TIME]],
    ['20260105T093000/PT1H', [TIME]],
    ['20260105T093000/20260105T103000', [TIME]],
    ['Text,20260105', [DAY]],
    ['20261305', []],
    ['', []],
  ];
  for (const [value, walls] of cases) {
    assert.deepStrictEqual(wallsOf({ value }), walls, value);
  }
});

test('zone-use: window from the first use to the latest one', () => {
  const uses = new ZoneUses();
  uses.add(ZONE, 'DTSTART', [200]);
  uses.add(ZONE, 'EXDATE', [100, 900]);
  uses.add(ZONE, 'RDATE', [300, 250]);
  uses.add(ZONE, 'RECURRENCE-ID', [280]);
  assert.deepStrictEqual(uses.windowOf(ZONE), { first: 100, last: 300 });
});

test('zone-use: window without a property of the latest use', () => {
  const uses = new ZoneUses();
  uses.add(ZONE, 'DTEND', [500, 400]);
  assert.deepStrictEqual(uses.windowOf(ZONE), { first: 400, last: 400 });
});

test('zone-use: use without a time', () => {
  const uses = new ZoneUses();
  uses.add(ZONE, 'SUMMARY');
  assert.strictEqual(uses.has(ZONE), true);
  assert.strictEqual(uses.has('Europe/Rome'), false);
  assert.deepStrictEqual(uses.windowOf(ZONE), { first: 0, last: 0 });
});

test('zone-use: zones in the order of the first use', () => {
  const uses = new ZoneUses();
  uses.add('Europe/Rome', 'DTSTART', [1]);
  uses.add(ZONE, 'DTSTART', [2]);
  uses.add('Europe/Rome', 'DTEND', [3]);
  assert.deepStrictEqual([...uses.zones()], ['Europe/Rome', ZONE]);
});
