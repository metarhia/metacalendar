'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { sameAddress } = require('../lib/value.js');
const { request, reply, cancel, apply } = require('../lib/scheduling.js');
const { checkCalendar } = require('../lib/schema.js');
const { Zones } = require('../lib/zone.js');
const { buildZone } = require('../lib/zone-builder.js');
const { occurrences } = require('../lib/occurrence.js');
const ics = require('../lib/format/ics.js');
const {
  KYIV,
  NEW_YORK,
  utc,
  zoned,
  floating,
  day,
  plain,
  property,
  failure,
} = require('../tools/testing.js');

const MARCUS = 'mailto:marcus@metarhia.com';
const ANN = 'mailto:ann@example.com';
const BOB = 'mailto:bob@example.com';
const UID = 'call-1';
const FULL = '2026-01-01T00:00:00Z';

const minute = (number) =>
  utc(`2026-01-01T10:${String(number).padStart(2, '0')}:00`);

const T0 = minute(0);
const T1 = minute(1);
const T2 = minute(2);
const T3 = minute(3);

const zone = (name, offset) => ({
  name: 'VTIMEZONE',
  properties: [property('TZID', name)],
  components: [
    {
      name: 'STANDARD',
      properties: [
        property('DTSTART', '19700101T000000'),
        property('TZOFFSETFROM', offset),
        property('TZOFFSETTO', offset),
      ],
      components: [],
    },
  ],
});

const ALARM = { action: 'AUDIO', trigger: '-PT5M' };
const RANGE = { 'RECURRENCE-ID': { RANGE: ['THISANDFUTURE'] } };

const createEvent = (fields = {}) => ({
  uid: UID,
  start: zoned('2026-01-05T09:00:00'),
  end: zoned('2026-01-05T10:00:00'),
  stamp: T0,
  summary: 'Weekly call',
  organizer: { address: MARCUS, name: 'Marcus' },
  attendees: [
    { address: ANN, name: 'Ann', status: 'NEEDS-ACTION', rsvp: true },
    { address: BOB, status: 'NEEDS-ACTION', rsvp: true },
  ],
  ...fields,
});
const createSeries = (fields = {}) =>
  createEvent({ rule: { freq: 'WEEKLY', count: 4 }, ...fields });
// The second instance is on 12 January
const SECOND = zoned('2026-01-12T09:00:00');
const createOverride = (fields = {}) =>
  createEvent({
    start: zoned('2026-01-12T14:00:00'),
    end: zoned('2026-01-12T15:00:00'),
    recurrenceId: SECOND,
    ...fields,
  });

const deepFreeze = (value) => {
  if (typeof value !== 'object' || value === null) return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
};

// Everything given to the functions is frozen, so a change of it would throw
const calendar = (events, fields = {}) =>
  deepFreeze(checkCalendar({ events, ...fields }));
const message = (method, events, fields = {}) =>
  calendar(events, { method, ...fields });

const without = (record, ...names) => {
  const copy = { ...record };
  for (const name of names) delete copy[name];
  return copy;
};
const same = (actual, expected) =>
  assert.deepStrictEqual(plain(actual), plain(expected));

const statusOf = (event, address) =>
  event.attendees.find((item) => item.address === address).status;
const series = ({ events }) => events.find((item) => !item.recurrenceId);
const overrides = ({ events }) => events.filter((item) => item.recurrenceId);

const starts = (data) => {
  const from = Date.parse(FULL);
  const to = Date.parse('2027-01-01T00:00:00Z');
  return [...occurrences(data, { from, to })].map(({ startsAt }) =>
    new Date(startsAt).toISOString().slice(0, 16),
  );
};

test('FR-SCHED-67 FR-SCHED-68: addresses', () => {
  assert.strictEqual(sameAddress(ANN, 'MAILTO:Ann@Example.COM'), true);
  assert.strictEqual(sameAddress(ANN, BOB), false);
  assert.strictEqual(sameAddress('urn:x:a', 'urn:x:a'), true);
  assert.strictEqual(sameAddress('urn:x:a', 'urn:x:A'), false);
  assert.strictEqual(sameAddress(ANN, 'ann@example.com'), false);
});

test('AC-39 FR-SCHED-2 FR-SCHED-3 FR-SCHED-4 FR-SCHED-10: request', () => {
  const other = createEvent({ uid: 'other' });
  const source = calendar([createSeries(), other, createOverride()], {
    extra: [property('X-WR-CALNAME', 'Private')],
    components: [{ name: 'VTODO', properties: [], components: [] }],
  });
  const result = request(source, UID, T1);
  assert.deepStrictEqual(Object.keys(result).sort(), ['events', 'method']);
  assert.strictEqual(result.method, 'REQUEST');
  same(result.events, [
    createSeries({ stamp: T1 }),
    createOverride({ stamp: T1 }),
  ]);
  const text = ics.serialize(result);
  assert.match(text, /\r\nMETHOD:REQUEST\r\n/);
  assert.strictEqual(text.match(/BEGIN:VEVENT/g).length, 2);
  assert.strictEqual(text.match(/ORGANIZER/g).length, 2);
  assert.strictEqual(text.match(/ATTENDEE/g).length, 4);
});

test('AC-40 FR-SCHED-11 FR-SCHED-12 FR-SCHED-16: refused requests', () => {
  const check = (events, uid, expected) =>
    assert.throws(() => request(calendar(events), uid, T1), failure(expected));
  const event = createEvent();
  check([event], 'unknown', 'UNKNOWN_UID');
  check([without(event, 'organizer')], UID, 'MISSING_PROPERTY');
  check([without(event, 'attendees')], UID, 'MISSING_PROPERTY');
  const alone = without(createOverride(), 'attendees');
  check([createSeries(), alone], UID, 'MISSING_PROPERTY');
  check([createEvent({ status: 'CANCELLED' })], UID, 'INVALID_VALUE');
});

test('FR-SCHED-13 FR-SCHED-14 FR-SCHED-15: fields of a request', () => {
  const comment = property('COMMENT', 'Hi');
  const extra = [property('REQUEST-STATUS', '2.0;Success'), comment];
  const event = createEvent({ sequence: 3, extra, alarms: [ALARM] });
  const source = calendar([without(event, 'summary')]);
  const [result] = request(source, UID, T1).events;
  assert.strictEqual(result.summary, '');
  assert.strictEqual(result.sequence, 3);
  same(result.extra, [comment]);
  same(result.alarms, [ALARM]);
  const [simple] = request(calendar([createEvent()]), UID, T1).events;
  assert.strictEqual('sequence' in simple, false);
});

