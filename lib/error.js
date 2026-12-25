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

// Limits of the readers, with the defaults for the absent ones
const readLimits = ({ limits = {} } = {}) => {
  const { length = MAX_LENGTH, depth = MAX_DEPTH } = limits;
  const { components = MAX_COMPONENTS } = limits;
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
  readLimits,
  createReport,
};
