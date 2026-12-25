'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { CalendarError, createReport } = require('../lib/error.js');
const { parseTree, formatTree } = require('../lib/component.js');
const { checkCalendar } = require('../lib/schema.js');
const { readCalendar, writeCalendar } = require('../lib/format/tree.js');

const HEAD = ['VERSION:2.0', 'PRODID:-//Example//Test//EN'];
const REQUIRED = ['UID:1', 'DTSTAMP:20260101T000000Z'];
const DTSTART = 'DTSTART:20260105T090000Z';

// The first line of the event is 4 and the first line of the test is 8
const wrap = (...lines) => ['BEGIN:VCALENDAR', ...lines, 'END:VCALENDAR'];
const vevent = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const valarm = (...lines) => ['BEGIN:VALARM', ...lines, 'END:VALARM'];
const inEvent = (...lines) =>
  wrap(...HEAD, ...vevent(...REQUIRED, DTSTART, ...lines));
const inCalendar = (...lines) =>
  wrap(...HEAD, ...lines, ...vevent(...REQUIRED, DTSTART));

const readText = (text, options) => {
  const report = createReport(options);
  return readCalendar(parseTree(text, {}, report), report);
};

const fold = (line) => line.replace(/(.{70})(?=.)/g, '$1\r\n ');

const readTree = (lines, options) =>
  readText(lines.map((line) => `${fold(line)}\r\n`).join(''), options);

const read = (lines) => {
  const problems = [];
  const onProblem = ({ code, line }) => void problems.push([code, line]);
  const data = readTree(lines, { onProblem });
  // What the reader gives must follow the rules of the constructor
  assert.deepStrictEqual(checkCalendar(data), data);
  return { data, problems };
};

const plain = (data) => JSON.parse(JSON.stringify(data));

// Reads without a problem and returns the event
const readEvent = (...lines) => {
  const { data, problems } = read(inEvent(...lines));
  assert.deepStrictEqual(problems, [], lines.join());
  return plain(data.events[0]);
};

const formatProperty = ({ name, params, value }) => {
  const list = Object.keys(params).map((key) => `;${key}=${params[key]}`);
  return `${name}${list.join('')}:${value}`;
};

const formatComponent = ({ name, properties, components }) => [
  `BEGIN:${name}`,
  ...properties.map(formatProperty),
  ...components.flatMap(formatComponent),
  `END:${name}`,
];

const write = (data) => formatComponent(writeCalendar(data));

const START = { kind: 'utc', value: '2026-01-05T09:00:00', zone: 'UTC' };
const EVENT = { uid: '1', stamp: START, start: START };
const KYIV = 'Europe/Kyiv';

const zoned = (value, zone = KYIV) => ({ kind: 'zoned', value, zone });
const writeEvent = (fields) => write({ events: [{ ...EVENT, ...fields }] });
const property = (name, value, params = {}) => ({ name, params, value });

const refuse = (data, code) =>
  assert.throws(
    () => writeCalendar(data),
    { name: 'CalendarError', code, line: 0 },
    JSON.stringify(data),
  );
const refuseEvent = (fields, code) =>
  refuse({ events: [{ ...EVENT, ...fields }] }, code);

test('FR-EVENT-1..3 FR-ICS-80 FR-ICS-81: table of an event', () => {
  const lines = [
    ...['UID:1', 'DTSTAMP:20260101T000000Z', DTSTART],
    ...['DURATION:PT60M', 'RECURRENCE-ID:20260104T090000Z'],
    ...['RRULE:FREQ=DAILY;COUNT=3', 'RDATE:20260110T090000Z'],
    ...['EXDATE:20260106T090000Z', 'EXDATE:20260105T090000Z', 'SEQUENCE:0'],
    ...['STATUS:TENTATIVE', 'TRANSP:TRANSPARENT', 'SUMMARY:', 'DESCRIPTION:a'],
    ...['LOCATION:Room', 'URL:https://metarhia.com', 'CATEGORIES:B,A'],
    ...['ORGANIZER:mailto:a@x.org', 'ATTENDEE:mailto:b@x.org'],
    ...['ATTENDEE:mailto:b@x.org', 'X-A:1', 'CLASS:PRIVATE', 'X-A:2'],
  ];
  const alarm = valarm('ACTION:AUDIO', 'TRIGGER:PT0S');
  const other = ['BEGIN:X-PART', 'X-B:1', 'END:X-PART'];
  const source = [...lines, ...alarm, ...other];
  const { data, problems } = read(wrap(...HEAD, ...vevent(...source)));
  assert.deepStrictEqual(problems, []);
  const [event] = plain(data).events;
  assert.deepStrictEqual(event, {
    uid: '1',
    start: START,
    duration: 'PT60M',
    stamp: { kind: 'utc', value: '2026-01-01T00:00:00', zone: 'UTC' },
    summary: '',
    description: 'a',
    location: 'Room',
    url: 'https://metarhia.com',
    status: 'TENTATIVE',
    transparent: true,
    sequence: 0,
    categories: ['B', 'A'],
    organizer: { address: 'mailto:a@x.org' },
    attendees: [{ address: 'mailto:b@x.org' }, { address: 'mailto:b@x.org' }],
    alarms: [{ action: 'AUDIO', trigger: 'PT0S' }],
    rule: { freq: 'DAILY', count: 3 },
    include: [{ ...START, value: '2026-01-10T09:00:00' }],
    exclude: [{ ...START, value: '2026-01-06T09:00:00' }, START],
    recurrenceId: { ...START, value: '2026-01-04T09:00:00' },
    extra: [
      property('X-A', '1'),
      property('CLASS', 'PRIVATE'),
      property('X-A', '2'),
    ],
    components: [
      { name: 'X-PART', properties: [property('X-B', '1')], components: [] },
    ],
  });
  assert.deepStrictEqual(write(data), wrap(...HEAD, ...vevent(...source)));
  assert.deepStrictEqual(Object.keys(readEvent()), ['uid', 'start', 'stamp']);
});