test('FR-SCHED-17: a cancelled override becomes an EXDATE', () => {
  const override = createOverride({ status: 'CANCELLED', sequence: 2 });
  const first = zoned('2026-01-05T09:00:00');
  const events = [createSeries({ sequence: 1, exclude: [first] }), override];
  const result = request(calendar(events), UID, T1);
  assert.strictEqual(result.events.length, 1);
  same(result.events[0].exclude, [first, SECOND]);
  assert.strictEqual(result.events[0].sequence, 2);
  assert.deepStrictEqual(starts(result), [
    '2026-01-19T07:00',
    '2026-01-26T07:00',
  ]);
  const high = [createSeries({ sequence: 5 }), override];
  assert.strictEqual(request(calendar(high), UID, T1).events[0].sequence, 5);
});

test('FR-SCHED-18: cancelled overrides that a request can not hold', () => {
  const alone = createOverride({ status: 'CANCELLED' });
  const range = { ...alone, params: RANGE };
  for (const events of [[alone], [createSeries(), range]]) {
    const run = () => request(calendar(events), UID, T1);
    assert.throws(run, failure('INVALID_VALUE'));
  }
});

test('AC-41 FR-SCHED-19 FR-SCHED-20 FR-SCHED-21 FR-SCHED-25: reply', () => {
  const event = createSeries({
    sequence: 2,
    alarms: [ALARM],
    description: 'Long',
    extra: [property('COMMENT', 'Of the organizer')],
  });
  const source = message('REQUEST', [event]);
  const result = reply(
    source,
    UID,
    'mailto:ANN@example.com',
    'ACCEPTED',
    {},
    T1,
  );
  same(result, {
    method: 'REPLY',
    events: [
      {
        uid: UID,
        start: event.start,
        end: event.end,
        stamp: T1,
        summary: 'Weekly call',
        sequence: 2,
        organizer: event.organizer,
        attendees: [{ address: ANN, name: 'Ann', status: 'ACCEPTED' }],
      },
    ],
  });
});

test('FR-SCHED-21: a kept PARTSTAT or RSVP gives way to the answer', () => {
  const params = { PARTSTAT: ['X-MAYBE'], RSVP: ['YES'], CUTYPE: ['ROOM'] };
  const source = calendar([
    createEvent({ attendees: [{ address: ANN, params }] }),
  ]);
  const result = reply(source, UID, ANN, 'DECLINED', undefined, T1);
  same(result.events[0].attendees, [
    { address: ANN, status: 'DECLINED', params: { CUTYPE: ['ROOM'] } },
  ]);
});

test('AC-42 FR-SCHED-22 FR-SCHED-23 FR-SCHED-24: refused replies', () => {
  const source = calendar([createEvent()]);
  const check = (uid, address, status, expected) => {
    const run = () => reply(source, uid, address, status, {}, T1);
    assert.throws(run, failure(expected));
  };
  check(UID, 'mailto:eve@example.com', 'ACCEPTED', 'NOT_PARTICIPANT');
  check('unknown', ANN, 'ACCEPTED', 'UNKNOWN_UID');
  check(UID, ANN, 'DELEGATED', 'INVALID_VALUE');
  check(UID, ANN, 'NEEDS-ACTION', 'INVALID_VALUE');
  const orphan = calendar([without(createEvent(), 'organizer')]);
  assert.throws(
    () => reply(orphan, UID, ANN, 'ACCEPTED', {}, T1),
    failure('MISSING_PROPERTY'),
  );
});

test('FR-SCHED-26: a reply uses only one zone', () => {
  const end = zoned('2026-01-05T10:00:00', NEW_YORK);
  const flight = calendar([createEvent({ end })]);
  const [first] = reply(flight, UID, ANN, 'ACCEPTED', {}, T1).events;
  same(first.start, createEvent().start);
  assert.strictEqual('end' in first, false);
  const start = zoned('2026-01-12T14:00:00', NEW_YORK);
  const moved = createOverride({ start, end: undefined });
  const source = calendar([createSeries(), moved]);
  const options = { recurrenceId: SECOND };
  const result = reply(source, UID, ANN, 'ACCEPTED', options, T1);
  assert.strictEqual('start' in result.events[0], false);
  assert.strictEqual('end' in result.events[0], false);
  same(result.events[0].recurrenceId, SECOND);
  const text = ics.serialize(result);
  assert.strictEqual(text.match(/BEGIN:VTIMEZONE/g).length, 1);
});

test('FR-SCHED-71: one escaped comment', () => {
  const extra = [property('COMMENT', 'Old')];
  const source = calendar([createEvent({ extra })]);
  const options = { comment: 'Ill; sorry,\nAnn' };
  const expected = [property('COMMENT', 'Ill\\; sorry\\,\\nAnn')];
  const answer = reply(source, UID, ANN, 'DECLINED', options, T1);
  same(answer.events[0].extra, expected);
  same(cancel(source, UID, options, T1).events[0].extra, expected);
  const wrong = { comment: 5 };
  assert.throws(() => cancel(source, UID, wrong, T1), TypeError);
});

test('FR-SCHED-27 FR-SCHED-28: the series, or each override alone', () => {
  const both = calendar([createSeries(), createOverride()]);
  const whole = reply(both, UID, ANN, 'ACCEPTED', {}, T1);
  assert.strictEqual(whole.events.length, 1);
  assert.strictEqual('recurrenceId' in whole.events[0], false);

  const third = zoned('2026-01-19T09:00:00');
  const next = createOverride({ start: third, end: undefined });
  const alone = calendar([createOverride(), { ...next, recurrenceId: third }]);
  const each = reply(alone, UID, ANN, 'ACCEPTED', {}, T1);
  const ids = each.events.map(({ recurrenceId }) => recurrenceId);
  same(ids, [SECOND, third]);
  same(each.events[0].start, zoned('2026-01-12T14:00:00'));

  // 09:00 in New York is 14:00 in UTC in January, 09:00 in Kyiv is 07:00
  const other = zoned('2026-01-19T09:00:00', NEW_YORK);
  const mixed = calendar([createOverride(), { ...next, recurrenceId: other }]);
  for (const result of [
    reply(mixed, UID, ANN, 'ACCEPTED', {}, T1),
    cancel(mixed, UID, {}, T1),
  ]) {
    const times = result.events.map(({ recurrenceId }) => recurrenceId);
    same(times, [utc('2026-01-12T07:00:00'), utc('2026-01-19T14:00:00')]);
    for (const event of result.events) {
      assert.strictEqual('start' in event || 'end' in event, false);
    }
  }
});

