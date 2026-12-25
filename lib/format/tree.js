'use strict';

const { CalendarError, invalid, createReport } = require('../error.js');
const { toName, checkRaw } = require('../line.js');
const { parseText, splitText, formatText } = require('../value.js');
const { typeOf, isURI, isBase64, INTEGER, FLOAT } = require('../value.js');
const { PROPERTY_TYPES, LIST_PROPERTIES } = require('../value.js');
const { createProperty, copyParams } = require('../component.js');
const { copyProperty, copyComponent } = require('../component.js');
const { readZoneName } = require('../component.js');
const time = require('../time.js');
const {
  parseRule,
  formatRule,
  TIME_FIELDS,
  Steps,
} = require('../recurrence.js');
const { Zones, UTC_OFFSET } = require('../zone.js');
const { buildZone } = require('../zone-builder.js');
const schema = require('../schema.js');
const { ZoneUses, wallsOf } = require('../zone-use.js');

const DEFAULT_PRODUCT = '-//Metarhia//metacalendar//EN';
const VERSION = '2.0';

const STATUS_CODE = /^\d+(\.\d+){1,2}$/;

const INTEGER_RANGES = {
  PRIORITY: [0, 9],
  'PERCENT-COMPLETE': [0, 100],
  REPEAT: [0, schema.MAX_INTEGER],
  SEQUENCE: [0, schema.MAX_INTEGER],
};

const ONLY_UTC = ['COMPLETED', 'CREATED', 'DTSTAMP', 'LAST-MODIFIED'];

const ESCAPE_PROBLEM = 'Text has wrong escaping';

const checkTexts = (items, warn) => {
  for (const item of items) {
    if (!parseText(item).valid) return void warn(ESCAPE_PROBLEM);
  }
};

const checkRequestStatus = (value, warn) => {
  const parts = splitText(value, ';');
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
  const isList = LIST_PROPERTIES.includes(name);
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

const checkURI = ({ value }) => void schema.checkURI(value);

const checkDates = (property, warn) => {
  const dates = schema.parseDates(property, warn);
  if (ONLY_UTC.includes(property.name)) dates.forEach(schema.checkUTC);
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
    if (!isBase64(value)) throw invalid('Value is not in BASE64');
  },
};

// Readers of fields take (property, warn, type), where type is already checked.
// They throw for an invalid value and call warn for a tolerated one

const readText = (property, warn) => {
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
  const word = toName(property.value);
  if (!values.includes(word)) throw invalid('Value is not allowed');
  return word;
};

const readName = (property) => {
  const name = toName(property.value);
  if (name === '') throw invalid('Value is not a name');
  return name;
};

const hasKeys = (dictionary) => Object.keys(dictionary).length > 0;

// Gives undefined for a value that is not in the list
const readOneOf = (values) => (value) => {
  const word = toName(value);
  return values.includes(word) ? word : undefined;
};

const PERSON_READERS = {
  CN: (value) => value,
  ROLE: readOneOf(schema.ROLES),
  PARTSTAT: readOneOf(schema.PARTICIPATION),
  RSVP: (value) => ({ TRUE: true, FALSE: false })[toName(value)],
};

const readPerson = (property, names) => {
  const address = schema.checkURI(property.value);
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
  const params = copyParams(property.params, used);
  if (hasKeys(params)) person.params = params;
  return Object.assign(person, others);
};

// Gives { trigger, related }, because the side is a parameter in ICS
const readTrigger = (property, warn, type) => {
  const { value, params } = property;
  const { RELATED: related } = params;
  if (type !== 'DURATION') {
    if (related) throw invalid('Trigger with a date-time has RELATED');
    return { trigger: schema.checkUTC(readTime(property)) };
  }
  if (!related) return { trigger: schema.checkTrigger(value) };
  const side = related.length === 1 ? toName(related[0]) : '';
  if (side !== 'START' && side !== 'END') {
    throw invalid('Trigger has a wrong RELATED');
  }
  return { trigger: schema.checkTrigger(value), related: side };
};

