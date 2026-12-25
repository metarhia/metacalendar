'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { parse, serialize } = require('../lib/format/jcal.js');
const ics = require('../lib/format/ics.js');
const { plain, listFixtures, loadFixture } = require('../tools/testing.js');

const PRODUCT = '-//Example//Test//EN';

const FORMAT = { name: 'CalendarError', code: 'INVALID_FORMAT', line: 0 };
const VALUE = { name: 'CalendarError', code: 'INVALID_VALUE', line: 0 };
const LIMIT = { name: 'CalendarError', code: 'LIMIT_EXCEEDED', line: 0 };

const HEAD = [
  ['version', {}, 'text', '2.0'],
  ['prodid', {}, 'text', PRODUCT],
];
const EVENT_HEAD = [
  ['uid', {}, 'text', '1'],
  ['dtstamp', {}, 'date-time', '2026-01-01T00:00:00Z'],
  ['dtstart', {}, 'date-time', '2026-01-05T09:00:00Z'],
];

const wrap = (...components) => ['vcalendar', HEAD, components];
const withEvent = (...properties) =>
  wrap(['vevent', [...EVENT_HEAD, ...properties], []]);
const withTodo = (...properties) => wrap(['vtodo', properties, []]);

const strict = (tree) => parse(JSON.stringify(tree), { strict: true });

const read = (tree) => {
  const problems = [];
  const onProblem = ({ code, line }) => void problems.push([code, line]);
  return { data: parse(JSON.stringify(tree), { onProblem }), problems };
};

// Raw properties of a VTODO, which nothing but the format checks
const todo = (...properties) => ({
  product: PRODUCT,
  components: [{ name: 'VTODO', properties, components: [] }],
});
const raw = (name, value, params = {}) => ({ name, params, value });
const toJSON = (property) => {
  const [, , components] = JSON.parse(serialize(todo(property)));
  // A zone may be before it
  const component = components[components.length - 1];
  return component[1][0];
};
const toRaw = (property) => {
  const [component] = strict(withTodo(property)).components;
  return plain(component.properties[0]);
};

const both = (name, params, value, expected) => {
  const source = raw(name, value, params);
  assert.deepStrictEqual(toJSON(source), expected);
  assert.deepStrictEqual(toRaw(expected), source);
};

const throwsFor = (list, expected) => {
  for (const tree of list) {
    const text = JSON.stringify(tree);
    assert.throws(() => parse(text), expected, text);
  }
};

const names = listFixtures()
  .filter((name) => name.endsWith('.ics'))
  .sort();

// Calendars that the writer of ICS accepts
const accepted = [];
for (const name of names) {
  const data = ics.parse(loadFixture(name));
  try {
    ics.serialize(data);
    accepted.push([name, data]);
  } catch (error) {
    assert.strictEqual(error.name, 'CalendarError');
  }
}

// The writer may add zones and the default product
const withoutZones = (data) => ({
  product: '-//Metarhia//metacalendar//EN',
  ...plain(data),
  zones: [],
});

const readBlock = (file, mark, index = 1) => {
  const text = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  return text.split(mark)[index].split('```')[0];
};

test('AC-23 AC-24 NFR-2 FR-JSON-46 FR-JSON-48: ICS to jCal to ICS', () => {
  assert.ok(accepted.length >= 15);
  for (const [name, data] of accepted) {
    const text = serialize(data);
    assert.strictEqual(JSON.parse(text)[0], 'vcalendar');
    const copy = parse(text, { strict: true });
    assert.deepStrictEqual(withoutZones(copy), withoutZones(data), name);
    if (data.zones) assert.deepStrictEqual(copy.zones, data.zones, name);
    assert.strictEqual(ics.serialize(copy), ics.serialize(data), name);
  }
});

test('AC-23 FR-JSON-46: jCal to ICS to jCal', () => {
  for (const [name, data] of accepted) {
    const text = serialize(data);
    const copy = ics.parse(ics.serialize(parse(text)), { strict: true });
    assert.strictEqual(serialize(copy), text, name);
  }
});

test('FR-JSON-27 FR-JSON-34: the example of the specification', () => {
  const example = JSON.parse(
    readBlock('specs/features/json.md', '```json\n', 2),
  );
  const data = strict(example);
  const [event] = data.events;
  const { summary, categories, attendees, params } = plain(event);
  assert.strictEqual(summary, 'Team days, winter');
  assert.deepStrictEqual(categories, ['Work', 'Travel']);
  assert.deepStrictEqual(params, { SUMMARY: { LANGUAGE: ['en'] } });
  assert.deepStrictEqual(attendees, [
    {
      address: 'mailto:lucius@metarhia.com',
      name: 'Verus, Lucius',
      status: 'ACCEPTED',
    },
  ]);
  assert.deepStrictEqual(plain(event.extra), [
    { name: 'GEO', params: {}, value: '50.45;30.52' },
    { name: 'X-ROOM-NOTE', params: {}, value: 'Projector\\, board' },
  ]);
  assert.deepStrictEqual(JSON.parse(serialize(data)), example);
});

