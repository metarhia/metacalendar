'use strict';

const { createReport } = require('../error.js');
const { parseTree, formatTree } = require('../component.js');
const { readCalendar, writeCalendar } = require('./tree.js');

const parse = (text, options = {}) => {
  const report = createReport(options);
  return readCalendar(parseTree(text, options, report), report);
};

const serialize = (data) => formatTree(writeCalendar(data));

module.exports = { parse, serialize };
