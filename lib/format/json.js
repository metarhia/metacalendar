'use strict';

const { invalidFormat, exceeded } = require('../error.js');
const { readLimits, checkText } = require('../error.js');
const { checkEvent, checkCalendar } = require('../schema.js');
const { isRecord, JSON_VERSION } = require('../schema.js');

// Fields with nested components, by the kind of the object
const CHILDREN = {
  calendar: { events: 'event', zones: 'tree', components: 'tree' },
  event: { alarms: 'alarm', components: 'tree' },
  alarm: { components: 'tree' },
  tree: { components: 'tree' },
};

const checkLimits = (root, rootKind, { depth, components }) => {
  const pending = [{ value: root, kind: rootKind, level: 1 }];
  let count = 0;
  while (pending.length > 0) {
    const { value, kind, level } = pending.pop();
    count++;
    if (count > components) throw exceeded('Too many components');
    if (level > depth) throw exceeded('Nesting is too deep');
    if (!isRecord(value)) continue;
    for (const [field, child] of Object.entries(CHILDREN[kind])) {
      const items = Object.hasOwn(value, field) ? value[field] : [];
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        pending.push({ value: item, kind: child, level: level + 1 });
      }
    }
  }
};

// JSON of a calendar is longer than its ICS and has more items, but an item
// takes less memory
const DEFAULTS = { length: 20 * 1024 * 1024, items: 2500000 };

// The entry of both JSON formats
const readJSON = (text, options) => {
  if (typeof text !== 'string') throw new TypeError('Text must be a string');
  const limits = readLimits(options, DEFAULTS);
  checkText(text, limits);
  try {
    return { data: JSON.parse(text), limits };
  } catch {
    // The error of JSON.parse has a part of the text in its message, so it
    // is not passed on
    throw invalidFormat('Text is not JSON');
  }
};

const read = (text, options, kind, check) => {
  const { data, limits } = readJSON(text, options);
  if (!isRecord(data)) throw invalidFormat('Root must be an object');
  checkLimits(data, kind, limits);
  try {
    return check(data);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    // Checks throw it for a wrong type and for an unknown field
    throw invalidFormat(error.message);
  }
};

const checkVersion = (check) => (data) => {
  if (!Object.hasOwn(data, 'version') || data.version !== JSON_VERSION) {
    throw invalidFormat('Version is not supported');
  }
  return check(data);
};

const parse = (text, options = {}) =>
  read(text, options, 'calendar', checkVersion(checkCalendar));

const parseEvent = (text, options = {}) =>
  read(text, options, 'event', checkVersion(checkEvent));

const serialize = (data) => JSON.stringify({ version: JSON_VERSION, ...data });

module.exports = { readJSON, parse, serialize, parseEvent };
