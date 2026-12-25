'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const metacalendar = require('..');

const { Calendar, CalendarEvent, CalendarError } = metacalendar;
const { parser, serializer } = metacalendar;

const NEW_YORK = 'America/New_York';
const ORGANIZER = 'mailto:marcus@metarhia.com';
const LUCIUS = 'mailto:lucius@metarhia.com';
const FAUSTINA = 'mailto:faustina@metarhia.com';

const lines = (...items) => items.map((item) => `${item}\r\n`).join('');

const HEAD = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN'];
const BASE = ['UID:1', 'DTSTAMP:20260101T000000Z'];
const START = 'DTSTART:20260105T090000Z';

const wrap = (...items) => lines(...HEAD, ...items, 'END:VCALENDAR');
const wrapEvent = (...items) =>
  wrap('BEGIN:VEVENT', ...BASE, ...items, 'END:VEVENT');
const readEvent = (...items) =>
  Calendar.fromICS(wrapEvent(START, ...items), { strict: true }).events[0];

const utc = (value) => ({ kind: 'utc', value, zone: 'UTC' });
const zoned = (value, zone = NEW_YORK) => ({ kind: 'zoned', value, zone });
const day = (value) => ({ kind: 'date', value, zone: '' });
const stamp = utc('2026-01-01T00:00:00');

const throwsCode = (fn, code) =>
  assert.throws(fn, (error) => {
    assert.ok(error instanceof CalendarError, String(error));
    assert.strictEqual(error.code, code);
    return true;
  });

const codesOf = (text) => {
  const codes = [];
  const onProblem = ({ code }) => codes.push(code);
  const calendar = Calendar.fromICS(text, { onProblem });
  return { calendar, codes };
};

const iso = (date) => date.toISOString().replace('.000Z', 'Z');
const window = (from, to, options = {}) => ({
  from: new Date(from),
  to: new Date(to),
  ...options,
});
const startsOf = (source, query) =>
  [...source.occurrences(query)].map(({ startsAt }) => iso(startsAt));

const FIXTURES = path.join(__dirname, 'fixtures');
const fixtures = fs
  .readdirSync(FIXTURES)
  .map((name) => [name, fs.readFileSync(path.join(FIXTURES, name), 'utf8')]);

const isWritable = (calendar) => {
  try {
    calendar.toICS();
    return true;
  } catch (error) {
    assert.ok(error instanceof CalendarError);
    return false;
  }
};

const withoutAdded = (calendar, source) => {
  const data = calendar.toJSON();
  if (!source.zones) delete data.zones;
  if (!source.product) delete data.product;
  return data;
};

test('AC-1: colon and semicolon in URL', () => {
  const event = readEvent('URL:https://example.com:8080/a?b=1;c=2');
  assert.strictEqual(event.url, 'https://example.com:8080/a?b=1;c=2');
});

test('AC-2: escapes in text', () => {
  const expected = 'Tea; cake, jam\nBring C:\\cups';
  for (const feed of ['\\n', '\\N']) {
    const raw = `SUMMARY:Tea\\; cake\\, jam${feed}Bring C:\\\\cups`;
    assert.strictEqual(readEvent(raw).summary, expected);
  }
});

test('AC-3: quoted parameter', () => {
  const event = readEvent(
    'ATTENDEE;CN="Smith: QA; Team";RSVP=TRUE:mailto:smith@example.com',
  );
  const address = 'mailto:smith@example.com';
  const attendee = { address, name: 'Smith: QA; Team', rsvp: true };
  assert.deepStrictEqual(event.toJSON().attendees, [attendee]);
});

test('AC-4: unfolding keeps spaces', () => {
  const first = readEvent('DESCRIPTION:one ', ' two');
  assert.strictEqual(first.description, 'one two');
  const second = readEvent('DESCRIPTION:on', ' e');
  assert.strictEqual(second.description, 'one');
});

test('AC-5: names and types without case', () => {
  const text = wrapEvent('dtstart;value=date:20260105');
  const [event] = Calendar.fromICS(text).events;
  assert.deepStrictEqual(event.start, day('2026-01-05'));
});

const LONG_TEXT = 'Привет  мир 🎉 '.repeat(20);