test('FR-JSON-34: the example of docs/icalendar.md', () => {
  const file = 'docs/icalendar.md';
  const text = readBlock(file, '```ics\n').replace(/\n/g, '\r\n');
  const tree = JSON.parse(readBlock(file, '```json\n'));
  const data = ics.parse(text, { strict: true });
  assert.deepStrictEqual(JSON.parse(serialize(data)), tree);
  assert.deepStrictEqual(strict(tree), data);
});

test('NFR-1 FR-JSON-27: RFC 7265, B.1', () => {
  const data = strict([
    'vcalendar',
    [
      ['calscale', {}, 'text', 'GREGORIAN'],
      ['prodid', {}, 'text', '-//Example Inc.//Example Calendar//EN'],
      ['version', {}, 'text', '2.0'],
    ],
    [
      [
        'vevent',
        [
          ['dtstamp', {}, 'date-time', '2008-02-05T19:12:24Z'],
          ['dtstart', {}, 'date', '2008-10-06'],
          ['summary', {}, 'text', 'Planning meeting'],
          ['uid', {}, 'text', '4088E990AD89CB3DBB484909'],
        ],
        [],
      ],
    ],
  ]);
  assert.deepStrictEqual(plain(data), {
    product: '-//Example Inc.//Example Calendar//EN',
    events: [
      {
        uid: '4088E990AD89CB3DBB484909',
        start: { kind: 'date', value: '2008-10-06', zone: '' },
        stamp: { kind: 'utc', value: '2008-02-05T19:12:24', zone: 'UTC' },
        summary: 'Planning meeting',
      },
    ],
    extra: [{ name: 'CALSCALE', params: {}, value: 'GREGORIAN' }],
  });
});

test('NFR-1 FR-JSON-34 FR-JSON-37: RFC 7265, B.2', () => {
  const observance = (name, start, byday, month, from, to, title) => [
    name,
    [
      ['dtstart', {}, 'date-time', start],
      [
        'rrule',
        {},
        'recur',
        { freq: 'YEARLY', byday: `${byday}SU`, bymonth: month },
      ],
      ['tzname', {}, 'text', title],
      ['tzoffsetfrom', {}, 'utc-offset', from],
      ['tzoffsetto', {}, 'utc-offset', to],
    ],
    [],
  ];
  const zoned = (name, value) => [
    name,
    { tzid: 'US/Eastern' },
    'date-time',
    value,
  ];
  const uid = ['uid', {}, 'text', '00959BC664CA650E933C892C@example.com'];
  const stamp = ['dtstamp', {}, 'date-time', '2006-02-06T00:11:21Z'];
  const description =
    'We are having a meeting all this week at 12 pm for one ' +
    'hour, with an additional meeting on the first day 2 ' +
    'hours long.\nPlease bring your own lunch for the 12 pm meetings.';
  const tree = [
    'vcalendar',
    [
      ['prodid', {}, 'text', '-//Example Corp.//Example Client//EN'],
      ['version', {}, 'text', '2.0'],
    ],
    [
      [
        'vtimezone',
        [
          ['last-modified', {}, 'date-time', '2004-01-10T03:28:45Z'],
          ['tzid', {}, 'text', 'US/Eastern'],
        ],
        [
          observance(
            ...['daylight', '2000-04-04T02:00:00', 1, 4],
            ...['-05:00', '-04:00', 'EDT'],
          ),
          observance(
            ...['standard', '2000-10-26T02:00:00', 1, 10],
            ...['-04:00', '-05:00', 'EST'],
          ),
        ],
      ],
      [
        'vevent',
        [
          stamp,
          zoned('dtstart', '2006-01-02T12:00:00'),
          ['duration', {}, 'duration', 'PT1H'],
          ['rrule', {}, 'recur', { freq: 'DAILY', count: 5 }],
          // The example has a string, section 3.6.9 has an array
          [
            'rdate',
            { tzid: 'US/Eastern' },
            'period',
            '2006-01-02T15:00:00/PT2H',
          ],
          ['summary', {}, 'text', 'Event #2'],
          ['description', {}, 'text', description],
          uid,
        ],
        [],
      ],
      [
        'vevent',
        [
          stamp,
          zoned('dtstart', '2006-01-02T14:00:00'),
          ['duration', {}, 'duration', 'PT1H'],
          zoned('recurrence-id', '2006-01-04T12:00:00'),
          ['summary', {}, 'text', 'Event #2'],
          uid,
        ],
        [],
      ],
    ],
  ];
  const data = strict(tree);
  const zone = 'US/Eastern';
  const [first, second] = data.events;
  assert.strictEqual(first.description, description);
  assert.deepStrictEqual(first.rule, { freq: 'DAILY', count: 5 });
  const start = { kind: 'zoned', value: '2006-01-02T15:00:00', zone };
  assert.deepStrictEqual(plain(first.include), [{ start, duration: 'PT2H' }]);
  const id = { kind: 'zoned', value: '2006-01-04T12:00:00', zone };
  assert.deepStrictEqual(plain(second.recurrenceId), id);
  const [, , written] = JSON.parse(serialize(data));
  assert.deepStrictEqual(written[0], tree[2][0]);
  const include = written[1][1].find(([name]) => name === 'rdate');
  const value = ['2006-01-02T15:00:00', 'PT2H'];
  assert.deepStrictEqual(include.slice(2), ['period', value]);
});