test('AC-65 FR-SCHED-72: a reply for one instance', () => {
  const source = message('REQUEST', [createSeries({ sequence: 1 })]);
  const options = { recurrenceId: SECOND, comment: 'Ill' };
  const result = reply(source, UID, ANN, 'DECLINED', options, T1);
  assert.strictEqual(result.events.length, 1);
  const [event] = result.events;
  same(event.recurrenceId, SECOND);
  same(event.start, SECOND);
  same(event.end, zoned('2026-01-12T10:00:00'));
  assert.strictEqual(event.sequence, 1);
  assert.strictEqual(event.attendees.length, 1);
  assert.strictEqual(event.attendees[0].status, 'DECLINED');
  assert.match(ics.serialize(result), /\r\nCOMMENT:Ill\r\n/);

  const changed = createOverride({ sequence: 4, summary: 'Moved' });
  const both = calendar([createSeries(), changed]);
  // The same instance, given in UTC
  const same2 = { recurrenceId: utc('2026-01-12T07:00:00') };
  const [other] = reply(both, UID, ANN, 'ACCEPTED', same2, T1).events;
  assert.strictEqual(other.summary, 'Moved');
  assert.strictEqual(other.sequence, 4);
  same(other.recurrenceId, same2.recurrenceId);
});

test('FR-SCHED-73: RECURRENCE-ID that is not an instance', () => {
  const excluded = zoned('2026-01-19T09:00:00');
  const source = calendar([createSeries({ exclude: [excluded] })]);
  const wrong = [
    zoned('2026-01-13T09:00:00'),
    zoned('2026-02-02T09:00:00'),
    day('2026-01-12'),
    excluded,
  ];
  for (const recurrenceId of wrong) {
    const options = { recurrenceId };
    const answer = () => reply(source, UID, ANN, 'ACCEPTED', options, T1);
    assert.throws(answer, failure('INVALID_VALUE'));
    const remove = () => cancel(source, UID, options, T1);
    assert.throws(remove, failure('INVALID_VALUE'));
  }
  const alone = calendar([createOverride()]);
  const options = { recurrenceId: zoned('2026-01-19T09:00:00') };
  assert.throws(
    () => reply(alone, UID, ANN, 'ACCEPTED', options, T1),
    failure('INVALID_VALUE'),
  );
});

test('FR-SCHED-72: instances of RDATE, all-day and floating series', () => {
  const start = utc('2026-01-20T12:00:00');
  const period = { start, duration: 'PT3H' };
  const added = zoned('2026-01-21T09:00:00');
  const raw = '20260122T070000Z';
  const extra = [property('RDATE', raw, { 'X-A': ['1'] })];
  const dates = calendar([createEvent({ include: [period, added], extra })]);
  const check = (source, recurrenceId, expected) => {
    const options = { recurrenceId };
    const message = cancel(source, UID, options, T1);
    const target = apply(source, message);
    const [event] = overrides(target);
    same(
      [event.recurrenceId, event.start, event.end, event.duration],
      [recurrenceId, ...expected],
    );
    assert.strictEqual('include' in event || 'rule' in event, false);
  };
  const local = zoned('2026-01-20T14:00:00');
  check(dates, local, [local, undefined, 'PT3H']);
  check(dates, added, [added, zoned('2026-01-21T10:00:00'), undefined]);
  const third = zoned('2026-01-22T09:00:00');
  check(dates, third, [third, zoned('2026-01-22T10:00:00'), undefined]);
  const rule = { freq: 'DAILY', until: day('2026-01-07') };
  const fields = { rule, start: day('2026-01-05'), end: day('2026-01-07') };
  const allDay = calendar([createEvent(fields)]);
  const last = day('2026-01-07');
  check(allDay, last, [last, day('2026-01-09'), undefined]);
  const morning = floating('2026-01-05T09:00:00');
  const daily = { freq: 'DAILY' };
  const local2 = createEvent({ rule: daily, start: morning, duration: 'P1D' });
  const next = floating('2026-01-08T09:00:00');
  const everywhere = calendar([without(local2, 'end')]);
  check(everywhere, next, [next, undefined, 'P1D']);
});

test('AC-45 FR-SCHED-29 FR-SCHED-30 FR-SCHED-31 FR-SCHED-33: cancel', () => {
  const extra = [property('REQUEST-STATUS', '2.0;Success')];
  const event = createSeries({ sequence: 1, alarms: [ALARM], extra });
  const source = calendar([event]);
  const result = cancel(source, UID, undefined, T1);
  same(result, {
    method: 'CANCEL',
    events: [
      {
        uid: UID,
        start: event.start,
        stamp: T1,
        summary: 'Weekly call',
        status: 'CANCELLED',
        sequence: 2,
        organizer: event.organizer,
        attendees: event.attendees,
      },
    ],
  });
  const target = apply(calendar([event]), result);
  assert.strictEqual(target.events[0].status, 'CANCELLED');
  const higher = calendar([event, createOverride({ sequence: 6 })]);
  assert.strictEqual(cancel(higher, UID, {}, T1).events[0].sequence, 7);
});

test('FR-SCHED-34 FR-SCHED-75: refused cancellations', () => {
  const event = createEvent();
  const check = (events, uid, options, expected) => {
    const run = () => cancel(calendar(events), uid, options, T1);
    assert.throws(run, failure(expected));
  };
  check([event], 'unknown', {}, 'UNKNOWN_UID');
  check([without(event, 'organizer')], UID, {}, 'MISSING_PROPERTY');
  check([event], UID, { attendees: [] }, 'INVALID_VALUE');
  const eve = 'mailto:eve@example.com';
  check([event], UID, { attendees: [ANN, eve] }, 'NOT_PARTICIPANT');
  const source = calendar([event]);
  const wrong = { attendees: ANN };
  assert.throws(() => cancel(source, UID, wrong, T1), TypeError);
});

test('AC-67 FR-SCHED-32 FR-SCHED-53: cancel one instance', () => {
  const source = calendar([createSeries()]);
  const result = cancel(source, UID, { recurrenceId: SECOND }, T1);
  assert.strictEqual(result.events.length, 1);
  same(result.events[0].recurrenceId, SECOND);
  assert.match(ics.serialize(result), /RECURRENCE-ID;TZID=Europe\/Kyiv:2026/);
  const target = apply(source, result);
  assert.strictEqual(series(target), source.events[0]);
  const [override] = overrides(target);
  same(override, {
    ...without(createSeries(), 'rule'),
    start: SECOND,
    end: zoned('2026-01-12T10:00:00'),
    recurrenceId: SECOND,
    stamp: T1,
    sequence: 1,
    status: 'CANCELLED',
  });
  assert.deepStrictEqual(starts(target), [
    '2026-01-05T07:00',
    '2026-01-19T07:00',
    '2026-01-26T07:00',
  ]);
  assert.strictEqual(apply(target, result), target);
});

