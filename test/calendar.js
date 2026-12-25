'use strict';

const test = require('node:test');
const assert = require('node:assert');
const metacalendar = require('..');
const { utc } = require('../tools/testing.js');

const { Calendar, CalendarEvent, parser, serializer } = metacalendar;

const stamp = utc('2026-01-01T00:00:00');
const createData = () => ({
  uid: '1',
  start: utc('2026-01-05T09:00:00'),
  stamp,
  summary: 'Call',
  attendees: [{ address: 'mailto:marcus@metarhia.com' }],
});
const query = { from: new Date('2026-01-01'), to: new Date('2026-02-01') };

test('NFR-15: exports', () => {
  const names = ['Calendar', 'CalendarError', 'CalendarEvent'];
  const expected = [...names, 'parser', 'serializer'];
  assert.deepStrictEqual(Object.keys(metacalendar).sort(), expected);
  for (const table of [parser, serializer]) {
    assert.deepStrictEqual(Object.keys(table), ['ics', 'json', 'jcal']);
  }
});

test('FR-JSON-1 FR-EVENT-15: data is copied in both directions', () => {
  const data = createData();
  const event = new CalendarEvent(data);
  data.attendees[0].address = 'mailto:other@metarhia.com';
  assert.deepStrictEqual(event.toJSON(), { version: 1, ...createData() });
  event.toJSON().attendees.length = 0;
  assert.strictEqual(event.attendees.length, 1);
  const calendar = new Calendar({ events: [createData()] });
  calendar.toJSON().events[0].summary = 'Other';
  assert.strictEqual(calendar.events[0].summary, 'Call');
});

test('FR-JSON-2 FR-JSON-3: serializer.json and version', () => {
  const calendar = new Calendar({ events: [createData()] });
  assert.strictEqual(serializer.json(calendar), JSON.stringify(calendar));
  assert.strictEqual(Object.keys(calendar.toJSON())[0], 'version');
  const [event] = calendar.events;
  assert.strictEqual(Object.keys(event.toJSON())[0], 'version');
  // The version of a calendar is the version of its events
  assert.ok(!('version' in event));
  assert.ok(!('version' in calendar.toJSON().events[0]));
  assert.ok(!('version' in new CalendarEvent(event.toJSON())));
  const next = { ...event.toJSON(), version: 2 };
  assert.throws(() => new CalendarEvent(next), { code: 'INVALID_VALUE' });
});

test('FR-EVENT-53..55: event as a file', () => {
  const event = new CalendarEvent(createData());
  const calendar = new Calendar({ events: [event.toJSON()] });
  assert.strictEqual(event.toICS(), calendar.toICS());
  const named = new Calendar({ ...calendar.toJSON(), method: 'PUBLISH' });
  const copy = CalendarEvent.fromICS(named.toICS());
  assert.deepStrictEqual(copy.toJSON(), event.toJSON());
});

test('FR-RECUR-62: cancelled event', () => {
  const data = { ...createData(), status: 'CANCELLED' };
  const event = new CalendarEvent(data);
  const calendar = new Calendar({ events: [data] });
  const [occurrence] = event.occurrences(query);
  assert.strictEqual(occurrence.event, event);
  assert.deepStrictEqual([...calendar.occurrences(query)], []);
});

test('Changed fields are validated when they are used', () => {
  const calendar = new Calendar({ events: [createData()] });
  calendar.events[0].status = 'WRONG';
  const expected = { code: 'INVALID_VALUE' };
  assert.throws(() => calendar.toICS(), expected);
  assert.throws(() => JSON.stringify(calendar), expected);
});

test('Wrong arguments are TypeError', () => {
  const calendar = new Calendar({ events: [createData()] });
  const [event] = calendar.events;
  const { from, to } = query;
  const cases = [
    () => calendar.occurrences(),
    () => calendar.occurrences({ from }),
    () => calendar.occurrences({ from, to: '2026-02-01' }),
    () => calendar.occurrences({ from, to: new Date(NaN) }),
    () => calendar.occurrences({ from, to, steps: 0 }),
    () => calendar.occurrences({ from, to, zones: 'other' }),
    () => event.occurrences({ from, to, zone: 1 }),
    () => calendar.freeBusy({ from, to, address: 1 }),
    () => calendar.toFreeBusy(1, query),
    () => calendar.request(),
    () => calendar.reply('1', 'mailto:marcus@metarhia.com'),
    () => calendar.cancel(1),
    () => calendar.apply({ events: [] }),
    () => calendar.toInstant(null),
    () => serializer.ics(calendar.toJSON()),
    () => parser.ics(null),
    () => new Calendar(null),
    () => new CalendarEvent(),
  ];
  for (const fn of cases) assert.throws(fn, TypeError, String(fn));
});

