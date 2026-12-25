'use strict';

const { invalid } = require('./error.js');

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ICS_DATE = /^(\d{4})(\d{2})(\d{2})$/;
const ICS_DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;
const DURATION =
  /^([+-]?)P(?:(\d+)W|(?:(\d+)D)?(T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/;

// Indexes are the same as in Date.prototype.getUTCDay
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const KINDS = ['date', 'floating', 'utc', 'zoned'];

const pad = (value, length = 2) => String(value).padStart(length, '0');

// Wall time is a number of milliseconds: the local date and time as if in UTC
const wallOf = (year, month, day, hour = 0, minute = 0, second = 0) => {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second);
  return date.getTime();
};

// The first wall time after the years that a date-time can have
const END_OF_TIME = wallOf(10000, 1, 1);

const yearOf = (wall) => new Date(wall).getUTCFullYear();

const startOfDay = (wall) => Math.floor(wall / DAY) * DAY;

const isLeapYear = (year) =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const daysInMonth = (year, month) =>
  month === 2 && isLeapYear(year) ? 29 : MONTH_LENGTHS[month - 1];

const isDate = (year, month, day) =>
  month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);

const isTime = (hour, minute, second) =>
  hour <= 23 && minute <= 59 && second <= 59;

// Takes the digits that a pattern has found
const checkDigits = (year, month, day, hour = 0, minute = 0, second = 0) => {
  if (!isDate(Number(year), Number(month), Number(day))) {
    throw invalid('Date does not exist');
  }
  if (!isTime(Number(hour), Number(minute), Number(second))) {
    throw invalid('Time does not exist');
  }
};

const wallToISO = (wall, dateOnly = false) => {
  const date = new Date(wall);
  const year = pad(date.getUTCFullYear(), 4);
  const month = pad(date.getUTCMonth() + 1);
  const day = pad(date.getUTCDate());
  if (dateOnly) return `${year}-${month}-${day}`;
  const hour = pad(date.getUTCHours());
  const minute = pad(date.getUTCMinutes());
  const second = pad(date.getUTCSeconds());
  return `${year}-${month}-${day}T${hour}:${minute}:${second}`;
};

const createDateTime = (kind, value, zone = '') =>
  Object.freeze({ kind, value, zone });

const checkDateTime = (time) => {
  if (typeof time !== 'object' || time === null) {
    throw new TypeError('Date-time must be an object');
  }
  const { kind, value, zone } = time;
  if (typeof kind !== 'string' || typeof value !== 'string') {
    throw new TypeError('Date-time fields must be strings');
  }
  if (typeof zone !== 'string') {
    throw new TypeError('Date-time zone must be a string');
  }
  if (!KINDS.includes(kind)) throw invalid('Unknown kind of date-time');
  const match = (kind === 'date' ? ISO_DATE : ISO_DATE_TIME).exec(value);
  if (!match) throw invalid('Date-time has a wrong form');
  const [, year, month, day, hour, minute, second] = match;
  checkDigits(year, month, day, hour, minute, second);
  if (kind === 'zoned' && zone === '') throw invalid('Zone is empty');
  if (kind === 'utc' && zone !== 'UTC') throw invalid('Zone must be UTC');
  if ((kind === 'date' || kind === 'floating') && zone !== '') {
    throw invalid('Zone must be empty');
  }
};

// type is 'DATE' or 'DATE-TIME', zone is TZID or an empty string
const parseDateTime = (raw, type = 'DATE-TIME', zone = '') => {
  if (type === 'DATE') {
    const match = ICS_DATE.exec(raw);
    if (!match) throw invalid('Date has a wrong form');
    const [, year, month, day] = match;
    checkDigits(year, month, day);
    return createDateTime('date', `${year}-${month}-${day}`);
  }
  const match = ICS_DATE_TIME.exec(raw);
  if (!match) throw invalid('Date-time has a wrong form');
  const [, year, month, day, hour, minute, seconds, utc] = match;
  // A leap second is read as the last ordinary second, RFC 5545, 3.3.5
  const second = seconds === '60' ? '59' : seconds;
  checkDigits(year, month, day, hour, minute, second);
  if (utc && zone) throw invalid('UTC time has a time zone');
  const value = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
  if (utc) return createDateTime('utc', value, 'UTC');
  if (zone) return createDateTime('zoned', value, zone);
  return createDateTime('floating', value);
};

const formatDateTime = ({ kind, value }) => {
  const raw = value.replace(/[-:]/g, '');
  return kind === 'utc' ? `${raw}Z` : raw;
};

const toWall = ({ value }) =>
  Date.parse(value.includes('T') ? `${value}Z` : value);

const fromWall = (wall, kind, zone = '') =>
  createDateTime(kind, wallToISO(wall, kind === 'date'), zone);

const parseDuration = (text) => {
  const match = DURATION.exec(text);
  if (!match || /[PT]$/.test(text)) throw invalid('Duration has a wrong form');
  const [, sign, weeks = 0, days = 0, , hours, minutes, seconds] = match;
  // The grammar has no hours with seconds and without minutes
  if (hours && seconds && !minutes) throw invalid('Duration has a wrong form');
  const direction = sign === '-' ? -1 : 1;
  const nominal = Number(weeks) * 7 + Number(days);
  const exact =
    Number(hours || 0) * HOUR +
    Number(minutes || 0) * MINUTE +
    Number(seconds || 0) * SECOND;
  if (!Number.isSafeInteger(nominal * DAY + exact)) {
    throw invalid('Duration is too long');
  }
  // Adding zero turns -0 into 0
  return { days: direction * nominal + 0, exact: direction * exact + 0 };
};

module.exports = {
  SECOND,
  MINUTE,
  HOUR,
  DAY,
  WEEKDAYS,
  END_OF_TIME,
  wallOf,
  yearOf,
  startOfDay,
  isLeapYear,
  daysInMonth,
  createDateTime,
  checkDateTime,
  parseDateTime,
  formatDateTime,
  toWall,
  fromWall,
  parseDuration,
};
