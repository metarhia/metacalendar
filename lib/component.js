'use strict';

const { CalendarError, invalid, exceeded } = require('./error.js');
const { readLimits } = require('./error.js');
const {
  readLines,
  parseLine,
  formatLine,
  isName,
  toName,
  isDelimiter,
} = require('./line.js');
const { parseText } = require('./value.js');

const ROOT = 'VCALENDAR';
const BEGIN_ROOT = /^BEGIN:VCALENDAR$/i;
const NO_PARAMS = Object.freeze(Object.create(null));

const ignore = () => {};

// Runs before the reading that reports, so a text of another format gives
// NO_CALENDAR and not a problem of its lines
const checkRoot = (text) => {
  const first = readLines(text, ignore).next();
  if (first.done || !BEGIN_ROOT.test(first.value.text)) {
    throw new CalendarError('NO_CALENDAR', 'Text has no VCALENDAR');
  }
};

const readDelimiter = ({ params, value, line }) => {
  if (Object.keys(params).length > 0) {
    throw new CalendarError('INVALID_LINE', 'BEGIN or END has params', line);
  }
  const name = toName(value);
  if (name === '') {
    throw new CalendarError('INVALID_LINE', 'Wrong name of a component', line);
  }
  return name;
};

const keep = (node) => node;

// The result of close(node) takes the place of a component directly inside the
// calendar as soon as its END is read
const parseTree = (text, options, report = ignore, close = keep) => {
  const { length, depth, components } = readLimits(options);
  if (text.length > length) {
    throw exceeded('Text is too long');
  }
  checkRoot(text);
  const open = [];
  let root = null;
  let count = 0;
  for (const content of readLines(text, report)) {
    const { line } = content;
    if (root && open.length === 0) {
      if (BEGIN_ROOT.test(content.text)) {
        throw new CalendarError(
          'MULTIPLE_CALENDARS',
          'Text has several calendars',
          line,
        );
      }
      throw new CalendarError('UNBALANCED', 'Line after the calendar', line);
    }
    const property = parseLine(content.text, line);
    const parent = open[open.length - 1];
    if (!isDelimiter(property.name)) {
      parent.properties.push(property);
      continue;
    }
    const name = readDelimiter(property);
    if (property.name === 'END') {
      if (name !== parent.name) {
        throw new CalendarError('UNBALANCED', 'END without its BEGIN', line);
      }
      open.pop();
      if (open.length === 1) {
        const siblings = open[0].components;
        siblings[siblings.length - 1] = close(parent);
      }
      continue;
    }
    if (root && name === ROOT) {
      throw new CalendarError(
        'MULTIPLE_CALENDARS',
        'Calendar is inside a calendar',
        line,
      );
    }
    count++;
    if (open.length >= depth) {
      throw exceeded('Nesting is too deep', line);
    }
    if (count > components) {
      throw exceeded('Too many components', line);
    }
    const node = { name, properties: [], components: [], line };
    if (root) parent.components.push(node);
    else root = node;
    open.push(node);
  }
  if (open.length > 0) {
    const { line } = open[open.length - 1];
    throw new CalendarError('UNBALANCED', 'Component is not closed', line);
  }
  return root;
};

const checkComponentName = (name, isRoot) => {
  if (!isName(name)) throw invalid('Wrong name of a component');
  if (!isRoot && name === ROOT) {
    throw invalid('Calendar is inside a component');
  }
};

const formatDelimiter = (name, value) =>
  formatLine({ name, params: NO_PARAMS, value });

const formatStart = ({ name, properties }) => {
  let result = formatDelimiter('BEGIN', name);
  for (const property of properties) {
    if (isDelimiter(property.name)) {
      throw invalid('Property has the name BEGIN or END');
    }
    result += formatLine(property);
  }
  return result;
};

// The stack is explicit here and in copyComponent, because a tree given by
// an application may be deeper than the call stack
const formatTree = (component) => {
  checkComponentName(component.name, true);
  let result = formatStart(component);
  const open = [{ component, index: 0 }];
  while (open.length > 0) {
    const current = open[open.length - 1];
    const { name, components } = current.component;
    if (current.index < components.length) {
      const child = components[current.index++];
      checkComponentName(child.name, false);
      result += formatStart(child);
      open.push({ component: child, index: 0 });
    } else {
      result += formatDelimiter('END', name);
      open.pop();
    }
  }
  return result;
};

const createProperty = (name, value, params) => ({
  name,
  params: Object.assign(Object.create(null), params),
  value,
});

const copyParams = (params, except = []) => {
  const copy = Object.create(null);
  for (const name of Object.keys(params)) {
    if (!except.includes(name)) copy[name] = params[name].slice();
  }
  return copy;
};

const copyProperty = ({ name, params, value }) => ({
  name,
  params: copyParams(params),
  value,
});

const copyNode = ({ name, properties }) => ({
  name,
  properties: properties.map(copyProperty),
  components: [],
});

const copyComponent = (node) => {
  const result = copyNode(node);
  const pending = [{ source: node, target: result }];
  while (pending.length > 0) {
    const { source, target } = pending.pop();
    for (const child of source.components) {
      const copy = copyNode(child);
      target.components.push(copy);
      pending.push({ source: child, target: copy });
    }
  }
  return result;
};

// Gives an empty string when a VTIMEZONE has no TZID
const readZoneName = ({ properties }) => {
  const property = properties.find(({ name }) => name === 'TZID');
  return property ? parseText(property.value).text : '';
};

module.exports = {
  parseTree,
  formatTree,
  createProperty,
  copyParams,
  copyProperty,
  copyComponent,
  readZoneName,
};