test('NFR-1 FR-JSON-34 FR-JSON-38: examples of RFC 7265, 3.6', () => {
  const list = [
    ['X-NON-SMOKING', 'BOOLEAN', 'TRUE', true],
    ['X-GRADE', 'FLOAT', '1.3', 1.3],
    ['X-TIME-LOCAL', 'TIME', '123000', '12:30:00'],
    ['X-TIME-UTC', 'TIME', '123000Z', '12:30:00Z'],
    ['X-DAY', 'DATE', '20110517', '2011-05-17'],
    ['X-OFFSET', 'UTC-OFFSET', '+1245', '+12:45'],
    ['X-OFFSET', 'UTC-OFFSET', '-003015', '-00:30:15'],
    ['X-LENGTH', 'DURATION', '-P1DT2H', '-P1DT2H'],
    ['ATTACH', 'BINARY', 'SGVsbG8gV29ybGQh', 'SGVsbG8gV29ybGQh'],
  ];
  for (const [name, type, value, expected] of list) {
    const property = [name.toLowerCase(), {}, type.toLowerCase(), expected];
    both(name, { VALUE: [type] }, value, property);
  }
  const until = { freq: 'MONTHLY', interval: 2, bymonthday: [1, 15, -1] };
  const rules = [
    [
      'FREQ=YEARLY;COUNT=5;BYDAY=-1SU,2MO;BYMONTH=10',
      { freq: 'YEARLY', count: 5, byday: ['-1SU', '2MO'], bymonth: 10 },
    ],
    [
      'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=1,15,-1;UNTIL=20131001',
      { ...until, until: '2013-10-01' },
    ],
    [
      'FREQ=DAILY;UNTIL=20131001T060000Z;WKST=MO',
      { freq: 'DAILY', until: '2013-10-01T06:00:00Z', wkst: 'MO' },
    ],
  ];
  for (const [value, rule] of rules) {
    both('RRULE', {}, value, ['rrule', {}, 'recur', rule]);
  }
  const wrapped = { freq: 'DAILY', byday: ['MO'], byhour: [9] };
  const source = ['rrule', {}, 'recur', wrapped];
  assert.strictEqual(toRaw(source).value, 'FREQ=DAILY;BYDAY=MO;BYHOUR=9');
  const address = 'mailto:kewisch@example.com';
  both('ATTENDEE', {}, address, ['attendee', {}, 'cal-address', address]);
  both('TZURL', {}, 'http://a.org/a,b;c', [
    ...['tzurl', {}, 'uri', 'http://a.org/a,b;c'],
  ]);
  both('PERCENT-COMPLETE', {}, '95', ['percent-complete', {}, 'integer', 95]);
  both('COMMENT', {}, 'hello\\, world\\n\\;\\\\', [
    ...['comment', {}, 'text', 'hello, world\n;\\'],
  ]);
});