test('FR-EVENT-4 FR-EVENT-5: STATUS and TRANSP', () => {
  const event = readEvent('STATUS:confirmed', 'TRANSP:opaque');
  assert.strictEqual(event.status, 'CONFIRMED');
  assert.strictEqual(event.transparent, false);
  const output = writeEvent({ status: 'CANCELLED', transparent: false });
  assert.ok(output.includes('STATUS:CANCELLED'));
  assert.ok(output.includes('TRANSP:OPAQUE'));
});

test('FR-ICS-41 FR-ICS-52: invalid values stay in extra', () => {
  const lines = [
    ...['STATUS:DONE', 'TRANSP:MAYBE', 'SEQUENCE:one', 'SEQUENCE:-1'],
    ...['URL:metarhia.com', 'ORGANIZER:marcus@metarhia.com'],
    ...['ATTENDEE:marcus@metarhia.com', 'SUMMARY;VALUE=URI:a:b'],
    ...['SUMMARY;VALUE=TEXT,TEXT:a', 'PRIORITY:high', 'PRIORITY:10'],
    ...['GEO:50.45', 'GEO:50.45;x', 'CREATED:20260105', 'ATTACH:file'],
    ...['CREATED:20260105T090000', 'ATTACH;VALUE=BINARY:a?'],
    ...['LAST-MODIFIED;VALUE=DATE:20260105', 'REQUEST-STATUS:ok'],
    ...['COMMENT;VALUE=URI:a:b', 'DUE:20260230T090000Z', 'FREEBUSY:x'],
    ...['PERCENT-COMPLETE:101', 'TZOFFSETTO:+2500', 'SUMMARY:a\u0001'],
    ...['X-A:a\u0001', 'CATEGORIES;VALUE=URI:a:b'],
  ];
  for (const line of lines) {
    const { data, problems } = read(inEvent(line));
    assert.deepStrictEqual(problems, [['INVALID_VALUE', 8]], line);
    const [event] = data.events;
    const keys = ['uid', 'start', 'stamp', 'extra'];
    assert.deepStrictEqual(Object.keys(event), keys, line);
    assert.strictEqual(formatProperty(event.extra[0]), line);
    refuse(data, 'INVALID_VALUE');
    const strict = () => readTree(inEvent(line), { strict: true });
    assert.throws(strict, { code: 'INVALID_VALUE', line: 8 }, line);
  }
});

test('FR-ICS-52 AC-57: invalid values that are thrown', () => {
  const lines = [
    ...['UID:', 'UID:a\u0001', 'DTEND:tomorrow', 'DTEND;VALUE=TEXT:x'],
    ...['DURATION:1H', 'DURATION:PT0S', 'RRULE:FREQ=OFTEN', 'RRULE:COUNT=1'],
    ...['RDATE:tomorrow', 'EXDATE:tomorrow', 'EXDATE:', 'RDATE:20260106'],
    ...['RECURRENCE-ID:x', 'RECURRENCE-ID:20260105T090000Z,20260106T090000Z'],
    ...['EXDATE;VALUE=PERIOD:20260105T090000Z/PT1H', 'EXDATE;X-A=1:tomorrow'],
    ...['RDATE;VALUE=PERIOD:20260105T090000Z', 'DTSTART:x'],
    ...['RDATE;VALUE=PERIOD:20260105T090000Z/20260105T090000Z'],
    ...['RDATE;VALUE=PERIOD:20260105T090000Z/20260105T190000'],
    ...['RDATE;VALUE=PERIOD:20260105T090000Z/PT1H/PT1H'],
  ];
  for (const line of lines) {
    const expected = { code: 'INVALID_VALUE', line: 8 };
    assert.throws(() => read(inEvent(line)), expected, line);
  }
});

test('FR-ICS-55 FR-ICS-56 AC-59: start', () => {
  const readStart = (line, ...others) =>
    read(wrap(...HEAD, ...others, ...vevent(...REQUIRED, line)));
  const invalid = [
    ...['DTSTART:20260105', 'DTSTART:20260230T090000Z'],
    ...['DTSTART;TZID=Europe/Kyiv:20260105T090000Z'],
    ...['DTSTART;TZID=:20260105T090000', 'DTSTART;TZID=A,B:20260105T090000'],
  ];
  for (const line of invalid) {
    const expected = { code: 'INVALID_VALUE', line: 7 };
    assert.throws(() => readStart(line), expected, line);
  }
  const missing = { code: 'MISSING_PROPERTY', line: 4 };
  assert.throws(() => readStart('X-A:1'), missing);
  for (const method of ['REPLY', 'CANCEL', 'reply']) {
    const { data, problems } = readStart('X-A:1', `METHOD:${method}`);
    assert.deepStrictEqual(problems, []);
    assert.ok(!('start' in data.events[0]));
    write(data);
  }
  const request = () => readStart('X-A:1', 'METHOD:REQUEST');
  assert.throws(request, { code: 'MISSING_PROPERTY', line: 5 });
});

