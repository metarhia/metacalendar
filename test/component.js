'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createReport } = require('../lib/error.js');
const component = require('../lib/component.js');
const { listFixtures, loadFixture } = require('../tools/testing.js');

const { parseTree, formatTree, copyProperty, copyComponent } = component;
const { createProperty, copyParams, readZoneName } = component;

const ignore = () => {};
const strict = createReport({ strict: true });

const wrap = (...lines) =>
  ['BEGIN:VCALENDAR', ...lines, 'END:VCALENDAR', ''].join('\r\n');

const throws = (text, code, line, options) => {
  const expected = { name: 'CalendarError', code, line };
  assert.throws(() => parseTree(text, options, ignore), expected);
};

const createNode = (name, properties = [], components = []) => ({
  name,
  properties,
  components,
});

test('FR-ICS-1 NFR-6: limit of length is checked first', () => {
  const text = wrap();
  const { length } = text;
  parseTree(text, { limits: { length } }, strict);
  throws(text, 'LIMIT_EXCEEDED', 0, { limits: { length: length - 1 } });
  throws('no calendar', 'LIMIT_EXCEEDED', 0, { limits: { length: 1 } });
});

test('FR-ICS-1 NFR-6: default limit of length', () => {
  const start = 'BEGIN:VCALENDAR\r\nA:';
  const end = '\r\nEND:VCALENDAR\r\n';
  const size = 10485760 - start.length - end.length;
  const text = `${start}${'x'.repeat(size)}${end}`;
  parseTree(text, {}, ignore);
  throws(`${text} `, 'LIMIT_EXCEEDED', 0);
});

test('FR-ICS-2: byte order mark', () => {
  const { name } = parseTree(`\uFEFF${wrap()}`, {}, strict);
  assert.strictEqual(name, 'VCALENDAR');
});

test('FR-ICS-3: text without a calendar', () => {
  const cases = [
    '',
    '\r\n',
    '<!DOCTYPE html>\n<html></html>\n',
    'BEGIN:VEVENT\r\nEND:VEVENT\r\n',
    'VERSION:2.0\r\nBEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n',
    ' BEGIN:VCALENDAR\r\n',
    'END:VCALENDAR\r\n',
  ];
  for (const text of cases) {
    for (const report of [ignore, strict]) {
      const expected = { name: 'CalendarError', code: 'NO_CALENDAR' };
      assert.throws(() => parseTree(text, {}, report), expected);
    }
  }
  const folded = 'BEGIN:VCAL\r\n ENDAR\r\nEND:VCALENDAR\r\n';
  assert.strictEqual(parseTree(folded, {}, strict).name, 'VCALENDAR');
});

test('FR-ICS-4: several calendars', () => {
  throws(wrap() + wrap(), 'MULTIPLE_CALENDARS', 3);
  throws(wrap() + wrap().toLowerCase(), 'MULTIPLE_CALENDARS', 3);
  throws(wrap('BEGIN:VCALENDAR', 'END:VCALENDAR'), 'MULTIPLE_CALENDARS', 2);
});

test('FR-ICS-5: problems come in order and synchronously', () => {
  const codes = [];
  const onProblem = ({ code, line }) => codes.push([code, line]);
  const long = `A:${'x'.repeat(74)}`;
  const text = `BEGIN:VCALENDAR\r\n${long}\r\n\r\nB:1\nEND:VCALENDAR\r\n`;
  parseTree(text, {}, createReport({ onProblem }));
  assert.deepStrictEqual(codes, [
    ['LINE_LENGTH', 2],
    ['BLANK_LINE', 3],
    ['LINE_ENDING', 4],
  ]);
  const failure = new Error('From the application');
  const fail = () => {
    throw failure;
  };
  const report = createReport({ onProblem: fail });
  assert.throws(() => parseTree(text, {}, report), failure);
});

test('FR-ICS-6: the first problem is thrown in the strict mode', () => {
  const onProblem = () => assert.fail('Must not be called');
  const report = createReport({ strict: true, onProblem });
  const text = 'BEGIN:VCALENDAR\r\n\r\nA:1\nEND:VCALENDAR\r\n';
  const expected = { code: 'BLANK_LINE', line: 2 };
  assert.throws(() => parseTree(text, {}, report), expected);
});