const readVersion = (property) => {
  if (property.value !== VERSION) throw invalid('Version must be 2.0');
  return VERSION;
};

const EVENT_READERS = {
  UID: (property, warn) => schema.checkUid(readText(property, warn)),
  DTSTAMP: (property) => schema.checkUTC(readTime(property)),
  DTSTART: readTime,
  DTEND: readTime,
  DURATION: ({ value }) => schema.checkLength(value),
  'RECURRENCE-ID': readTime,
  RRULE: ({ value }) => parseRule(value),
  SEQUENCE: parseInteger,
  STATUS: (property) => readWord(property, schema.STATUSES),
  TRANSP: (property) =>
    readWord(property, ['OPAQUE', 'TRANSPARENT']) === 'TRANSPARENT',
  SUMMARY: readText,
  DESCRIPTION: readText,
  LOCATION: readText,
  URL: ({ value }) => schema.checkURI(value),
  ORGANIZER: (property) => readPerson(property, ['CN']),
  ATTENDEE: (property) => [
    readPerson(property, ['CN', 'ROLE', 'PARTSTAT', 'RSVP']),
  ],
  CATEGORIES: (property, warn) => {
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

// Fields that do not keep other parameters in params. A property of a list
// with such parameters goes to extra. A person has parameters of its own, so
// own is null there
const EVENT_FIELDS = {
  ...schema.EVENT_PARAMS,
  CATEGORIES: { field: 'categories', own: ['VALUE'], isList: true },
  RDATE: { field: 'include', own: ['VALUE', 'TZID'], isList: true },
  EXDATE: { field: 'exclude', own: ['VALUE', 'TZID'], isList: true },
  ORGANIZER: { field: 'organizer', own: null },
  ATTENDEE: { field: 'attendees', own: null, isList: true },
};

const EVENT = {
  readers: EVENT_READERS,
  fields: EVENT_FIELDS,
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

// A property that stays raw
const RAW = { field: 'extra', own: null, isList: true };
const NO_VALUE = { value: undefined, warning: '', error: null };

// Reads one property. Problems are collected here and reported by the
// caller, so an exception of onProblem is never taken for an invalid value.
// Without a field the value stays raw, but is checked when the type of the
// property is known
const readProperty = (property, { readers }) => {
  const { name, value: raw } = property;
  let warning = '';
  const warn = (message) => {
    warning = message;
  };
  try {
    checkRaw(raw);
    if (!PROPERTY_TYPES[name]) return NO_VALUE;
    const type = schema.readType(property);
    const hasReader = Object.hasOwn(readers, name);
    const read = hasReader ? readers[name] : VALUE_CHECKS[type];
    const value = read(property, warn, type);
    return { value, warning, error: null };
  } catch (error) {
    if (!(error instanceof CalendarError)) throw error;
    return { ...NO_VALUE, error };
  }
};

const push = (record, key, items) => {
  if (!record[key]) record[key] = [];
  for (const item of items) record[key].push(item);
};

const hasOtherParams = (params, own) =>
  own !== null && Object.keys(params).some((name) => !own.includes(name));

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
    const isRaw = error || isRepeated || value === undefined;
    const { field, own, isList } = isRaw ? RAW : fields[name];
    const hasOthers = hasOtherParams(property.params, own);
    if (isRaw || (isList && hasOthers)) {
      push(values, 'extra', [copyProperty(property)]);
      push(lines, 'extra', [line]);
    } else if (isList) {
      const numbers = value.map(() => line);
      push(values, field, value);
      push(lines, field, numbers);
    } else {
      if (field !== '') values[field] = value;
      lines[field] = line;
      if (hasOthers) params[name] = copyParams(property.params, own);
    }
  }
  if (hasKeys(params)) values.params = params;
  return { values, lines, seen };
};

const checkTree = (node, report) => {
  for (const { value, line } of node.properties) {
    try {
      checkRaw(value);
    } catch (error) {
      report(error.code, error.message, line);
    }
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
  // checkEvent drops absent fields and empty lists
  return { ...values, ...trigger, components };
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
  if (!TIME_FIELDS.some((part) => rule[part] !== undefined)) return;
  for (const part of TIME_FIELDS) delete rule[part];
  report('INVALID_VALUE', 'Rule of a date has parts of a time', lines.rule);
};

// Exchange gives UNTIL of an all-day series as the midnight of the last day in
// the zone of its author, in UTC. The nearest midnight is that day in zones up
// to 12 hours from UTC. Others give the last second of the day.
const lastDayOf = ({ kind, value }) => {
  const wall = time.toWall({ kind, value });
  if (kind !== 'utc') return time.startOfDay(wall);
  const isEndOfDay = value.endsWith(':59:59');
  const midnight = isEndOfDay ? wall + time.SECOND : wall;
  const nearest = time.startOfDay(midnight + time.DAY / 2);
  return isEndOfDay ? nearest - time.DAY : nearest;
};

const removeUntilTime = ({ values, lines }, report) => {
  const { start, rule } = values;
  if (!start || start.kind !== 'date' || !rule?.until) return;
  if (rule.until.kind === 'date') return;
  rule.until = time.fromWall(lastDayOf(rule.until), 'date');
  report('INVALID_VALUE', 'Rule until of a date has a time', lines.rule);
};

const readEvent = (node, report) => {
  const result = readProperties(node, EVENT, report);
  removeEqualEnd(result, report);
  removeTimeParts(result, report);
  removeUntilTime(result, report);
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
  node.properties = [];
  node.components = [];
  return schema.locate(node.line, () => schema.checkEvent(data, lines));
};

const isLocalMidnight = ({ kind, value }) =>
  (kind === 'zoned' || kind === 'floating') && value.endsWith('T00:00:00');

// Exchange names a day of an all-day series by the midnight in its zone. An
// override without its series in the text is judged by its own start
const fixIdentities = (events, nodes, report) => {
  const isWrong = ({ recurrenceId }) =>
    recurrenceId && isLocalMidnight(recurrenceId);
  if (!events.some(isWrong)) return;
  const starts = new Map();
  for (const { uid, recurrenceId, start } of events) {
    if (!recurrenceId) starts.set(uid, start);
  }
  events.forEach((event, i) => {
    const { uid, recurrenceId } = event;
    if (!isWrong(event)) return;
    const start = starts.get(uid) ?? event.start;
    if (start?.kind !== 'date') return;
    const day = time.fromWall(time.toWall(recurrenceId), 'date');
    events[i] = { ...event, recurrenceId: day };
    report('INVALID_VALUE', 'Day of a series has a time', nodes[i].line);
  });
};

const readCalendar = (tree, report, readNode = readEvent) => {
  const { values, seen } = readProperties(tree, CALENDAR, report);
  const events = [];
  const nodes = [];
  const zones = [];
  const components = [];
  let withoutStart = null;
  for (const node of tree.components) {
    if (node.name === 'VEVENT') {
      const event = readNode(node, report);
      if (!event.start && !withoutStart) withoutStart = node;
      events.push(event);
      nodes.push(node);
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
  if (withoutStart && schema.needsStart(values.method)) {
    throw new CalendarError(
      'MISSING_PROPERTY',
      'Event has no DTSTART',
      withoutStart.line,
    );
  }
  fixIdentities(events, nodes, report);
  // The check drops absent fields and empty lists
  const data = { ...values, events, zones, components };
  return schema.checkCalendar(data, (event) => event);
};

const timeParams = ({ kind, zone }) => {
  if (kind === 'date') return { VALUE: ['DATE'] };
  return kind === 'zoned' ? { TZID: [zone] } : {};
};

const writeTime = (name, value, rest) =>
  createProperty(name, time.formatDateTime(value), {
    ...timeParams(value),
    ...rest,
  });

const writePeriod = (name, { start, end, duration }) => {
  const params = { VALUE: ['PERIOD'], ...timeParams(start) };
  const last = end ? time.formatDateTime(end) : duration;
  return createProperty(name, `${time.formatDateTime(start)}/${last}`, params);
};

const writeText = (name, value, rest) =>
  createProperty(name, formatText(value), rest);

const writeRaw = (name, value, rest) =>
  createProperty(name, String(value), rest);

const writePerson = (name, person) => {
  const { address, params, role, status, rsvp } = person;
  const own = {};
  if (person.name !== undefined) own.CN = [person.name];
  if (role !== undefined) own.ROLE = [role];
  if (status !== undefined) own.PARTSTAT = [status];
  if (rsvp !== undefined) own.RSVP = [rsvp ? 'TRUE' : 'FALSE'];
  return createProperty(name, address, { ...own, ...params });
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
    return createProperty(name, raw, { VALUE: ['DATE-TIME'], ...rest });
  }
  const own = related === undefined ? {} : { RELATED: [related] };
  return createProperty(name, value, { ...own, ...rest });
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
    const written = write(name, value, params[name]);
    if (Array.isArray(written)) {
      for (const property of written) properties.push(property);
    } else {
      properties.push(written);
    }
  }
  return {
    name: 'VEVENT',
    properties: properties.concat(extra),
    components: alarms.map(writeAlarm).concat(components),
  };
};

const addUses = (component, known, uses) => {
  for (const property of component.properties) {
    const { TZID: zones = [] } = property.params;
    for (const zone of zones) {
      if (!known.has(zone)) uses.add(zone, property.name, wallsOf(property));
    }
  }
  for (const child of component.components) addUses(child, known, uses);
};

// Zones that the calendar uses and does not define
const buildZones = (calendar, zones) => {
  const known = new Set(zones.map(readZoneName));
  const uses = new ZoneUses();
  addUses(calendar, known, uses);
  const steps = new Steps();
  const result = [];
  for (const zone of uses.zones()) {
    const { first, last } = uses.windowOf(zone);
    result.push(buildZone(zone, first, last, steps));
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

const isBrokenURI = (property) =>
  ['URI', 'CAL-ADDRESS'].includes(typeOf(property)) && !isURI(property.value);

// Apple writes empty URLs and names of sounds as URIs. They stay in extra and
// are written as they were read, so the check gets a valid URI in their place
const hideBrokenURIs = (node) => ({
  ...node,
  properties: node.properties.map((property) =>
    isBrokenURI(property) ? { ...property, value: 'invalid:' } : property,
  ),
  components: node.components.map((child) =>
    child.name === 'VALARM' ? hideBrokenURIs(child) : child,
  ),
});

const isPlain = (event) => {
  const { start, stamp, extra, params, alarms, components } = event;
  return start && stamp && !extra && !params && !alarms && !components;
};

const writeCalendar = (data) => {
  const { product = DEFAULT_PRODUCT, method, params = {} } = data;
  const { events = [], zones = [] } = data;
  const { extra = [], components = [] } = data;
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
  const plain = new Map();
  events.forEach((event, i) => {
    if (isPlain(event)) plain.set(result.components[i], event);
  });
  const readWritten = (node, report) => {
    const event = plain.get(node);
    if (!event) return readEvent(hideBrokenURIs(node), report);
    for (const { value } of node.properties) checkRaw(value);
    return event;
  };
  // The strict reader finds what fields and extra break together
  const report = createReport({ strict: true });
  readCalendar({ ...result, components: used }, report, readWritten);
  checkInstants(events, zones);
  const added = buildZones(result, zones);
  return { ...result, components: zones.concat(added, result.components) };
};

module.exports = { readCalendar, readEvent, writeCalendar };