test('NFR-1 FR-JSON-35 FR-JSON-36: several values', () => {
  const stamp = '1997-03-08T16:00:00Z';
  both('FREEBUSY', { FBTYPE: ['FREE'] }, '19970308T160000Z/P1D', [
    ...['freebusy', { fbtype: 'FREE' }, 'period', [stamp, 'P1D']],
  ]);
  both('FREEBUSY', {}, '19970308T160000Z/P1D,19970308T160000Z/PT1H', [
    ...['freebusy', {}, 'period', [stamp, 'P1D'], [stamp, 'PT1H']],
  ]);
  both('EXDATE', { VALUE: ['DATE'] }, '20260105,20260106', [
    ...['exdate', {}, 'date', '2026-01-05', '2026-01-06'],
  ]);
  both('RDATE', { TZID: ['Europe/Kyiv'] }, '20260105T010203,20260106T010203', [
    ...['rdate', { tzid: 'Europe/Kyiv' }, 'date-time'],
    ...['2026-01-05T01:02:03', '2026-01-06T01:02:03'],
  ]);
  both('RESOURCES', {}, 'a\\,b,c', ['resources', {}, 'text', 'a,b', 'c']);
  both('CATEGORIES', {}, '', ['categories', {}, 'text', '']);
  const geo = [37.386013, -122.082932];
  both('GEO', {}, '37.386013;-122.082932', ['geo', {}, 'float', geo]);
  both('REQUEST-STATUS', {}, '2.0;Success', [
    ...['request-status', {}, 'text', ['2.0', 'Success']],
  ]);
  const parts = ['3.7', 'Invalid, user', 'ATTENDEE:mailto:a@example.org'];
  both(
    'REQUEST-STATUS',
    {},
    '3.7;Invalid\\, user;ATTENDEE:mailto:a@example.org',
    ['request-status', {}, 'text', parts],
  );
});

test('FR-JSON-32 FR-JSON-33 FR-JSON-39 FR-JSON-40: types', () => {
  both('X-COMPLAINT-DEADLINE', {}, '20110512T120000Z', [
    ...['x-complaint-deadline', {}, 'unknown', '20110512T120000Z'],
  ]);
  both('X-COFFEE-DATA', {}, 'Stenophylla;Guinea\\,Africa', [
    ...['x-coffee-data', {}, 'unknown', 'Stenophylla;Guinea\\,Africa'],
  ]);
  both('DTSTART', { VALUE: ['DATE'], 'X-SLACK': ['30.3'] }, '20110512', [
    ...['dtstart', { 'x-slack': '30.3' }, 'date', '2011-05-12'],
  ]);
  both('X-A', { VALUE: ['X-SIZE'] }, 'a\\,b;c', [
    ...['x-a', {}, 'x-size', 'a\\,b;c'],
  ]);
  for (const name of ['SOURCE', 'IMAGE', 'CONFERENCE']) {
    const uri = 'https://example.com/a';
    const property = [name.toLowerCase(), {}, 'uri', uri];
    both(name, { VALUE: ['URI'] }, uri, property);
  }
  both('REFRESH-INTERVAL', { VALUE: ['DURATION'] }, 'P1W', [
    ...['refresh-interval', {}, 'duration', 'P1W'],
  ]);
  const source = raw('SUMMARY', 'a', { VALUE: ['text'] });
  assert.deepStrictEqual(toJSON(source), ['summary', {}, 'text', 'a']);
  const several = todo(raw('X-A', 'a', { VALUE: ['TEXT', 'DATE'] }));
  assert.throws(() => serialize(several), VALUE);
});

test('FR-JSON-46: raw values that do not match their type', () => {
  both('DUE', {}, 'tomorrow', ['due', {}, 'unknown', 'tomorrow']);
  both('DUE', {}, '20260105', ['due', {}, 'unknown', '20260105']);
  both('GEO', {}, '1;2;3', ['geo', {}, 'unknown', '1;2;3']);
  both('PRIORITY', {}, 'high', ['priority', {}, 'unknown', 'high']);
  both('RRULE', {}, 'FREQ=DAILY;FREQ=DAILY', [
    ...['rrule', {}, 'unknown', 'FREQ=DAILY;FREQ=DAILY'],
  ]);
  both('REQUEST-STATUS', {}, '2.0', ['request-status', {}, 'unknown', '2.0']);
  const list = [
    ...['DATE', 'DATE-TIME', 'TIME', 'PERIOD', 'RECUR', 'UTC-OFFSET'],
    ...['BOOLEAN', 'INTEGER', 'FLOAT', 'DURATION'],
  ];
  for (const type of list) {
    for (const value of ['wrong', '', 'a,b;c', '12345678901234567890x']) {
      const property = ['x-a', {}, type.toLowerCase(), value];
      both('X-A', { VALUE: [type] }, value, property);
    }
  }
  both('X-A', { VALUE: ['INTEGER'] }, '12345678901234567890', [
    ...['x-a', {}, 'integer', '12345678901234567890'],
  ]);
});