test('AC-68 FR-SCHED-55 FR-SCHED-74 FR-SCHED-76: uninvite', () => {
  const source = calendar([createSeries({ status: 'CONFIRMED' })]);
  const options = { attendees: ['MAILTO:bob@example.com'] };
  const result = cancel(source, UID, options, T1);
  const [sent] = result.events;
  assert.deepStrictEqual(
    sent.attendees.map(({ address }) => address),
    [BOB],
  );
  assert.strictEqual('status' in sent, false);
  const [event] = apply(source, result).events;
  same(
    event,
    createSeries({
      status: 'CONFIRMED',
      sequence: 1,
      stamp: T1,
      attendees: [createEvent().attendees[0]],
    }),
  );
  const one = { ...options, recurrenceId: SECOND };
  const target = apply(source, cancel(source, UID, one, T1));
  assert.strictEqual(series(target), source.events[0]);
  const [override] = overrides(target);
  assert.strictEqual(override.attendees.length, 1);
  assert.strictEqual(override.attendees[0].address, ANN);
  assert.strictEqual(override.status, 'CONFIRMED');
  assert.strictEqual(override.sequence, 1);
  assert.strictEqual(starts(target).length, 4);
});

test('FR-SCHED-55: no STATUS and no attendees cancel the event', () => {
  const event = without(createEvent({ sequence: 1 }), 'attendees');
  const source = calendar([createEvent()]);
  const target = apply(source, message('CANCEL', [event]));
  assert.strictEqual(target.events[0].status, 'CANCELLED');
  const everybody = cancel(source, UID, { attendees: [ANN, BOB] }, T1);
  const [left] = apply(source, everybody).events;
  assert.strictEqual('attendees' in left || 'status' in left, false);
});

test('FR-SCHED-74: only overrides with the attendee are sent', () => {
  const third = zoned('2026-01-19T09:00:00');
  const [ann] = createEvent().attendees;
  const alone = createOverride({ attendees: [ann], recurrenceId: third });
  const source = calendar([createOverride(), alone]);
  const { events } = cancel(source, UID, { attendees: [BOB] }, T1);
  assert.strictEqual(events.length, 1);
  same(events[0].recurrenceId, SECOND);
});

test('AC-46 FR-SCHED-35: unsupported messages', () => {
  const source = calendar([createEvent()]);
  const methods = ['COUNTER', 'PUBLISH', 'ADD', 'REFRESH', 'CONSTRUCTOR'];
  const messages = methods.map((method) => message(method, [createEvent()]));
  // RFC 5546, 3.2.6: REFRESH has no DTSTART
  const { start: ignored, ...bare } = createEvent({ rule: undefined });
  assert.ok(ignored);
  messages.push(calendar([bare], { method: 'REFRESH' }));
  messages.push(calendar([createEvent()]));
  const components = [{ name: 'VTODO', properties: [], components: [] }];
  messages.push(calendar([], { method: 'REQUEST', components }));
  for (const item of messages) {
    assert.throws(() => apply(source, item), failure('UNSUPPORTED_METHOD'));
  }
});

test('FR-SCHED-69: an unsupported method is kept in ICS', () => {
  const source = message('COUNTER', [createEvent()]);
  same(ics.parse(ics.serialize(source)).method, 'COUNTER');
});

// Tables of RFC 5546, sections 3.2.2, 3.2.3 and 3.2.5
test('FR-SCHED-6: a message without a required property', () => {
  const required = {
    REQUEST: ['stamp', 'start', 'summary', 'organizer', 'attendees'],
    REPLY: ['stamp', 'organizer', 'attendees'],
    CANCEL: ['stamp', 'organizer'],
  };
  const source = calendar([createEvent()]);
  const event = createEvent({ sequence: 1 });
  const [attendee] = event.attendees;
  for (const method of Object.keys(required)) {
    const attendees = [attendee];
    for (const name of required[method]) {
      const data = without({ ...event, attendees }, name);
      const item = { method, events: [data] };
      const run = () => apply(source, item);
      assert.throws(run, failure('MISSING_PROPERTY'), `${method} ${name}`);
    }
  }
});

test('RFC 5546 3.2.2 3.2.3 3.2.5: properties of built messages', () => {
  const required = {
    REQUEST: ['UID', 'DTSTAMP', 'ORGANIZER', 'ATTENDEE', 'DTSTART', 'SUMMARY'],
    REPLY: ['UID', 'DTSTAMP', 'ORGANIZER', 'ATTENDEE'],
    CANCEL: ['UID', 'DTSTAMP', 'ORGANIZER', 'ATTENDEE', 'SEQUENCE', 'STATUS'],
  };
  const extra = [property('REQUEST-STATUS', '2.0;Success')];
  const event = createSeries({ alarms: [ALARM], extra });
  const source = calendar([without(event, 'summary')]);
  const messages = [
    request(source, UID, T1),
    reply(source, UID, ANN, 'ACCEPTED', {}, T1),
    cancel(source, UID, {}, T1),
  ];
  for (const item of messages) {
    const all = ics.serialize(item).split('\r\n');
    const lines = all.slice(all.indexOf('BEGIN:VEVENT'));
    const count = (name) =>
      lines.filter((line) => line.split(/[;:]/)[0] === name).length;
    const { method } = item;
    for (const name of required[method]) {
      const expected = name === 'ATTENDEE' && method !== 'REPLY' ? 2 : 1;
      assert.strictEqual(count(name), expected, `${method} ${name}`);
    }
    assert.strictEqual(count('REQUEST-STATUS'), 0);
    assert.strictEqual(count('RECURRENCE-ID'), 0);
    assert.strictEqual(all.includes(`METHOD:${method}`), true);
    const hasAlarm = lines.includes('BEGIN:VALARM');
    assert.strictEqual(hasAlarm, method === 'REQUEST');
  }
});

test('FR-SCHED-7 FR-SCHED-40: no SEQUENCE is 0, no stamp is old', () => {
  const source = calendar([createEvent({ sequence: 0 })]);
  const later = message('REQUEST', [createEvent({ stamp: T1 })]);
  same(apply(source, later).events[0].stamp, T1);
  const first = message('REQUEST', [createEvent()]);
  assert.strictEqual(apply(source, first), source);
  const unknown = calendar([without(createEvent(), 'stamp')]);
  same(apply(unknown, first).events[0].stamp, T0);
});