test('AC-6: folding by octets', () => {
  assert.ok(LONG_TEXT.match(/\p{Script=Cyrillic}/gu).length >= 180);
  const start = utc('2026-01-05T09:00:00');
  const data = { uid: '1', stamp, start, description: LONG_TEXT };
  const text = new CalendarEvent(data).toICS();
  assert.ok(text.endsWith('\r\n'));
  const physical = text.split('\r\n');
  assert.ok(physical.every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(physical.every((line) => !/[\r\n]/.test(line)));
  const buffer = Buffer.from(text);
  for (const line of physical) {
    assert.ok(!line.includes('\uFFFD') && line.isWellFormed?.() !== false);
  }
  assert.strictEqual(buffer.toString(), text);
});

test('AC-7: own output is readable', () => {
  const start = utc('2026-01-05T09:00:00');
  const base = { uid: '1', stamp, start };
  const values = [';', ',', '\\', ':', '\n', 'a\\nb;c,d:e\nf'];
  const events = [
    { ...base, description: LONG_TEXT },
    ...values.map((summary) => ({ ...base, summary })),
    { ...base, attendees: [{ address: LUCIUS, name: 'Verus: L; M, N' }] },
  ];
  for (const data of events) {
    const text = new CalendarEvent(data).toICS();
    const copy = CalendarEvent.fromICS(text, { strict: true });
    assert.deepStrictEqual(copy.toJSON(), data);
  }
});

test('AC-8: writer refuses an event without DTSTAMP', () => {
  const text = wrap('BEGIN:VEVENT', 'UID:1', START, 'END:VEVENT');
  const calendar = Calendar.fromICS(text);
  throwsCode(() => calendar.toICS(), 'MISSING_PROPERTY');
});

test('AC-9: repeated properties', () => {
  const event = readEvent(
    `ATTENDEE:${ORGANIZER}`,
    `ATTENDEE:${LUCIUS}`,
    `ATTENDEE:${FAUSTINA}`,
    'EXDATE:20260106T090000Z',
    'EXDATE:20260107T090000Z,20260108T090000Z',
  );
  const addresses = event.attendees.map(({ address }) => address);
  assert.deepStrictEqual(addresses, [ORGANIZER, LUCIUS, FAUSTINA]);
  const values = event.exclude.map(({ value }) => value.slice(0, 10));
  assert.deepStrictEqual(values, ['2026-01-06', '2026-01-07', '2026-01-08']);
});

test('AC-10: vendor property', () => {
  const event = readEvent('X-VENDOR-ID;X-KIND=a,b:raw\\,text');
  const [property] = event.extra;
  assert.strictEqual(event.extra.length, 1);
  assert.strictEqual(property.name, 'X-VENDOR-ID');
  assert.deepStrictEqual({ ...property.params }, { 'X-KIND': ['a', 'b'] });
  assert.strictEqual(property.value, 'raw\\,text');
  const copy = CalendarEvent.fromICS(event.toICS());
  assert.deepStrictEqual(copy.extra, event.extra);
});

test('AC-11: unknown parameters', () => {
  const event = readEvent('SUMMARY;LANGUAGE=en;X-A=1:Call');
  const expected = { LANGUAGE: ['en'], 'X-A': ['1'] };
  assert.deepStrictEqual({ ...event.params.SUMMARY }, expected);
  assert.ok(event.toICS().includes('SUMMARY;LANGUAGE=en;X-A=1:Call\r\n'));
});

test('AC-12: round trip of the prototype sample and a to-do', () => {
  const sample = fs.readFileSync(
    path.join(FIXTURES, 'prototype-sample.ics'),
    'utf8',
  );
  const todo = wrap(
    'BEGIN:VTODO',
    ...BASE,
    'SUMMARY:Buy\\, cook',
    'BEGIN:VALARM',
    'ACTION:AUDIO',
    'TRIGGER:-PT5M',
    'END:VALARM',
    'END:VTODO',
  );
  for (const text of [sample, todo]) {
    const source = Calendar.fromICS(text);
    const copy = Calendar.fromICS(source.toICS());
    assert.deepStrictEqual(
      withoutAdded(copy, source.toJSON()),
      source.toJSON(),
    );
  }
});

const DEVIATIONS = [
  ['LINE_ENDING', wrapEvent(START, 'SUMMARY:a').replace(':a\r\n', ':a\n')],
  ['LINE_LENGTH', wrapEvent(START, `SUMMARY:${'a'.repeat(68)}`)],
  ['BLANK_LINE', wrapEvent(START, '')],
  [
    'MISSING_PROPERTY',
    wrap('BEGIN:VEVENT', 'UID:1', 'DTSTART:20260105T090000Z', 'END:VEVENT'),
  ],
];

test('AC-13: tolerant reader reports deviations', () => {
  const text = wrap(
    'BEGIN:VEVENT',
    'UID:1',
    START,
    'LOCATION:here',
    `SUMMARY:${'a'.repeat(68)}`,
    '',
    'END:VEVENT',
  ).replace('here\r\n', 'here\n');
  const { calendar, codes } = codesOf(text);
  assert.ok(calendar instanceof Calendar);
  const expected = DEVIATIONS.map(([code]) => code);
  assert.deepStrictEqual([...codes].sort(), [...expected].sort());
});

test('AC-14: strict reader', () => {
  for (const [code, text] of DEVIATIONS) {
    throwsCode(() => Calendar.fromICS(text, { strict: true }), code);
  }
  assert.strictEqual(readEvent().uid, '1');
});

test('AC-15: broken structure', () => {
  const cases = [
    ['INVALID_LINE', wrapEvent(START, 'SUMMARY')],
    ['UNBALANCED', wrap('END:VEVENT')],
    ['MISSING_PROPERTY', wrap('BEGIN:VEVENT', BASE[1], START, 'END:VEVENT')],
  ];
  for (const [code, text] of cases) {
    throwsCode(() => Calendar.fromICS(text), code);
  }
});

test('AC-55: duplicate property', () => {
  const text = wrapEvent(START, 'SUMMARY:One', 'SUMMARY:Two');
  const { calendar, codes } = codesOf(text);
  assert.strictEqual(calendar.events[0].summary, 'One');
  assert.deepStrictEqual(codes, ['DUPLICATE_PROPERTY']);
  throwsCode(
    () => Calendar.fromICS(text, { strict: true }),
    'DUPLICATE_PROPERTY',
  );
});

test('AC-56: other deviations', () => {
  const plain = wrapEvent(START);
  const cases = [
    ['MISSING_PROPERTY', plain.replace('VERSION:2.0\r\n', '')],
    ['MISSING_PROPERTY', plain.replace('PRODID:-//Test//EN\r\n', '')],
    ['INVALID_VALUE', wrapEvent(START, 'SUMMARY:a\\xb')],
    [
      'INVALID_VALUE',
      wrapEvent('DTSTART;VALUE=DATE;TZID=Europe/Kyiv:20260105'),
    ],
    ['INVALID_VALUE', wrapEvent(START, 'DTEND:20260105T090000Z')],
  ];
  for (const [code, text] of cases) {
    const { calendar, codes } = codesOf(text);
    assert.strictEqual(calendar.events.length, 1);
    assert.deepStrictEqual(codes, [code]);
  }
});

test('AC-57: invalid dates of a recurrence', () => {
  for (const name of ['EXDATE', 'RDATE']) {
    const text = wrapEvent(START, `${name}:tomorrow`);
    throwsCode(() => Calendar.fromICS(text), 'INVALID_VALUE');
  }
});

test('AC-58: EXDATE with an unknown parameter', () => {
  const event = readEvent(
    'RRULE:FREQ=DAILY;COUNT=3',
    'EXDATE;X-A=1:20260106T090000Z',
  );
  assert.strictEqual(event.exclude, undefined);
  assert.deepStrictEqual({ ...event.extra[0].params }, { 'X-A': ['1'] });
  const starts = startsOf(event, window('2026-01-01', '2026-02-01'));
  assert.deepStrictEqual(starts, [
    '2026-01-05T09:00:00Z',
    '2026-01-07T09:00:00Z',
  ]);
  const copy = CalendarEvent.fromICS(event.toICS());
  assert.deepStrictEqual(copy.toJSON(), event.toJSON());
});

test('AC-16: event from data', () => {
  const start = zoned('2026-01-05T09:00:00');
  const data = { uid: '1', start, summary: 'Call' };
  const event = new CalendarEvent(data);
  assert.deepStrictEqual({ ...event }, data);
  throwsCode(
    () => new CalendarEvent({ start, summary: 'Call' }),
    'MISSING_PROPERTY',
  );
});

test('AC-17: invalid data', () => {
  const start = utc('2026-01-05T09:00:00');
  const end = utc('2026-01-05T10:00:00');
  const both = { uid: '1', start, end, duration: 'PT1H' };
  throwsCode(() => new CalendarEvent(both), 'INVALID_VALUE');
  const wrong = { uid: '1', start: utc('2026-02-30T09:00:00') };
  throwsCode(() => new CalendarEvent(wrong), 'INVALID_VALUE');
});

test('AC-18: count of events', () => {
  const event = ['BEGIN:VEVENT', ...BASE, START, 'END:VEVENT'];
  const second = ['BEGIN:VEVENT', 'UID:2', BASE[1], START, 'END:VEVENT'];
  const todo = ['BEGIN:VTODO', ...BASE, 'END:VTODO'];
  const cases = [
    [2, wrap(...event, ...second)],
    [0, wrap(...todo)],
  ];
  for (const [count, text] of cases) {
    throwsCode(() => CalendarEvent.fromICS(text), 'EVENT_COUNT');
    assert.strictEqual(Calendar.fromICS(text).events.length, count);
  }
});

test('AC-19: alarm', () => {
  const event = readEvent(
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER;RELATED=END:-PT15M',
    'DESCRIPTION:Soon',
    'REPEAT:2',
    'DURATION:PT5M',
    'END:VALARM',
  );
  const [{ extra, ...alarm }] = event.alarms;
  assert.deepStrictEqual(alarm, {
    action: 'DISPLAY',
    trigger: '-PT15M',
    related: 'END',
    description: 'Soon',
  });
  const names = extra.map(({ name }) => name);
  assert.deepStrictEqual(names, ['REPEAT', 'DURATION']);
  const copy = CalendarEvent.fromICS(event.toICS());
  assert.deepStrictEqual(copy.alarms, event.alarms);
});

test('AC-59: event without DTSTART', () => {
  const event = ['BEGIN:VEVENT', ...BASE, 'END:VEVENT'];
  for (const method of ['REPLY', 'CANCEL']) {
    const text = wrap(`METHOD:${method}`, ...event);
    assert.strictEqual(Calendar.fromICS(text).events[0].start, undefined);
  }
  for (const text of [wrap('METHOD:REQUEST', ...event), wrap(...event)]) {
    throwsCode(() => Calendar.fromICS(text), 'MISSING_PROPERTY');
  }
});

test('AC-60: data without start', () => {
  const event = new CalendarEvent({ uid: '1', stamp });
  const query = window('2026-01-01', '2026-02-01');
  throwsCode(() => event.toICS(), 'MISSING_PROPERTY');
  throwsCode(() => [...event.occurrences(query)], 'MISSING_PROPERTY');
  const events = [event.toJSON()];
  throwsCode(() => new Calendar({ events }), 'MISSING_PROPERTY');
});

test('AC-20: JSON of one event', () => {
  const event = readEvent(
    'SUMMARY;LANGUAGE=en:Call',
    'RRULE:FREQ=WEEKLY;BYDAY=MO',
    `ATTENDEE;CN=Lucius;CUTYPE=INDIVIDUAL:${LUCIUS}`,
    'X-A:1',
  );
  assert.strictEqual(typeof event.toJSON(), 'object');
  const copy = CalendarEvent.fromJSON(JSON.stringify(event));
  assert.deepStrictEqual(copy.toJSON(), event.toJSON());
});

test('AC-21 AC-23 AC-24: fixtures through every format', () => {
  let count = 0;
  for (const [name, text] of fixtures) {
    const calendar = parser.ics(text);
    if (!isWritable(calendar)) continue;
    count++;
    const source = calendar.toJSON();
    for (const format of ['ics', 'json', 'jcal']) {
      const output = serializer[format](calendar);
      if (format === 'jcal') {
        assert.strictEqual(JSON.parse(output)[0], 'vcalendar');
      }
      const copy = parser[format](output);
      assert.ok(copy instanceof Calendar);
      const data = withoutAdded(copy, source);
      assert.deepStrictEqual(data, source, `${name} ${format}`);
    }
    const viaJSON = parser.json(serializer.json(calendar)).toICS();
    assert.strictEqual(viaJSON, calendar.toICS(), name);
  }
  assert.ok(count >= 15, `Only ${count} fixtures are writable`);
});

test('AC-22: wrong JSON', () => {
  for (const text of ['{', '[]', '{"version":2}']) {
    throwsCode(() => Calendar.fromJSON(text), 'INVALID_FORMAT');
  }
});

const JANUARY = zoned('2026-01-05T09:00:00');
const JULY = zoned('2026-07-06T09:00:00');

test('AC-25 AC-26: instants by Intl', () => {
  const calendar = new Calendar();
  const cases = [
    [JANUARY, '2026-01-05T14:00:00Z'],
    [JULY, '2026-07-06T13:00:00Z'],
    [zoned('2026-03-08T02:30:00'), '2026-03-08T07:30:00Z'],
    [zoned('2026-11-01T01:30:00'), '2026-11-01T05:30:00Z'],
  ];
  for (const [time, expected] of cases) {
    assert.strictEqual(iso(calendar.toInstant(time)), expected);
  }
});

const zoneLines = (name, offset) => [
  'BEGIN:VTIMEZONE',
  `TZID:${name}`,
  'BEGIN:STANDARD',
  'DTSTART:19700101T000000',
  `TZOFFSETFROM:${offset}`,
  `TZOFFSETTO:${offset}`,
  'END:STANDARD',
  'END:VTIMEZONE',
];

test('AC-27 AC-28: VTIMEZONE of the calendar', () => {
  const office = Calendar.fromICS(wrap(...zoneLines('Office', '+0330')));
  const time = zoned('2026-01-05T09:00:00', 'Office');
  assert.strictEqual(iso(office.toInstant(time)), '2026-01-05T05:30:00Z');
  const other = Calendar.fromICS(wrap(...zoneLines(NEW_YORK, '+0500')));
  assert.strictEqual(iso(other.toInstant(JANUARY)), '2026-01-05T04:00:00Z');
  const system = other.toInstant(JANUARY, { zones: 'system' });
  assert.strictEqual(iso(system), '2026-01-05T14:00:00Z');
});

const NOWHERE = 'DTSTART;TZID=Nowhere:20260105T090000';

test('AC-29 AC-61: unknown zone', () => {
  const nowhere = Calendar.fromICS(wrapEvent(NOWHERE));
  const floating = Calendar.fromICS(wrapEvent('DTSTART:20260105T090000'));
  const [first] = nowhere.events;
  const [second] = floating.events;
  throwsCode(() => nowhere.toInstant(first.start), 'UNKNOWN_ZONE');
  throwsCode(() => floating.toInstant(second.start), 'ZONE_REQUIRED');
  throwsCode(() => serializer.ics(nowhere), 'UNKNOWN_ZONE');
  throwsCode(() => serializer.jcal(nowhere), 'UNKNOWN_ZONE');
  assert.ok(serializer.json(nowhere).includes('Nowhere'));
  const { zones } = Calendar.fromICS(wrap(...zoneLines('Nowhere', '+0100')));
  const defined = new Calendar({ ...nowhere.toJSON(), zones });
  assert.ok(serializer.ics(defined).includes('TZID:Nowhere'));
  assert.ok(serializer.jcal(defined).includes('Nowhere'));
});

test('AC-30: writer adds VTIMEZONE', () => {
  const events = [{ uid: '1', stamp, start: JANUARY }];
  const text = new Calendar({ events }).toICS();
  assert.strictEqual(text.split('BEGIN:VTIMEZONE').length, 2);
  assert.ok(text.includes(`TZID:${NEW_YORK}\r\n`));
  const copy = Calendar.fromICS(text, { strict: true });
  assert.strictEqual(copy.zones.length, 1);
  assert.strictEqual(iso(copy.toInstant(JANUARY)), '2026-01-05T14:00:00Z');
  assert.strictEqual(iso(copy.toInstant(JULY)), '2026-07-06T13:00:00Z');
});

test('AC-31: weekly rule keeps the local time', () => {
  const start = zoned('2026-03-02T09:00:00');
  const event = new CalendarEvent({
    uid: '1',
    start,
    rule: { freq: 'WEEKLY' },
  });
  const query = window('2026-03-01T00:00:00Z', '2026-03-15T00:00:00Z');
  const expected = ['2026-03-02T14:00:00Z', '2026-03-09T13:00:00Z'];
  assert.deepStrictEqual(startsOf(event, query), expected);
});

test('AC-32: day 31 of a month', () => {
  const rule = { freq: 'MONTHLY', byMonthDay: [31] };
  const start = day('2026-01-31');
  const event = new CalendarEvent({ uid: '1', start, rule });
  const query = window('2026-01-01', '2027-01-01', { zone: 'UTC' });
  const months = startsOf(event, query).map((value) => value.slice(5, 7));
  assert.deepStrictEqual(months, ['01', '03', '05', '07', '08', '10', '12']);
});

test('AC-33: half-open window', () => {
  const event = readEvent('DTEND:20260105T100000Z');
  const cases = [
    ['2026-01-05T10:00:00Z', '2026-01-05T12:00:00Z', 0],
    ['2026-01-05T08:00:00Z', '2026-01-05T09:00:00Z', 0],
    ['2026-01-05T09:59:00Z', '2026-01-05T10:30:00Z', 1],
  ];
  for (const [from, to, count] of cases) {
    assert.strictEqual(startsOf(event, window(from, to)).length, count);
  }
});

test('AC-34: all-day event', () => {
  const event = new CalendarEvent({ uid: '1', start: day('2026-01-05') });
  const query = window('2026-01-01', '2026-02-01', { zone: NEW_YORK });
  const [{ startsAt, endsAt }] = event.occurrences(query);
  assert.strictEqual(iso(startsAt), '2026-01-05T05:00:00Z');
  assert.strictEqual(iso(endsAt), '2026-01-06T05:00:00Z');
  const bad = window('2026-01-01', '2026-02-01');
  throwsCode(() => [...event.occurrences(bad)], 'ZONE_REQUIRED');
});

const MONTH = window('2026-01-01', '2026-02-01');

test('AC-35: excluded date', () => {
  const event = readEvent(
    'RRULE:FREQ=DAILY;COUNT=5',
    'EXDATE:20260106T090000Z',
  );
  const starts = startsOf(event, MONTH);
  assert.strictEqual(starts.length, 4);
  assert.strictEqual(starts[3], '2026-01-09T09:00:00Z');
});

const DAILY = [
  'BEGIN:VEVENT',
  ...BASE,
  'DTSTART:20260105T120000Z',
  'RRULE:FREQ=DAILY;COUNT=5',
  'END:VEVENT',
];
const CHANGED = [
  'BEGIN:VEVENT',
  ...BASE,
  'RECURRENCE-ID:20260107T120000Z',
  'DTSTART:20260107T140000Z',
  'END:VEVENT',
];
const SINGLE = [
  'BEGIN:VEVENT',
  'UID:single',
  BASE[1],
  'DTSTART:20260120T120000Z',
  'END:VEVENT',
];

test('AC-36 AC-63: changed instance', () => {
  const calendar = Calendar.fromICS(wrap(...DAILY, ...CHANGED, ...SINGLE));
  const items = [...calendar.occurrences(MONTH)];
  assert.strictEqual(items.length, 6);
  const [, , third, , , single] = items;
  assert.strictEqual(iso(third.startsAt), '2026-01-07T14:00:00Z');
  assert.strictEqual(third.event, calendar.events[1]);
  assert.strictEqual(items[0].event, calendar.events[0]);
  assert.deepStrictEqual(third.recurrenceId, utc('2026-01-07T12:00:00'));
  assert.ok(!('recurrenceId' in single));
});

test('AC-37 AC-38: end of a query', () => {
  const endless = readEvent('RRULE:FREQ=DAILY');
  const query = window('2026-01-01', '2026-04-11', { steps: 10 });
  throwsCode(() => [...endless.occurrences(query)], 'LIMIT_EXCEEDED');
  const start = utc('2026-01-05T09:00:00');
  const rule = { freq: 'MONTHLY', byMonthDay: [30], byMonth: [2] };
  const never = new CalendarEvent({ uid: '1', start, rule });
  const later = window('2027-01-01', '2028-01-01');
  assert.deepStrictEqual(startsOf(never, later), []);
});

test('AC-62: added period', () => {
  const event = readEvent(
    'DURATION:PT1H',
    'RDATE;VALUE=PERIOD:20260106T150000Z/PT2H',
  );
  const period = { start: utc('2026-01-06T15:00:00'), duration: 'PT2H' };
  assert.deepStrictEqual(event.include, [period]);
  const [, second] = event.occurrences(MONTH);
  assert.strictEqual(iso(second.startsAt), '2026-01-06T15:00:00Z');
  assert.strictEqual(iso(second.endsAt), '2026-01-06T17:00:00Z');
  const copy = CalendarEvent.fromICS(event.toICS());
  assert.deepStrictEqual(copy.toJSON(), event.toJSON());
});

test('AC-64: steps are shared by a query', () => {
  const start = utc('2026-01-05T09:00:00');
  const rule = { freq: 'DAILY' };
  const events = ['1', '2', '3', '4', '5'].map((uid) => ({ uid, start, rule }));
  const query = window('2026-01-05', '2026-01-15', { steps: 30 });
  const all = new Calendar({ events });
  throwsCode(() => [...all.occurrences(query)], 'LIMIT_EXCEEDED');
  const one = new Calendar({ events: events.slice(0, 1) });
  assert.strictEqual(startsOf(one, query).length, 10);
});

const createMeeting = (fields = {}) => {
  const event = {
    uid: 'meeting',
    start: utc('2026-01-05T09:00:00'),
    duration: 'PT1H',
    stamp,
    sequence: 1,
    organizer: { address: ORGANIZER },
    attendees: [
      { address: LUCIUS, status: 'NEEDS-ACTION' },
      { address: FAUSTINA, status: 'NEEDS-ACTION' },
    ],
    ...fields,
  };
  return new Calendar({ events: [event] });
};

const send = (message) => Calendar.fromICS(message.toICS(), { strict: true });
const statusesOf = ({ attendees }) => attendees.map(({ status }) => status);

test('AC-39 AC-40: request', () => {
  const calendar = createMeeting();
  const before = JSON.stringify(calendar);
  const text = calendar.request('meeting').toICS();
  assert.ok(text.includes('METHOD:REQUEST\r\n'));
  assert.strictEqual(text.split('\r\nORGANIZER').length, 2);
  assert.strictEqual(text.split('\r\nATTENDEE').length, 3);
  assert.strictEqual(JSON.stringify(calendar), before);
  const { organizer, ...data } = createMeeting().events[0].toJSON();
  assert.ok(organizer);
  const alone = new Calendar({ events: [data] });
  throwsCode(() => alone.request('meeting'), 'MISSING_PROPERTY');
});

test('AC-41 AC-42 AC-43: reply', () => {
  const calendar = createMeeting();
  const received = send(calendar.request('meeting'));
  const reply = received.reply('meeting', LUCIUS, 'ACCEPTED');
  const [event] = reply.events;
  assert.strictEqual(reply.method, 'REPLY');
  assert.strictEqual(event.uid, 'meeting');
  assert.strictEqual(event.sequence, received.events[0].sequence);
  assert.strictEqual(event.organizer.address, ORGANIZER);
  assert.strictEqual(event.attendees.length, 1);
  assert.strictEqual(event.attendees[0].address, LUCIUS);
  assert.strictEqual(event.attendees[0].status, 'ACCEPTED');
  const stranger = 'mailto:nobody@metarhia.com';
  throwsCode(
    () => received.reply('meeting', stranger, 'ACCEPTED'),
    'NOT_PARTICIPANT',
  );
  throwsCode(() => received.reply('x', LUCIUS, 'ACCEPTED'), 'UNKNOWN_UID');
  const before = JSON.stringify(calendar);
  const updated = calendar.apply(send(reply));
  const statuses = statusesOf(updated.events[0]);
  assert.deepStrictEqual(statuses, ['ACCEPTED', 'NEEDS-ACTION']);
  assert.strictEqual(JSON.stringify(calendar), before);
});

test('AC-44 AC-46: stale and unsupported messages', () => {
  const calendar = createMeeting({ sequence: 2 });
  const stale = createMeeting().request('meeting');
  assert.strictEqual(calendar.apply(stale), calendar);
  const data = createMeeting().toJSON();
  const counter = new Calendar({ ...data, method: 'COUNTER' });
  throwsCode(() => calendar.apply(counter), 'UNSUPPORTED_METHOD');
});

test('AC-45: cancel an event', () => {
  const calendar = createMeeting();
  const received = send(calendar.request('meeting'));
  const message = calendar.cancel('meeting');
  assert.strictEqual(message.method, 'CANCEL');
  assert.strictEqual(message.events[0].sequence, 2);
  assert.strictEqual(message.events[0].status, 'CANCELLED');
  const result = new Calendar().apply(received).apply(send(message));
  assert.strictEqual(result.events[0].status, 'CANCELLED');
});

test('AC-65 AC-66: reply for one instance', () => {
  const calendar = createMeeting({ rule: { freq: 'WEEKLY' } });
  const received = send(calendar.request('meeting'));
  const recurrenceId = utc('2026-01-12T09:00:00');
  const options = { recurrenceId, comment: 'Ill' };
  const reply = received.reply('meeting', LUCIUS, 'DECLINED', options);
  assert.strictEqual(reply.events.length, 1);
  assert.deepStrictEqual(reply.events[0].recurrenceId, recurrenceId);
  assert.deepStrictEqual(statusesOf(reply.events[0]), ['DECLINED']);
  assert.ok(reply.toICS().includes('COMMENT:Ill\r\n'));
  const updated = calendar.apply(send(reply));
  const items = [...updated.occurrences(MONTH)];
  const [first, second, third] = items.map(({ event }) => statusesOf(event));
  assert.deepStrictEqual(first, ['NEEDS-ACTION', 'NEEDS-ACTION']);
  assert.deepStrictEqual(second, ['DECLINED', 'NEEDS-ACTION']);
  assert.deepStrictEqual(third, first);
});

test('AC-67: cancel one instance', () => {
  const calendar = createMeeting({ rule: { freq: 'WEEKLY', count: 4 } });
  const received = send(calendar.request('meeting'));
  const recurrenceId = utc('2026-01-12T09:00:00');
  const message = calendar.cancel('meeting', { recurrenceId });
  assert.deepStrictEqual(message.events[0].recurrenceId, recurrenceId);
  const result = new Calendar().apply(received).apply(send(message));
  const days = startsOf(result, MONTH).map((value) => value.slice(8, 10));
  assert.deepStrictEqual(days, ['05', '19', '26']);
});

test('AC-68: uninvite one attendee', () => {
  const calendar = createMeeting();
  const received = send(calendar.request('meeting'));
  const message = calendar.cancel('meeting', { attendees: [LUCIUS] });
  const listed = message.events[0].attendees.map(({ address }) => address);
  assert.deepStrictEqual(listed, [LUCIUS]);
  const [event] = received.apply(send(message)).events;
  const rest = event.attendees.map(({ address }) => address);
  assert.deepStrictEqual(rest, [FAUSTINA]);
  assert.notStrictEqual(event.status, 'CANCELLED');
});

const createEvent = (uid, from, to, fields = {}) => ({
  uid,
  start: utc(from),
  end: utc(to),
  stamp,
  ...fields,
});
const OVERLAP = [
  createEvent('1', '2026-01-05T09:00:00', '2026-01-05T10:00:00'),
  createEvent('2', '2026-01-05T09:30:00', '2026-01-05T11:00:00'),
];
const STATES = [
  createEvent('3', '2026-01-06T09:00:00', '2026-01-06T10:00:00', {
    transparent: true,
  }),
  createEvent('4', '2026-01-06T11:00:00', '2026-01-06T12:00:00', {
    status: 'CANCELLED',
  }),
  createEvent('5', '2026-01-06T13:00:00', '2026-01-06T14:00:00', {
    status: 'TENTATIVE',
  }),
];
const BUSY = {
  type: 'BUSY',
  startsAt: new Date('2026-01-05T09:00:00Z'),
  endsAt: new Date('2026-01-05T11:00:00Z'),
};
const TENTATIVE = {
  type: 'BUSY-TENTATIVE',
  startsAt: new Date('2026-01-06T13:00:00Z'),
  endsAt: new Date('2026-01-06T14:00:00Z'),
};

test('AC-47 AC-48: free/busy', () => {
  const first = new Calendar({ events: OVERLAP });
  assert.deepStrictEqual(first.freeBusy(MONTH), [BUSY]);
  const second = new Calendar({ events: STATES });
  assert.deepStrictEqual(second.freeBusy(MONTH), [TENTATIVE]);
});

test('AC-49 AC-50: VFREEBUSY', () => {
  const text = wrap(
    'BEGIN:VFREEBUSY',
    ...BASE,
    'FREEBUSY;FBTYPE=BUSY:20260105T090000Z/PT1H',
    'FREEBUSY;FBTYPE=BUSY-TENTATIVE:20260106T090000Z/20260106T100000Z',
    'END:VFREEBUSY',
  );
  const source = Calendar.fromICS(text, { strict: true });
  const copy = Calendar.fromICS(source.toICS());
  assert.deepStrictEqual(copy.toJSON(), source.toJSON());
  const calendar = new Calendar({ events: [...OVERLAP, ...STATES] });
  const before = JSON.stringify(calendar);
  const output = calendar.toFreeBusy('busy', MONTH).toICS();
  assert.strictEqual(output.split('BEGIN:VFREEBUSY').length, 2);
  assert.ok(!output.includes('VEVENT'));
  const unfolded = output.replaceAll('\r\n ', '');
  const busy = '20260105T090000Z/20260105T110000Z';
  const tentative = '20260106T130000Z/20260106T140000Z';
  assert.match(unfolded, new RegExp(`FREEBUSY(;FBTYPE=BUSY)?:${busy}`));
  const line = `FREEBUSY;FBTYPE=BUSY-TENTATIVE:${tentative}`;
  assert.ok(unfolded.includes(line));
  assert.strictEqual(JSON.stringify(calendar), before);
});

test('AC-69: free/busy of one attendee', () => {
  const attendees = [{ address: LUCIUS, status: 'DECLINED' }];
  const events = [
    createEvent('1', '2026-01-05T09:00:00', '2026-01-05T11:00:00'),
    createEvent('2', '2026-01-07T09:00:00', '2026-01-07T11:00:00', {
      attendees,
    }),
  ];
  const calendar = new Calendar({ events });
  const query = { ...MONTH, address: LUCIUS };
  assert.deepStrictEqual(calendar.freeBusy(query), [BUSY]);
  assert.strictEqual(calendar.freeBusy(MONTH).length, 2);
  const written = calendar.toFreeBusy('busy', query);
  assert.deepStrictEqual(written.freeBusy(MONTH), [BUSY]);
});

test('AC-51: limits', () => {
  const names = Array.from({ length: 8 }, (_, index) => `X-${index}`);
  const begins = names.map((name) => `BEGIN:${name}`);
  const ends = names.map((name) => `END:${name}`).reverse();
  const event = ['BEGIN:VEVENT', ...BASE, START, 'END:VEVENT'];
  const cases = [
    [wrapEvent(START), { limits: { length: 10 } }],
    [wrap(...begins, ...ends), {}],
    [wrap(...event, ...event, ...event), { limits: { components: 2 } }],
  ];
  for (const [text, options] of cases) {
    throwsCode(() => Calendar.fromICS(text, options), 'LIMIT_EXCEEDED');
  }
});

test('AC-52: no prototype pollution', () => {
  const keys = Reflect.ownKeys(Object.prototype).length;
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const text = `{"uid":"1","params":{"SUMMARY":{"${key}":["a"]}}}`;
    throwsCode(() => CalendarEvent.fromJSON(text), 'INVALID_VALUE');
  }
  const event = readEvent('SUMMARY;CONSTRUCTOR=a:Call');
  const { SUMMARY } = event.params;
  assert.strictEqual(Object.getPrototypeOf(event.params), null);
  assert.strictEqual(Object.getPrototypeOf(SUMMARY), null);
  assert.ok(Object.hasOwn(SUMMARY, 'CONSTRUCTOR'));
  assert.strictEqual(Reflect.ownKeys(Object.prototype).length, keys);
  assert.strictEqual({}.a, undefined);
});

const assertHidden = (fn, code, secret) =>
  assert.throws(fn, (error) => {
    assert.strictEqual(error.code, code);
    const { message, stack, cause } = error;
    for (const text of [message, stack, String(cause)]) {
      assert.ok(!text.includes(secret));
    }
    return true;
  });

test('AC-53 AC-54: errors do not show values', () => {
  const text = wrapEvent('DTSTART:secret-value');
  const readICS = () => Calendar.fromICS(text);
  assertHidden(readICS, 'INVALID_VALUE', 'secret-value');
  assert.throws(readICS, { line: 7 });
  const readJSON = () => Calendar.fromJSON('{"summary": secret');
  assertHidden(readJSON, 'INVALID_FORMAT', 'secret');
  assert.throws(readJSON, { line: 0 });
});