test('FR-JSON-45: separators in the text of an unknown property', () => {
  const params = { VALUE: ['TEXT'] };
  both('X-PAIR', params, 'a;b', ['x-pair', {}, 'text', ['a', 'b']]);
  both('X-PAIR', params, 'a\\;b\\,c', ['x-pair', {}, 'text', 'a;b,c']);
  both('X-PAIR', params, 'a,b;c,d\\n', [
    ...['x-pair', {}, 'text', 'a', ['b', 'c'], 'd\n'],
  ]);
  both('X-PAIR', params, ';,', ['x-pair', {}, 'text', ['', ''], '']);
});

test('FR-JSON-23: names are read without case', () => {
  const data = strict([
    'VCALENDAR',
    [
      ['VERSION', {}, 'TEXT', '2.0'],
      ['ProdId', {}, 'Text', PRODUCT],
    ],
    [['VTodo', [['X-a', { cN: 'Case' }, 'X-Type', 'a']], []]],
  ]);
  const params = { VALUE: ['X-TYPE'], CN: ['Case'] };
  assert.deepStrictEqual(plain(data), todo(raw('X-A', 'a', params)));
  const text = serialize(data);
  assert.ok(text.includes('["vtodo",[["x-a",{"cn":"Case"},"x-type","a"]],[]]'));
});

test('FR-JSON-24 FR-JSON-25: root', () => {
  const calendar = withEvent();
  assert.deepStrictEqual(strict([calendar]), strict(calendar));
  const others = [[], ['vevent', [], []], [['vevent', [], []]], ['x']];
  throwsFor(others, { code: 'NO_CALENDAR', line: 0 });
  const several = [
    [calendar, calendar],
    ['vcalendar', [], [calendar]],
  ];
  throwsFor(several, { code: 'MULTIPLE_CALENDARS', line: 0 });
  throwsFor([null, 1, 'vcalendar', {}, [1], [null], [{}], [[]]], FORMAT);
  for (const text of ['', '{', 'BEGIN:VCALENDAR\r\n', '[1,]']) {
    assert.throws(() => parse(text), FORMAT, text);
  }
  assert.throws(() => parse(1), TypeError);
});

test('FR-JSON-26 FR-JSON-31: wrong shapes at each position', () => {
  const wrong = [null, 1, true, 'x', {}];
  const trees = [
    ['vcalendar'],
    ['vcalendar', []],
    ['vcalendar', HEAD, [], []],
    ...wrong.map((value) => ['vcalendar', value, []]),
    ...wrong.map((value) => ['vcalendar', HEAD, value]),
    ...wrong.map((value) => ['vcalendar', [value], []]),
    ...wrong.map((value) => ['vcalendar', HEAD, [value]]),
    ...[null, 1, true, {}, []].map((name) => wrap([name, [], []])),
    wrap([]),
    wrap(['vevent', []]),
  ];
  const properties = [
    [],
    ['x-a', {}, 'text'],
    ...[null, 1, {}, []].map((name) => [name, {}, 'text', 'a']),
    ...[null, 1, 'a', []].map((params) => ['x-a', params, 'text', 'a']),
    ...[null, 1, {}, []].map((type) => ['x-a', {}, type, 'a']),
    ...[null, 1, {}, [], [1], ['a', null]].map((value) => [
      ...['x-a', { cn: value }, 'text', 'a'],
    ]),
    ['x-a', { value: 'TEXT' }, 'text', 'a'],
    ['x-a', { VALUE: 'TEXT' }, 'text', 'a'],
  ];
  const values = {
    text: [null, 1, true, {}, [], [1], [['a']]],
    unknown: [null, 1, true, {}, ['a']],
    'x-size': [null, 1, {}],
    uri: [null, 1, ['a']],
    binary: [null, 1],
    date: [null, 20260105, {}, ['2026-01-05']],
    'date-time': [null, 1],
    time: [null, 1],
    duration: [null, 1],
    'utc-offset': [null, 1],
    period: [null, 1, {}, [], ['a'], ['a', 'b', 'c'], ['a', 1]],
    recur: [null, 1, [], 'FREQ=DAILY'],
    integer: [null, true, '5', [5], {}],
    float: [null, true, '1.5', [1, 2]],
    boolean: [null, 1, 'TRUE', 'false', {}],
  };
  for (const [type, items] of Object.entries(values)) {
    for (const item of items) properties.push(['x-a', {}, type, item]);
  }
  for (const part of [
    ...[{ freq: 1 }, { freq: ['DAILY'] }, { count: '5' }, { count: [5] }],
    ...[{ byday: 1 }, { byday: [] }, { byday: [1] }, { bymonth: '1' }],
    ...[{ bymonth: [] }, { bymonth: [null] }, { until: 1 }, { 'x-a': {} }],
  ]) {
    properties.push(['rrule', {}, 'recur', part]);
  }
  properties.push(
    ['summary', {}, 'text', ['a', 'b']],
    ['summary', {}, 'text', 'a', 'b'],
    ['due', {}, 'date', '2026-01-05', '2026-01-06'],
    ['sequence', {}, 'integer', 'a'],
    ['geo', {}, 'float', 1, 2],
    ['geo', {}, 'float', [1]],
    ['geo', {}, 'float', [1, '2']],
    ['request-status', {}, 'text', '2.0;Success'],
    ['freebusy', {}, 'period', 'a'],
    ['x-a', {}, 'uri', 'a:b', 'a:c'],
  );
  throwsFor([...trees, ...properties.map((item) => withTodo(item))], FORMAT);
});

