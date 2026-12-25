import {
  Calendar,
  CalendarError,
  CalendarEvent,
  DateTime,
  Occurrence,
  parser,
  serializer,
} from '../metacalendar';

const start: DateTime = {
  kind: 'zoned',
  value: '2026-01-05T09:00:00',
  zone: 'Europe/Kyiv',
};
const event = new CalendarEvent({
  uid: '1',
  start,
  rule: { freq: 'WEEKLY', byDay: ['MO'] },
  attendees: [{ address: 'mailto:marcus@metarhia.com', rsvp: true }],
});
const summary: string | undefined = event.summary;
const calendar = new Calendar({ events: [event.toJSON()] });
const query = { from: new Date(0), to: new Date(1), zone: 'Europe/Kyiv' };
const list: Occurrence[] = [...calendar.occurrences(query)];
const first: CalendarEvent = calendar.events[0];
const text: string = serializer.jcal(parser.ics(first.toICS()));
const onProblem = (error: CalendarError): void => void error.code;
const copy: Calendar = Calendar.fromICS(text, { onProblem });
const answer: Calendar = copy.reply('1', 'mailto:a@b.c', 'ACCEPTED');
const busy: Date[] = calendar.freeBusy(query).map((period) => period.endsAt);

// @ts-expect-error kind is a fixed list
const wrong: DateTime = { kind: 'local', value: '', zone: '' };

export { summary, list, answer, busy, wrong };