test('FR-ICS-85: METHOD may follow the events', () => {
  const lines = [...vevent(...REQUIRED), 'METHOD:REPLY'];
  const { data, problems } = read(wrap(...HEAD, ...lines));
  assert.deepStrictEqual(problems, []);
  assert.strictEqual(data.method, 'REPLY');
});

test('FR-EVENT-57: a rule without start', () => {
  const lines = vevent(...REQUIRED, 'RRULE:FREQ=DAILY');
  assert.throws(() => read(wrap(...HEAD, 'METHOD:REPLY', ...lines)), {
    code: 'MISSING_PROPERTY',
    line: 5,
  });
});

test('FR-ICS-57 AC-56: TZID of a DATE is ignored', () => {
  const lines = ['DTSTART;VALUE=DATE;TZID=Europe/Kyiv:20260105'];
  const source = wrap(...HEAD, ...vevent(...REQUIRED, ...lines));
  const { data, problems } = read(source);
  assert.deepStrictEqual(problems, [['INVALID_VALUE', 7]]);
  const start = { kind: 'date', value: '2026-01-05', zone: '' };
  assert.deepStrictEqual(data.events[0].start, start);
  const output = write(data);
  assert.ok(output.includes('DTSTART;VALUE=DATE:20260105'));
  assert.ok(!output.includes('BEGIN:VTIMEZONE'));
});

test('FR-ICS-44 FR-ICS-45: wrong escaping stays in the field', () => {
  const cases = [
    ['a\\xb', 'a\\xb'],
    ['a\\', 'a\\'],
    ['a;b', 'a;b'],
    ['a,b', 'a,b'],
  ];
  for (const [raw, expected] of cases) {
    const { data, problems } = read(inEvent(`SUMMARY:${raw}`));
    assert.deepStrictEqual(problems, [['INVALID_VALUE', 8]]);
    assert.strictEqual(data.events[0].summary, expected);
    assert.deepStrictEqual(readTree(write(data), { strict: true }), data);
  }
  const { data, problems } = read(inEvent('CATEGORIES:a\\,b,c;d'));
  assert.deepStrictEqual(problems, [['INVALID_VALUE', 8]]);
  assert.deepStrictEqual(data.events[0].categories, ['a,b', 'c;d']);
});

test('FR-ICS-49 FR-ICS-50 AC-9: lists', () => {
  const event = readEvent(
    ...['CATEGORIES:A,B', 'EXDATE:20260106T090000Z', 'CATEGORIES:C\\,D'],
    'EXDATE:20260107T090000Z,20260108T090000Z',
  );
  assert.deepStrictEqual(event.categories, ['A', 'B', 'C,D']);
  assert.strictEqual(event.exclude.length, 3);
  const output = writeEvent(event);
  assert.ok(output.includes('CATEGORIES:A,B,C\\,D'));
  const lines = output.filter((line) => line.startsWith('EXDATE:'));
  const days = ['06', '07', '08'].map((day) => `EXDATE:202601${day}T090000Z`);
  assert.deepStrictEqual(lines, days);
});

test('FR-ICS-65 AC-55: repeated properties', () => {
  const lines = [
    'SUMMARY:One',
    'SUMMARY;LANGUAGE=en:Two',
    'CLASS:A',
    'CLASS:B',
  ];
  const { data, problems } = read(inEvent(...lines));
  assert.deepStrictEqual(problems, [
    ['DUPLICATE_PROPERTY', 9],
    ['DUPLICATE_PROPERTY', 11],
  ]);
  const [event] = plain(data).events;
  assert.strictEqual(event.summary, 'One');
  assert.ok(!('params' in event));
  assert.deepStrictEqual(event.extra.map(formatProperty), lines.slice(1));
  const names = [
    ...['UID:2', 'DTSTAMP:20260101T000000Z', DTSTART, 'STATUS:CONFIRMED'],
    ...['ORGANIZER:mailto:a@x.org', 'URL:a:b', 'GEO:1;2', 'PRIORITY:1'],
    ...['DURATION:PT1H', 'RECURRENCE-ID:20260105T090000Z', 'SEQUENCE:1'],
    ...['LOCATION:x', 'DESCRIPTION:x', 'TRANSP:OPAQUE'],
    ...['CREATED:20260105T090000Z', 'LAST-MODIFIED:20260105T090000Z'],
  ];
  for (const line of names) {
    const strict = () => readTree(inEvent(line, line), { strict: true });
    assert.throws(strict, { code: 'DUPLICATE_PROPERTY' }, line);
  }
  readEvent('COMMENT:a', 'COMMENT:b', 'X-A:1', 'X-A:1', 'CONTACT:a');
  const calendar = read(inCalendar('METHOD:REQUEST', 'METHOD:REPLY'));
  assert.strictEqual(calendar.data.method, 'REQUEST');
  assert.deepStrictEqual(calendar.problems, [['DUPLICATE_PROPERTY', 5]]);
});

