'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { Calendar, parser, serializer } = require('..');
const { KYIV, day, collect, loadFixture } = require('../tools/testing.js');

const FORMATS = ['ics', 'json', 'jcal'];

// Files that are read with a report
const isDeviation = (name) => name.startsWith('deviation-');

const read = (name) =>
  Calendar.fromICS(loadFixture(name), { strict: !isDeviation(name) });

const unfold = (text) => text.replace(/\r\n[ \t]/g, '').split('\r\n');

// Whole lines with the properties of vendors, their order is not compared
const vendorLines = (text) =>
  unfold(text)
    .filter((line) => line.startsWith('X-'))
    .sort();

const listOccurrences = (calendar, from, to, zone = KYIV) => {
  const query = { from: new Date(from), to: new Date(to), zone };
  return [...calendar.occurrences(query)];
};

const toRow = ({ event, startsAt, endsAt }) => [
  startsAt.toISOString().slice(0, 16),
  (endsAt - startsAt) / 60000,
  event.summary,
];

const listRows = (calendar, from, to, zone) =>
  listOccurrences(calendar, from, to, zone).map(toRow);

const toDays = (occurrences) =>
  occurrences.map(({ start, end }) => [start.value, end.value]);

const toPerson = ({ address, name, role, status, rsvp }) => [
  address.replace('mailto:', ''),
  name,
  role,
  status,
  rsvp,
];

const toAlarm = ({ action, trigger, related }) => [
  action,
  trigger.value ?? trigger,
  related,
];

const VENDOR_FILES = [
  ['google-invitation.ics', 1],
  ['google-series.ics', 2],
  ['google-calendar.ics', 3],
  ['apple-invitation.ics', 1],
  ['apple-series.ics', 2],
  ['apple-calendar.ics', 3],
  ['outlook-invitation.ics', 1],
  ['outlook-series.ics', 2],
  ['deviation-outlook-calendar.ics', 4],
];

test('vendors: properties of vendors survive each format', () => {
  for (const [name, count] of VENDOR_FILES) {
    const calendar = read(name);
    assert.strictEqual(calendar.events.length, count, name);
    const expected = vendorLines(loadFixture(name));
    assert.ok(expected.length > 0, name);
    for (const format of FORMATS) {
      const copy = parser[format](serializer[format](calendar));
      const label = `${name} ${format}`;
      assert.deepStrictEqual(vendorLines(copy.toICS()), expected, label);
      assert.deepStrictEqual(copy.toJSON(), calendar.toJSON(), label);
    }
  }
});

test('vendors: files with LF give the same data and one problem', () => {
  for (const [name] of VENDOR_FILES) {
    const text = loadFixture(name).replaceAll('\r\n', '\n');
    const { data, problems } = collect((onProblem) =>
      Calendar.fromICS(text, { onProblem }),
    );
    assert.deepStrictEqual(data.toJSON(), read(name).toJSON(), name);
    const [first, ...others] = problems;
    assert.deepStrictEqual(first, ['LINE_ENDING', 1], name);
    assert.strictEqual(others.length > 0, isDeviation(name), name);
  }
});

test('vendors: an invitation is answered and the answer is applied', () => {
  const cases = [
    ['google-invitation.ics', 'mailto:bob@example.com', 1],
    ['apple-invitation.ics', 'mailto:bob@example.com', 1],
    // Exchange keeps the case of an address, a user may not
    ['outlook-invitation.ics', 'mailto:bob.stone@example.com', 0],
  ];
  for (const [name, address, index] of cases) {
    const invitation = read(name);
    const [{ uid }] = invitation.events;
    const own = new Calendar().apply(invitation);
    const answer = own.reply(uid, address, 'ACCEPTED', { comment: 'Yes' });
    const reply = Calendar.fromICS(answer.toICS(), { strict: true });
    assert.strictEqual(reply.method, 'REPLY');
    assert.strictEqual(reply.events[0].attendees.length, 1, name);
    const expected = invitation.events[0].attendees.map(({ status }) => status);
    expected[index] = 'ACCEPTED';
    const [event] = own.apply(reply).events;
    const after = event.attendees.map(({ status }) => status);
    assert.deepStrictEqual(after, expected, name);
  }
});