test('FR-JSON-28 FR-JSON-43: what the ICS writer adds and refuses', () => {
  const start = {
    kind: 'zoned',
    value: '2026-01-05T09:00:00',
    zone: 'Europe/Kyiv',
  };
  const stamp = { kind: 'utc', value: '2026-01-01T00:00:00', zone: 'UTC' };
  const event = { uid: '1', start, stamp };
  const [, head, components] = JSON.parse(serialize({ events: [event] }));
  assert.deepStrictEqual(head, [
    ['version', {}, 'text', '2.0'],
    ['prodid', {}, 'text', '-//Metarhia//metacalendar//EN'],
  ]);
  const [zone, written] = components;
  assert.strictEqual(zone[0], 'vtimezone');
  assert.deepStrictEqual(zone[1][0], ['tzid', {}, 'text', 'Europe/Kyiv']);
  assert.deepStrictEqual(written[1], [
    ['uid', {}, 'text', '1'],
    ['dtstamp', {}, 'date-time', '2026-01-01T00:00:00Z'],
    [
      ...['dtstart', { tzid: 'Europe/Kyiv' }],
      ...['date-time', '2026-01-05T09:00:00'],
    ],
  ]);
  const extra = [raw('PRIORITY', '1'), raw('PRIORITY', '2')];
  const nowhere = { ...start, zone: 'Nowhere' };
  const control = [raw('X-A', '', { 'X-B': ['\u0001'] })];
  const list = [
    [{}, 'MISSING_PROPERTY'],
    [{ events: [{ uid: '1', start }] }, 'MISSING_PROPERTY'],
    [{ events: [{ ...event, start: nowhere }] }, 'UNKNOWN_ZONE'],
    [{ events: [{ ...event, extra }] }, 'DUPLICATE_PROPERTY'],
    [{ events: [{ ...event, extra: control }] }, 'INVALID_VALUE'],
    [{ events: [{ ...event, summary: '\ud800' }] }, 'INVALID_VALUE'],
  ];
  for (const [data, code] of list) {
    assert.throws(() => ics.serialize(data), { code });
    assert.throws(() => serialize(data), { code });
  }
});

test('FR-JSON-43 FR-JSON-37: invalid values', () => {
  const reported = [
    ['created', {}, 'date-time', 'yesterday'],
    ['sequence', {}, 'integer', 1.5],
    ['sequence', {}, 'integer', -1],
    ['priority', {}, 'integer', 1e300],
    ['status', {}, 'text', 'MAYBE'],
    ['url', {}, 'uri', 'example'],
    ['request-status', {}, 'text', ['a', 'b']],
    ['x-a', {}, 'unknown', 'a\u0001'],
  ];
  for (const property of reported) {
    const { data, problems } = read(withEvent(property));
    assert.deepStrictEqual(problems, [['INVALID_VALUE', 0]]);
    const [{ extra }] = data.events;
    assert.strictEqual(extra[0].name, property[0].toUpperCase());
    assert.throws(() => strict(withEvent(property)), VALUE);
  }
  const zoned = { tzid: 'Europe/Kyiv' };
  const thrown = [
    ['dtend', {}, 'date-time', '2026-02-30T00:00:00Z'],
    ['dtend', {}, 'date-time', '2026-01-05T10:00:00+02:00'],
    ['dtend', {}, 'date-time', '2026-01-06'],
    ['dtend', {}, 'date-time', '20260106T000000Z'],
    ['dtend', zoned, 'date-time', '2026-01-06T00:00:00Z'],
    ['exdate', {}, 'date-time', '20260106T000000Z,20260107T000000Z'],
    ['exdate', {}, 'date-time', '2026-01-06T00:00:00Z', '20260107T000000Z'],
    ['rdate', {}, 'period', ['20260106T000000Z', 'PT1H']],
    ['rrule', {}, 'recur', { freq: 'WEEKLY;COUNT=2' }],
    ['rrule', {}, 'recur', { freq: 'WEEKLY', until: '20260106T000000Z' }],
    ['rrule', {}, 'recur', { freq: 'WEEKLY', until: 'never' }],
    ['rrule', {}, 'recur', { freq: 'WEEKLY', count: 1.5 }],
    ['rrule', {}, 'recur', {}],
    ['rrule', {}, 'recur', { freq: 'WEEKLY', FREQ: 'DAILY' }],
  ];
  throwsFor(
    thrown.map((property) => withEvent(property)),
    VALUE,
  );
  const [, , start] = EVENT_HEAD;
  const event = ['vevent', [['uid', {}, 'text', '1'], start], []];
  const { problems } = read(wrap(event));
  assert.deepStrictEqual(problems, [['MISSING_PROPERTY', 0]]);
});