test('FR-SCHED-8 FR-SCHED-60: messages with a wrong set', () => {
  const source = calendar([createEvent()]);
  const other = createEvent({ uid: 'other' });
  const two = message('REQUEST', [createEvent(), other]);
  assert.throws(() => apply(source, two), failure('INVALID_VALUE'));
  const answer = message('REPLY', [createEvent()]);
  assert.throws(() => apply(source, answer), failure('INVALID_VALUE'));
});

test('FR-SCHED-9: forbidden properties are not copied', () => {
  const comment = property('COMMENT', 'Hi');
  const extra = [property('REQUEST-STATUS', '2.0;Success'), comment];
  const invited = message('REQUEST', [createEvent({ extra })]);
  same(apply({}, invited).events[0].extra, [comment]);
  const fields = { extra, alarms: [ALARM], recurrenceId: SECOND, sequence: 1 };
  const third = zoned('2026-01-19T09:00:00');
  const source = calendar([createOverride({ recurrenceId: third })]);
  const removed = message('CANCEL', [createEvent(fields)]);
  const event = apply(source, removed).events[1];
  same(event.extra, [comment]);
  assert.strictEqual('alarms' in event, false);
});

test('FR-SCHED-1 FR-SCHED-36 FR-SCHED-37 FR-SCHED-38: the rest stays', () => {
  const other = createEvent({ uid: 'other' });
  const extra = [property('X-WR-CALNAME', 'Mine')];
  const source = calendar([other, createEvent()], {
    extra,
    product: 'Test',
    method: 'PUBLISH',
  });
  const before = plain(source);
  const changed = createEvent({ sequence: 1, summary: 'New' });
  const result = apply(source, message('REQUEST', [changed]));
  assert.notStrictEqual(result, source);
  same(result, { ...before, events: [other, changed] });
  const eve = [{ address: 'mailto:eve@example.com', status: 'ACCEPTED' }];
  const bad = message('REPLY', [createEvent({ attendees: eve })]);
  assert.throws(() => apply(source, bad), failure('NOT_PARTICIPANT'));
  same(source, before);
});

test('AC-44 FR-SCHED-39: the table of revisions', () => {
  const source = calendar([createEvent({ sequence: 2, stamp: T1 })]);
  const cases = [
    [3, T0, true],
    [2, T2, true],
    [2, T1, false],
    [2, T0, false],
    [1, T3, false],
  ];
  for (const [sequence, stamp, expected] of cases) {
    const event = createEvent({ sequence, stamp });
    for (const method of ['REQUEST', 'CANCEL']) {
      const item = message(method, [event]);
      const result = apply(source, item);
      assert.strictEqual(result !== source, expected);
      if (expected) assert.strictEqual(apply(result, item), result);
    }
  }
});

test('FR-SCHED-41 FR-SCHED-42 FR-SCHED-45: added and replaced', () => {
  const override = createOverride();
  const invited = apply({}, message('REQUEST', [override]));
  same(invited, { events: [override] });
  const source = calendar([createSeries({ sequence: 2 })]);
  const old = message('REQUEST', [createOverride({ sequence: 1, stamp: T3 })]);
  assert.strictEqual(apply(source, old), source);
  const recent = createOverride({ sequence: 2 });
  const added = apply(source, message('REQUEST', [recent]));
  same(added.events, [source.events[0], recent]);
  // The same instance in UTC has the same key
  const recurrenceId = utc('2026-01-12T07:00:00');
  const moved = createOverride({ sequence: 3, recurrenceId, summary: 'New' });
  const replaced = apply(added, message('REQUEST', [moved]));
  same(replaced.events, [source.events[0], moved]);
  const cancelled = createOverride({ sequence: 1, status: 'CANCELLED' });
  const late = apply(source, message('CANCEL', [cancelled]));
  assert.strictEqual(late, source);
});

test('FR-SCHED-41: overrides that come with a newer series are kept', () => {
  const source = calendar([createSeries({ sequence: 2 })]);
  const events = [
    createOverride({ sequence: 1 }),
    createSeries({ sequence: 3 }),
  ];
  const result = apply(source, message('REQUEST', events));
  assert.strictEqual(result.events.length, 2);
});

test('FR-SCHED-43 FR-SCHED-44: overrides under a newer series', () => {
  const at = (day) => zoned(`2026-01-${day}T09:00:00`);
  const create = (day, sequence, summary = 'Old') =>
    createOverride({ recurrenceId: at(day), sequence, summary });
  const source = calendar([
    createSeries(),
    create(12, 1),
    create(19, 2),
    create(26, 1),
  ]);
  const events = [createSeries({ sequence: 2 }), create(26, 2, 'New')];
  const result = apply(source, message('REQUEST', events));
  const summary = result.events.map((event) => [
    event.recurrenceId?.value.slice(8, 10),
    event.summary,
  ]);
  assert.deepStrictEqual(summary, [
    [undefined, 'Weekly call'],
    ['19', 'Old'],
    ['26', 'New'],
  ]);
});

const instantOf = (data, value) =>
  new Date(new Zones({ components: data.zones }).toInstant(value))
    .toISOString()
    .slice(0, 16);
const zoneNames = ({ zones = [] }) =>
  zones.map(({ properties }) => properties[0].value);

test('FR-SCHED-46 FR-SCHED-47: zones that are added and not added', () => {
  const start = zoned('2026-01-05T09:00:00', 'Office');
  const event = without(createEvent({ start }), 'end');
  const zones = [zone('Office', '+0330'), zone('Unused', '+0100')];
  const invitation = message('REQUEST', [event], { zones });
  const result = apply({}, invitation);
  assert.deepStrictEqual(zoneNames(result), ['Office']);
  assert.strictEqual(instantOf(result, start), '2026-01-05T05:30');
  const next = { ...event, sequence: 1 };
  const renamed = zone('Office', '+0330');
  renamed.properties.push(property('X-A', '1'));
  const update = message('REQUEST', [next], { zones: [renamed] });
  assert.deepStrictEqual(zoneNames(apply(result, update)), ['Office']);

  // A system zone with the VTIMEZONE of another program
  const first = Date.UTC(2026, 0, 1);
  const kyiv = [buildZone(KYIV, first, first)];
  const usual = message('REQUEST', [createEvent()], { zones: kyiv });
  assert.strictEqual('zones' in apply({}, usual), false);
});

