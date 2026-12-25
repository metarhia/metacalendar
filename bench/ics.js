'use strict';

// Run: node --expose-gc bench/ics.js

const os = require('node:os');
const v8 = require('node:v8');
const { parseTree, formatTree } = require('../lib/component.js');
const { formatText } = require('../lib/value.js');
const { Calendar } = require('..');

const MIB = 1024 * 1024;
const WARM_UP = 10;
const RUNS = 20;

const ignore = () => {};

const createProperty = (name, value, params = {}) => ({ name, params, value });

const createEvent = (index) => {
  const text = `Встреча ${index}; agenda, notes 📅\n`.repeat(3);
  const zone = { TZID: ['Europe/Kyiv'] };
  const guest = { CN: [`Guest: ${index}`], PARTSTAT: ['ACCEPTED'] };
  const properties = [
    createProperty('UID', `${index}@example.com`),
    createProperty('DTSTAMP', '20260101T000000Z'),
    createProperty('DTSTART', '20260105T090000', zone),
    createProperty('DTEND', '20260105T100000', zone),
    createProperty('RRULE', 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10'),
    createProperty('SUMMARY', `Meeting ${index}`),
    createProperty('DESCRIPTION', formatText(text)),
    createProperty('ATTENDEE', `mailto:guest${index}@example.com`, guest),
    createProperty('ATTENDEE', 'mailto:marcus@example.com', guest),
    createProperty('X-VENDOR-ID', 'a'.repeat(100)),
  ];
  return { name: 'VEVENT', properties, components: [] };
};

const createCalendar = (octets) => {
  const properties = [
    createProperty('VERSION', '2.0'),
    createProperty('PRODID', '-//Example//Benchmark//EN'),
  ];
  const components = [];
  let size = 0;
  while (size < octets) {
    const event = createEvent(components.length);
    components.push(event);
    size += Buffer.byteLength(formatTree(event));
  }
  return { name: 'VCALENDAR', properties, components };
};

const measure = (name, action) => {
  for (let i = 0; i < WARM_UP; i++) action();
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    const start = process.hrtime.bigint();
    action();
    times.push(Number(process.hrtime.bigint() - start) / 1e6);
  }
  times.sort((a, b) => a - b);
  const median = (times[RUNS / 2 - 1] + times[RUNS / 2]) / 2;
  const range = `${times[0].toFixed(1)}..${times[RUNS - 1].toFixed(1)}`;
  console.log(`${name}: median ${median.toFixed(1)} ms, range ${range} ms`);
};

// The heap is the largest just before a garbage collection or at the end
const measureMemory = (name, text, read) => {
  const size = Buffer.byteLength(text);
  global.gc();
  const before = process.memoryUsage().heapUsed;
  const profiler = new v8.GCProfiler();
  profiler.start();
  const result = read(text);
  let peak = process.memoryUsage().heapUsed;
  const { statistics } = profiler.stop();
  for (const { beforeGC } of statistics) {
    peak = Math.max(peak, beforeGC.heapStatistics.usedHeapSize);
  }
  global.gc();
  const kept = process.memoryUsage().heapUsed - before;
  if (!result) throw new Error('Nothing is read');
  const grown = ((peak - before) / size).toFixed(1);
  const retained = (kept / size).toFixed(1);
  console.log(
    `${name}, ${(size / MIB).toFixed(1)} MiB: ` +
      `heap grows by ${grown} of input, ${retained} is kept`,
  );
};

console.log(`Node.js ${process.version}, ${os.cpus()[0].model}`);
const calendar = createCalendar(MIB);
const text = formatTree(calendar);
measure('parseTree 1 MiB', () => parseTree(text, {}, ignore));
measure('formatTree 1 MiB', () => formatTree(calendar));
const model = Calendar.fromICS(text);
measure('Calendar.fromICS 1 MiB', () => Calendar.fromICS(text));
measure('calendar.toICS 1 MiB', () => model.toICS());

const start = {
  kind: 'zoned',
  value: '2006-01-02T09:00:00',
  zone: 'Europe/Kyiv',
};
const weekly = new Calendar({
  events: [{ uid: '1', start, rule: { freq: 'WEEKLY' } }],
});
const from = new Date('2006-01-01');
const week = { from, to: new Date(from.getTime() + 1000 * 7 * 86400000) };
measure('1000 weekly occurrences', () => {
  if ([...weekly.occurrences(week)].length !== 1000) {
    throw new Error('Wrong count');
  }
});
if (global.gc) {
  const large = formatTree(createCalendar(9.9 * MIB));
  measureMemory('parseTree', large, (data) => parseTree(data, {}, ignore));
  measureMemory('Calendar.fromICS', large, (data) => Calendar.fromICS(data));
} else {
  console.log('Memory is measured only with --expose-gc');
}