test('FR-RECUR-8 FR-RECUR-9: a second rule and EXRULE', () => {
  const rule = 'RRULE:FREQ=DAILY';
  const expected = { code: 'INVALID_VALUE', line: 9 };
  assert.throws(() => read(inEvent(rule, rule)), expected);
  const { extra } = readEvent(rule, 'EXRULE:FREQ=WEEKLY');
  assert.deepStrictEqual(extra, [property('EXRULE', 'FREQ=WEEKLY')]);
});

test('FR-RECUR-6: time parts of a rule with a DATE start', () => {
  const start = 'DTSTART;VALUE=DATE:20260105';
  // The start may follow the rule
  const lines = ['RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0;BYSECOND=0', start];
  const { data, problems } = read(
    wrap(...HEAD, ...vevent(...REQUIRED, ...lines)),
  );
  assert.deepStrictEqual(problems, [['INVALID_VALUE', 7]]);
  assert.deepStrictEqual(data.events[0].rule, { freq: 'DAILY' });
});

test('FR-RECUR-37 FR-RECUR-43 FR-EVENT-20..23: rules of two fields', () => {
  const cases = [
    ['RRULE:FREQ=DAILY;UNTIL=20260110', 8],
    ['RDATE;VALUE=DATE:20260110', 8],
    ['EXDATE;VALUE=DATE:20260110', 8],
    ['EXDATE;VALUE=DATE;X-A=1:20260110', 8],
    ['DTEND;VALUE=DATE:20260110', 8],
    ['DTEND:20260105T100000', 8],
    ['DTEND:20260105T080000Z', 8],
  ];
  for (const [line, number] of cases) {
    const expected = { code: 'INVALID_VALUE', line: number };
    assert.throws(() => read(inEvent(line)), expected, line);
  }
  const both = ['DURATION:PT1H', 'DTEND:20260105T100000Z'];
  const expected = { code: 'INVALID_VALUE', line: 9 };
  assert.throws(() => read(inEvent(...both)), expected);
});

test('FR-EVENT-58: DTEND equal to DTSTART', () => {
  const { data, problems } = read(inEvent('DTEND;X-A=1:20260105T090000Z'));
  assert.deepStrictEqual(problems, [['INVALID_VALUE', 8]]);
  assert.deepStrictEqual(Object.keys(data.events[0]), [
    'uid',
    'start',
    'stamp',
  ]);
  write(data);
});

test('FR-EVENT-28: all-day events', () => {
  const lines = ['DTSTART;VALUE=DATE:20260105', 'DTEND;VALUE=DATE:20260107'];
  const source = wrap(...HEAD, ...vevent(...REQUIRED, ...lines));
  const { data } = read(source);
  assert.strictEqual(data.events[0].end.value, '2026-01-07');
  assert.deepStrictEqual(write(data), source);
});

test('FR-EVENT-30..34 FR-EVENT-36: attendees', () => {
  const address = 'mailto:Marcus@metarhia.com';
  const readAttendee = (params, name = 'ATTENDEE') =>
    readEvent(`${name}${params}:${address}`);
  const cases = [
    ['', {}],
    [
      ';CN="Aurelius, Marcus";PARTSTAT=accepted;CUTYPE=INDIVIDUAL',
      {
        name: 'Aurelius, Marcus',
        status: 'ACCEPTED',
        params: { CUTYPE: ['INDIVIDUAL'] },
      },
    ],
    [';ROLE=chair;RSVP=false', { role: 'CHAIR', rsvp: false }],
    [';CN=', { name: '' }],
    [
      ';CN=Aurelius,Marcus;ROLE=X-BOSS;PARTSTAT=IN-PROCESS;RSVP=YES',
      {
        params: {
          CN: ['Aurelius', 'Marcus'],
          ROLE: ['X-BOSS'],
          PARTSTAT: ['IN-PROCESS'],
          RSVP: ['YES'],
        },
      },
    ],
    [';VALUE=cal-address', {}],
  ];
  for (const [params, fields] of cases) {
    const { attendees } = readAttendee(params);
    assert.deepStrictEqual(attendees, [{ address, ...fields }], params);
    const output = writeCalendar({ events: [{ ...EVENT, attendees }] });
    const { events } = readText(formatTree(output), { strict: true });
    assert.deepStrictEqual(plain(events[0].attendees), attendees);
  }
  const { organizer } = readAttendee(';CN=M;ROLE=CHAIR', 'ORGANIZER');
  const params = { ROLE: ['CHAIR'] };
  assert.deepStrictEqual(organizer, { address, name: 'M', params });
});

test('FR-ICS-82: order of parameters', () => {
  const attendee = {
    params: { CUTYPE: ['GROUP'], 'X-A': ['1'] },
    rsvp: true,
    status: 'ACCEPTED',
    role: 'CHAIR',
    name: 'M',
    address: 'mailto:m@x.org',
  };
  const output = writeEvent({
    attendees: [attendee],
    recurrenceId: { kind: 'date', value: '2026-01-05', zone: '' },
    include: [{ start: zoned('2026-01-06T09:00:00'), duration: 'PT1H' }],
    params: { 'RECURRENCE-ID': { RANGE: ['THISANDFUTURE'] } },
  });
  const expected = [
    'ATTENDEE;CN=M;ROLE=CHAIR;PARTSTAT=ACCEPTED;RSVP=TRUE;CUTYPE=GROUP;X-A=1' +
      ':mailto:m@x.org',
    'RECURRENCE-ID;VALUE=DATE;RANGE=THISANDFUTURE:20260105',
    'RDATE;VALUE=PERIOD;TZID=Europe/Kyiv:20260106T090000/PT1H',
  ];
  for (const line of expected) assert.ok(output.includes(line), line);
});