test('FR-ICS-31: a tree of components', () => {
  const text = wrap(
    'VERSION:2.0',
    'begin:vtodo',
    'Summary;Language=en:a',
    'BEGIN:VALARM',
    'END:VALARM',
    'END:VToDo',
    'BEGIN:X-A',
    'ENDPOINT:x',
    'END:X-A',
  );
  const summary = createProperty('SUMMARY', 'a', { LANGUAGE: ['en'] });
  assert.deepStrictEqual(parseTree(text, {}, strict), {
    name: 'VCALENDAR',
    properties: [{ ...createProperty('VERSION', '2.0'), line: 2 }],
    components: [
      {
        name: 'VTODO',
        properties: [{ ...summary, line: 4 }],
        components: [{ ...createNode('VALARM'), line: 5 }],
        line: 3,
      },
      {
        name: 'X-A',
        properties: [{ ...createProperty('ENDPOINT', 'x'), line: 9 }],
        components: [],
        line: 8,
      },
    ],
    line: 1,
  });
});

test('FR-ICS-32 AC-15: unbalanced components', () => {
  throws(wrap('END:VEVENT'), 'UNBALANCED', 2);
  throws(wrap('BEGIN:VEVENT', 'UID:1'), 'UNBALANCED', 4);
  throws('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n', 'UNBALANCED', 2);
  throws('BEGIN:VCALENDAR\r\n', 'UNBALANCED', 1);
  throws(`${wrap()}A:1\r\n`, 'UNBALANCED', 3);
  throws(`${wrap()}text\r\n`, 'UNBALANCED', 3);
  throws(`${wrap()}BEGIN:VEVENT\r\nEND:VEVENT\r\n`, 'UNBALANCED', 3);
  parseTree(`${wrap()}\r\n`, {}, ignore);
});

test('FR-ICS-16 FR-ICS-33: broken BEGIN and END', () => {
  throws(wrap('BEGIN;A=1:VEVENT', 'END:VEVENT'), 'INVALID_LINE', 2);
  throws(wrap('BEGIN:VEVENT', 'END;A=1:VEVENT'), 'INVALID_LINE', 3);
  for (const name of ['', 'V EVENT', '__proto__', 'VEVENT ']) {
    throws(wrap(`BEGIN:${name}`, `END:${name}`), 'INVALID_LINE', 2);
  }
});

const nest = (depth) => {
  const lines = [];
  for (let i = 1; i < depth; i++) lines.push('BEGIN:X');
  for (let i = 1; i < depth; i++) lines.push('END:X');
  return wrap(...lines);
};

test('FR-ICS-34 NFR-6: limit of depth', () => {
  parseTree(nest(8), {}, strict);
  throws(nest(9), 'LIMIT_EXCEEDED', 9);
  throws(nest(20000), 'LIMIT_EXCEEDED', 9);
  parseTree(nest(2), { limits: { depth: 2 } }, strict);
  throws(nest(3), 'LIMIT_EXCEEDED', 3, { limits: { depth: 2 } });
});

const repeat = (count) => wrap(...Array(count).fill('BEGIN:X\r\nEND:X'));

test('FR-ICS-35 NFR-6: limit of components', () => {
  const { components } = parseTree(repeat(99999), {}, strict);
  assert.strictEqual(components.length, 99999);
  throws(repeat(100000), 'LIMIT_EXCEEDED', 200000);
  const options = { limits: { components: 3 } };
  parseTree(repeat(2), options, strict);
  throws(repeat(3), 'LIMIT_EXCEEDED', 6, options);
});

test('FR-ICS-36: a limit is checked before the rest is read', () => {
  const text = 'BEGIN:VCALENDAR\r\nBEGIN:X\r\nbroken\r\n';
  throws(text, 'LIMIT_EXCEEDED', 2, { limits: { depth: 1 } });
  throws(text, 'LIMIT_EXCEEDED', 2, { limits: { components: 1 } });
});

