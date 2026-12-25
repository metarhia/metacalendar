'use strict';

class CalendarError extends Error {
  constructor(code, message, line = 0) {
    super(message);
    this.name = 'CalendarError';
    this.code = code;
    this.line = line;
  }
}

const invalid = (message, line) =>
  new CalendarError('INVALID_VALUE', message, line);

const missing = (name, line) =>
  new CalendarError('MISSING_PROPERTY', `${name} is required`, line);

const invalidFormat = (message) => new CalendarError('INVALID_FORMAT', message);

const exceeded = (message, line) =>
  new CalendarError('LIMIT_EXCEEDED', message, line);

const MAX_LENGTH = 10 * 1024 * 1024;
const MAX_DEPTH = 8;
const MAX_COMPONENTS = 100000;
// Trees are checked and written recursively, so the depth has a bound
const DEEPEST = 100;

// NaN or a string would never compare as exceeded
const checkLimit = (value, max = Number.MAX_SAFE_INTEGER) => {
  if (Number.isInteger(value) && value >= 0 && value <= max) return;
  throw new TypeError(`Limit must be an integer from 0 to ${max}`);
};

// Limits of the readers, with the defaults for the absent ones
const readLimits = ({ limits = {} } = {}) => {
  const { length = MAX_LENGTH, depth = MAX_DEPTH } = limits;
  const { components = MAX_COMPONENTS } = limits;
  checkLimit(length);
  checkLimit(depth, DEEPEST);
  checkLimit(components);
  return { length, depth, components };
};

const ignore = () => {};

// Returns report(code, message, line): throws in the strict mode,
// otherwise passes the problem to onProblem
const createReport = ({ strict = false, onProblem = ignore } = {}) => {
  const report = (code, message, line = 0) => {
    const error = new CalendarError(code, message, line);
    if (strict) throw error;
    onProblem(error);
  };
  return report;
};

module.exports = {
  CalendarError,
  invalid,
  missing,
  invalidFormat,
  exceeded,
  DEEPEST,
  readLimits,
  createReport,
};
