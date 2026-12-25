'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Not in test/, because node --test runs every file there
const FIXTURES = path.join(__dirname, '..', 'test', 'fixtures');
const KYIV = 'Europe/Kyiv';
const NEW_YORK = 'America/New_York';

const utc = (value) => ({ kind: 'utc', value, zone: 'UTC' });
const zoned = (value, zone = KYIV) => ({ kind: 'zoned', value, zone });
const floating = (value) => ({ kind: 'floating', value, zone: '' });
const day = (value) => ({ kind: 'date', value, zone: '' });

const property = (name, value, params = {}) => ({ name, params, value });

// What an error must have, for assert.throws
const failure = (code, line = 0) => ({ name: 'CalendarError', code, line });

// Calls read(onProblem) and gives its result with the reported problems
const collect = (read) => {
  const problems = [];
  const onProblem = ({ code, line }) => void problems.push([code, line]);
  return { data: read(onProblem), problems };
};

const formatters = new Map();

// The full local time of Intl, independent of the way the module reads it
const intlWall = (timeZone, instant) => {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, formatter);
  }
  const fields = {};
  for (const { type, value } of formatter.formatToParts(instant)) {
    fields[type] = Number(value);
  }
  const { year, month, day: date, hour, minute, second } = fields;
  return Date.UTC(year, month - 1, date, hour, minute, second);
};

// Plain prototypes, for comparison with literals
const plain = (data) => JSON.parse(JSON.stringify(data));

const listFixtures = () =>
  fs
    .readdirSync(FIXTURES)
    .filter((name) => name.endsWith('.ics'))
    .sort();
const loadFixture = (name) =>
  fs.readFileSync(path.join(FIXTURES, name), 'utf8');

module.exports = {
  KYIV,
  NEW_YORK,
  utc,
  zoned,
  floating,
  day,
  property,
  failure,
  collect,
  intlWall,
  plain,
  listFixtures,
  loadFixture,
};