test('Google: invitation', () => {
  const calendar = read('google-invitation.ics');
  const [event] = calendar.events;
  assert.strictEqual(calendar.method, 'REQUEST');
  assert.strictEqual(event.location, 'Blue room; 2nd floor');
  assert.deepStrictEqual(
    listRows(calendar, '2026-03-01T00:00Z', '2026-05-01T00:00Z'),
    [['2026-03-30T07:00', 45, 'Spring planning']],
  );
  assert.deepStrictEqual(event.attendees.map(toPerson), [
    [
      ...['olena.field@example.com', 'Olena Field'],
      ...['REQ-PARTICIPANT', 'ACCEPTED', true],
    ],
    [
      ...['bob@example.com', 'bob@example.com'],
      ...['REQ-PARTICIPANT', 'NEEDS-ACTION', true],
    ],
    [
      ...['blue.room@example.com', 'Blue room'],
      ...['REQ-PARTICIPANT', 'TENTATIVE', true],
    ],
  ]);
  const guests = event.attendees.map(({ params }) => params['X-NUM-GUESTS']);
  assert.deepStrictEqual(guests, [['0'], ['0'], ['2']]);
  const alarms = [['DISPLAY', '-P0DT0H10M0S', undefined]];
  assert.deepStrictEqual(event.alarms.map(toAlarm), alarms);
});

test('Google: series with a removed and a moved instance', () => {
  const calendar = read('google-series.ics');
  assert.deepStrictEqual(
    listRows(calendar, '2026-02-01T00:00Z', '2026-05-01T00:00Z'),
    [
      ['2026-02-23T14:30', 60, 'Watering'],
      ['2026-03-02T14:30', 60, 'Watering'],
      // Summer time begins on 8 March
      ['2026-03-09T13:30', 60, 'Watering'],
      ['2026-03-24T15:00', 30, 'Watering (moved)'],
      ['2026-03-30T13:30', 60, 'Watering'],
    ],
  );
  const statuses = calendar.events.map(({ attendees }) =>
    attendees.map(({ status }) => status),
  );
  assert.deepStrictEqual(statuses, [
    ['ACCEPTED', 'DECLINED'],
    ['TENTATIVE', 'ACCEPTED'],
  ]);
});

test('Google: exported calendar', () => {
  const calendar = read('google-calendar.ics');
  const [call, hike] = calendar.events;
  assert.strictEqual(call.description, '');
  assert.strictEqual(hike.transparent, true);
  assert.deepStrictEqual(call.alarms.map(toAlarm), [
    ['EMAIL', '-P1DT0H0M0S', undefined],
    ['DISPLAY', '-P0DT0H30M0S', undefined],
  ]);
  const occurrences = listOccurrences(
    calendar,
    '2026-05-01T00:00Z',
    '2027-05-01T00:00Z',
  );
  assert.deepStrictEqual(toDays(occurrences), [
    ['2026-05-01', '2026-05-03'],
    ['2026-05-12T12:00:00', '2026-05-12T13:00:00'],
    ['2026-05-19', '2026-05-20'],
  ]);
  // The midnight in Kyiv
  const [{ startsAt }] = occurrences;
  assert.strictEqual(startsAt.toISOString(), '2026-04-30T21:00:00.000Z');
});

test('Apple: invitation', () => {
  const calendar = read('apple-invitation.ics');
  const [event] = calendar.events;
  assert.deepStrictEqual(
    listRows(calendar, '2026-10-01T00:00Z', '2026-12-01T00:00Z'),
    [['2026-10-23T07:00', 90, 'Tasting']],
  );
  assert.deepStrictEqual(event.attendees.map(toPerson), [
    ['claire@example.com', 'Claire Dubois', 'CHAIR', 'ACCEPTED', undefined],
    [
      ...['bob@example.com', 'Bob Stone'],
      ...['REQ-PARTICIPANT', 'NEEDS-ACTION', true],
    ],
  ]);
  const place = event.extra.find(
    ({ name }) => name === 'X-APPLE-STRUCTURED-LOCATION',
  );
  assert.strictEqual(place.value, 'geo:48.850000,2.350000');
  assert.deepStrictEqual(place.params['X-TITLE'], ['Café Bleu']);
  // It means that the event has no alarm
  const alarms = [['NONE', '1976-04-01T00:55:45', undefined]];
  assert.deepStrictEqual(event.alarms.map(toAlarm), alarms);
});

test('Apple: series, the override is before it', () => {
  const calendar = read('apple-series.ics');
  assert.deepStrictEqual(
    listRows(calendar, '2026-10-01T00:00Z', '2026-12-01T00:00Z'),
    [
      ['2026-10-20T16:00', 90, 'Probe'],
      ['2026-10-22T16:00', 90, 'Probe'],
      // Summer time ends on 25 October
      ['2026-10-27T17:00', 90, 'Probe'],
      ['2026-11-04T18:00', 90, 'Probe (Kirche)'],
      ['2026-11-05T17:00', 90, 'Probe'],
    ],
  );
  const [, { alarms }] = calendar.events;
  assert.deepStrictEqual(alarms.map(toAlarm), [
    ['DISPLAY', '-PT1H', undefined],
  ]);
});