test('FR-EVENT-45 FR-EVENT-46 FR-ICS-72: params of an event', () => {
  const lines = ['SUMMARY;LANGUAGE=en;X-A=1:Call', 'LOCATION;value=text:Room'];
  const { params } = readEvent(...lines);
  assert.deepStrictEqual(params, {
    SUMMARY: { LANGUAGE: ['en'], 'X-A': ['1'] },
  });
  const output = writeEvent({ summary: 'Call', location: 'Room', params });
  assert.ok(output.includes(lines[0]));
  assert.ok(output.includes('LOCATION:Room'));
});

test('FR-EVENT-48 AC-58: lists with other parameters go to extra', () => {
  const lines = [
    ...['CATEGORIES;LANGUAGE=en:A,B', 'EXDATE;X-A=1:20260106T090000Z'],
    ...['RDATE;X-A=1;VALUE=PERIOD:20260107T090000Z/PT1H'],
  ];
  const event = readEvent(...lines);
  assert.deepStrictEqual(event.extra.map(formatProperty), lines);
  for (const key of ['categories', 'include', 'exclude', 'params']) {
    assert.ok(!(key in event), key);
  }
  const { problems } = read(inEvent('CATEGORIES;LANGUAGE=en:a;b'));
  assert.deepStrictEqual(problems, [['INVALID_VALUE', 8]]);
});

test('FR-EVENT-50 FR-RECUR-45: periods', () => {
  const lines = [
    'RDATE;VALUE=PERIOD:20260106T090000Z/PT60M',
    'RDATE;VALUE=PERIOD:20260107T090000Z/20260107T100000Z',
  ];
  const { include } = readEvent(...lines);
  const at = (value) => ({ kind: 'utc', value, zone: 'UTC' });
  assert.deepStrictEqual(include, [
    { start: at('2026-01-06T09:00:00'), duration: 'PT60M' },
    { start: at('2026-01-07T09:00:00'), end: at('2026-01-07T10:00:00') },
  ]);
  const output = writeEvent({ include });
  for (const line of lines) assert.ok(output.includes(line), line);
});

test('FR-RECUR-66 FR-RECUR-67: RANGE', () => {
  const line = 'RECURRENCE-ID;RANGE=THISANDFUTURE:20260105T090000Z';
  const { params, recurrenceId } = readEvent(line);
  const expected = { 'RECURRENCE-ID': { RANGE: ['THISANDFUTURE'] } };
  assert.deepStrictEqual(params, expected);
  assert.ok(writeEvent({ params, recurrenceId }).includes(line));
  const prior = 'RECURRENCE-ID;RANGE=THISANDPRIOR:20260105T090000Z';
  assert.throws(() => read(inEvent(prior)), { code: 'INVALID_VALUE' });
});

test('AC-19 FR-EVENT-37 FR-EVENT-41 FR-ICS-86: alarms', () => {
  const first = valarm(
    ...['ACTION;X-A=1:DISPLAY', 'TRIGGER;RELATED=END;X-B=2:-PT15M'],
    ...['DESCRIPTION;LANGUAGE=en:Soon', 'REPEAT:2', 'DURATION:PT5M'],
    ...['BEGIN:X-PART', 'END:X-PART'],
  );
  const second = valarm(
    ...['ACTION:AUDIO', 'TRIGGER;VALUE=DATE-TIME:20260105T080000Z'],
  );
  const { alarms } = readEvent(...first, ...second);
  assert.deepStrictEqual(alarms, [
    {
      action: 'DISPLAY',
      trigger: '-PT15M',
      related: 'END',
      description: 'Soon',
      params: {
        ACTION: { 'X-A': ['1'] },
        TRIGGER: { 'X-B': ['2'] },
        DESCRIPTION: { LANGUAGE: ['en'] },
      },
      extra: [property('REPEAT', '2'), property('DURATION', 'PT5M')],
      components: [{ name: 'X-PART', properties: [], components: [] }],
    },
    { action: 'AUDIO', trigger: { ...START, value: '2026-01-05T08:00:00' } },
  ]);
  const output = writeEvent({ alarms }).join('\n');
  assert.ok(output.includes([...first, ...second].join('\n')));
});

test('FR-EVENT-40: an alarm that stays a tree', () => {
  const cases = [
    ['MISSING_PROPERTY', 8, 'TRIGGER:PT0S'],
    ['MISSING_PROPERTY', 8, 'ACTION:AUDIO'],
    ['INVALID_VALUE', 9, 'ACTION:a b', 'TRIGGER:PT0S'],
    ['INVALID_VALUE', 10, 'ACTION:AUDIO', 'TRIGGER:soon'],
    ['INVALID_VALUE', 10, 'ACTION:AUDIO', 'TRIGGER;RELATED=MIDDLE:PT0S'],
    ['INVALID_VALUE', 10, 'ACTION:AUDIO', 'TRIGGER:20260105T080000Z'],
    [
      ...['INVALID_VALUE', 10, 'ACTION:AUDIO'],
      'TRIGGER;VALUE=DATE-TIME:20260105T080000',
    ],
    [
      ...['INVALID_VALUE', 10, 'ACTION:AUDIO'],
      'TRIGGER;VALUE=DATE-TIME;RELATED=END:20260105T080000Z',
    ],
  ];
  for (const [code, line, ...lines] of cases) {
    const { data, problems } = read(inEvent(...valarm(...lines)));
    assert.deepStrictEqual(problems, [[code, line]], lines.join());
    const [{ alarms, components }] = data.events;
    assert.strictEqual(alarms, undefined);
    assert.deepStrictEqual(formatComponent(components[0]), valarm(...lines));
    refuse(data, code);
  }
});

