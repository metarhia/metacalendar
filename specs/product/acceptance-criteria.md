# Acceptance criteria

Each criterion becomes at least one automatic test with its id in the title.
The stories are in [user-stories.md](user-stories.md), the types and codes in
[the API](../api/README.md).

_PR #4_ marks a case that the prototype in
[PR #4](https://github.com/metarhia/metacalendar/pull/4) handles wrongly.

Unless a criterion says otherwise, the given lines are inside a valid
`VCALENDAR` with one `VEVENT`, lines end with `CRLF`, and reading means
`Calendar.fromICS` without options. "Equal trees" is defined by
[ADR-3](../adr/003-lossless.md). A `VTIMEZONE` or a default `PRODID` that the
writer adds, and the changes of [FR-JSON-47](../features/json.md), are not
compared. New criteria get the next free number, so numbers are not in order.

## ICS reading and writing

- **AC-1** (US-1, _PR #4_). Given `URL:https://example.com:8080/a?b=1;c=2`.
  When it is read. Then `url` is `https://example.com:8080/a?b=1;c=2`.
- **AC-2** (US-1, _PR #4_). Given `SUMMARY:Tea\; cake\, jam\nBring C:\\cups`.
  When it is read. Then `summary` is `Tea; cake, jam`, a line feed and
  `Bring C:\cups`. `\N` gives a line feed too.
- **AC-3** (US-1, _PR #4_). Given
  `ATTENDEE;CN="Smith: QA; Team";RSVP=TRUE:mailto:smith@example.com`. When it
  is read. Then there is one attendee, its `name` is `Smith: QA; Team`, `rsvp`
  is `true` and `address` is `mailto:smith@example.com`.
- **AC-4** (US-1, _PR #4_). Given `DESCRIPTION:one` and one space at the end of
  a line, then a line with one space and `two`. When it is read. Then
  `description` is `one two`. Given `DESCRIPTION:on` and a next line with one
  space and `e`. Then it is `one`, without a space inside.
- **AC-5** (US-1). Given `dtstart;value=date:20260105`. When it is read. Then
  `start` is `{ kind: 'date', value: '2026-01-05', zone: '' }`.
- **AC-6** (US-2, _PR #4_). Given an event whose `description` is 200 Cyrillic
  letters with emoji and double spaces between words. When it is written. Then
  no physical line is longer than 75 octets in UTF-8 without `CRLF`, no
  character is split between lines, and each line ends with `CRLF`.
- **AC-7** (US-2, _PR #4_). Given the event of AC-6, and events with `;`, `,`,
  `\`, `:` and a line feed in `summary`, and `:`, `;` and `,` in the `name` of
  an attendee. When each is written and read again. Then all fields are equal
  to the source.
- **AC-8** (US-2). Given a calendar read without `DTSTAMP` in the event. When
  `toICS` is called. Then it throws `CalendarError` with the code
  `MISSING_PROPERTY` and returns no text.
- **AC-9** (US-3, _PR #4_). Given three `ATTENDEE` lines and two `EXDATE`
  lines, the second `EXDATE` with two dates. When they are read. Then
  `attendees` has three items and `exclude` has three, in the order of the
  text.
- **AC-10** (US-3). Given `X-VENDOR-ID;X-KIND=a,b:raw\,text`. When it is read.
  Then `extra` has one property with the name `X-VENDOR-ID`, the parameter
  `X-KIND` with the values `a` and `b`, and the raw value `raw\,text`, still
  escaped. After writing and reading, `extra` is equal.
- **AC-11** (US-3). Given `SUMMARY;LANGUAGE=en;X-A=1:Call`. When it is read and
  written. Then both parameters are in `params.SUMMARY` and in the output.
- **AC-12** (US-3, _PR #4_). Given the sample calendar of PR #4 without its
  indentation, and a calendar with a `VTODO` that has a nested `VALARM`. When
  each is read, written and read again. Then the trees are equal.
- **AC-13** (US-4). Given an event with one line that ends with `LF`, one line
  of 76 octets, one blank line and no `DTSTAMP`. When it is read with
  `onProblem`. Then a calendar is returned, and `onProblem` got the codes
  `LINE_ENDING`, `LINE_LENGTH`, `BLANK_LINE` and `MISSING_PROPERTY`.
- **AC-14** (US-5). Given each deviation of AC-13 in its own text. When it is
  read with `strict: true`. Then `CalendarError` with the matching code is
  thrown. A text without deviations is read.
- **AC-15** (US-4). Given a line without `:`, or `END:VEVENT` without its
  `BEGIN`, or an event without `UID`. When each is read without `strict`. Then
  the codes thrown are `INVALID_LINE`, `UNBALANCED` and `MISSING_PROPERTY`.
- **AC-55** (US-4). Given two `SUMMARY` lines, `One` and `Two`. When they are
  read with `onProblem`. Then `summary` is `One` and the code
  `DUPLICATE_PROPERTY` is reported. With `strict: true` it is thrown.
- **AC-56** (US-4). Given, each in its own text, no `VERSION`, no `PRODID`,
  `SUMMARY:a\xb`, `TZID` on a `DATE`, and `DTEND` equal to `DTSTART`. When each
  is read. Then a calendar is returned. The code reported is `MISSING_PROPERTY`
  for the first two and `INVALID_VALUE` for the others.
- **AC-57** (US-4). Given `EXDATE:tomorrow`, and in another text
  `RDATE:tomorrow`. When each is read without `strict`. Then `INVALID_VALUE` is
  thrown.
- **AC-58** (US-3). Given a daily rule with `COUNT=3` and an `EXDATE;X-A=1`
  equal to the second start. When it is read. Then this `EXDATE` is in `extra`
  with its parameter and not in `exclude`, there are two occurrences, and the
  trees are equal after a round trip.

## Events

- **AC-16** (US-6). Given an object with `uid`, `start` and `summary`. When
  `new CalendarEvent(data)` is called. Then the fields are equal to the object.
  Without `uid` it throws `MISSING_PROPERTY`.
- **AC-17** (US-6). Given an object with both `end` and `duration`, or with
  `start.value` `2026-02-30T09:00:00`. When `new CalendarEvent(data)` is
  called. Then it throws `INVALID_VALUE`.
- **AC-18** (US-6). Given a text with two `VEVENT`, and a text with none. When
  `CalendarEvent.fromICS` reads each. Then it throws `EVENT_COUNT`.
  `Calendar.fromICS` reads both.
- **AC-19** (US-7). Given a `VALARM` with `ACTION:DISPLAY`,
  `TRIGGER;RELATED=END:-PT15M`, `DESCRIPTION:Soon`, `REPEAT:2` and
  `DURATION:PT5M`. When it is
  read. Then `alarms[0]` has `action` `DISPLAY`, `trigger` `-PT15M`, `related`
  `END` and `description` `Soon`, and `REPEAT` and `DURATION`
  are in its `extra`. After a round
  trip the alarm is equal.
- **AC-59** (US-19). Given a text with an event without `DTSTART`. When its
  `METHOD` is `REPLY`, `CANCEL`, `REFRESH` or `DECLINECOUNTER`. Then it is read and `start` is absent. When
  its `METHOD` is `REQUEST` or absent. Then `MISSING_PROPERTY` is thrown.
- **AC-60** (US-6). Given an object without `start`. When `CalendarEvent` is
  created from it. Then there is no error. When `toICS()` or `occurrences()` of
  this event is used, or a `Calendar` without a `method` is created with it.
  Then `MISSING_PROPERTY` is thrown.

## JSON

- **AC-20** (US-8). Given an event. When `JSON.stringify(event)` is called and
  the text is read by `CalendarEvent.fromJSON`. Then `toJSON()` of both events
  are deeply equal. `toJSON()` returns an object, not a string.
- **AC-21** (US-8). Given each ICS fixture that the writer accepts. When it goes
  from ICS to our JSON and back to ICS. Then the trees are equal.
- **AC-22** (US-8). Given the text `{`, the text `[]`, and a calendar with
  `version` 2. When `Calendar.fromJSON` reads each. Then it throws
  `INVALID_FORMAT`.
- **AC-23** (US-9). Given each ICS fixture that the writer accepts. When it is
  written by `serializer.jcal` and read by `parser.jcal`. Then the trees are
  equal, and the first item of the parsed JSON array is `vcalendar`.
- **AC-24** (US-10). Given the names `ics`, `json` and `jcal`. When
  `parser[name]` reads what `serializer[name]` wrote. Then the result is a
  `Calendar` with an equal tree.

## Time zones

- **AC-25** (US-11). Given `2026-01-05T09:00:00` and `2026-07-06T09:00:00` in
  the zone `America/New_York`, and no `VTIMEZONE`. When `toInstant` is called.
  Then the instants are `2026-01-05T14:00:00Z` and `2026-07-06T13:00:00Z`.
- **AC-26** (US-11). Given the same zone, the time `2026-03-08T02:30:00`, which
  the clock skips, and `2026-11-01T01:30:00`, which happens twice. When
  `toInstant` is called. Then the instants are `2026-03-08T07:30:00Z` and
  `2026-11-01T05:30:00Z`, as RFC 5545, section 3.3.5, says.
- **AC-27** (US-12). Given a `VTIMEZONE` with the `TZID` `Office` and the fixed
  offset `+0330`. When `toInstant` gets `2026-01-05T09:00:00` in `Office`. Then
  the instant is `2026-01-05T05:30:00Z`.
- **AC-28** (US-12). Given a `VTIMEZONE` named `America/New_York` with the
  fixed offset `+0500`. When `toInstant` gets `2026-01-05T09:00:00` in it. Then
  the instant is `2026-01-05T04:00:00Z`. With `zones: 'system'` it is
  `2026-01-05T14:00:00Z`.
- **AC-29** (US-11). Given an event in the zone `Nowhere` without a
  `VTIMEZONE`, and an event with a `floating` start. When they are read. Then
  there is no error. When `toInstant` gets their starts without options. Then
  it throws `UNKNOWN_ZONE` and `ZONE_REQUIRED`.
- **AC-30** (US-13). Given an event created in code that starts at
  `2026-01-05T09:00:00` in `America/New_York`. When `toICS` of its calendar is
  called. Then the text has one `VTIMEZONE` with this `TZID`, and after reading
  it `toInstant` gives the instants of AC-25.
- **AC-61** (US-13). Given the event of AC-29 in the zone `Nowhere`. When its
  calendar is written as ICS or jCal. Then `UNKNOWN_ZONE` is thrown. Own JSON is
  written. When a `VTIMEZONE` for `Nowhere` is in `zones`. Then ICS and jCal are
  written too.

## Recurrence

- **AC-31** (US-14). Given a start `2026-03-02T09:00:00` in `America/New_York`
  and `FREQ=WEEKLY`. When occurrences from `2026-03-01T00:00:00Z` to
  `2026-03-15T00:00:00Z` are asked for. Then `startsAt` is
  `2026-03-02T14:00:00Z` and `2026-03-09T13:00:00Z`.
- **AC-32** (US-14). Given a start on `2026-01-31` and
  `FREQ=MONTHLY;BYMONTHDAY=31`. When the occurrences of 2026 are asked for.
  Then they are in months 1, 3, 5, 7, 8, 10 and 12, sorted by start.
- **AC-33** (US-14). Given an event from 09:00 to 10:00 UTC. When the window
  starts at 10:00, or ends at 09:00. Then there are no occurrences. When the
  window is from 09:59 to 10:30. Then there is one.
- **AC-34** (US-14). Given an event with `DTSTART;VALUE=DATE:20260105` and no
  end. When occurrences are asked for with the zone `America/New_York`. Then
  `startsAt` is `2026-01-05T05:00:00Z` and `endsAt` is `2026-01-06T05:00:00Z`.
  Without a zone the query throws `ZONE_REQUIRED`.
- **AC-35** (US-15). Given a daily rule with `COUNT=5` and an `EXDATE` equal to
  the second start. When occurrences are asked for. Then there are four, and
  the last is on the fifth day.
- **AC-36** (US-15). Given a daily rule at 12:00 UTC with `COUNT=5` and a second
  `VEVENT` with the same `UID`, a `RECURRENCE-ID` of the third day and a start
  at 14:00. When `Calendar.occurrences` is used. Then there are five, the third
  is at 14:00, and its `event` is the changed one.
- **AC-37** (US-16). Given `FREQ=DAILY` without an end and `steps: 10`. When a
  window of 100 days is asked for. Then the iteration throws `LIMIT_EXCEEDED`.
- **AC-38** (US-16). Given `FREQ=MONTHLY;BYMONTHDAY=30;BYMONTH=2`. When one
  year is asked for. Then the query ends with no occurrences. For any window
  the query ends with a full result or with `LIMIT_EXCEEDED`.
- **AC-62** (US-14). Given a one-hour event at `20260105T090000Z` with
  `RDATE;VALUE=PERIOD:20260106T150000Z/PT2H`. When it is read. Then `include`
  has one item with the `start` `2026-01-06T15:00:00` in UTC and the `duration`
  `PT2H`. The second occurrence is from 15:00 to 17:00. After a round trip the
  trees are equal.
- **AC-63** (US-15). Given the calendar of AC-36 and one event without a rule.
  When occurrences are asked for. Then `recurrenceId` of the third occurrence is
  12:00 of the third day, its original start. An occurrence of the event without
  a rule has no `recurrenceId`.
- **AC-64** (US-16). Given five events with `FREQ=DAILY` that start on the same
  day, and `steps: 30`. When `Calendar.occurrences` is asked for the first 10
  days. Then it throws `LIMIT_EXCEEDED`. With only one of the events it gives 10
  occurrences.

## Scheduling

- **AC-39** (US-17). Given a calendar with an event that has an organizer, a
  `stamp` and two attendees. When `request(uid)` is called and its result is
  written. Then the text has `METHOD:REQUEST`, one `ORGANIZER` and both
  `ATTENDEE`. The source calendar is not changed.
- **AC-40** (US-17). Given an event without an organizer. When `request(uid)` is
  called. Then it throws `MISSING_PROPERTY`.
- **AC-41** (US-18). Given a received `REQUEST` with two attendees. When
  `reply(uid, address, 'ACCEPTED')` is called for one. Then the result has the
  method `REPLY`, the same `uid`, `sequence` and organizer, and only this
  attendee, with the status `ACCEPTED`.
- **AC-42** (US-18). Given the same calendar. When `reply` gets an address that
  is not an attendee, or a `uid` that is not there. Then it throws
  `NOT_PARTICIPANT` or `UNKNOWN_UID`.
- **AC-43** (US-19). Given the calendar of the organizer and the reply of
  AC-41. When `apply(message)` is called. Then in the returned calendar this
  attendee is `ACCEPTED`, the other one is as before, and the source is not
  changed.
- **AC-44** (US-19). Given an event with `sequence` 2 and a `REQUEST` with the
  same `uid` and `sequence` 1. When it is applied. Then `apply` returns the
  source calendar itself, equal by `===`.
- **AC-45** (US-20). Given an event with `sequence` 1. When `cancel(uid)` is
  called. Then the result has the method `CANCEL`, `sequence` 2 and the event
  status `CANCELLED`. When an attendee applies it. Then the event there has the
  status `CANCELLED`.
- **AC-46** (US-19). Given a message with the method `COUNTER`. When it is
  applied. Then `apply` throws `UNSUPPORTED_METHOD`.
- **AC-65** (US-25). Given a received `REQUEST` with a weekly event. When
  `reply(uid, address, 'DECLINED', { recurrenceId, comment: 'Ill' })` is called
  for its second instance. Then the message has one event with this
  `RECURRENCE-ID`, one attendee with `DECLINED`, and `COMMENT:Ill`.
- **AC-66** (US-25). Given the calendar of the organizer. When it applies the
  message of AC-65. Then the attendee is `DECLINED` in the second instance only,
  and the series has the same status as before.
- **AC-67** (US-26). Given a weekly event with `COUNT=4`. When
  `cancel(uid, { recurrenceId })` is called for its second instance and an
  attendee applies the result. Then the message has this `RECURRENCE-ID`, and
  the attendee has three occurrences, without the second.
- **AC-68** (US-26). Given an event with two attendees. When
  `cancel(uid, { attendees: [address] })` is called for one of them. Then the
  message lists only this attendee. When it is applied to a calendar with the
  event. Then this attendee is removed, the other one stays, and the status is
  not `CANCELLED`.

## Free/busy

- **AC-47** (US-21). Given events from 09:00 to 10:00 and from 09:30 to 11:00
  UTC. When `freeBusy` is asked for that day. Then the result is one `BUSY`
  period from 09:00 to 11:00, without `uid`, `summary` or other details.
- **AC-48** (US-21). Given one event with `transparent: true`, one with the
  status `CANCELLED` and one with `TENTATIVE`, at different times. When
  `freeBusy` is asked for. Then there is one period, `BUSY-TENTATIVE`.
- **AC-49** (US-22). Given a calendar with a `VFREEBUSY` that has two `FREEBUSY`
  lines with `FBTYPE`. When it is read, written and read again. Then the trees
  are equal.
- **AC-50** (US-22). Given the events of AC-47 and AC-48 on different days. When
  `toFreeBusy(uid, query)` is called and its result is written. Then the text
  has one `VFREEBUSY` and no `VEVENT`, and each period is a `FREEBUSY` value in
  UTC with the matching `FBTYPE`. The source is not changed.
- **AC-69** (US-27). Given two events at different times, one with the status
  `DECLINED` of an attendee. When `freeBusy` is called with the `address` of
  this attendee. Then only the other event gives a period. Without `address`
  there are two periods. `toFreeBusy` has the same periods.

## Safety and errors

- **AC-51** (US-23). Given a text longer than `limits.length`, 9 nested
  components with the default depth 8, or 3 events with
  `limits: { components: 2 }`. When each is read. Then it throws
  `LIMIT_EXCEEDED`.
- **AC-52** (US-23). Given our JSON with a key `__proto__`, `constructor` or
  `prototype` in `params`, and ICS with a parameter `CONSTRUCTOR`. When each is
  read. Then `Object.prototype` has no new keys. Each `params` in a result has
  no prototype, and `CONSTRUCTOR` is its own key.
- **AC-53** (US-24). Given a text whose line 7 is `DTSTART:secret-value`. When
  it is read. Then the error has the code `INVALID_VALUE` and `line` 7, and no
  text from the value is in its `message`, `stack` or `cause`.
- **AC-54** (US-24). Given the text `{"summary": secret`. When
  `Calendar.fromJSON` reads it. Then the code is `INVALID_FORMAT`, `line` is a
  number, and `secret` is not in `message`, `stack` or `cause`.