test('FR-SCHED-48: a zone with other offsets gets a new name', () => {
  const start = zoned('2026-01-05T09:00:00', 'Office');
  const extra = [
    property('RDATE', '20260106T090000', { TZID: ['Office'], 'X-A': ['1'] }),
  ];
  const event = createEvent({
    start,
    end: zoned('2026-01-05T10:00:00', 'Office'),
    exclude: [zoned('2026-01-07T09:00:00', 'Office')],
    extra,
  });
  const zones = [zone('Office', '+0500')];
  const invitation = message('REQUEST', [event], { zones });
  const own = createEvent({ uid: 'own', start, end: undefined });
  const source = calendar([own], { zones: [zone('Office', '+0100')] });
  const result = apply(source, invitation);
  assert.deepStrictEqual(zoneNames(result), ['Office', 'Office-2']);
  const [stored, added] = result.events;
  assert.strictEqual(instantOf(result, stored.start), '2026-01-05T08:00');
  assert.strictEqual(instantOf(result, added.start), '2026-01-05T04:00');
  assert.strictEqual(added.end.zone, 'Office-2');
  assert.strictEqual(added.exclude[0].zone, 'Office-2');
  assert.deepStrictEqual(added.extra[0].params.TZID, ['Office-2']);
  // An update uses the zone that is already there
  const next = message('REQUEST', [{ ...event, sequence: 1 }], { zones });
  assert.deepStrictEqual(zoneNames(apply(result, next)), zoneNames(result));
  const third = [zone('Office', '+0700')];
  const other = { ...event, uid: 'third' };
  const more = apply(result, message('REQUEST', [other], { zones: third }));
  assert.deepStrictEqual(zoneNames(more), ['Office', 'Office-2', 'Office-3']);
  assert.strictEqual(instantOf(more, more.events[2].start), '2026-01-05T02:00');
});

test('FR-SCHED-48: system names', () => {
  // Etc/GMT-2 is a zone itself, so this name is not free
  const start = zoned('2026-01-05T09:00:00', 'Etc/GMT');
  const event = without(createEvent({ start }), 'end');
  const zones = [zone('Etc/GMT', '+0500')];
  const result = apply({}, message('REQUEST', [event], { zones }));
  const [{ start: moved }] = result.events;
  assert.strictEqual(/^Etc\/GMT-\d+$/.test(moved.zone), true);
  assert.strictEqual(moved.zone, 'Etc/GMT-15');
  assert.strictEqual(instantOf(result, moved), '2026-01-05T04:00');

  // The source redefines a name that the message takes from the system
  const source = calendar([createEvent({ uid: 'own' })], {
    zones: [zone(KYIV, '+0900')],
  });
  const target = apply(source, message('REQUEST', [createEvent()]));
  assert.strictEqual(target.events[1].start.zone, 'Europe/Kyiv-2');
  assert.strictEqual(
    instantOf(target, target.events[1].start),
    '2026-01-05T07:00',
  );
});

test('FR-SCHED-47: a difference in the future counts', () => {
  const start = zoned('2026-01-05T09:00:00');
  const winter = message('REQUEST', [createEvent({ start })], {
    zones: [zone(KYIV, '+0200')],
  });
  const result = apply({}, winter);
  assert.strictEqual(result.events[0].start.zone, 'Europe/Kyiv-2');
});

test('FR-SCHED-47: a date shows when a zone is used', () => {
  // Kyiv has the same offsets as the other zone in 1970, but not in 2026
  const first = Date.UTC(1970, 0, 1);
  const { components, ...rest } = buildZone(KYIV, first, first);
  const other = zone(KYIV, '+0900').components[0];
  other.properties[0].value = '20200101T000000';
  const zones = [{ ...rest, components: [...components, other] }];
  const params = { VALUE: ['DATE'], TZID: [KYIV] };
  const extra = [property('X-DUE', '20260106', params)];
  const event = createEvent({ start: T0, end: undefined, extra });
  const result = apply({}, message('REQUEST', [event], { zones }));
  assert.deepStrictEqual(zoneNames(result), ['Europe/Kyiv-2']);
  const [added] = result.events[0].extra;
  assert.deepStrictEqual(added.params.TZID, ['Europe/Kyiv-2']);
});

test('FR-SCHED-49 FR-SCHED-58: unknown uid', () => {
  const [attendee] = createEvent().attendees;
  const event = createEvent({ attendees: [attendee] });
  const source = calendar([createEvent({ uid: 'other' })]);
  for (const method of ['CANCEL', 'REPLY']) {
    const run = () => apply(source, message(method, [event]));
    assert.throws(run, failure('UNKNOWN_UID'));
  }
});

test('FR-SCHED-50 FR-SCHED-51 FR-SCHED-52: cancel of a series', () => {
  const third = zoned('2026-01-19T09:00:00');
  const higher = createOverride({ recurrenceId: third, sequence: 9 });
  const source = calendar([createSeries(), createOverride(), higher]);
  const event = createSeries({ sequence: 1, stamp: T1, status: 'CANCELLED' });
  const result = apply(source, message('CANCEL', [event]));
  const fields = { sequence: 1, stamp: T1, status: 'CANCELLED' };
  same(result.events, [createSeries(fields), createOverride(fields), higher]);
  const late = message('REQUEST', [createSeries({ stamp: T3 })]);
  assert.strictEqual(apply(result, late), result);
});

test('FR-SCHED-53 FR-SCHED-54: a range, an instance with no series', () => {
  const event = {
    ...without(createEvent({ sequence: 1 }), 'end', 'attendees'),
    start: SECOND,
    recurrenceId: SECOND,
    status: 'CANCELLED',
    params: RANGE,
  };
  const source = calendar([createSeries()]);
  const result = apply(source, message('CANCEL', [event]));
  same(overrides(result)[0].params, RANGE);
  assert.deepStrictEqual(starts(result), ['2026-01-05T07:00']);
  const third = zoned('2026-01-19T09:00:00');
  const alone = calendar([createOverride()]);
  const bare = without({ ...event, recurrenceId: third }, 'params', 'start');
  const added = apply(alone, message('CANCEL', [bare]));
  same(added.events[1], { ...bare, start: third });
});

test('AC-43 FR-SCHED-56 FR-SCHED-57 FR-SCHED-63: apply a reply', () => {
  const source = calendar([createEvent({ sequence: 1 })]);
  const answer = reply(source, UID, ANN, 'ACCEPTED', { comment: 'Yes' }, T1);
  const [sent] = answer.events;
  const attendees = [{ ...sent.attendees[0], name: 'Other', role: 'CHAIR' }];
  const changed = { ...sent, attendees, summary: 'Other' };
  const result = apply(source, message('REPLY', [changed]));
  const [ann, bob] = createEvent().attendees;
  const params = {
    'X-REPLY-SEQUENCE': ['1'],
    'X-REPLY-STAMP': ['20260101T100100Z'],
  };
  const expected = [{ ...ann, status: 'ACCEPTED', params }, bob];
  same(result, {
    events: [createEvent({ sequence: 1, attendees: expected })],
  });
});

