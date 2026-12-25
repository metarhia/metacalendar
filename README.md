# 📅 ICS metacalendar

> Internet Calendaring and Scheduling Core Object Specification

Reads and writes iCalendar (RFC 5545), expands recurring events, builds and
applies invitations, computes free/busy time. No dependencies.

Version 1.0 is not released yet, and the API may change.

## Usage

Create an event and get its ICS text:

```js
const { Calendar } = require('metacalendar');

const start = {
  kind: 'zoned',
  value: '2026-01-05T09:00:00',
  zone: 'Europe/Kyiv',
};
const stamp = { kind: 'utc', value: '2026-01-01T00:00:00', zone: 'UTC' };

const calendar = new Calendar({
  events: [
    {
      uid: '5fc53010-1267-4f8e-bc28-1d7ae55a7c99',
      start,
      duration: 'PT45M',
      stamp,
      summary: 'Weekly planning',
      organizer: { address: 'mailto:marcus@metarhia.com' },
      attendees: [{ address: 'mailto:lucius@metarhia.com', rsvp: true }],
      rule: { freq: 'WEEKLY', byDay: ['MO'] },
    },
  ],
});

const text = calendar.toICS();
```

Read it and find the meetings of March, when the clock changes:

```js
const copy = Calendar.fromICS(text);
const from = new Date('2026-03-16T00:00:00Z');
const to = new Date('2026-04-01T00:00:00Z');

for (const { event, startsAt } of copy.occurrences({ from, to })) {
  console.log(startsAt.toISOString(), event.summary);
}
// 2026-03-16T07:00:00.000Z Weekly planning
// 2026-03-23T07:00:00.000Z Weekly planning
// 2026-03-30T06:00:00.000Z Weekly planning
```

Invite, answer and apply the answer. The library does not send anything:

```js
const { uid } = calendar.events[0];
const invitation = Calendar.fromICS(calendar.request(uid).toICS());
const reply = invitation.reply(uid, 'mailto:lucius@metarhia.com', 'ACCEPTED');
const updated = calendar.apply(reply);

console.log(updated.events[0].attendees[0].status);
// ACCEPTED
```

Check who sent a message before you apply it: an address inside a calendar
proves nothing.

## Documentation

- [API](specs/api/README.md) and [error codes](specs/api/errors.md)
- [Specifications](specs/README.md): scope, features, decisions
- [Plan](specs/plan.md): what is done and what is next
- [Guides](docs/README.md): the iCalendar format, architecture

## License & Contributors

Copyright (c) 2025-2026 [Metarhia contributors](https://github.com/metarhia/metacalendar/graphs/contributors).
Metacalendar is [MIT licensed](./LICENSE).\
Metacalendar is a part of [Metarhia](https://github.com/metarhia) technology stack.
