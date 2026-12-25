'use strict';

const { createReport } = require('../error.js');
const { parseTree, formatTree } = require('../component.js');
const { readCalendar, readEvent, writeCalendar } = require('./tree.js');

const parse = (text, options = {}) => {
  const report = createReport(options);
  // Each event is read at once, the tree of the whole text is never held
  const close = (node) => {
    if (node.name !== 'VEVENT') return node;
    const { name, line } = node;
    return { name, line, event: readEvent(node, report) };
  };
  const tree = parseTree(text, options, report, close);
  return readCalendar(tree, report, ({ event }) => event);
};

const serialize = (data) => formatTree(writeCalendar(data));

module.exports = { parse, serialize };