test('FR-ICS-37 FR-ICS-38: unknown data is kept in order', () => {
  const text = wrap(
    'BEGIN:VTODO',
    'X-B;X-P=1,"a:b":raw\\,text',
    'DUE:tomorrow',
    'X-A:2',
    'X-B:3',
    'BEGIN:VALARM',
    'TRIGGER:never',
    'END:VALARM',
    'BEGIN:X-C',
    'END:X-C',
    'END:VTODO',
  );
  const tree = parseTree(text, {}, strict);
  assert.strictEqual(formatTree(tree), text);
});

test('FR-ICS-67 FR-ICS-73 FR-ICS-81: writing of a tree', () => {
  const event = createNode('VEVENT', [
    createProperty('CATEGORIES', 'a\\,b,c'),
    createProperty('ATTENDEE', 'mailto:b@x.org', { CN: ['b; c'] }),
    createProperty('ATTENDEE', 'mailto:a@x.org'),
  ]);
  const calendar = createNode('VCALENDAR', [], [event]);
  const expected = wrap(
    'BEGIN:VEVENT',
    'CATEGORIES:a\\,b,c',
    'ATTENDEE;CN="b; c":mailto:b@x.org',
    'ATTENDEE:mailto:a@x.org',
    'END:VEVENT',
  );
  assert.strictEqual(formatTree(calendar), expected);
});

test('FR-ICS-70 FR-ICS-74: the writer refuses a broken tree', () => {
  const invalid = { name: 'CalendarError', code: 'INVALID_VALUE' };
  const nodes = [
    createNode('vcalendar'),
    createNode('X\r\nA:1'),
    createNode('X', [], [createNode('')]),
    createNode('X', [], [createNode('VCALENDAR')]),
    createNode('X', [createProperty('BEGIN', 'VEVENT')]),
    createNode('X', [createProperty('END', 'X')]),
    createNode('X', [createProperty('A', 'a\r\nB:1')]),
  ];
  for (const node of nodes) assert.throws(() => formatTree(node), invalid);
});

test('FR-ICS-77 FR-ICS-78: the writer does not change the tree', () => {
  const text = loadFixture('prototype-sample.ics');
  const tree = parseTree(text, {}, strict);
  const copy = copyComponent(tree);
  const first = formatTree(tree);
  assert.strictEqual(formatTree(tree), first);
  assert.deepStrictEqual(copyComponent(tree), copy);
});

test('FR-ICS-34: deep trees do not overflow the stack', () => {
  let tree = createNode('X');
  for (let i = 0; i < 50000; i++) tree = createNode('X', [], [tree]);
  const text = formatTree(copyComponent(tree));
  assert.strictEqual(text.length, 50001 * 'BEGIN:X\r\nEND:X\r\n'.length);
});

test('FR-EVENT-15: copies share nothing with the source', () => {
  const property = createProperty('A', 'x', { B: ['1'] });
  const copy = copyProperty({ ...property, line: 5 });
  assert.deepStrictEqual(copy, property);
  assert.notStrictEqual(copy.params.B, property.params.B);
  const plain = copyProperty({ name: 'A', params: { B: ['1'] }, value: 'x' });
  assert.deepStrictEqual(plain, property);

  const child = { ...createNode('B', [property]), line: 2 };
  const source = { ...createNode('A', [], [child, createNode('C')]), line: 1 };
  const result = copyComponent(source);
  const expected = createNode(
    'A',
    [],
    [createNode('B', [property]), createNode('C')],
  );
  assert.deepStrictEqual(result, expected);
  result.components[0].properties[0].params.B.push('2');
  assert.deepStrictEqual(property.params.B, ['1']);
});

test('FR-ICS-83 NFR-1 NFR-2 AC-12: fixtures give equal trees', () => {
  const names = listFixtures();
  assert.ok(names.length > 0);
  for (const name of names) {
    const text = loadFixture(name);
    const tree = copyComponent(parseTree(text, {}, ignore));
    const written = formatTree(tree);
    const again = copyComponent(parseTree(written, {}, strict));
    assert.deepStrictEqual(again, tree, name);
  }
});

