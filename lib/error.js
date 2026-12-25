'use strict';

class CalendarError extends Error {
  constructor(code, message, line = 0) {
    super(message);
    this.name = 'CalendarError';
    this.code = code;
    this.line = line;
  }
}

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

module.exports = { CalendarError, createReport };
