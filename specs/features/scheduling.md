# Scheduling

How a calendar builds and applies invitations, replies and cancellations.
Decision: [ADR-11](../adr/011-scheduling.md). Types and codes:
[API](../api/README.md), [errors](../api/errors.md). The order of work is in the
[plan](../plan.md).

Section numbers without a name are of
[RFC 5546](https://www.rfc-editor.org/rfc/rfc5546), iTIP.

## Methods

| Method    | Sent by   | Built by  | Applied by | Section |
| --------- | --------- | --------- | ---------- | ------- |
| `REQUEST` | Organizer | `request` | Attendee   | 3.2.2   |
| `REPLY`   | Attendee  | `reply`   | Organizer  | 3.2.3   |
| `CANCEL`  | Organizer | `cancel`  | Attendee   | 3.2.5   |

A message is a `Calendar` with a `method`. The library does not send it.

- **FR-SCHED-1.** `request`, `reply`, `cancel` and `apply` must not change the
  source or the message. They must return a new calendar, except for `apply`
  with a stale message, see FR-SCHED-39.
- **FR-SCHED-2.** A built message must contain events of one `UID` only (3.2.2,
  3.2.3, 3.2.5).
- **FR-SCHED-3.** A built message must contain no `VTODO`, `VJOURNAL` or
  `VFREEBUSY`, and no `extra` of the source calendar. Private data such as a
  calendar name must not go out with an invitation.
- **FR-SCHED-78.** `product` of the source must not be copied to a message.
  Written as ICS, a message has the default `PRODID` of the
  [writer](ics.md#calendar-properties).
- **FR-SCHED-4.** `stamp` of each event in a built message must be the current
  time in UTC, in whole seconds
  ([RFC 5545](https://www.rfc-editor.org/rfc/rfc5545), 3.8.7.2).
- **FR-SCHED-5.** Written as ICS, a message must have a `VTIMEZONE` for each
  zone it uses, by the rules of
  [time zones](time-zones.md#vtimezone-in-the-output).

## Properties per method

The table is a part of the restriction tables in 3.2.2, 3.2.3 and 3.2.5.
"Optional" has no demand here.

| Property         | `REQUEST`                       | `REPLY`                | `CANCEL`                                |
| ---------------- | ------------------------------- | ---------------------- | --------------------------------------- |
| `UID`            | Required                        | Required               | Required                                |
| `DTSTAMP`        | Required                        | Required               | Required                                |
| `ORGANIZER`      | Required                        | Required               | Required                                |
| `ATTENDEE`       | Required, one or more           | Required, exactly one  | Those who are affected                  |
| `DTSTART`        | Required                        | Optional               | Optional                                |
| `SUMMARY`        | Required, may be empty          | Optional               | Optional                                |
| `SEQUENCE`       | Required when greater than 0    | The one of the request | Required                                |
| `RECURRENCE-ID`  | Only for an instance            | Only for an instance   | Only for an instance                    |
| `STATUS`         | Only `TENTATIVE` or `CONFIRMED` | Optional               | `CANCELLED`, or absent, see FR-SCHED-55 |
| `REQUEST-STATUS` | Forbidden                       | Optional               | Forbidden                               |
| `VALARM`         | Optional                        | Forbidden              | Forbidden                               |

- **FR-SCHED-6.** `apply` must throw `MISSING_PROPERTY` for a message without a
  property that the table requires.
- **FR-SCHED-7.** A missing `SEQUENCE` must be read as 0 (RFC 5545, 3.8.7.4). It
  must not be an error.
- **FR-SCHED-8.** `apply` must throw `INVALID_VALUE` for a message whose events
  have different `UID` values.
- **FR-SCHED-9.** `apply` must accept a message with forbidden properties and
  must not copy them into the result.

## Building a request

- **FR-SCHED-10.** `request(uid)` must return the series with this `uid` and all
  its overrides with the method `REQUEST`. Other events must be left out.
- **FR-SCHED-11.** An unknown `uid` must be `UNKNOWN_UID`.
- **FR-SCHED-12.** An event without an organizer or without attendees must be
  `MISSING_PROPERTY`.
- **FR-SCHED-13.** An event without `summary` must get an empty `SUMMARY`.
- **FR-SCHED-14.** `sequence` must be copied. The library does not know what the
  last sent revision was.
- **FR-SCHED-15.** `REQUEST-STATUS` must be left out.
- **FR-SCHED-16.** A series with the status `CANCELLED` must be `INVALID_VALUE`.
- **FR-SCHED-17.** A cancelled override of one instance must become an `EXDATE`
  of the series in the message, and the `sequence` of the series there must be
  at least that of the override. `STATUS:CANCELLED` is not allowed in a
  `REQUEST`.
- **FR-SCHED-18.** A cancelled override with `RANGE=THISANDFUTURE`, or a
  cancelled override without its series, must be `INVALID_VALUE`.

Before calling `request`, the organizer must increase `sequence` when `start`,
`end`, `duration`, `rule`, `include`, `exclude` or `status` changed (2.1.4).
This is a duty of the caller. A request with the same `sequence` and a later
`stamp` is an update of details (3.2.2.2).

## Building a reply

- **FR-SCHED-19.** `reply(uid, address, status, options)` must return the method
  `REPLY`.
- **FR-SCHED-20.** The event must have the `uid`, `sequence`, `organizer`,
  `start` and `summary` of the answered event, and `recurrenceId` when it
  answers one instance.
- **FR-SCHED-21.** The only attendee must be the one with `address`, with the
  new `status` and without `rsvp`.
- **FR-SCHED-22.** `status` must be `ACCEPTED`, `DECLINED` or `TENTATIVE`.
  Another value must be `INVALID_VALUE`.
- **FR-SCHED-23.** An unknown `uid` must be `UNKNOWN_UID`.
- **FR-SCHED-24.** An address that is not an attendee must be `NOT_PARTICIPANT`.
- **FR-SCHED-25.** Alarms must be left out.
- **FR-SCHED-26.** `end` must be present only when its zone is that of `start`,
  and `start` and `end` must be left out when their zone is not that of
  `recurrenceId`. A `REPLY` may have only one `VTIMEZONE` (3.2.3).
- **FR-SCHED-71.** `options.comment` must become one `COMMENT` in `extra` of
  each event of the message, with the escaping of `TEXT`. A `COMMENT` of the
  source must not be copied.

### One instance

- **FR-SCHED-27.** Without `options.recurrenceId`, when the calendar has the
  series of `uid`, the reply must have one event without `RECURRENCE-ID`. It
  answers the whole series.
- **FR-SCHED-28.** Without `options.recurrenceId`, when the calendar has only
  overrides of `uid`, the reply must have one event with `RECURRENCE-ID` for
  each of them. When their `recurrenceId` values have different zones, they must
  be written in UTC, and `start` and `end` must be left out.
- **FR-SCHED-72.** With `options.recurrenceId` the reply must have one event
  with this `RECURRENCE-ID`. Its data must come from the override of the
  instance, or by FR-SCHED-77 when there is none.
- **FR-SCHED-73.** An `options.recurrenceId` that is not an instance of the
  series and has no override must be `INVALID_VALUE`.
- **FR-SCHED-77.** The data of an instance without its own override must come
  from the stored override with `RANGE=THISANDFUTURE` that applies to the
  instance by [FR-RECUR-72](recurrence.md#this-and-future), and from the series
  when there is no such range. Under a range the start must be moved by
  FR-RECUR-69 and the length must be that of the range. Otherwise the start is
  that of the instance. `RANGE` itself must not be copied.

`recurrenceId` of an [occurrence](recurrence.md#start-and-end-of-an-occurrence)
is the value for this option.

## Building a cancellation

- **FR-SCHED-29.** `cancel(uid, options)` must return the method `CANCEL` and,
  without `options.attendees`, events with the status `CANCELLED`.
- **FR-SCHED-30.** `sequence` must be greater by one than the highest `sequence`
  of the events with this `uid` in the source (2.1.4).
- **FR-SCHED-31.** The event must have the `uid`, `organizer`, `start` and
  `summary` of the source, and all its attendees when `options.attendees` is
  absent.
- **FR-SCHED-32.** The series, the overrides, `options.recurrenceId` and
  `options.comment` must be handled as in FR-SCHED-27, 28, 71, 72 and 73.
- **FR-SCHED-33.** Alarms and `REQUEST-STATUS` must be left out.
- **FR-SCHED-34.** An unknown `uid` must be `UNKNOWN_UID`, and an event without
  an organizer `MISSING_PROPERTY`.
- **FR-SCHED-74.** With `options.attendees` the events must have only these
  attendees and no `STATUS`. This uninvites them and does not cancel the event
  (3.2.5).
- **FR-SCHED-75.** An address in `options.attendees` that is not an attendee
  must be `NOT_PARTICIPANT`, and an empty list `INVALID_VALUE`.

The source does not change. The organizer stores the cancellation with
`calendar.apply(calendar.cancel(uid, options))`.

Two results may surprise a user:

- When `options.recurrenceId` is exactly the instance that carries a stored
  override with `RANGE=THISANDFUTURE`, applying the message cancels this
  override with its range: this instance and all later ones that have no
  override of their own.
- Uninviting raises `SEQUENCE` for everybody. A reply to the previous revision
  that arrives later is stale by FR-SCHED-61, also when its sender is still
  invited.

## Applying a message

- **FR-SCHED-35.** `apply` must throw `UNSUPPORTED_METHOD` for a message without
  a method, with a method other than `REQUEST`, `REPLY` and `CANCEL`, or without
  `VEVENT`.
- **FR-SCHED-36.** The result must keep the `method` of the source, not take the
  one of the message.
- **FR-SCHED-37.** Events with another `uid` must stay equal.
- **FR-SCHED-38.** When `apply` throws, the source must be usable and unchanged.

### Revisions

The key of a component is its `UID` and `RECURRENCE-ID` (2.1.5). `RECURRENCE-ID`
is compared as in [recurrence](recurrence.md#rdate-and-exdate). Each component
of a message is compared with the stored component of the same key:

| `SEQUENCE` of the message | `DTSTAMP` of the message | Result |
| ------------------------- | ------------------------ | ------ |
| Higher                    | Any                      | Newer  |
| Equal                     | Later                    | Newer  |
| Equal                     | Equal or earlier         | Stale  |
| Lower                     | Any                      | Stale  |

- **FR-SCHED-39.** A stale component must change nothing and must not be an
  error. When all components are stale, `apply` must return the source itself,
  so that the caller can compare with `===`.
- **FR-SCHED-40.** A stored component without `stamp` must count as earlier than
  any `DTSTAMP`.

It follows that applying the same message for the second time returns the source
itself.

### REQUEST

- **FR-SCHED-41.** A component with an unknown key must be added. A component
  with `RECURRENCE-ID` and an unknown key must be stale when its `SEQUENCE` is
  lower than that of the stored series. An override that comes in the same
  message as a newer series must be added even with a lower `SEQUENCE`, in any
  order of the components. In a `CANCEL` and a `REPLY` the `SEQUENCE` must be
  compared with that of the component that gives the data by FR-SCHED-77.
- **FR-SCHED-42.** A newer component must replace the stored one with the same
  key.
- **FR-SCHED-43.** A newer series must remove stored overrides with a lower
  `sequence` that are not in the message.
- **FR-SCHED-44.** A newer series must keep other stored overrides.
- **FR-SCHED-45.** An override without its series must be stored alone.

The message expresses the entire series (3.2.2), which is why old overrides go.
An application that keeps own alarms in the event has to copy them, because the
component is replaced as a whole.

### Zones of a message

A `TZID` has a meaning only inside one calendar (RFC 5545, 3.2.19), so two
calendars may use one name for different rules.

- **FR-SCHED-46.** When the source can not resolve the `TZID` of an added
  component, the `VTIMEZONE` of the message must be added.
- **FR-SCHED-47.** When the source resolves it with the same offsets, no zone
  must be added. The offsets are compared from the earliest time of the
  component in this zone through the [horizon](time-zones.md#terms).
- **FR-SCHED-48.** When the offsets differ, the zone of the message must be
  added under a new name, the old one with `-2` or the next free number, and the
  added component must use the new name.
- **FR-SCHED-79.** The comparison of offsets must take
  [steps](recurrence.md#window-and-step-limit). One call of `apply` has one
  count of 1 000 000 for the zones of the message and the comparison, and one
  more for the zones of the source, and must throw `LIMIT_EXCEEDED` when either
  is exceeded. The source is not changed. There is no option for this limit: a
  comparison over 20 years takes about 1 400 steps, and only years from 1 to
  9999 in several zones, which come from hostile messages, reach it.

So `toInstant` of a time gives the same instant in the message and in the
result. The new name is a choice of this library, not of the RFC.

### CANCEL

- **FR-SCHED-49.** A `CANCEL` for a `uid` that is not in the source must be
  `UNKNOWN_UID`. The caller may keep the message and apply it after the
  `REQUEST` arrives (5.2.1).
- **FR-SCHED-50.** A newer `CANCEL` without `RECURRENCE-ID` must set the status
  `CANCELLED`, the `sequence` and the `stamp` of the message on the series.
- **FR-SCHED-51.** It must set the same on each stored override for which the
  message is newer.
- **FR-SCHED-52.** A cancelled event must stay in `events`, so that an older
  `REQUEST` that arrives later is stale.
- **FR-SCHED-53.** A `CANCEL` with `RECURRENCE-ID` must set the same on the
  override of this instance. When there is none, an override must be added with
  the start and the data by FR-SCHED-77, or with those of the message when the
  series is not stored.
- **FR-SCHED-54.** `RANGE=THISANDFUTURE` in a `CANCEL` must be kept on that
  override, see [recurrence](recurrence.md#this-and-future).
- **FR-SCHED-55.** A `CANCEL` without `STATUS` must remove its attendees from
  the stored event and must not cancel it: the organizer uninvites them (3.2.5,
  4.2.10). Without `RECURRENCE-ID` it must change the series and each stored
  override for which the message is newer. When it lists no attendee, it must be
  applied as a full cancellation.
- **FR-SCHED-76.** A `CANCEL` by FR-SCHED-55 must set its `sequence` and `stamp`
  on each event that it changes. With `RECURRENCE-ID` it must
  change only the override of this instance, which is added as in FR-SCHED-53
  when there is none.

After FR-SCHED-55 the application of a person who is no longer an attendee
decides whether to keep the event.

### REPLY

- **FR-SCHED-56.** A `REPLY` must change only the `status` of the attendee with
  the same address. Other parameters and properties of the message are not
  copied.
- **FR-SCHED-57.** A `REPLY` must not change `sequence` and `stamp` of the
  event.
- **FR-SCHED-58.** A `REPLY` for a `uid` that is not in the source must be
  `UNKNOWN_UID`. So must a `REPLY` without `RECURRENCE-ID` when the source has
  only overrides of this `uid`: there is no series to answer.
- **FR-SCHED-59.** A `REPLY` from an address that is not an attendee must be
  `NOT_PARTICIPANT`. The organizer decides about uninvited people (3.2.2.6).
- **FR-SCHED-60.** A `REPLY` with several `ATTENDEE` properties in one event
  must be `INVALID_VALUE`.
- **FR-SCHED-61.** A `REPLY` with a `SEQUENCE` lower than that of the stored
  component must be stale. An answer to an old time is not an answer to the new
  one.
- **FR-SCHED-62.** A `REPLY` must be stale when an equal or newer one of the
  same attendee for the same key was applied, by the table in
  [Revisions](#revisions) (2.1.5).
- **FR-SCHED-63.** For this, `apply` must keep `SEQUENCE` and `DTSTAMP` of the
  last reply in `params` of the attendee, as `X-REPLY-SEQUENCE` and
  `X-REPLY-STAMP`.
- **FR-SCHED-64.** `request`, `reply` and `cancel` must leave these two
  parameters out.
- **FR-SCHED-65.** A `REPLY` with `RECURRENCE-ID` must change the attendee only
  in the override of this instance. When there is none, an override must be
  added with the start and the data by FR-SCHED-77, `sequence` and `stamp`
  included, and the new status.
- **FR-SCHED-66.** A `RECURRENCE-ID` that is not an instance of the series and
  has no override must be `INVALID_VALUE`, in a `REPLY` and in a `CANCEL`. In a
  `REPLY` it must be so also when the series is not stored.

The RFC requires to remember the last reply (2.1.5), but not how. The two
parameters of FR-SCHED-63 are a choice of this library.

A comment of the attendee stays in the message: `extra` of its event has
`COMMENT`.

### Addresses

- **FR-SCHED-67.** Two `mailto:` addresses must be equal when they differ only
  in the case of letters.
- **FR-SCHED-68.** Addresses with another scheme must be compared as exact
  strings.

## Not supported

| Part of iTIP                                             | What happens                                                                                        |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `PUBLISH`, `ADD`, `REFRESH`, `COUNTER`, `DECLINECOUNTER` | `apply` throws `UNSUPPORTED_METHOD`. Reading and writing work                                       |
| Delegation (3.2.2.3)                                     | `DELEGATED` can be read and applied as a status. The delegate is not added and is `NOT_PARTICIPANT` |
| Building a delegation                                    | `reply` with `DELEGATED` is `INVALID_VALUE`                                                         |
| `VTODO`, `VJOURNAL`, `VFREEBUSY` messages                | `apply` throws `UNSUPPORTED_METHOD`, see [free/busy](free-busy.md)                                  |
| Building a `CANCEL` with `RANGE=THISANDFUTURE`           | `options` has no range. A received one is applied                                                   |
| Groups as attendees (3.7.2)                              | A member who is not in the list is `NOT_PARTICIPANT`                                                |

- **FR-SCHED-69.** A calendar with any of the unsupported methods must still be
  read and written without losses.

## Trust boundary

The library compares only data inside the calendars. It does not know who sent a
message. A false organizer could move a meeting, and a false attendee could
decline for another person (6.1.1, 6.1.2). These are duties of the caller,
before `apply`:

1. Authenticate the sender by the transport. `From` of a mail is not enough by
   itself.
2. For `REQUEST` and `CANCEL` of a known `uid`, compare the sender with the
   organizer in the **stored** event, not with the one in the message. A message
   can name any organizer.
3. For `REQUEST` with a new `uid`, compare the sender with the organizer in the
   message.
4. For `REPLY`, compare the sender with the `ATTENDEE` in the message.
5. Decide what to do with `SENT-BY`. No RFC gives a way to check that one person
   may act for another ([RFC 6047](https://www.rfc-editor.org/rfc/rfc6047),
   2.2.1).
6. Limit the size and the number of messages from one sender (6.2.2).

- **FR-SCHED-70.** `apply` must not throw or report when the organizer of a
  message differs from the stored one. A change of the organizer is legal
  (3.2.2.4), and only the caller can check it.

## Attaching a message to a mail

This section is a note, not a demand. The code of the application or of the mail
subsystem does it by [RFC 6047](https://www.rfc-editor.org/rfc/rfc6047), iMIP.

- The part is `text/calendar` with the parameter `method`, equal to `METHOD` in
  the text (2.4 there).
- `charset=UTF-8` is needed when the text has characters outside of US-ASCII
  (2.4). Then a transfer encoding, such as `base64`, is needed too, unless the
  transport is 8-bit clean (2.5).
- `multipart/alternative` with a `text/plain` part first serves clients that do
  not know `text/calendar` (2.4, 4.2).
- The organizer and attendees have `mailto:` addresses (2.3).
- The recipient takes the type from `Content-Type`, not from a file name (2.6).
- RFC 6047 asks for S/MIME to authenticate the sender (2.2.2).

```text
Content-Type: multipart/alternative; boundary="b1"

--b1
Content-Type: text/plain; charset=UTF-8

Marcus invites you to "Weekly call", Monday, 5 January 2026, 09:00, Kyiv.

--b1
Content-Type: text/calendar; method=REQUEST; charset=UTF-8
Content-Transfer-Encoding: base64

QkVHSU46VkNBTEVOREFSDQo...
--b1--
```
