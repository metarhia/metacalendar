'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parse, serialize, parseEvent } = require('../lib/format/json.js');
const ics = require('../lib/format/ics.js');
const { CalendarEvent } = require('..');
const { utc, zoned, failure } = require('../tools/testing.js');
const { listFixtures, loadFixture } = require('../tools/testing.js');

const FORMAT = failure('INVALID_FORMAT');
const LIMIT = failure('LIMIT_EXCEEDED');

const START = utc('2026-01-05T09:00:00');
const EVENT = { uid: '1', start: START };

const write = (fields) => JSON.stringify({ version: 1, ...fields });
const withEvent = (fields) => write({ events: [{ ...EVENT, ...fields }] });
const readExample = () => {
  const file = path.join(__dirname, '../specs/features/json.md');
  const [, page] = fs.readFileSync(file, 'utf8').split('```json\n');
  return JSON.parse(page.split('```')[0]);
};

test('FR-JSON-2..8 FR-JSON-16: the example of the specification', () => {
  const example = readExample();
  const text = JSON.stringify(example);
  assert.strictEqual(serialize(parse(text)), text);
});

test('FR-JSON-3 FR-JSON-9: nothing is added', () => {
  assert.strictEqual(serialize({}), '{"version":1}');
  assert.deepStrictEqual(parse('{"version":1}'), {});
  const start = zoned('2026-01-05T09:00:00', 'Nowhere');
  const text = withEvent({ start });
  assert.strictEqual(serialize(parse(text)), text);
});

test('AC-22 FR-JSON-10 FR-JSON-12: other text', () => {
  const list = [
    ...['', '{', '[]', 'null', '1', '"text"', '{}'],
    ...['{"version":2}', '{"version":"1"}', '{"version":null}'],
    ...[write({ events: {} }), write({ events: [null] })],
    ...[write({ product: null }), write({ product: 1 })],
    ...[withEvent({ summary: 1 }), withEvent({ start: 'x' })],
    ...[withEvent({ rule: null }), withEvent({ rule: { freq: 1 } })],
  ];
  for (const text of list) assert.throws(() => parse(text), FORMAT, text);
  assert.throws(() => parse({}), TypeError);
});

test('AC-20 FR-JSON-11: one event', () => {
  const [example] = readExample().events;
  const text = JSON.stringify({ version: 1, ...example });
  assert.strictEqual(JSON.stringify(parseEvent(text)), JSON.stringify(example));
  assert.throws(() => parseEvent(write({ events: [EVENT] })), FORMAT);
  for (const version of [undefined, null, '1', 2]) {
    const other = JSON.stringify({ version, ...EVENT });
    assert.throws(() => parseEvent(other), FORMAT);
  }
  assert.throws(() => parseEvent('[]'), FORMAT);
});

test('FR-JSON-13: broken rules have their own codes', () => {
  const expect = (text, code) =>
    assert.throws(() => parse(text), { code, line: 0 }, text);
  expect(withEvent({ duration: 'P1Y' }), 'INVALID_VALUE');
  expect(withEvent({ rule: {} }), 'INVALID_VALUE');
  expect(write({ events: [{ start: START }] }), 'MISSING_PROPERTY');
  expect(write({ events: [{ uid: '1' }] }), 'MISSING_PROPERTY');
});

test('FR-JSON-14: strict and onProblem have no effect', () => {
  const onProblem = () => assert.fail('must not be called');
  const text = write({ events: [EVENT] });
  const expected = { events: [EVENT] };
  assert.deepStrictEqual(parse(text, { strict: true, onProblem }), expected);
  assert.throws(() => parse('{}', { onProblem }), FORMAT);
});

test('FR-JSON-15 NFR-6: limits', () => {
  const nest = (depth) => {
    let component = { name: 'X-A', properties: [], components: [] };
    for (let i = 1; i < depth; i++) {
      component = { name: 'X-A', properties: [], components: [component] };
    }
    return component;
  };
  const text = write({ components: [nest(7)] });
  assert.strictEqual(serialize(parse(text)), text);
  assert.throws(() => parse(write({ components: [nest(8)] })), LIMIT);
  assert.throws(() => parse(write({ zones: [nest(8)] })), LIMIT);
  const alarm = { action: 'AUDIO', trigger: 'PT0S', components: [nest(6)] };
  assert.throws(() => parse(withEvent({ alarms: [alarm] })), LIMIT);
  const events = [EVENT, EVENT];
  const two = write({ events });
  parse(two, { limits: { components: 3, length: two.length } });
  assert.throws(() => parse(two, { limits: { components: 2 } }), LIMIT);
  // The length is checked before the text is examined
  assert.throws(() => parse('{{{', { limits: { length: 2 } }), LIMIT);
  const deep = '['.repeat(100000) + ']'.repeat(100000);
  assert.throws(() => parse(`{"version":1,"events":${deep}}`), FORMAT);
});

