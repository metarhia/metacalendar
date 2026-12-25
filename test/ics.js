'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parse, serialize } = require('../lib/format/ics.js');
const { plain, failure, collect } = require('../tools/testing.js');
const { listFixtures, loadFixture } = require('../tools/testing.js');

const text = (...lines) => lines.map((line) => `${line}\r\n`).join('');

const calendar = (...lines) =>
  text(
    ...['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Example//Test//EN'],
    ...['BEGIN:VEVENT', 'UID:1', 'DTSTAMP:20260101T000000Z'],
    ...['DTSTART:20260105T090000Z', ...lines, 'END:VEVENT', 'END:VCALENDAR'],
  );

const read = (source) => collect((onProblem) => parse(source, { onProblem }));

test('AC-12 AC-49 FR-ICS-83 NFR-1 NFR-2: round trip of fixtures', () => {
  let count = 0;
  for (const name of listFixtures()) {
    if (name.startsWith('deviation-')) continue;
    count++;
    const { data, problems } = read(loadFixture(name));
    assert.deepStrictEqual(problems, [], name);
    const output = serialize(data);
    const copy = parse(output, { strict: true });
    assert.deepStrictEqual({ ...copy, zones: 0 }, { ...data, zones: 0 }, name);
    assert.strictEqual(serialize(copy), output, name);
  }
  assert.ok(count > 0);
});

test('FR-ICS-6 FR-ICS-66: each deviation is reported or thrown', () => {
  for (const name of listFixtures()) {
    if (!name.startsWith('deviation-')) continue;
    const source = loadFixture(name);
    const { problems } = read(source);
    assert.ok(problems.length > 0, name);
    const [[code, line]] = problems;
    const onProblem = () => assert.fail('must not be called');
    const strict = () => parse(source, { strict: true, onProblem });
    assert.throws(strict, failure(code, line), name);
  }
});

test('AC-13 AC-14: deviations', () => {
  const long = `X-A:${'a'.repeat(72)}`;
  const source = text(
    ...['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:x', 'BEGIN:VEVENT'],
    ...['UID:1', 'DTSTART:20260105T090000Z', 'SUMMARY:Call', long, ''],
    ...['END:VEVENT', 'END:VCALENDAR'],
  ).replace('SUMMARY:Call\r\n', 'SUMMARY:Call\n');
  const { data, problems } = read(source);
  assert.strictEqual(data.events[0].summary, 'Call');
  assert.deepStrictEqual(problems, [
    ['LINE_ENDING', 7],
    ['LINE_LENGTH', 8],
    ['BLANK_LINE', 9],
    ['MISSING_PROPERTY', 4],
  ]);
  parse(calendar(), { strict: true });
});

test('FR-ICS-5: an exception from onProblem reaches the caller', () => {
  const source = calendar('PRIORITY:high');
  const onProblem = (error) => {
    throw error;
  };
  assert.throws(() => parse(source, { onProblem }), { code: 'INVALID_VALUE' });
  const failure = new Error('Stop');
  const stop = () => {
    throw failure;
  };
  assert.throws(() => parse(source, { onProblem: stop }), failure);
});

test('AC-1 AC-2 AC-3 AC-5: values', () => {
  const [event] = parse(
    calendar(
      'URL:https://example.com:8080/a?b=1;c=2',
      'SUMMARY:Tea\\; cake\\, jam\\nBring C:\\\\cups',
      'ATTENDEE;CN="Smith: QA; Team";RSVP=TRUE:mailto:smith@example.com',
    ),
    { strict: true },
  ).events;
  assert.strictEqual(event.url, 'https://example.com:8080/a?b=1;c=2');
  assert.strictEqual(event.summary, 'Tea; cake, jam\nBring C:\\cups');
  assert.deepStrictEqual(event.attendees, [
    {
      address: 'mailto:smith@example.com',
      name: 'Smith: QA; Team',
      rsvp: true,
    },
  ]);
  const source = calendar().replace(
    'DTSTART:20260105T090000Z',
    'dtstart;value=date:20260105',
  );
  const { start } = parse(source, { strict: true }).events[0];
  assert.deepStrictEqual(start, {
    kind: 'date',
    value: '2026-01-05',
    zone: '',
  });
});

test('AC-10 AC-11: unknown data is written back', () => {
  const lines = [
    'X-VENDOR-ID;X-KIND=a,b:raw\\,text',
    'SUMMARY;LANGUAGE=en;X-A=1:Call',
  ];
  const data = parse(calendar(...lines), { strict: true });
  const output = serialize(data);
  for (const line of lines) assert.ok(output.includes(`\r\n${line}\r\n`));
  assert.deepStrictEqual(parse(output, { strict: true }), data);
});

test('AC-51: limits', () => {
  const code = 'LIMIT_EXCEEDED';
  const source = calendar();
  const check = (limits) => () => parse(source, { limits });
  assert.throws(check({ length: source.length - 1 }), { code });
  assert.throws(check({ components: 1 }), { code });
  assert.throws(check({ depth: 1 }), { code });
  check({ length: source.length, components: 2, depth: 2 })();
});

test('AC-53 NFR-9: errors have a line and no values', () => {
  const source = calendar().replace(
    'DTSTART:20260105T090000Z',
    'DTSTART:secret-value',
  );
  const check = (error) => {
    assert.strictEqual(error.code, 'INVALID_VALUE');
    assert.strictEqual(error.line, 7);
    assert.ok(!`${error.message}${error.stack}`.includes('secret'));
    assert.strictEqual(error.cause, undefined);
    return true;
  };
  assert.throws(() => parse(source), check);
});

test('FR-ICS-77 FR-ICS-78 FR-ZONE-38: writing changes nothing', () => {
  const source = calendar('DTEND;TZID=Europe/Kyiv:20260105T200000');
  const data = parse(source, { strict: true });
  const before = plain(data);
  assert.strictEqual(serialize(data), serialize(data));
  assert.deepStrictEqual(plain(data), before);
  assert.ok(!('zones' in data));
});

test('FR-JSON example: the event is written as the specification shows', () => {
  const file = path.join(__dirname, '../specs/features/json.md');
  const page = fs.readFileSync(file, 'utf8');
  const { version, ...data } = JSON.parse(
    page.split('```json\n')[1].split('```')[0],
  );
  const expected = page.split('```text\n')[1].split('```')[0];
  assert.strictEqual(version, 1);
  const output = serialize(data).replace(/\r\n/g, '\n');
  assert.ok(output.includes(expected));
  assert.deepStrictEqual(plain(parse(serialize(data))).events, data.events);
});

test('FR-ICS-5: an event is read at its END', () => {
  const source = calendar('PRIORITY:x');
  const text = source.replace('END:VCALENDAR', 'X-A:1\nEND:VCALENDAR');
  const { problems } = read(text);
  assert.deepStrictEqual(problems, [
    ['INVALID_VALUE', 8],
    ['LINE_ENDING', 10],
  ]);
  const check = () => parse(text, { strict: true });
  assert.throws(check, failure('INVALID_VALUE', 8));
});