test('Apple: exported calendar of iCloud, zones are at the end', () => {
  const calendar = read('apple-calendar.ics');
  const [dentist, fair, call] = calendar.events;
  assert.strictEqual(call.status, 'TENTATIVE');
  assert.deepStrictEqual(dentist.alarms.map(toAlarm), [
    ['AUDIO', '-PT15M', undefined],
    ['DISPLAY', '2026-06-04T14:00:00', undefined],
  ]);
  assert.deepStrictEqual(fair.alarms.map(toAlarm), [
    ['AUDIO', '-PT15H', undefined],
  ]);
  const zone = 'America/Los_Angeles';
  assert.deepStrictEqual(
    listRows(calendar, '2026-06-01T00:00Z', '2026-07-01T00:00Z', zone),
    [
      ['2026-06-04T16:00', 60, 'Dentist'],
      ['2026-06-11T07:00', 3 * 24 * 60, 'Fair'],
      ['2026-06-16T18:00', 30, 'Call'],
    ],
  );
});

test('Outlook: invitation of Exchange', () => {
  const calendar = read('outlook-invitation.ics');
  const [event] = calendar.events;
  assert.deepStrictEqual(
    // Summer time ends on 25 October
    listRows(calendar, '2026-10-01T00:00Z', '2026-12-01T00:00Z'),
    [['2026-10-26T15:00', 60, 'Budget of 2027']],
  );
  assert.deepStrictEqual(event.attendees.map(toPerson), [
    [
      ...['Bob.Stone@example.com', 'Bob Stone'],
      ...['REQ-PARTICIPANT', 'NEEDS-ACTION', true],
    ],
    [
      ...['carol@example.com', 'carol@example.com'],
      ...['OPT-PARTICIPANT', 'NEEDS-ACTION', true],
    ],
  ]);
  assert.deepStrictEqual(event.alarms.map(toAlarm), [
    ['DISPLAY', '-PT15M', 'START'],
  ]);
});

test('Outlook: series with a removed and a moved instance', () => {
  const calendar = read('outlook-series.ics');
  assert.deepStrictEqual(
    listRows(calendar, '2026-09-01T00:00Z', '2027-09-01T00:00Z'),
    [
      ['2026-09-10T15:00', 60, 'Reading circle'],
      ['2026-10-09T18:00', 60, 'Reading circle outside'],
      // Summer time ends on 1 November
      ['2026-12-10T16:00', 60, 'Reading circle'],
    ],
  );
  const [event] = calendar.events;
  assert.deepStrictEqual(event.categories, ['Books', 'Evening']);
  assert.deepStrictEqual(event.attendees.map(toPerson), [
    ['ann.moss@example.com', 'Moss, Ann (Library)', undefined, undefined, true],
    [
      ...['bob@example.com', 'bob@example.com'],
      ...['OPT-PARTICIPANT', undefined, true],
    ],
  ]);
  assert.deepStrictEqual(event.alarms.map(toAlarm), [
    ['DISPLAY', '-PT15M', undefined],
  ]);
});

test('Outlook: published calendar of Exchange', () => {
  const calendar = read('deviation-outlook-calendar.ics');
  assert.deepStrictEqual(
    listRows(calendar, '2026-08-05T00:00Z', '2026-08-08T00:00Z'),
    [
      ['2026-08-06T12:00', 60, 'Belegt'],
      ['2026-08-07T08:00', 90, 'Webinar'],
    ],
  );
  const statuses = calendar.events.map(({ status }) => status);
  assert.deepStrictEqual(statuses, [
    ...['CONFIRMED', 'CONFIRMED', 'TENTATIVE', 'CONFIRMED'],
  ]);
});

const listBinDays = (calendar, zone) =>
  toDays(
    listOccurrences(calendar, '2026-08-01T00:00Z', '2026-08-28T00:00Z', zone),
  ).filter(([start]) => !start.includes('T'));

test('Outlook: a day of an all-day series is moved', () => {
  const calendar = read('deviation-outlook-calendar.ics');
  // Exchange gives the midnight in its zone as RECURRENCE-ID
  for (const zone of ['Europe/Berlin', KYIV, 'UTC']) {
    assert.deepStrictEqual(
      listBinDays(calendar, zone),
      [
        ['2026-08-04', '2026-08-05'],
        ['2026-08-12', '2026-08-13'],
        ['2026-08-18', '2026-08-19'],
        ['2026-08-25', '2026-08-26'],
      ],
      zone,
    );
  }
});