test('FR-SCHED-56: an answer without a known PARTSTAT', () => {
  const params = { PARTSTAT: ['X-MAYBE'] };
  const attendees = [{ address: ANN, params }];
  const source = calendar([createEvent({ attendees })]);
  const answer = message('REPLY', [createEvent({ attendees, stamp: T1 })]);
  const [event] = checkCalendar(apply(source, answer)).events;
  // RFC 5545, 3.2.12: an unknown value is the same as NEEDS-ACTION
  assert.strictEqual(event.attendees[0].status, 'NEEDS-ACTION');
  const delegated = [{ address: ANN, status: 'DELEGATED' }];
  const other = message('REPLY', [createEvent({ attendees: delegated })]);
  assert.strictEqual(
    statusOf(apply(source, other).events[0], ANN),
    'DELEGATED',
  );
});

test('FR-SCHED-59 FR-SCHED-66: replies that can not be applied', () => {
  const source = calendar([createSeries()]);
  const answer = (address, fields = {}) =>
    message('REPLY', [
      createEvent({ attendees: [{ address, status: 'ACCEPTED' }], ...fields }),
    ]);
  const eve = answer('mailto:eve@example.com');
  assert.throws(() => apply(source, eve), failure('NOT_PARTICIPANT'));
  const recurrenceId = zoned('2026-01-13T09:00:00');
  const wrong = answer(ANN, { recurrenceId });
  assert.throws(() => apply(source, wrong), failure('INVALID_VALUE'));
  const removed = message('CANCEL', [createEvent({ recurrenceId })]);
  assert.throws(() => apply(source, removed), failure('INVALID_VALUE'));
});

test('FR-SCHED-61 FR-SCHED-62: stale replies', () => {
  const source = calendar([createEvent()]);
  const accepted = reply(source, UID, ANN, 'ACCEPTED', {}, T1);
  const declined = reply(source, UID, ANN, 'DECLINED', {}, T2);
  const other = reply(source, UID, BOB, 'TENTATIVE', {}, T1);
  const latest = apply(source, declined);
  assert.strictEqual(apply(latest, accepted), latest);
  assert.strictEqual(apply(latest, declined), latest);
  assert.strictEqual(
    statusOf(apply(latest, other).events[0], BOB),
    'TENTATIVE',
  );
  const moved = calendar([createEvent({ sequence: 1 })]);
  assert.strictEqual(apply(moved, declined), moved);
});

test('FR-SCHED-64: marks of replies stay in the calendar', () => {
  const source = calendar([createEvent()]);
  const answer = reply(source, UID, ANN, 'ACCEPTED', {}, T1);
  const stored = apply(source, answer);
  const messages = [
    request(stored, UID, T2),
    reply(stored, UID, ANN, 'DECLINED', {}, T2),
    cancel(stored, UID, {}, T2),
    cancel(stored, UID, { attendees: [ANN] }, T2),
  ];
  assert.match(JSON.stringify(stored), /X-REPLY/);
  for (const item of messages) {
    assert.doesNotMatch(JSON.stringify(item), /X-REPLY/);
  }
});

test('AC-66 FR-SCHED-65: a reply for one instance', () => {
  const source = calendar([createSeries({ sequence: 1 })]);
  const whole = reply(source, UID, ANN, 'ACCEPTED', {}, T3);
  const accepted = apply(source, whole);
  const options = { recurrenceId: SECOND, comment: 'Ill' };
  const answer = reply(source, UID, ANN, 'DECLINED', options, T2);
  const result = apply(accepted, answer);
  assert.strictEqual(series(result), series(accepted));
  const [override] = overrides(result);
  assert.strictEqual(statusOf(override, ANN), 'DECLINED');
  assert.strictEqual(statusOf(override, BOB), 'NEEDS-ACTION');
  same(override.start, SECOND);
  same(override.stamp, T0);
  assert.strictEqual(override.sequence, 1);
  assert.strictEqual(starts(result).length, 4);
  assert.strictEqual(apply(result, answer), result);
});

test('FR-SCHED-65: an instance under a range keeps its new time', () => {
  const range = createOverride({ params: RANGE, sequence: 1 });
  const source = calendar([createSeries(), range]);
  const third = zoned('2026-01-19T09:00:00');
  const options = { recurrenceId: third };
  const answer = reply(source, UID, ANN, 'DECLINED', options, T1);
  const result = apply(source, answer);
  const added = overrides(result)[1];
  same(added.start, zoned('2026-01-19T14:00:00'));
  same(added.end, zoned('2026-01-19T15:00:00'));
  assert.strictEqual('params' in added, false);
  assert.deepStrictEqual(starts(result), starts(source));
});

test('FR-SCHED-65: an instance after a change of the clock', () => {
  // Kyiv has +02:00 on 23 March and +03:00 on 30 March
  const event = createSeries({
    start: zoned('2026-03-23T09:00:00'),
    end: zoned('2026-03-23T10:00:00'),
  });
  const source = calendar([event]);
  const recurrenceId = utc('2026-03-30T06:00:00');
  const removed = cancel(source, UID, { recurrenceId }, T1);
  const [override] = overrides(apply(source, removed));
  same(override.start, zoned('2026-03-30T09:00:00'));
  same(override.end, zoned('2026-03-30T10:00:00'));
  same(override.recurrenceId, zoned('2026-03-30T09:00:00'));
});

test('FR-SCHED-70: another organizer is not an error', () => {
  const source = calendar([createEvent()]);
  const organizer = { address: BOB };
  const event = createEvent({ organizer, sequence: 1 });
  const result = apply(source, message('REQUEST', [event]));
  same(result.events[0].organizer, organizer);
});

test('FR-SCHED-5: zones in the text of a message', () => {
  const start = zoned('2026-01-05T09:00:00', 'Office');
  const event = createEvent({ start, end: undefined });
  const zones = [zone('Office', '+0330'), zone('Private', '+0100')];
  const source = calendar([event], { zones });
  assert.deepStrictEqual(zoneNames(request(source, UID, T1)), ['Office']);
  const plainText = ics.serialize(request(calendar([createEvent()]), UID, T1));
  assert.match(plainText, /BEGIN:VTIMEZONE\r\nTZID:Europe\/Kyiv\r\n/);
});