test('FR-EVENT-16 FR-EVENT-17: toInstant checks its argument', () => {
  const calendar = new Calendar();
  const cases = [
    utc('2026-02-30T09:00:00'),
    utc('tomorrow'),
    { kind: 'zoned', value: '2026-02-30T09:00:00', zone: 'Europe/Kyiv' },
    { kind: 'local', value: '2026-02-20T09:00:00', zone: 'Europe/Kyiv' },
  ];
  const expected = { name: 'CalendarError', code: 'INVALID_VALUE' };
  for (const time of cases) {
    assert.throws(() => calendar.toInstant(time), expected);
  }
  assert.throws(() => calendar.toInstant('2026-02-20'), TypeError);
});

test('FR-EVENT-66 FR-ICS-89: depth of components', () => {
  const { Calendar, CalendarEvent, parser, serializer } = metacalendar;
  const nest = (count) => {
    let node = { name: 'X-A', properties: [], components: [] };
    for (let i = 1; i < count; i++) node = { ...node, components: [node] };
    return node;
  };
  const start = utc('2026-01-05T09:00:00');
  const alarm = { action: 'AUDIO', trigger: 'PT0S' };
  const places = [
    [99, (node) => new Calendar({ components: [node] })],
    [98, (node) => new CalendarEvent({ uid: '1', start, components: [node] })],
    [
      97,
      (node) => {
        const alarms = [{ ...alarm, components: [node] }];
        return new Calendar({ events: [{ uid: '1', start, alarms }] });
      },
    ],
  ];
  for (const [deepest, create] of places) {
    create(nest(deepest));
    for (const count of [deepest + 1, 50000]) {
      assert.throws(() => create(nest(count)), { code: 'LIMIT_EXCEEDED' });
    }
  }
  const calendar = new Calendar({ components: [nest(99)] });
  const options = { limits: { depth: 100 } };
  const texts = [calendar.toICS(), JSON.stringify(calendar)];
  texts.push(serializer.jcal(calendar));
  const readers = [Calendar.fromICS, Calendar.fromJSON, parser.jcal];
  for (const [index, read] of readers.entries()) {
    read(texts[index], options);
    const deeper = { limits: { depth: 1e6 } };
    assert.throws(() => read(texts[index], deeper), TypeError);
  }
});

test('FR-ICS-90 NFR-6: number of items in every format', () => {
  const { Calendar, CalendarEvent, parser, serializer } = metacalendar;
  const start = utc('2026-01-05T09:00:00');
  const fields = { uid: '1', stamp: start, categories: ['a', 'b;c'] };
  const calendar = new Calendar({ events: [{ ...fields, start }] });
  const [event] = calendar.events;
  const cases = [
    [Calendar.fromICS, calendar.toICS()],
    [parser.ics, calendar.toICS().replaceAll('\r\n', '\n')],
    [Calendar.fromJSON, JSON.stringify(calendar, null, 2)],
    [CalendarEvent.fromJSON, JSON.stringify(event)],
    [parser.jcal, serializer.jcal(calendar)],
  ];
  for (const [read, text] of cases) {
    const items = text.match(/[\n,;[{]/g).length;
    read(text, { limits: { items } });
    const check = () => read(text, { limits: { items: items - 1 } });
    assert.throws(check, { code: 'LIMIT_EXCEEDED', line: 0 });
  }
});

test('FR-ZONE-52: writing of many zones over many years', () => {
  const { Calendar } = metacalendar;
  const list = Intl.supportedValuesOf('timeZone');
  const create = (first, last) =>
    new Calendar({
      events: list.map((zone, index) => ({
        uid: `${index}`,
        stamp: utc('2026-01-05T09:00:00'),
        start: { kind: 'zoned', value: first, zone },
        include: [{ kind: 'zoned', value: last, zone }],
      })),
    });
  const wide = create('0001-01-05T09:00:00', '9999-01-05T09:00:00');
  assert.throws(() => wide.toICS(), { code: 'LIMIT_EXCEEDED' });
  const usual = create('2016-01-05T09:00:00', '2026-01-05T09:00:00');
  const { zones } = Calendar.fromICS(usual.toICS());
  assert.strictEqual(
    zones.length,
    list.filter((name) => name !== 'UTC').length,
  );
});
