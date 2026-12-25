# Vision

## One sentence

metacalendar reads, writes and computes iCalendar data in Node.js, without
losing data it does not understand and without runtime dependencies.

## Problem

Calendars exchange events as ICS text. An invitation in a mail is such a text.
The format looks simple, but it is easy to damage an event:

- Lines are folded, values are escaped, and parameters may be quoted. Splitting
  a line at each `:` or `;` breaks a URL or a name.
- A property may repeat. Keeping only the last one loses attendees.
- Other calendars add their own properties. Dropping them changes the event for
  its sender.
- A meeting at 9:00 in Kyiv is not one fixed offset from UTC for the whole
  year.
- A recurrence rule may be infinite, and it may come from a stranger.

The prototype in [PR #4](https://github.com/metarhia/metacalendar/pull/4) shows
the first two. The standard JSON form, jCal, is nested arrays without names.
[Issue #2](https://github.com/metarhia/metacalendar/issues/2) asks for a form
that is more convenient in application code.

## Who it is for

| Person                         | What they need                                                  |
| ------------------------------ | --------------------------------------------------------------- |
| Metarhia application developer | Events as plain objects, occurrences in a period, free/busy     |
| Developer of mail integration  | Build an invitation, read a reply, apply it to a calendar       |
| Library contributor            | Small layers with clear borders, each tested without the others |

## What makes it different

1. **Nothing is lost silently.** Unknown properties, parameters and components
   survive a round trip. See [ADR-3](../adr/003-lossless.md).
2. **JSON with names.** Our own format has the shape of the model. jCal is for
   exchange. See [ADR-4](../adr/004-json.md).
3. **Honest time.** A date, a local time and an instant are different values.
   See [ADR-6](../adr/006-date-time.md).
4. **Safe with input from strangers.** Sizes and steps are limited, and a limit
   is an error, not a shorter result. See [ADR-8](../adr/008-recurrence.md).
5. **Tolerant reader, strict writer.** Common deviations are accepted and
   reported. Output follows the standard. See
   [ADR-9](../adr/009-tolerance.md).
6. **No runtime dependencies.** See [ADR-10](../adr/010-dependencies.md).

## What it is not

- Not a calendar application: it has no interface and no storage.
- Not a server or a client: it opens no connections and sends no mail.
- Not a scheduler: it describes reminders and does not fire them.
- Not a judge of trust: it does not check who sent a message.

The reasons are in [scope.md](scope.md).

## Principles for decisions

- An error is better than a guess about the time of a meeting.
- Losing data is worse than not understanding it.
- The standard decides what is written, real files decide what is read.
- A small API is better than an option for each case.

## How we judge success

- Each [acceptance criterion](acceptance-criteria.md) has a passing test.
- Each [NFR](nfr.md) is measured.
- Files from Google, Apple and Microsoft calendars survive a round trip.
- One real Metarhia application uses the package.

The order of work is in [plan.md](../plan.md).