test('FR-EVENT-42 FR-EVENT-43: required properties of alarms', () => {
  const code = 'MISSING_PROPERTY';
  const cases = [
    [1, 'ACTION:DISPLAY', 'TRIGGER:PT0S'],
    [1, 'ACTION:AUDIO', 'TRIGGER:PT0S', 'REPEAT:1'],
    [1, 'ACTION:AUDIO', 'TRIGGER:PT0S', 'DURATION:PT5M'],
    [3, 'ACTION:EMAIL', 'TRIGGER:PT0S'],
    [1, 'ACTION:EMAIL', 'TRIGGER:PT0S', 'DESCRIPTION:a', 'SUMMARY:b'],
  ];
  for (const [count, ...lines] of cases) {
    const { data, problems } = read(inEvent(...valarm(...lines)));
    const expected = new Array(count).fill([code, 8]);
    assert.deepStrictEqual(problems, expected, lines.join());
    assert.strictEqual(data.events[0].alarms.length, 1);
    refuse(data, code);
  }
  const properties = [property('ACTION', 'AUDIO')];
  const components = [{ name: 'VALARM', properties, components: [] }];
  refuseEvent({ components }, code);
  readEvent(
    ...valarm(
      ...['ACTION:EMAIL', 'TRIGGER:PT0S', 'DESCRIPTION:a', 'SUMMARY:b'],
      ...['ATTENDEE:mailto:a@x.org', 'ATTENDEE:mailto:b@x.org'],
    ),
  );
});

test('FR-ICS-59 FR-ICS-61..64 FR-ICS-79: calendar', () => {
  const lines = [
    ...[
      'VERSION;X-A=1:2.0',
      'PRODID;X-B=2:-//A\\, B//EN',
      'METHOD;X-C=3:PUBLISH',
    ],
    ...['X-WR-CALNAME;X-D=4:Work', 'CALSCALE:GREGORIAN'],
  ];
  const zone = ['BEGIN:VTIMEZONE', 'TZID:Office', 'END:VTIMEZONE'];
  const todo = ['BEGIN:VTODO', 'DUE:soon', 'DUE:soon', 'END:VTODO'];
  const event = vevent(...REQUIRED, DTSTART);
  const { data, problems } = read(wrap(...todo, ...event, ...zone, ...lines));
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(plain(data.params), {
    VERSION: { 'X-A': ['1'] },
    PRODID: { 'X-B': ['2'] },
    METHOD: { 'X-C': ['3'] },
  });
  assert.strictEqual(data.product, '-//A, B//EN');
  assert.strictEqual(data.method, 'PUBLISH');
  const expected = wrap(...lines, ...zone, ...event, ...todo);
  assert.deepStrictEqual(write(data), expected);
  const { method } = read(inCalendar('METHOD:request')).data;
  assert.strictEqual(method, 'REQUEST');
  const [, , product, uid] = write({ events: [EVENT] });
  assert.strictEqual(product, 'PRODID:-//Metarhia//metacalendar//EN');
  assert.strictEqual(uid, 'BEGIN:VEVENT');
});

test('FR-ICS-59 FR-ICS-60 FR-ICS-64: deviations of a calendar', () => {
  const event = vevent(...REQUIRED, DTSTART);
  const [version, product] = HEAD;
  const code = 'INVALID_VALUE';
  const missing = [['MISSING_PROPERTY', 1]];
  assert.deepStrictEqual(read(wrap(version, ...event)).problems, missing);
  assert.deepStrictEqual(read(wrap(product, ...event)).problems, missing);
  assert.deepStrictEqual(read(wrap(...HEAD)).problems, missing);
  const lines = ['CALSCALE:JULIAN', 'METHOD:A B', 'VERSION:3.0'];
  for (const line of lines) {
    const { data, problems } = read(wrap(line, product, ...event));
    assert.deepStrictEqual(problems[0], [code, 2]);
    assert.strictEqual(formatProperty(data.extra[0]), line);
    refuse(data, code);
  }
});

test('FR-ICS-5: order of reports', () => {
  const { problems } = read(
    wrap(
      ...['X-A:1', 'CALSCALE:JULIAN', ...vevent('UID:1', DTSTART, 'GEO:x')],
      ...['PRODID:x', 'BEGIN:VTODO', 'X-B:\u0001', 'END:VTODO'],
    ),
  );
  assert.deepStrictEqual(problems, [
    ['INVALID_VALUE', 3],
    ['INVALID_VALUE', 7],
    ['MISSING_PROPERTY', 4],
    ['INVALID_VALUE', 11],
    ['MISSING_PROPERTY', 1],
  ]);
});