test('FR-JSON-29 FR-JSON-30 FR-JSON-31: parameters', () => {
  const members = ['mailto:a@x.org', 'mailto:b@x.org'];
  const params = { MEMBER: members, CN: ['Say "hi"^n, x\ny'] };
  both('ATTENDEE', params, 'mailto:c@x.org', [
    'attendee',
    { member: members, cn: 'Say "hi"^n, x\ny' },
    ...['cal-address', 'mailto:c@x.org'],
  ]);
  const property = ['x-a', { cn: ['One'], CN: 'Two' }, 'unknown', ''];
  assert.deepStrictEqual(toRaw(property).params, { CN: ['One', 'Two'] });
});

test('FR-JSON-41: BASE64', () => {
  const ENCODING = ['BASE64'];
  const base64 = Buffer.from('Plan\\, café\r\nend').toString('base64');
  const params = { ENCODING, LANGUAGE: ['fr'] };
  const comment = toJSON(raw('COMMENT', base64, params));
  const text = 'Plan, café\nend';
  assert.deepStrictEqual(comment, [
    'comment',
    { language: 'fr' },
    'text',
    text,
  ]);
  const attach = { VALUE: ['BINARY'], ENCODING };
  both('ATTACH', attach, base64, [
    ...['attach', { encoding: 'BASE64' }, 'binary', base64],
  ]);
  const source = ['comment', { encoding: 'base64' }, 'text', 'YSBi'];
  assert.deepStrictEqual(toRaw(source), raw('COMMENT', 'a b'));
  for (const value of ['/////w==', 'YQpi', 'wrong!']) {
    const kept = ['x-a', { encoding: 'BASE64' }, 'unknown', value];
    both('X-A', { ENCODING }, value, kept);
  }
});

test('FR-JSON-42 FR-JSON-47: numbers', () => {
  const list = [
    [1e-7, '0.0000001'],
    [-1.25e-9, '-0.00000000125'],
    [1.5e21, '1500000000000000000000'],
    [-0, '0'],
    [100, '100'],
    [0.1, '0.1'],
  ];
  for (const [number, value] of list) {
    assert.strictEqual(toRaw(['x-a', {}, 'float', number]).value, value);
  }
  const float = (value) => toJSON(raw('X-A', value, { VALUE: ['FLOAT'] }));
  assert.deepStrictEqual(float('+1.0,-0.50').slice(3), [1, -0.5]);
  const integer = toJSON(raw('PRIORITY', '+05'));
  assert.deepStrictEqual(integer, ['priority', {}, 'integer', 5]);
  const text = '["vcalendar",[["x-a",{},"float",1e999]],[]]';
  const [property] = parse(text).extra;
  assert.strictEqual(property.value, 'Infinity');
});

test('AC-51 FR-JSON-44: limits', () => {
  const text = JSON.stringify(withEvent());
  const { length } = text;
  assert.ok(parse(text, { limits: { length } }));
  const long = { limits: { length: length - 1 } };
  assert.throws(() => parse(text, long), LIMIT);
  assert.throws(() => parse('{'.repeat(9), { limits: { length: 8 } }), LIMIT);
  const nest = (count) => {
    let tree = ['x-a', [], []];
    for (let i = 1; i < count; i++) tree = ['x-a', [], [tree]];
    return JSON.stringify(wrap(tree));
  };
  assert.ok(parse(nest(7)));
  assert.throws(() => parse(nest(8)), LIMIT);
  assert.throws(() => parse(nest(1), { limits: { depth: 1 } }), LIMIT);
  const todos = JSON.stringify(wrap(...Array(3).fill(['vtodo', [], []])));
  assert.ok(parse(todos, { limits: { components: 4 } }));
  assert.throws(() => parse(todos, { limits: { components: 3 } }), LIMIT);
  const deep = '['.repeat(1e5);
  assert.throws(() => parse(deep), FORMAT);
  const closed = `${deep}${']'.repeat(1e5)}`;
  assert.throws(() => parse(closed), { name: 'CalendarError' });
  const inValue = `["vcalendar",[["x-a",{},"text",${closed}]],[]]`;
  assert.throws(() => parse(inValue), FORMAT);
});

