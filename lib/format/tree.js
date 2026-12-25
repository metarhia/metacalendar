'use strict';

const { CalendarError } = require('../error.js');
const { toName, checkRaw } = require('../line.js');
const { parseText, splitText, formatText } = require('../value.js');
const { isURI, PROPERTY_TYPES } = require('../value.js');
const { copyProperty, copyComponent } = require('../component.js');
const time = require('../time.js');
const { parseRule, formatRule } = require('../recurrence.js');
const { Zones, isSystemZone, buildZone } = require('../zone.js');
const schema = require('../schema.js');

const DEFAULT_PRODUCT = '-//Metarhia//metacalendar//EN';
const VERSION = '2.0';

const INTEGER = /^[+-]?\d+$/;
const FLOAT = /^[+-]?\d+(\.\d+)?$/;
const UTC_OFFSET = /^[+-]([01]\d|2[0-3])[0-5]\d([0-5]\d)?$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const STATUS_CODE = /^\d+(\.\d+){1,2}$/;

const INTEGER_RANGES = {
  PRIORITY: [0, 9],
  'PERCENT-COMPLETE': [0, 100],
  REPEAT: [0, schema.MAX_INTEGER],
  SEQUENCE: [0, schema.MAX_INTEGER],
};

const ONLY_UTC = ['COMPLETED', 'CREATED', 'DTSTAMP', 'LAST-MODIFIED'];
const TIME_PARTS = ['byHour', 'byMinute', 'bySecond'];

// Fields that show the latest use of a zone, see FR-ZONE-40
const LATEST_USE = ['DTSTART', 'RDATE', 'RECURRENCE-ID'];

const invalid = (message) => new CalendarError('INVALID_VALUE', message);

const ESCAPE_PROBLEM = 'Text has wrong escaping';

const checkTexts = (items, warn) => {
  for (const item of items) {
    if (!parseText(item).valid) return void warn(ESCAPE_PROBLEM);
  }
};

