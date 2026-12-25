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
// An ordinary calendar of the greatest length has fewer
const MAX_ITEMS = 800000;
const DEFAULTS = { length: MAX_LENGTH, items: MAX_ITEMS };
// Trees are checked and written recursively, so the depth has a bound
const DEEPEST = 100;

// NaN or a string would never compare as exceeded
const checkLimit = (value, max = Number.MAX_SAFE_INTEGER) => {
  if (Number.isInteger(value) && value >= 0 && value <= max) return;
  throw new TypeError(`Limit must be an integer from 0 to ${max}`);
};

// Limits of the readers, with the defaults for the absent ones
const readLimits = ({ limits = {} } = {}, defaults = DEFAULTS) => {
  const { length = defaults.length, items = defaults.items } = limits;
  const { depth = MAX_DEPTH, components = MAX_COMPONENTS } = limits;
  checkLimit(length);
  checkLimit(depth, DEEPEST);
  checkLimit(components);
  checkLimit(items);
  return { length, depth, components, items };
};

// Each of them starts a line, a parameter or a value in a text of any format
const SEPARATORS = new Set([...'\n,;[{'].map((char) => char.charCodeAt(0)));

// The memory for a text depends on the number of its items, not on its length,
// so both are checked before the text is read
const checkText = (text, { length, items }) => {
  if (text.length > length) throw exceeded('Text is too long');
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (SEPARATORS.has(text.charCodeAt(i))) count++;
  }
  if (count > items) throw exceeded('Text has too many items');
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
  checkText,
  createReport,
};