test('Outlook: UNTIL of an all-day series is a midnight in UTC', () => {
  // The midnight of 18 August in Berlin
  const text = loadFixture('deviation-outlook-calendar.ics').replace(
    'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=TU',
    'RRULE:FREQ=WEEKLY;UNTIL=20260817T220000Z;INTERVAL=1;BYDAY=TU',
  );
  const calendar = Calendar.fromICS(text);
  const days = listBinDays(calendar, 'Europe/Berlin');
  assert.deepStrictEqual(days, [
    ['2026-08-04', '2026-08-05'],
    ['2026-08-12', '2026-08-13'],
    ['2026-08-18', '2026-08-19'],
  ]);
});

test('FR-ICS-91: forms of UNTIL in an all-day series', () => {
  const cases = [
    // Midnights of 18 August in Berlin, Tokyo, Los Angeles and London
    ['20260817T220000Z', '2026-08-18'],
    ['20260817T150000Z', '2026-08-18'],
    ['20260818T070000Z', '2026-08-18'],
    ['20260818T000000Z', '2026-08-18'],
    // The last second of 18 August in UTC and in Los Angeles
    ['20260818T235959Z', '2026-08-18'],
    ['20260819T065959Z', '2026-08-18'],
    ['20260818T090000', '2026-08-18'],
  ];
  const source = loadFixture('deviation-outlook-calendar.ics');
  for (const [until, expected] of cases) {
    const text = source.replace(
      'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=TU',
      `RRULE:FREQ=WEEKLY;UNTIL=${until};INTERVAL=1;BYDAY=TU`,
    );
    const { rule } = Calendar.fromICS(text).events.find((event) => event.rule);
    assert.deepStrictEqual({ ...rule.until }, day(expected), until);
    const strict = () => Calendar.fromICS(text, { strict: true });
    assert.throws(strict, { code: 'INVALID_VALUE' });
  }
});

test('FR-ICS-92: midnight as the original day', () => {
  const create = (start, own) =>
    [
      ...['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:x'],
      ...['BEGIN:VEVENT', 'UID:1', 'DTSTAMP:20260101T000000Z'],
      ...[`RECURRENCE-ID;TZID=${KYIV}:20260106T000000`, own, 'END:VEVENT'],
      ...['BEGIN:VEVENT', 'UID:1', 'DTSTAMP:20260101T000000Z', start],
      ...['RRULE:FREQ=DAILY;COUNT=3', 'END:VEVENT', 'END:VCALENDAR', ''],
    ].join('\r\n');
  const own = 'DTSTART;VALUE=DATE:20260110';
  const allDay = create('DTSTART;VALUE=DATE:20260105', own);
  const { data, problems } = collect((onProblem) =>
    Calendar.fromICS(allDay, { onProblem }),
  );
  assert.deepStrictEqual({ ...data.events[0].recurrenceId }, day('2026-01-06'));
  assert.deepStrictEqual(problems, [['INVALID_VALUE', 4]]);
  // An override of a series with a time may become a day
  const timed = create(`DTSTART;TZID=${KYIV}:20260105T000000`, own);
  const [{ recurrenceId }] = Calendar.fromICS(timed, { strict: true }).events;
  assert.strictEqual(recurrenceId.kind, 'zoned');
});

test('Apple: an empty URL and a name of a sound do not stop writing', () => {
  const text = loadFixture('deviation-apple-uri.ics');
  const calendar = Calendar.fromICS(text);
  const [{ summary, alarms }] = calendar.events;
  assert.strictEqual(summary, 'Dinner');
  assert.deepStrictEqual(alarms.map(toAlarm), [['AUDIO', '-PT15M', undefined]]);
  const lines = unfold(calendar.toICS());
  assert.ok(lines.includes('ATTACH;VALUE=URI:Chord'));
  assert.ok(lines.includes('URL;VALUE=URI:'));
  const copy = parser.jcal(serializer.jcal(calendar));
  assert.ok(unfold(copy.toICS()).includes('ATTACH:Chord'));
});

test('Apple: an escaped semicolon in a parameter without quotes', () => {
  const text = loadFixture('apple-invitation.ics')
    .replace(/\r\n /g, '')
    .replace('X-TITLE=Café Bleu:', 'X-TITLE=Rue 1\\; 75000 Paris:');
  const [{ extra }] = Calendar.fromICS(text).events;
  const place = extra.find(
    ({ name }) => name === 'X-APPLE-STRUCTURED-LOCATION',
  );
  assert.strictEqual(place.value, 'geo:48.850000,2.350000');
  assert.deepStrictEqual(place.params['X-TITLE'], ['Rue 1; 75000 Paris']);
});