test('AC-15 FR-EVENT-7: an event without UID', () => {
  const lines = wrap(...HEAD, ...vevent(REQUIRED[1], DTSTART));
  const expected = { code: 'MISSING_PROPERTY', line: 4 };
  assert.throws(() => read(lines), expected);
});

test('FR-ICS-37 FR-ICS-38 FR-ICS-42 FR-ICS-73: trees stay raw', () => {
  const todo = [
    ...['BEGIN:VTODO', 'DUE;X-A=1:never', 'SUMMARY:a;b\\x', 'UID:1', 'UID:2'],
    ...[...valarm('TRIGGER:now'), 'END:VTODO'],
  ];
  const { data, problems } = read(inCalendar(...todo));
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(formatComponent(data.components[0]), todo);
  assert.ok(write(data).join('\n').includes(todo.join('\n')));
  const line = 'X-SIZE;VALUE=X-B;X-C=1:a;b\\x,c';
  assert.deepStrictEqual(readEvent(line).extra.map(formatProperty), [line]);
  assert.ok(writeEvent({ extra: readEvent(line).extra }).includes(line));
});

test('FR-ICS-75 FR-EVENT-8 FR-EVENT-56: writer needs properties', () => {
  const code = 'MISSING_PROPERTY';
  refuse({}, code);
  refuse({ events: [{ uid: '1', start: START }] }, code);
  refuse({ events: [{ uid: '1', stamp: START }] }, code);
  write({ method: 'REPLY', events: [{ uid: '1', stamp: START }] });
});

test('FR-ICS-76: writer checks extra', () => {
  const end = { ...START, value: '2026-01-05T10:00:00' };
  const summary = property('SUMMARY', 'x');
  refuseEvent({ summary: 'x', extra: [summary] }, 'DUPLICATE_PROPERTY');
  refuseEvent({ extra: [summary, summary] }, 'DUPLICATE_PROPERTY');
  const dtstart = property('DTSTART', '20260105T090000Z');
  refuseEvent({ extra: [dtstart] }, 'DUPLICATE_PROPERTY');
  const geo = property('GEO', '1;2');
  refuseEvent({ extra: [geo, geo] }, 'DUPLICATE_PROPERTY');
  refuseEvent({ extra: [property('GEO', 'x')] }, 'INVALID_VALUE');
  refuseEvent({ extra: [property('COMMENT', 'a;b')] }, 'INVALID_VALUE');
  const duration = property('DURATION', 'PT1H');
  refuseEvent({ end, extra: [duration] }, 'INVALID_VALUE');
  const events = [EVENT];
  const method = property('METHOD', 'REPLY');
  const product = property('PRODID', 'x');
  const extra = [method];
  refuse({ method: 'REPLY', events, extra }, 'DUPLICATE_PROPERTY');
  refuse({ events, extra: [product] }, 'DUPLICATE_PROPERTY');
  const alarm = { action: 'AUDIO', trigger: 'PT0S' };
  const check = (code, ...list) =>
    refuseEvent({ alarms: [{ ...alarm, extra: list }] }, code);
  check('DUPLICATE_PROPERTY', property('ACTION', 'AUDIO'));
  check('INVALID_VALUE', duration, property('REPEAT', 'x'));
  const attach = property('ATTACH', 'https://metarhia.com/a');
  check('DUPLICATE_PROPERTY', attach, attach);
});

test('FR-ICS-74: writer refuses control characters in trees', () => {
  const properties = [property('X-A', 'a\u0001')];
  const components = [{ name: 'X-B', properties, components: [] }];
  refuse({ components }, 'INVALID_VALUE');
  refuseEvent({ components }, 'INVALID_VALUE');
});

test('FR-EVENT-24: instants of start and end', () => {
  const start = zoned('2026-01-05T09:00:00');
  const london = (value) => zoned(value, 'Europe/London');
  // 09:00 in Kyiv is 07:00 in London
  write({ events: [{ ...EVENT, start, end: london('2026-01-05T07:01:00') }] });
  refuseEvent({ start, end: london('2026-01-05T07:00:00') }, 'INVALID_VALUE');
  const end = { ...START, value: '2026-01-05T06:59:59' };
  refuseEvent({ start, end }, 'INVALID_VALUE');
});

const findZones = ({ components }) =>
  components
    .filter(({ name }) => name === 'VTIMEZONE')
    .map(({ properties }) => {
      const { value } = properties.find(({ name }) => name === 'TZID');
      return value;
    });

test('FR-ZONE-33 FR-ZONE-34 FR-ZONE-36 FR-ZONE-39: zones', () => {
  const zones = ['Unused', KYIV].map((name) => ({
    name: 'VTIMEZONE',
    properties: [property('TZID', name)],
    components: [],
  }));
  const start = zoned('2026-01-05T09:00:00');
  const end = zoned('2026-01-05T10:00:00');
  const exclude = [zoned('2026-01-05T08:00:00', 'Europe/London')];
  const events = [
    { ...EVENT, start, end, exclude },
    { ...EVENT, start },
  ];
  const added = writeCalendar({ events });
  assert.deepStrictEqual(findZones(added), [KYIV, 'Europe/London']);
  const kept = writeCalendar({ events, zones });
  assert.deepStrictEqual(findZones(kept), ['Unused', KYIV, 'Europe/London']);
  assert.deepStrictEqual(plain(kept.components.slice(0, 2)), zones);
  const floating = { kind: 'floating', value: '2026-01-05T09:00:00', zone: '' };
  const date = { kind: 'date', value: '2026-01-05', zone: '' };
  const others = [
    EVENT,
    { ...EVENT, start: floating },
    { ...EVENT, start: date },
  ];
  assert.deepStrictEqual(findZones(writeCalendar({ events: others })), []);
});

