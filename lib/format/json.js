'use strict';

const { CalendarError } = require('../error.js');
const { checkEvent, checkCalendar } = require('../schema.js');

const VERSION = 1;

const MAX_LENGTH = 10 * 1024 * 1024;
const MAX_DEPTH = 8;
const MAX_COMPONENTS = 100000;

// Fields with nested components, by the kind of the object
const CHILDREN = {
  calendar: { events: 'event', zones: 'tree', components: 'tree' },
  event: { alarms: 'alarm', components: 'tree' },
  alarm: { components: 'tree' },
  tree: { components: 'tree' },
};

const isRecord = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidFormat = (message) => new CalendarError('INVALID_FORMAT', message);

const exceeded = (message) => new CalendarError('LIMIT_EXCEEDED', message);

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

// The error of JSON.parse has a part of the text in its message, so it is
// not passed on
const parseText = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    throw invalidFormat('Text is not JSON');
  }
};

const read = (text, { limits = {} }, kind, check) => {
  if (typeof text !== 'string') throw new TypeError('Text must be a string');
  const { length = MAX_LENGTH, depth = MAX_DEPTH } = limits;
  const { components = MAX_COMPONENTS } = limits;
  if (text.length > length) throw exceeded('Text is too long');
  const data = parseText(text);
  if (!isRecord(data)) throw invalidFormat('Root must be an object');
  checkLimits(data, kind, { depth, components });
  try {
    return check(data);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    // Checks throw it for a wrong type and for an unknown field
    throw invalidFormat(error.message);
  }
};

const checkVersion = (data) => {
  if (!Object.hasOwn(data, 'version') || data.version !== VERSION) {
    throw invalidFormat('Version is not supported');
  }
  return checkCalendar(data);
};

const parse = (text, options = {}) =>
  read(text, options, 'calendar', checkVersion);

const parseEvent = (text, options = {}) =>
  read(text, options, 'event', (data) => checkEvent(data));

const serialize = (data) =>
  JSON.stringify({ version: VERSION, ...checkCalendar(data) });

module.exports = { parse, serialize, parseEvent };