test('FR-SCHED-5 FR-SCHED-48: zones in parameters of fields', () => {
  const own = { TZID: ['Own'] };
  const [ann, bob] = createEvent().attendees;
  const alarms = [{ ...ALARM, params: { TRIGGER: own } }];
  const events = [
    createEvent({ params: { SUMMARY: own } }),
    createEvent({ organizer: { address: MARCUS, params: own } }),
    createEvent({ attendees: [{ ...ann, params: own }, bob] }),
    createEvent({ alarms }),
  ];
  const zones = [zone('Own', '+0330')];
  for (const event of events) {
    const invitation = request(calendar([event], { zones }), UID, T1);
    assert.deepStrictEqual(zoneNames(invitation), ['Own']);
    assert.match(ics.serialize(invitation), /TZID=Own/);
    const source = calendar([], { zones: [zone('Own', '+0100')] });
    const result = apply(source, invitation);
    assert.deepStrictEqual(zoneNames(result), ['Own', 'Own-2']);
    const text = JSON.stringify(result.events);
    assert.match(text, /"Own-2"/);
    assert.doesNotMatch(text, /"Own"/);
  }
});

test('FR-SCHED-65: an instance of a series with times in a gap', () => {
  // 03:30 on 29 March is in a gap, so its end at 04:10 seems to be earlier
  const start = zoned('2026-03-29T03:30:00');
  const end = zoned('2026-03-29T04:10:00');
  const source = calendar([createSeries({ start, end })]);
  const recurrenceId = zoned('2026-04-05T03:30:00');
  const answer = reply(source, UID, ANN, 'DECLINED', { recurrenceId }, T1);
  same(answer.events[0].end, zoned('2026-04-05T04:10:00'));

  const range = createOverride({
    recurrenceId: start,
    start: zoned('2026-03-29T10:00:00'),
    end: zoned('2026-03-29T11:00:00'),
    params: RANGE,
  });
  const first = zoned('2026-03-22T03:30:00');
  const moved = calendar([
    createSeries({ start: first, end: undefined }),
    range,
  ]);
  const other = reply(moved, UID, ANN, 'DECLINED', { recurrenceId }, T1);
  same(other.events[0].start, zoned('2026-04-05T10:00:00'));
});

const exchange = (send) => {
  let organizer = calendar([createSeries()]);
  let attendee = { events: [createEvent({ uid: 'private' })] };
  const invitation = send(request(organizer, UID, T0));
  attendee = apply(attendee, invitation);
  assert.strictEqual(attendee.events.length, 2);
  assert.strictEqual(starts(attendee).length, 5);

  const early = send(reply(attendee, UID, ANN, 'ACCEPTED', {}, T1));
  organizer = apply(organizer, early);
  assert.strictEqual(statusOf(series(organizer), ANN), 'ACCEPTED');
  assert.strictEqual(statusOf(series(organizer), BOB), 'NEEDS-ACTION');

  const options = { recurrenceId: SECOND };
  const ill = send(reply(attendee, UID, ANN, 'DECLINED', options, T1));
  organizer = apply(organizer, ill);
  assert.strictEqual(statusOf(overrides(organizer)[0], ANN), 'DECLINED');
  assert.strictEqual(statusOf(series(organizer), ANN), 'ACCEPTED');

  // The organizer moves the series and drops the answers
  const moved = createSeries({
    start: zoned('2026-01-06T11:00:00'),
    end: zoned('2026-01-06T12:00:00'),
    sequence: 1,
  });
  organizer = calendar([moved]);
  const late = send(reply(attendee, UID, ANN, 'TENTATIVE', {}, T3));
  assert.strictEqual(apply(organizer, late), organizer);
  const change = send(request(organizer, UID, T2));
  attendee = apply(attendee, change);
  assert.strictEqual(starts(attendee)[1], '2026-01-06T09:00');
  assert.strictEqual(apply(attendee, invitation), attendee);
  assert.strictEqual(apply(attendee, change), attendee);
  const again = send(reply(attendee, UID, ANN, 'ACCEPTED', {}, T3));
  organizer = apply(organizer, again);
  assert.strictEqual(statusOf(series(organizer), ANN), 'ACCEPTED');

  const removal = send(cancel(organizer, UID, { comment: 'Sorry' }, T3));
  organizer = apply(organizer, removal);
  attendee = apply(attendee, removal);
  for (const data of [organizer, attendee]) {
    const event = data.events.find(({ uid }) => uid === UID);
    assert.strictEqual(event.status, 'CANCELLED');
    assert.strictEqual(event.sequence, 2);
  }
  assert.deepStrictEqual(starts(attendee), ['2026-01-05T07:00']);
  assert.strictEqual(apply(attendee, change), attendee);
};

test('AC-39 AC-41 AC-43 AC-44 AC-45: a full exchange', () => {
  exchange((data) => deepFreeze(data));
});

test('FR-SCHED-5: a full exchange through ICS text', () => {
  exchange((data) => {
    const text = ics.serialize(data);
    return deepFreeze(ics.parse(text, { strict: true }));
  });
});

test('FR-SCHED-77: a range with the start of an override', () => {
  const range = createOverride({
    start: zoned('2026-01-12T11:00:00'),
    end: zoned('2026-01-12T11:30:00'),
    params: RANGE,
  });
  const single = createOverride({
    start: zoned('2026-01-12T15:00:00'),
    end: zoned('2026-01-12T15:30:00'),
    sequence: 1,
  });
  const options = { recurrenceId: zoned('2026-01-19T09:00:00') };
  for (const overrides of [
    [range, single],
    [single, range],
  ]) {
    const data = checkCalendar({ events: [createSeries(), ...overrides] });
    const { events } = reply(data, UID, ANN, 'ACCEPTED', options, T1);
    assert.deepStrictEqual(events[0].start, zoned('2026-01-19T11:00:00'));
    assert.deepStrictEqual(events[0].end, zoned('2026-01-19T11:30:00'));
  }
});

test('FR-SCHED-79: comparison of zones takes steps', () => {
  const names = ['Etc/GMT', 'etc/gmt', 'ETC/GMT'];
  const extra = names.map((TZID) =>
    property('RDATE', '00010105T000000,99990101T000000', {
      'X-A': ['1'],
      TZID: [TZID],
    }),
  );
  const zones = names.map((name) => zone(name, '+0000'));
  const events = [createEvent({ start: T0, end: T1, extra })];
  const message = checkCalendar({ method: 'REQUEST', events, zones });
  assert.throws(() => apply(checkCalendar({}), message), {
    code: 'LIMIT_EXCEEDED',
  });
});