test('FR-ZONE-35: zones of raw properties', () => {
  const due = property('DUE', '20260105T090000', { TZID: [KYIV] });
  const nested = { name: 'X-B', properties: [due], components: [] };
  const todo = { name: 'VTODO', properties: [], components: [nested] };
  assert.deepStrictEqual(findZones(writeCalendar({ components: [todo] })), [
    KYIV,
  ]);
  const extra = [property('X-A', 'text', { TZID: [KYIV] })];
  const alarms = [{ action: 'AUDIO', trigger: 'PT0S', extra }];
  const params = { SUMMARY: { TZID: [KYIV] } };
  const list = [{ extra }, { alarms }, { summary: 'x', params }];
  for (const fields of list) {
    const events = [{ ...EVENT, ...fields }];
    assert.deepStrictEqual(findZones(writeCalendar({ events })), [KYIV]);
  }
  const result = writeCalendar({ events: [EVENT], extra });
  assert.deepStrictEqual(findZones(result), [KYIV]);
});

test('AC-61 FR-ZONE-37: an unknown zone', () => {
  const start = zoned('2026-01-05T09:00:00', 'Nowhere');
  refuseEvent({ start }, 'UNKNOWN_ZONE');
  refuseEvent(
    { start: zoned('2026-01-05T09:00:00', '+02:00') },
    'UNKNOWN_ZONE',
  );
  const properties = [property('TZID', 'Nowhere')];
  const zones = [{ name: 'VTIMEZONE', properties, components: [] }];
  write({ events: [{ ...EVENT, start }], zones });
});

test('FR-ZONE-40: a built zone starts in the year of the first use', () => {
  const start = zoned('2026-05-05T09:00:00');
  const exclude = [zoned('2024-05-05T09:00:00')];
  const { components } = writeCalendar({
    events: [{ ...EVENT, start, exclude }],
  });
  const onsets = components[0].components.map(({ properties }) => {
    const { value } = properties.find(({ name }) => name === 'DTSTART');
    return value;
  });
  assert.strictEqual(onsets.sort()[0].slice(0, 4), '2024');
});

test('FR-ICS-83 FR-ICS-84: random events', () => {
  const pool = [
    ...['SUMMARY:a\\nb', 'SUMMARY;LANGUAGE=en:x', 'SUMMARY:a;b', 'STATUS:x'],
    ...['STATUS:confirmed', 'TRANSP:OPAQUE', 'SEQUENCE:+5', 'SEQUENCE:-0'],
    ...['DTEND:20260105T100000Z', 'DTEND:20260105T090000Z', 'DURATION:PT1H'],
    ...['DTEND;TZID=Europe/Kyiv:20260105T200000', 'CATEGORIES:,a', 'GEO:1;2'],
    ...['CATEGORIES;X-A=1:b', 'RRULE:FREQ=DAILY;BYHOUR=9,10', 'X-A;B=c,d:\\'],
    ...['RDATE;TZID=Europe/Kyiv:20260107T090000,20260108T090000', 'CLASS:x'],
    ...['EXDATE;X-A=1:20260107T090000Z', 'URL;X-A="a:b":a:b', 'URL:x'],
    ...['ATTENDEE;ROLE=chair;RSVP=x:a:b', 'ORGANIZER;CN=a;CN=b:a:b'],
    ...['REQUEST-STATUS:2.0;Success', 'EXRULE:FREQ=DAILY', 'COMMENT:a\\,b'],
    ...['ATTACH;VALUE=BINARY;ENCODING=BASE64:YWJj', 'RESOURCES:a,b'],
    ...['REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'COLOR:red'],
    'DURATION:PT2H',
  ];
  const parts = [
    valarm('ACTION:audio', 'TRIGGER;RELATED=start:-P1D'),
    valarm('ACTION:AUDIO'),
    valarm('ACTION:DISPLAY', 'TRIGGER:PT0S'),
    ['BEGIN:X-PART', 'X-A:1', 'END:X-PART'],
  ];
  let seed = 1;
  const random = (max) => {
    seed = (seed * 48271) % 2147483647;
    return seed % max;
  };
  let clean = 0;
  for (let i = 0; i < 1000; i++) {
    const length = random(6);
    const lines = Array.from({ length }, () => pool[random(pool.length)]);
    if (random(2) === 0) lines.push(...parts[random(parts.length)]);
    const source = inEvent(...lines);
    let result = null;
    try {
      result = read(source);
    } catch (error) {
      assert.ok(error instanceof CalendarError, lines.join('\n'));
      assert.ok(error.line > 0, lines.join('\n'));
      continue;
    }
    const { data, problems } = result;
    if (problems.length > 0) continue;
    clean++;
    const output = formatTree(writeCalendar(data));
    const copy = readText(output, { strict: true });
    delete copy.zones;
    assert.deepStrictEqual(copy, data, lines.join('\n'));
  }
  assert.ok(clean > 100);
});