test('FR-ICS-66 AC-13 AC-14: fixtures with deviations of lines', () => {
  const expected = {
    'deviation-lf.ics': [['LINE_ENDING', 1]],
    'deviation-no-final-break.ics': [['LINE_ENDING', 10]],
    'deviation-long-line.ics': [['LINE_LENGTH', 8]],
    'deviation-blank-line.ics': [['BLANK_LINE', 4]],
  };
  for (const name of listFixtures()) {
    const text = loadFixture(name);
    const problems = [];
    const onProblem = ({ code, line }) => problems.push([code, line]);
    parseTree(text, {}, createReport({ onProblem }));
    assert.deepStrictEqual(problems, expected[name] || [], name);
    if (!expected[name]) continue;
    const [[code, line]] = expected[name];
    assert.throws(() => parseTree(text, {}, strict), { code, line });
  }
});

test('AC-12: the sample of the prototype', () => {
  const text = loadFixture('prototype-sample.ics');
  const { components } = parseTree(text, {}, strict);
  const [zone, first, second] = components;
  assert.deepStrictEqual(
    zone.components.map(({ name }) => name),
    ['DAYLIGHT', 'STANDARD'],
  );
  const { value } = first.properties.find(({ name }) => name === 'DESCRIPTION');
  assert.strictEqual(
    value,
    'We are having a meeting all this week at 12 pm for one hour\\, with an ' +
      'additional meeting: on the first day 2 hours long. Please: bring your ' +
      'own lunch for the 12 pm meetings.',
  );
  assert.strictEqual(second.properties.length, 6);
});

const measure = (text) => {
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const start = process.hrtime.bigint();
    try {
      parseTree(text, {}, ignore);
    } catch (error) {
      assert.strictEqual(error.name, 'CalendarError');
    }
    best = Math.min(best, Number(process.hrtime.bigint() - start));
  }
  return best;
};

test('NFR-7: reading time is not quadratic on long runs', () => {
  const size = 20000;
  const samples = [
    (count) => `A${';'.repeat(count)}`,
    (count) => `A${';B=1'.repeat(count)}:x`,
    (count) => `A;B=${'"'.repeat(count)}`,
    (count) => `A;B=${'"",'.repeat(count)}`,
    (count) => `A;B=${'^'.repeat(count)}:x`,
    (count) => `A:${'\\'.repeat(count)}`,
    (count) => `A:${' '.repeat(count)}`,
    (count) => `A:${'\r\n x'.repeat(count)}`,
    (count) => `A:1${'\r\n'.repeat(count)}`,
  ];
  for (const sample of samples) {
    const small = measure(wrap(sample(size)));
    const large = measure(wrap(sample(size * 8)));
    // Quadratic time would be 64 times longer, the rest is left for noise
    assert.ok(large < small * 32 + 5e7);
  }
});

test('component: create a property', () => {
  const empty = createProperty('UID', '1');
  assert.deepStrictEqual(
    { ...empty, params: { ...empty.params } },
    {
      name: 'UID',
      params: {},
      value: '1',
    },
  );
  const { params } = createProperty('DTSTART', '', { TZID: ['X'] });
  assert.strictEqual(Object.getPrototypeOf(params), null);
  assert.deepStrictEqual({ ...params }, { TZID: ['X'] });
});

test('component: copy params without some of them', () => {
  const source = { CN: ['A'], ROLE: ['CHAIR'] };
  const copy = copyParams(source, ['ROLE']);
  assert.strictEqual(Object.getPrototypeOf(copy), null);
  assert.deepStrictEqual({ ...copy }, { CN: ['A'] });
  assert.notStrictEqual(copy.CN, source.CN);
  assert.deepStrictEqual({ ...copyParams(source) }, source);
});

test('component: name of a zone', () => {
  const zone = (properties) => ({
    name: 'VTIMEZONE',
    properties,
    components: [],
  });
  const tzid = createProperty('TZID', 'A\\, B');
  assert.strictEqual(readZoneName(zone([tzid])), 'A, B');
  assert.strictEqual(readZoneName(zone([])), '');
});