test('FR-JSON-17 FR-JSON-19: unknown keys', () => {
  const address = 'mailto:marcus@metarhia.com';
  const list = [
    write({ name: 'x' }),
    withEvent({ title: 'x' }),
    withEvent({ start: { ...START, offset: 1 } }),
    withEvent({ organizer: { address, role: 'CHAIR' } }),
    withEvent({ attendees: [{ address, email: 'x' }] }),
    withEvent({ alarms: [{ action: 'AUDIO', trigger: 'PT0S', x: 1 }] }),
    withEvent({ rule: { freq: 'DAILY', x: 1 } }),
    withEvent({ include: [{ start: START, duration: 'PT1H', x: 1 }] }),
    withEvent({ extra: [{ name: 'X-A', params: {}, value: '', x: 1 }] }),
    '{"version":1,"__proto__":{}}',
    '{"version":1,"events":[{"uid":"1","__proto__":{"start":1}}]}',
  ];
  for (const text of list) assert.throws(() => parse(text), FORMAT, text);
});

test('AC-52 FR-JSON-18 FR-JSON-20 NFR-8: names in params', () => {
  const before = Object.getOwnPropertyNames(Object.prototype);
  for (const name of ['__proto__', 'constructor', 'prototype', 'x-a', '']) {
    const list = [
      `"params":{"${name}":{}}}`,
      `"summary":"","params":{"SUMMARY":{"${name}":["1"]}}}`,
      `"extra":[{"name":"X","value":"","params":{"${name}":[]}}]}`,
    ];
    for (const fields of list) {
      const text = `{"version":1,"uid":"1",${fields}`;
      assert.throws(() => parseEvent(text), { code: 'INVALID_VALUE' }, text);
    }
  }
  assert.deepStrictEqual(Object.getOwnPropertyNames(Object.prototype), before);
  const params = { CONSTRUCTOR: ['1'] };
  const extra = [{ name: 'X-A', params, value: '' }];
  const event = parseEvent(JSON.stringify({ version: 1, ...EVENT, extra }));
  const [property] = event.extra;
  assert.strictEqual(Object.getPrototypeOf(property.params), null);
  assert.deepStrictEqual(Object.keys(property.params), ['CONSTRUCTOR']);
});

test('AC-54 FR-JSON-21 NFR-9: errors have no input', () => {
  const list = [
    '{"summary": secret',
    '{"version":1,"secret":1}',
    '{"version":1,"product":["secret"]}',
    withEvent({ duration: 'secret' }),
    withEvent({ rule: { freq: 'secret' } }),
    withEvent({ extra: [{ name: 'secret', params: {}, value: '' }] }),
  ];
  for (const text of list) {
    const check = (error) => {
      assert.strictEqual(error.name, 'CalendarError');
      assert.strictEqual(error.line, 0);
      assert.ok(!`${error.message}${error.stack}`.includes('secret'));
      assert.strictEqual(error.cause, undefined);
      return true;
    };
    assert.throws(() => parse(text), check);
  }
});

test('FR-JSON-22: raw values can not add lines', () => {
  const value = '1\r\nATTENDEE:mailto:x@example.com';
  const extra = [{ name: 'X-A', params: {}, value }];
  assert.throws(() => parse(withEvent({ extra })), { code: 'INVALID_VALUE' });
});

test('FR-JSON-49: periods', () => {
  const end = { ...START, value: '2026-01-05T10:00:00' };
  const include = [
    { start: START, end },
    { start: START, duration: 'P1D' },
    end,
  ];
  const text = withEvent({ include });
  assert.strictEqual(serialize(parse(text)), text);
});

test('AC-21 NFR-2: fixtures go through own JSON', () => {
  for (const name of listFixtures()) {
    if (!name.endsWith('.ics')) continue;
    const data = ics.parse(loadFixture(name));
    const copy = parse(serialize(data));
    assert.deepStrictEqual(copy, data, name);
    if (name.startsWith('deviation-')) continue;
    assert.strictEqual(ics.serialize(copy), ics.serialize(data), name);
  }
});

test('FR-JSON-52 NFR-15: a stored sample of version 1 is read', () => {
  const file = path.join(__dirname, 'fixtures/json/1.json');
  const sample = JSON.parse(fs.readFileSync(file, 'utf8'));
  const text = JSON.stringify(sample);
  assert.strictEqual(serialize(parse(text)), text);
  // The same for one event
  const event = JSON.stringify({ version: 1, ...sample.events[0] });
  assert.strictEqual(JSON.stringify(CalendarEvent.fromJSON(event)), event);
});