const splitAtSemicolon = (raw) => {
  const parts = [];
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '\\') {
      i++;
    } else if (raw[i] === ';') {
      parts.push(raw.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(raw.slice(start));
  return parts;
};

const checkRequestStatus = (value, warn) => {
  const parts = splitAtSemicolon(value);
  if (parts.length < 2 || parts.length > 3 || !STATUS_CODE.test(parts[0])) {
    throw invalid('Request status has a wrong form');
  }
  checkTexts(parts, warn);
};

const checkText = ({ name, value }, warn) => {
  if (name === 'REQUEST-STATUS') return void checkRequestStatus(value, warn);
  if (name === 'CALSCALE' && toName(value) !== 'GREGORIAN') {
    throw invalid('Calendar scale must be GREGORIAN');
  }
  const isList = name === 'CATEGORIES' || name === 'RESOURCES';
  checkTexts(isList ? splitText(value) : [value], warn);
};

const parseInteger = ({ name, value }) => {
  // Adding zero turns -0 into 0
  const number = Number(value) + 0;
  const [min, max] = INTEGER_RANGES[name] ?? [
    -schema.MAX_INTEGER - 1,
    schema.MAX_INTEGER,
  ];
  if (!INTEGER.test(value) || number < min || number > max) {
    throw invalid('Value is not an integer of the allowed range');
  }
  return number;
};

const checkFloat = ({ name, value }) => {
  const numbers = value.split(';');
  const count = name === 'GEO' ? 2 : 1;
  if (numbers.length !== count || !numbers.every((item) => FLOAT.test(item))) {
    throw invalid('Value has wrong numbers');
  }
};

const checkURI = ({ value }) => {
  if (!isURI(value)) throw invalid('Value is not a URI');
};

const checkDates = (property, warn) => {
  for (const { kind } of schema.parseDates(property, warn)) {
    if (ONLY_UTC.includes(property.name) && kind !== 'utc') {
      throw invalid('Date-time must be in UTC');
    }
  }
};

const VALUE_CHECKS = {
  TEXT: checkText,
  DATE: checkDates,
  'DATE-TIME': checkDates,
  PERIOD: checkDates,
  DURATION: ({ value }) => void time.parseDuration(value),
  URI: checkURI,
  'CAL-ADDRESS': checkURI,
  INTEGER: (property) => void parseInteger(property),
  FLOAT: checkFloat,
  RECUR: ({ value }) => void parseRule(value),
  'UTC-OFFSET': ({ value }) => {
    if (!UTC_OFFSET.test(value)) throw invalid('Offset has a wrong form');
  },
  BINARY: ({ value }) => {
    if (value.length % 4 !== 0 || !BASE64.test(value)) {
      throw invalid('Value is not in BASE64');
    }
  },
};

// Properties without a field: the value stays raw, but is checked when the
// type of the property is known
const checkValue = (property, warn) => {
  if (!PROPERTY_TYPES[property.name]) return;
  VALUE_CHECKS[schema.readType(property)](property, warn);
};

// Readers of fields: they throw for an invalid value and call warn for a
// tolerated one

const readText = (property, warn) => {
  schema.readType(property);
  const { text, valid } = parseText(property.value);
  if (!valid) warn(ESCAPE_PROBLEM);
  return text;
};

const readTime = (property, warn) => {
  const [value, ...others] = schema.parseDates(property, warn);
  if (others.length > 0) throw invalid('Property must have one value');
  return value;
};

const readWord = (property, values) => {
  schema.readType(property);
  const word = toName(property.value);
  if (!values.includes(word)) throw invalid('Value is not allowed');
  return word;
};

const readName = (property) => {
  schema.readType(property);
  const name = toName(property.value);
  if (name === '') throw invalid('Value is not a name');
  return name;
};

const readURI = (property) => {
  schema.readType(property);
  return schema.checkURI(property.value);
};

const readDuration = (property) => {
  schema.readType(property);
  return schema.checkLength(property.value);
};

const omitParams = (params, names) => {
  const rest = Object.create(null);
  for (const name of Object.keys(params)) {
    if (!names.includes(name)) rest[name] = params[name].slice();
  }
  return rest;
};

const hasKeys = (dictionary) => Object.keys(dictionary).length > 0;

const PERSON_READERS = {
  CN: (value) => value,
  ROLE: (value) => {
    const role = toName(value);
    return schema.ROLES.includes(role) ? role : undefined;
  },
  PARTSTAT: (value) => {
    const status = toName(value);
    return schema.PARTICIPATION.includes(status) ? status : undefined;
  },
  RSVP: (value) => {
    const answer = toName(value);
    return answer === 'TRUE' || answer === 'FALSE'
      ? answer === 'TRUE'
      : undefined;
  },
};

const readPerson = (property, names) => {
  const address = readURI(property);
  const fields = {};
  const used = ['VALUE'];
  for (const name of names) {
    const values = property.params[name];
    if (!values || values.length !== 1) continue;
    const value = PERSON_READERS[name](values[0]);
    if (value === undefined) continue;
    fields[schema.PERSON_PARAMS[name]] = value;
    used.push(name);
  }
  const { name, ...others } = fields;
  const person = { address };
  if (name !== undefined) person.name = name;
  const params = omitParams(property.params, used);
  if (hasKeys(params)) person.params = params;
  return Object.assign(person, others);
};

const readRule = (property) => {
  schema.readType(property);
  return parseRule(property.value);
};

const readTrigger = (property) => {
  const type = schema.readType(property);
  const { RELATED: related } = property.params;
  if (type === 'DURATION') {
    const side = related?.length === 1 ? toName(related[0]) : '';
    if (related && side !== 'START' && side !== 'END') {
      throw invalid('Trigger has a wrong RELATED');
    }
    return schema.checkTrigger(property.value);
  }
  if (related) throw invalid('Trigger with a date-time has RELATED');
  return schema.checkUTC(readTime(property));
};

const readVersion = (property) => {
  schema.readType(property);
  if (property.value !== VERSION) throw invalid('Version must be 2.0');
  return VERSION;
};

const EVENT_READERS = {
  UID: (property, warn) => schema.checkUid(readText(property, warn)),
  DTSTAMP: (property) => schema.checkUTC(readTime(property)),
  DTSTART: readTime,
  DTEND: readTime,
  DURATION: readDuration,
  'RECURRENCE-ID': readTime,
  RRULE: readRule,
  SEQUENCE: (property) => {
    schema.readType(property);
    return parseInteger(property);
  },
  STATUS: (property) => readWord(property, schema.STATUSES),
  TRANSP: (property) =>
    readWord(property, ['OPAQUE', 'TRANSPARENT']) === 'TRANSPARENT',
  SUMMARY: readText,
  DESCRIPTION: readText,
  LOCATION: readText,
  URL: readURI,
  ORGANIZER: (property) => readPerson(property, ['CN']),
  ATTENDEE: (property) =>
    readPerson(property, ['CN', 'ROLE', 'PARTSTAT', 'RSVP']),
  CATEGORIES: (property, warn) => {
    schema.readType(property);
    const items = splitText(property.value).map(parseText);
    if (!items.every(({ valid }) => valid)) warn(ESCAPE_PROBLEM);
    return items.map(({ text }) => text);
  },
  RDATE: schema.parseDates,
  EXDATE: schema.parseDates,
};

const CALENDAR_READERS = {
  VERSION: readVersion,
  PRODID: readText,
  METHOD: readName,
};

const ALARM_READERS = {
  ACTION: readName,
  TRIGGER: readTrigger,
  DESCRIPTION: readText,
};

const LISTS = {
  CATEGORIES: { field: 'categories', params: ['VALUE'] },
  RDATE: { field: 'include', params: ['VALUE', 'TZID'] },
  EXDATE: { field: 'exclude', params: ['VALUE', 'TZID'] },
};

const EVENT = {
  readers: EVENT_READERS,
  fields: schema.EVENT_PARAMS,
  singles: [
    ...Object.keys(schema.EVENT_PARAMS),
    ...['ORGANIZER', 'CLASS', 'CREATED', 'GEO', 'LAST-MODIFIED', 'PRIORITY'],
  ],
  // An invalid value here could change the time of the event
  fatal: [
    ...['UID', 'DTSTART', 'DTEND', 'DURATION', 'RRULE'],
    ...['RDATE', 'EXDATE', 'RECURRENCE-ID'],
  ],
};

const CALENDAR = {
  readers: CALENDAR_READERS,
  fields: schema.CALENDAR_PARAMS,
  singles: ['VERSION', 'PRODID', 'METHOD', 'CALSCALE'],
  fatal: [],
};

const ALARM = {
  readers: ALARM_READERS,
  fields: schema.ALARM_PARAMS,
  singles: [
    ...['ACTION', 'TRIGGER', 'DESCRIPTION'],
    ...['SUMMARY', 'DURATION', 'REPEAT'],
  ],
  fatal: [],
};

const AUDIO_ALARM = { ...ALARM, singles: [...ALARM.singles, 'ATTACH'] };

// Reads one property. Problems are collected here and reported by the
// caller, so an exception of onProblem is never taken for an invalid value
const readProperty = (property, { readers }) => {
  const { name, value: raw } = property;
  let warning = '';
  const warn = (message) => {
    warning = message;
  };
  try {
    checkRaw(raw);
    if (Object.hasOwn(readers, name)) {
      const value = readers[name](property, warn);
      return { value, warning, error: null };
    }
    checkValue(property, warn);
    return { value: undefined, warning, error: null };
  } catch (error) {
    if (!(error instanceof CalendarError)) throw error;
    return { value: undefined, warning: '', error };
  }
};

const push = (record, key, items) => {
  if (!record[key]) record[key] = [];
  for (const item of items) record[key].push(item);
};

const hasOtherParams = (params, names) =>
  Object.keys(params).some((name) => !names.includes(name));

// Returns values of fields, params, extra and the lines of fields. seen has
// the names of all properties, also of those with an invalid value
const readProperties = (node, table, report) => {
  const { fields, singles, fatal } = table;
  const values = {};
  const lines = {};
  const params = Object.create(null);
  const seen = new Set();
  for (const property of node.properties) {
    const { name, line } = property;
    const { value, warning, error } = readProperty(property, table);
    if (error) {
      if (fatal.includes(name)) {
        throw new CalendarError(error.code, error.message, line);
      }
      report(error.code, error.message, line);
    } else if (warning) {
      report('INVALID_VALUE', warning, line);
    }
    const isRepeated = seen.has(name) && singles.includes(name);
    seen.add(name);
    if (isRepeated) {
      if (name === 'RRULE') {
        throw new CalendarError('INVALID_VALUE', 'Event has two rules', line);
      }
      report('DUPLICATE_PROPERTY', 'Property may occur only once', line);
    }
    const isKept = error || isRepeated || value === undefined;
    const list = Object.hasOwn(LISTS, name) ? LISTS[name] : null;
    if (isKept || (list && hasOtherParams(property.params, list.params))) {
      push(values, 'extra', [copyProperty(property)]);
      push(lines, 'extra', [line]);
    } else if (list) {
      push(values, list.field, value);
      push(
        lines,
        list.field,
        value.map(() => line),
      );
    } else if (name === 'ATTENDEE') {
      push(values, 'attendees', [value]);
    } else if (name === 'ORGANIZER') {
      values.organizer = value;
    } else {
      const { field, own } = fields[name];
      if (field !== '') values[field] = value;
      lines[field] = line;
      const isInstant = name === 'TRIGGER' && typeof value !== 'string';
      const used = isInstant ? [...own, 'TZID'] : own;
      const rest = omitParams(property.params, used);
      if (hasKeys(rest)) params[name] = rest;
    }
  }
  if (hasKeys(params)) values.params = params;
  return { values, lines, seen };
};

const checkTree = (node, report) => {
  for (const { value, line } of node.properties) {
    let error = null;
    try {
      checkRaw(value);
    } catch (reason) {
      error = reason;
    }
    if (error) report(error.code, error.message, line);
  }
  for (const child of node.components) checkTree(child, report);
};

const readTree = (node, report) => {
  checkTree(node, report);
  return copyComponent(node);
};

const REQUIRED_IN_ALARM = {
  DISPLAY: ['DESCRIPTION'],
  EMAIL: ['DESCRIPTION', 'SUMMARY', 'ATTENDEE'],
};

const findAction = ({ properties }) => {
  const action = properties.find(({ name }) => name === 'ACTION');
  return action ? toName(action.value) : '';
};

// Returns null when the alarm has to stay a tree
const readAlarm = (node, report) => {
  const table = findAction(node) === 'AUDIO' ? AUDIO_ALARM : ALARM;
  const { values, seen } = readProperties(node, table, report);
  const components = [];
  for (const child of node.components) components.push(readTree(child, report));
  const { action, trigger } = values;
  const required = ['ACTION', 'TRIGGER'];
  if (action && Object.hasOwn(REQUIRED_IN_ALARM, action)) {
    required.push(...REQUIRED_IN_ALARM[action]);
  }
  if (seen.has('DURATION')) required.push('REPEAT');
  if (seen.has('REPEAT')) required.push('DURATION');
  for (const name of required) {
    if (seen.has(name)) continue;
    report('MISSING_PROPERTY', `Alarm has no ${name}`, node.line);
  }
  if (action === undefined || trigger === undefined) return null;
  const alarm = { action, trigger };
  const related = node.properties.find(({ name }) => name === 'TRIGGER').params
    .RELATED;
  if (related) alarm.related = toName(related[0]);
  for (const key of ['description', 'params', 'extra']) {
    if (values[key] !== undefined) alarm[key] = values[key];
  }
  if (components.length > 0) alarm.components = components;
  return alarm;
};

const isEqualTime = (left, right) =>
  schema.isSameZone(left, right) && left.value === right.value;

const removeEqualEnd = ({ values, lines }, report) => {
  const { start, end, duration, params } = values;
  if (!start || !end || duration !== undefined) return;
  if (!isEqualTime(start, end)) return;
  delete values.end;
  if (params) delete params.DTEND;
  report('INVALID_VALUE', 'End is equal to start', lines.end);
};

const removeTimeParts = ({ values, lines }, report) => {
  const { start, rule } = values;
  if (!start || start.kind !== 'date' || !rule) return;
  if (!TIME_PARTS.some((part) => rule[part] !== undefined)) return;
  for (const part of TIME_PARTS) delete rule[part];
  report('INVALID_VALUE', 'Rule of a date has parts of a time', lines.rule);
};

const readEvent = (node, report) => {
  const result = readProperties(node, EVENT, report);
  removeEqualEnd(result, report);
  removeTimeParts(result, report);
  const { values, lines, seen } = result;
  const alarms = [];
  const components = [];
  for (const child of node.components) {
    const alarm = child.name === 'VALARM' ? readAlarm(child, report) : null;
    if (alarm) alarms.push(alarm);
    else if (child.name === 'VALARM') components.push(copyComponent(child));
    else components.push(readTree(child, report));
  }
  if (!seen.has('DTSTAMP')) {
    report('MISSING_PROPERTY', 'Event has no DTSTAMP', node.line);
  }
  const data = { ...values, alarms, components };
  return schema.locate(node.line, () => schema.checkEvent(data, lines));
};

const readCalendar = (tree, report) => {
  const { values, seen } = readProperties(tree, CALENDAR, report);
  const { product, method, params, extra = [] } = values;
  const events = [];
  const zones = [];
  const components = [];
  let withoutStart = null;
  for (const node of tree.components) {
    if (node.name === 'VEVENT') {
      const event = readEvent(node, report);
      if (!event.start && !withoutStart) withoutStart = node;
      events.push(event);
    } else {
      const list = node.name === 'VTIMEZONE' ? zones : components;
      list.push(readTree(node, report));
    }
  }
  for (const name of ['VERSION', 'PRODID']) {
    if (seen.has(name)) continue;
    report('MISSING_PROPERTY', `Calendar has no ${name}`, tree.line);
  }
  if (tree.components.length === 0) {
    report('MISSING_PROPERTY', 'Calendar has no components', tree.line);
  }
  // METHOD may follow the events, so this is checked at the end
  if (withoutStart && schema.needsStart(method)) {
    throw new CalendarError(
      'MISSING_PROPERTY',
      'Event has no DTSTART',
      withoutStart.line,
    );
  }
  const data = {};
  if (product !== undefined) data.product = product;
  if (method !== undefined) data.method = method;
  if (events.length > 0) data.events = events;
  if (zones.length > 0) data.zones = zones;
  if (params) data.params = params;
  if (extra.length > 0) data.extra = extra;
  if (components.length > 0) data.components = components;
  return data;
};

const createProperty = (name, value, own = {}, rest = {}) => ({
  name,
  params: Object.assign(Object.create(null), own, rest),
  value,
});

const timeParams = ({ kind, zone }) => {
  if (kind === 'date') return { VALUE: ['DATE'] };
  return kind === 'zoned' ? { TZID: [zone] } : {};
};

const writeTime = (name, value, rest) =>
  createProperty(name, time.formatDateTime(value), timeParams(value), rest);

const writePeriod = (name, { start, end, duration }) => {
  const params = { VALUE: ['PERIOD'], ...timeParams(start) };
  const last = end ? time.formatDateTime(end) : duration;
  return createProperty(name, `${time.formatDateTime(start)}/${last}`, params);
};

const writeText = (name, value, rest) =>
  createProperty(name, formatText(value), {}, rest);

const writeRaw = (name, value, rest) =>
  createProperty(name, String(value), {}, rest);

const writePerson = (name, person) => {
  const { address, params, role, status, rsvp } = person;
  const own = {};
  if (person.name !== undefined) own.CN = [person.name];
  if (role !== undefined) own.ROLE = [role];
  if (status !== undefined) own.PARTSTAT = [status];
  if (rsvp !== undefined) own.RSVP = [rsvp ? 'TRUE' : 'FALSE'];
  return createProperty(name, address, own, params);
};

const writeEach = (name, items, write) =>
  items.map((item) => write(name, item));

const writeDate = (name, item) =>
  item.start ? writePeriod(name, item) : writeTime(name, item);

const writeCategories = (name, items) =>
  createProperty(name, items.map(formatText).join(','));

// In the order of FR-ICS-80
const EVENT_WRITERS = [
  ['UID', 'uid', writeText],
  ['DTSTAMP', 'stamp', writeTime],
  ['DTSTART', 'start', writeTime],
  ['DTEND', 'end', writeTime],
  ['DURATION', 'duration', writeRaw],
  ['RECURRENCE-ID', 'recurrenceId', writeTime],
  [
    'RRULE',
    'rule',
    (name, rule, rest) => writeRaw(name, formatRule(rule), rest),
  ],
  ['RDATE', 'include', (name, items) => writeEach(name, items, writeDate)],
  ['EXDATE', 'exclude', (name, items) => writeEach(name, items, writeDate)],
  ['SEQUENCE', 'sequence', writeRaw],
  ['STATUS', 'status', writeRaw],
  [
    'TRANSP',
    'transparent',
    (name, value, rest) =>
      writeRaw(name, value ? 'TRANSPARENT' : 'OPAQUE', rest),
  ],
  ['SUMMARY', 'summary', writeText],
  ['DESCRIPTION', 'description', writeText],
  ['LOCATION', 'location', writeText],
  ['URL', 'url', writeRaw],
  ['CATEGORIES', 'categories', writeCategories],
  ['ORGANIZER', 'organizer', writePerson],
  [
    'ATTENDEE',
    'attendees',
    (name, items) => writeEach(name, items, writePerson),
  ],
];

const writeTrigger = (name, value, rest, related) => {
  if (typeof value !== 'string') {
    const raw = time.formatDateTime(value);
    return createProperty(name, raw, { VALUE: ['DATE-TIME'] }, rest);
  }
  const own = related === undefined ? {} : { RELATED: [related] };
  return createProperty(name, value, own, rest);
};

const writeAlarm = (alarm) => {
  const { action, trigger, related, description } = alarm;
  const { params = {}, extra = [], components = [] } = alarm;
  const properties = [
    writeRaw('ACTION', action, params.ACTION),
    writeTrigger('TRIGGER', trigger, params.TRIGGER, related),
  ];
  if (description !== undefined) {
    const { DESCRIPTION } = params;
    properties.push(writeText('DESCRIPTION', description, DESCRIPTION));
  }
  return {
    name: 'VALARM',
    properties: properties.concat(extra),
    components,
  };
};

const writeEvent = (event) => {
  const { params = {}, extra = [], alarms = [], components = [] } = event;
  const properties = [];
  for (const [name, field, write] of EVENT_WRITERS) {
    const value = event[field];
    if (value === undefined) continue;
    const written = [write(name, value, params[name])].flat();
    for (const property of written) properties.push(property);
  }
  return {
    name: 'VEVENT',
    properties: properties.concat(extra),
    components: alarms.map(writeAlarm).concat(components),
  };
};

const refuse = (code, message) => {
  throw new CalendarError(code, message);
};

const toWall = (raw) => {
  const [first] = raw.split('/');
  try {
    const type = first.length === 8 ? 'DATE' : 'DATE-TIME';
    return time.toWall(time.parseDateTime(first, type));
  } catch {
    return NaN;
  }
};

const addUse = (use, { name, value }) => {
  for (const raw of value.split(',')) {
    const wall = toWall(raw);
    if (Number.isNaN(wall)) continue;
    use.first = Math.min(use.first, wall);
    if (LATEST_USE.includes(name)) use.last = Math.max(use.last, wall);
  }
};

const addUses = (component, known, uses) => {
  for (const property of component.properties) {
    const { TZID: names = [] } = property.params;
    for (const name of names) {
      if (known.has(name)) continue;
      if (!uses.has(name)) uses.set(name, { first: Infinity, last: -Infinity });
      addUse(uses.get(name), property);
    }
  }
  for (const child of component.components) addUses(child, known, uses);
};

const readZoneName = ({ properties }) => {
  const property = properties.find(({ name }) => name === 'TZID');
  return property ? parseText(property.value).text : '';
};

// Zones that the calendar uses and does not define
const buildZones = (calendar, zones) => {
  const known = new Set(zones.map(readZoneName));
  const uses = new Map();
  addUses(calendar, known, uses);
  const result = [];
  for (const [name, use] of uses) {
    if (!isSystemZone(name)) {
      throw new CalendarError('UNKNOWN_ZONE', 'Time zone is not defined');
    }
    // A zone may be used only by a value that is not a date
    const first = Number.isFinite(use.first) ? use.first : 0;
    result.push(buildZone(name, first, Math.max(first, use.last)));
  }
  return result;
};

const checkInstants = (events, components) => {
  let zones = null;
  for (const { start, end } of events) {
    if (!start || !end || schema.isSameZone(start, end)) continue;
    if (!zones) zones = new Zones({ components });
    if (zones.toInstant(end) <= zones.toInstant(start)) {
      throw invalid('End must be after start');
    }
  }
};

const writeCalendar = (data) => {
  const calendar = schema.checkCalendar(data);
  const { product = DEFAULT_PRODUCT, method, params = {} } = calendar;
  const { events = [], zones = [] } = calendar;
  const { extra = [], components = [] } = calendar;
  const properties = [
    writeRaw('VERSION', VERSION, params.VERSION),
    writeText('PRODID', product, params.PRODID),
  ];
  if (method) properties.push(writeRaw('METHOD', method, params.METHOD));
  const result = {
    name: 'VCALENDAR',
    properties: properties.concat(extra),
    components: events.map(writeEvent).concat(components),
  };
  const used = zones.concat(result.components);
  // The strict reader finds what fields and extra break together
  readCalendar({ ...result, components: used }, refuse);
  checkInstants(events, zones);
  const added = buildZones(result, zones);
  return { ...result, components: zones.concat(added, result.components) };
};

module.exports = { readCalendar, writeCalendar };