test('AC-52 FR-JSON-20 NFR-8: names', () => {
  const before = Object.getOwnPropertyNames(Object.prototype);
  for (const name of ['__proto__', '', 'a b', 'a:b', 'x\r\ny', 'ı', 'ſ']) {
    const key = JSON.stringify(name);
    const list = [
      `["vcalendar",[[${key},{},"text","a"]],[]]`,
      `["vcalendar",[["x-a",{${key}:"a"},"text","a"]],[]]`,
      `["vcalendar",[["x-a",{},${key},"a"]],[]]`,
      `["vcalendar",[["x-a",{},"recur",{${key}:"a"}]],[]]`,
      `["vcalendar",[],[[${key},[],[]]]]`,
    ];
    for (const text of list) assert.throws(() => parse(text), VALUE, text);
  }
  for (const name of ['begin', 'END']) {
    throwsFor([withTodo([name, {}, 'unknown', 'VEVENT'])], VALUE);
  }
  const tree = withTodo(['constructor', { constructor: 'a' }, 'tostring', '']);
  const [{ properties }] = strict(tree).components;
  const [{ name, params }] = properties;
  assert.strictEqual(name, 'CONSTRUCTOR');
  assert.strictEqual(Object.getPrototypeOf(params), null);
  assert.deepStrictEqual(Object.keys(params), ['VALUE', 'CONSTRUCTOR']);
  assert.deepStrictEqual(Object.getOwnPropertyNames(Object.prototype), before);
});

test('FR-JSON-22: line breaks can not add lines to ICS', () => {
  for (const value of ['a\r\nX-B:1', 'a\nX-B:1', 'a\rX-B:1', '\n']) {
    const types = ['unknown', 'uri', 'x-a', 'binary', 'date', 'duration'];
    const list = types.map((type) => withEvent(['x-a', {}, type, value]));
    list.push(
      withEvent(['x-a', {}, 'recur', { freq: value }]),
      withEvent(['x-a', {}, 'period', [value, 'PT1H']]),
      withEvent(['x-a', {}, 'integer', value]),
      ['vcalendar', [['x-a', {}, 'unknown', value]], []],
      withTodo(['x-a', {}, 'unknown', value]),
    );
    throwsFor(list, VALUE);
    const text = ['summary', { 'x-a': value }, 'text', value];
    const lines = ics.serialize(strict(withEvent(text))).split('\r\n');
    assert.ok(!lines.some((line) => line.startsWith('X-B')));
  }
  const params = [{ cn: '\u0000' }, { cn: '\ud800' }];
  throwsFor(
    params.map((item) => withTodo(['x-a', item, 'text', 'a'])),
    VALUE,
  );
});

test('AC-54 FR-JSON-21 NFR-9: errors have no input', () => {
  const list = [
    '["secret',
    '["secret",[],[]]',
    JSON.stringify(withEvent(['dtend', {}, 'date-time', 'secret'])),
    JSON.stringify(withEvent(['secret secret', {}, 'text', ''])),
    JSON.stringify(withEvent(['x-a', {}, 'recur', { secret: 1 }])),
  ];
  for (const text of list) {
    assert.throws(
      () => parse(text),
      ({ name, message, stack, cause, line }) => {
        assert.strictEqual(name, 'CalendarError');
        assert.strictEqual(line, 0);
        assert.strictEqual(cause, undefined);
        return !`${message}${stack}`.includes('secret');
      },
    );
  }
});

test('NFR-7: names of a parameter in many cases', () => {
  const count = 50000;
  const params = {};
  for (let i = 0; i < count; i++) {
    let rest = i;
    const key = 'abcdefghijklmnop'.replace(/[a-z]/g, (letter) => {
      const isUpper = rest % 2 === 1;
      rest = Math.floor(rest / 2);
      return isUpper ? letter.toUpperCase() : letter;
    });
    params[key] = String(i);
  }
  const source = [
    'vcalendar',
    [
      ['version', {}, 'text', '2.0'],
      ['prodid', {}, 'text', 'x'],
      ['x-a', params, 'unknown', '1'],
    ],
    [],
  ];
  const begin = Date.now();
  const { extra } = parse(JSON.stringify(source));
  const values = extra[0].params.ABCDEFGHIJKLMNOP;
  assert.strictEqual(values.length, count);
  assert.strictEqual(values[count - 1], String(count - 1));
  // Copying of the list for each name takes several seconds
  assert.ok(Date.now() - begin < 2000);
});
