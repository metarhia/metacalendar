'use strict';

const { CalendarError } = require('./error.js');
const { isName } = require('./line.js');
const { isURI, typeOf, PROPERTY_TYPES } = require('./value.js');
const time = require('./time.js');
const { checkRule } = require('./recurrence.js');

const MAX_INTEGER = 2147483647;

const STATUSES = ['TENTATIVE', 'CONFIRMED', 'CANCELLED'];
const ROLES = [
  'CHAIR',
  'REQ-PARTICIPANT',
  'OPT-PARTICIPANT',
  'NON-PARTICIPANT',
];
const PARTICIPATION = [
  'NEEDS-ACTION',
  'ACCEPTED',
  'DECLINED',
  'TENTATIVE',
  'DELEGATED',
];

const CALENDAR_KEYS = [
  'version',
  'product',
  'method',
  'events',
  'zones',
  'params',
  'extra',
  'components',
];
const EVENT_KEYS = [
  'uid',
  'start',
  'end',
  'duration',
  'stamp',
  'summary',
  'description',
  'location',
  'url',
  'status',
  'transparent',
  'sequence',
  'categories',
  'organizer',
  'attendees',
  'alarms',
  'rule',
  'include',
  'exclude',
  'recurrenceId',
  'params',
  'extra',
  'components',
];
const ALARM_KEYS = [
  'action',
  'trigger',
  'related',
  'description',
  'params',
  'extra',
  'components',
];
const PERSON_KEYS = ['address', 'name', 'params'];
const ATTENDEE_KEYS = [...PERSON_KEYS, 'role', 'status', 'rsvp'];
const PERIOD_KEYS = ['start', 'end', 'duration'];
const TIME_KEYS = ['kind', 'value', 'zone'];
const RULE_KEYS = [
  ...['freq', 'interval', 'count', 'until', 'weekStart'],
  ...['bySecond', 'byMinute', 'byHour', 'byDay', 'byMonthDay'],
  ...['byYearDay', 'byWeekNo', 'byMonth', 'bySetPos'],
];
const PROPERTY_KEYS = ['name', 'params', 'value'];
const COMPONENT_KEYS = ['name', 'properties', 'components'];

const PERSON_PARAMS = {
  CN: 'name',
  ROLE: 'role',
  PARTSTAT: 'status',
  RSVP: 'rsvp',
};

// Fields that may have params, by the name of the property. The other
// parameters of such a field are never in params
const CALENDAR_PARAMS = {
  VERSION: { field: '', own: ['VALUE'] },
  PRODID: { field: 'product', own: ['VALUE'] },
  METHOD: { field: 'method', own: ['VALUE'] },
};
const EVENT_PARAMS = {
  UID: { field: 'uid', own: ['VALUE'] },
  DTSTAMP: { field: 'stamp', own: ['VALUE', 'TZID'] },
  DTSTART: { field: 'start', own: ['VALUE', 'TZID'] },
  DTEND: { field: 'end', own: ['VALUE', 'TZID'] },
  DURATION: { field: 'duration', own: ['VALUE'] },
  'RECURRENCE-ID': { field: 'recurrenceId', own: ['VALUE', 'TZID'] },
  RRULE: { field: 'rule', own: ['VALUE'] },
  SEQUENCE: { field: 'sequence', own: ['VALUE'] },
  STATUS: { field: 'status', own: ['VALUE'] },
  TRANSP: { field: 'transparent', own: ['VALUE'] },
  SUMMARY: { field: 'summary', own: ['VALUE'] },
  DESCRIPTION: { field: 'description', own: ['VALUE'] },
  LOCATION: { field: 'location', own: ['VALUE'] },
  URL: { field: 'url', own: ['VALUE'] },
};
const ALARM_PARAMS = {
  ACTION: { field: 'action', own: ['VALUE'] },
  TRIGGER: { field: 'trigger', own: ['VALUE', 'RELATED'] },
  DESCRIPTION: { field: 'description', own: ['VALUE'] },
};

const OTHER_TYPES = {
  DTSTART: ['DATE'],
  DTEND: ['DATE'],
  DUE: ['DATE'],
  'RECURRENCE-ID': ['DATE'],
  EXDATE: ['DATE'],
  RDATE: ['DATE', 'PERIOD'],
  TRIGGER: ['DATE-TIME'],
  ATTACH: ['BINARY'],
};

const METHODS_WITHOUT_START = ['REPLY', 'CANCEL'];

const ignore = () => {};

const invalid = (message) => new CalendarError('INVALID_VALUE', message);
const missing = (name) =>
  new CalendarError('MISSING_PROPERTY', `${name} is required`);

// An error of a check gets the line of the property that was checked
const locate = (line, check) => {
  try {
    return check();
  } catch (error) {
    if (line && error instanceof CalendarError && error.line === 0) {
      error.line = line;
    }
    throw error;
  }
};

const pick = (data, keys) => {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new TypeError('Value must be an object');
  }
  const fields = {};
  for (const key of Object.keys(data)) {
    if (!keys.includes(key)) throw new TypeError('Unknown field');
    fields[key] = data[key];
  }
  return fields;
};

const checkArray = (value) => {
  if (!Array.isArray(value)) throw new TypeError('Value must be an array');
  return value;
};

const checkString = (value) => {
  if (typeof value !== 'string') throw new TypeError('Value must be a string');
  return value;
};

const checkBoolean = (value) => {
  if (typeof value !== 'boolean') {
    throw new TypeError('Value must be a boolean');
  }
  return value;
};

const checkEnum = (value, values) => {
  if (!values.includes(checkString(value))) {
    throw invalid('Value is not one of the allowed values');
  }
  return value;
};

const checkName = (value) => {
  if (!isName(checkString(value))) throw invalid('Name has a wrong form');
  return value;
};

const checkURI = (value) => {
  if (!isURI(checkString(value))) throw invalid('Value is not a URI');
  return value;
};

const checkUid = (value) => {
  if (checkString(value) === '') throw invalid('UID is empty');
  return value;
};

const checkSequence = (value) => {
  if (typeof value !== 'number') throw new TypeError('Value must be a number');
  if (!Number.isInteger(value) || value < 0 || value > MAX_INTEGER) {
    throw invalid('SEQUENCE is out of range');
  }
  // Adding zero turns -0 into 0
  return value + 0;
};

const checkTime = (value) => {
  const fields = pick(value, TIME_KEYS);
  time.checkDateTime(fields);
  return time.createDateTime(fields.kind, fields.value, fields.zone);
};

const checkUTC = (value) => {
  const result = checkTime(value);
  if (result.kind !== 'utc') throw invalid('Date-time must be in UTC');
  return result;
};

const checkLength = (value) => {
  const { days, exact } = time.parseDuration(checkString(value));
  if (days <= 0 && exact <= 0) throw invalid('Duration must be positive');
  return value;
};

const isSameZone = (left, right) =>
  left.kind === right.kind && left.zone === right.zone;

const checkOrder = (start, end) => {
  if (time.toWall(end) <= time.toWall(start)) {
    throw invalid('End must be after start');
  }
};

const checkPeriod = (value) => {
  const fields = pick(value, PERIOD_KEYS);
  const start = checkTime(fields.start);
  if (start.kind === 'date') throw invalid('Period must have a time');
  const hasEnd = fields.end !== undefined;
  if (hasEnd === (fields.duration !== undefined)) {
    throw invalid('Period must have either an end or a duration');
  }
  if (!hasEnd) return { start, duration: checkLength(fields.duration) };
  const end = checkTime(fields.end);
  if (!isSameZone(start, end)) {
    throw invalid('Start and end of a period must have the same zone');
  }
  checkOrder(start, end);
  return { start, end };
};

const checkInclude = (value) => {
  if (typeof value !== 'object' || value === null) return checkTime(value);
  const isTime = Object.hasOwn(value, 'kind');
  return isTime ? checkTime(value) : checkPeriod(value);
};

const checkSameType = (item, start) => {
  if (!start) return;
  const { kind } = item.start ?? item;
  if ((kind === 'date') !== (start.kind === 'date')) {
    throw invalid('Date and start of the event have different types');
  }
};

const checkEnd = (value, start) => {
  const end = checkTime(value);
  if (!start) return end;
  for (const kind of ['date', 'floating']) {
    if ((end.kind === kind) !== (start.kind === kind)) {
      throw invalid('Start and end have different types');
    }
  }
  if (isSameZone(start, end)) checkOrder(start, end);
  return end;
};

const checkDuration = (value, start) => {
  const duration = checkLength(value);
  if (start && start.kind === 'date' && duration.includes('T')) {
    throw invalid('Duration of an all-day event must have only days or weeks');
  }
  return duration;
};

// Returns null for an empty list, it means the same as an absent field
const checkList = (value, check, lines = []) => {
  const items = checkArray(value);
  if (items.length === 0) return null;
  const result = [];
  for (let i = 0; i < items.length; i++) {
    result.push(locate(lines[i], () => check(items[i])));
  }
  return result;
};

const checkParams = (value) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('Parameters must be an object');
  }
  const params = Object.create(null);
  for (const name of Object.keys(value)) {
    checkName(name);
    const values = checkList(value[name], checkString);
    if (values) params[name] = values;
  }
  return params;
};

const checkFieldParams = (value, table, fields) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('Parameters must be an object');
  }
  const result = Object.create(null);
  for (const name of Object.keys(value)) {
    checkName(name);
    if (!Object.hasOwn(table, name)) {
      throw invalid('Parameters of a property without such a field');
    }
    const params = checkParams(value[name]);
    const names = Object.keys(params);
    if (names.length === 0) continue;
    const { field, own } = table[name];
    if (field !== '' && fields[field] === undefined) {
      throw invalid('Parameters of an absent field');
    }
    if (names.some((param) => own.includes(param))) {
      throw invalid('Parameter that belongs to the field');
    }
    result[name] = params;
  }
  return Object.keys(result).length === 0 ? null : result;
};

const checkProperty = (value) => {
  const fields = pick(value, PROPERTY_KEYS);
  const name = checkName(fields.name);
  // These two are lines of a component, not properties
  if (name === 'BEGIN' || name === 'END') {
    throw invalid('Name of a property is reserved');
  }
  const params = checkParams(fields.params);
  const raw = checkString(fields.value);
  if (/[\r\n]/.test(raw)) throw invalid('Raw value has a line break');
  return { name, params, value: raw };
};

const checkComponent = (value) => {
  const fields = pick(value, COMPONENT_KEYS);
  const name = checkName(fields.name);
  if (name === 'VCALENDAR') throw invalid('Calendar inside a calendar');
  const properties = checkList(fields.properties, checkProperty) ?? [];
  const components = checkList(fields.components, checkComponent) ?? [];
  return { name, properties, components };
};

const checkZone = (value) => {
  const zone = checkComponent(value);
  if (zone.name !== 'VTIMEZONE') throw invalid('Zone must be a VTIMEZONE');
  return zone;
};

const checkOther = (value) => {
  const component = checkComponent(value);
  if (component.name === 'VEVENT' || component.name === 'VTIMEZONE') {
    throw invalid('Component has its own field in the calendar');
  }
  return component;
};

const checkPersonOf = (value, keys) => {
  const fields = pick(value, keys);
  const person = { address: checkURI(fields.address) };
  if (fields.name !== undefined) person.name = checkString(fields.name);
  if (fields.params !== undefined) {
    const params = checkParams(fields.params);
    const names = Object.keys(params);
    for (const name of names) {
      const field = Object.hasOwn(PERSON_PARAMS, name)
        ? PERSON_PARAMS[name]
        : '';
      if (name === 'VALUE' || (field && fields[field] !== undefined)) {
        throw invalid('Parameter that belongs to the field');
      }
    }
    if (names.length > 0) person.params = params;
  }
  if (fields.role !== undefined) person.role = checkEnum(fields.role, ROLES);
  if (fields.status !== undefined) {
    person.status = checkEnum(fields.status, PARTICIPATION);
  }
  if (fields.rsvp !== undefined) person.rsvp = checkBoolean(fields.rsvp);
  return person;
};

const checkOrganizer = (value) => checkPersonOf(value, PERSON_KEYS);
const checkAttendee = (value) => checkPersonOf(value, ATTENDEE_KEYS);

const checkTrigger = (value) => {
  if (typeof value !== 'string') return checkUTC(value);
  time.parseDuration(value);
  return value;
};

const checkAlarm = (value) => {
  const fields = pick(value, ALARM_KEYS);
  if (fields.action === undefined) throw missing('ACTION');
  if (fields.trigger === undefined) throw missing('TRIGGER');
  const action = checkName(fields.action);
  const trigger = checkTrigger(fields.trigger);
  const alarm = { action, trigger };
  if (fields.related !== undefined) {
    alarm.related = checkEnum(fields.related, ['START', 'END']);
    if (typeof trigger !== 'string') {
      throw invalid('Trigger with a date-time has no related side');
    }
  }
  if (fields.description !== undefined) {
    alarm.description = checkString(fields.description);
  }
  if (fields.params !== undefined) {
    const params = checkFieldParams(fields.params, ALARM_PARAMS, fields);
    if (params) alarm.params = params;
    if (typeof trigger !== 'string' && params?.TRIGGER?.TZID) {
      throw invalid('Parameter that belongs to the field');
    }
  }
  if (fields.extra !== undefined) {
    const extra = checkList(fields.extra, checkProperty);
    if (extra) alarm.extra = extra;
  }
  if (fields.components !== undefined) {
    const components = checkList(fields.components, checkComponent);
    if (components) alarm.components = components;
  }
  return alarm;
};

// Type of the value: VALUE when the property allows it, or the default one
const readType = (property) => {
  const { name } = property;
  const type = typeOf(property);
  if (type !== PROPERTY_TYPES[name] && !OTHER_TYPES[name]?.includes(type)) {
    throw invalid('Property does not allow this VALUE');
  }
  return type;
};

const parsePeriod = (raw, zone) => {
  const [first, second, ...others] = raw.split('/');
  if (second === undefined || others.length > 0) {
    throw invalid('Period has a wrong form');
  }
  const start = time.parseDateTime(first, 'DATE-TIME', zone);
  if (/^[+-]?P/.test(second)) return checkPeriod({ start, duration: second });
  const end = time.parseDateTime(second, 'DATE-TIME', zone);
  return checkPeriod({ start, end });
};

// Values of a raw property with dates. TZID of a DATE is ignored with a
// call of warn, other problems are thrown
const parseDates = (property, warn = ignore) => {
  const { params, value } = property;
  const type = readType(property);
  let zone = '';
  if (params.TZID && type === 'DATE') {
    warn('TZID of a DATE is ignored');
  } else if (params.TZID) {
    zone = params.TZID[0];
    if (params.TZID.length !== 1 || zone === '') {
      throw invalid('TZID must have one value');
    }
  }
  const parse = (raw) => {
    if (type === 'PERIOD') return parsePeriod(raw, zone);
    return time.parseDateTime(raw, type, zone);
  };
  return value.split(',').map(parse);
};

const checkExtra = (value, start) => {
  const property = checkProperty(value);
  if (property.name === 'RDATE' || property.name === 'EXDATE') {
    for (const item of parseDates(property)) checkSameType(item, start);
  }
  return property;
};

const checkEventParams = (value, fields) => {
  const params = checkFieldParams(value, EVENT_PARAMS, fields);
  const range = params?.['RECURRENCE-ID']?.RANGE;
  if (!range) return params;
  if (range.length !== 1 || range[0].toUpperCase() !== 'THISANDFUTURE') {
    throw invalid('RANGE must be THISANDFUTURE');
  }
  params['RECURRENCE-ID'].RANGE = ['THISANDFUTURE'];
  return params;
};

const checkRuleOf = (value, { start }) => {
  const fields = pick(value, RULE_KEYS);
  const given = {};
  for (const key of Object.keys(fields)) {
    const part = fields[key];
    const isEmpty = Array.isArray(part) && part.length === 0;
    if (part !== undefined && !isEmpty) given[key] = part;
  }
  if (given.until !== undefined) given.until = checkTime(given.until);
  const checked = checkRule(given, start);
  const rule = {};
  for (const key of RULE_KEYS) {
    if (checked[key] !== undefined) rule[key] = checked[key];
  }
  return rule;
};

// check(value, event, lines), where event has the fields checked before
const EVENT_CHECKS = {
  uid: checkUid,
  start: checkTime,
  end: (value, { start }) => checkEnd(value, start),
  duration: (value, { start }) => checkDuration(value, start),
  stamp: checkUTC,
  summary: checkString,
  description: checkString,
  location: checkString,
  url: checkURI,
  status: (value) => checkEnum(value, STATUSES),
  transparent: checkBoolean,
  sequence: checkSequence,
  categories: (value) => checkList(value, checkString),
  organizer: checkOrganizer,
  attendees: (value) => checkList(value, checkAttendee),
  alarms: (value) => checkList(value, checkAlarm),
  rule: checkRuleOf,
  include: (value, { start }, lines) => {
    const check = (item) => {
      const result = checkInclude(item);
      checkSameType(result, start);
      return result;
    };
    return checkList(value, check, lines);
  },
  exclude: (value, { start }, lines) => {
    const check = (item) => {
      const result = checkTime(item);
      checkSameType(result, start);
      return result;
    };
    return checkList(value, check, lines);
  },
  recurrenceId: checkTime,
  params: checkEventParams,
  extra: (value, { start }, lines) =>
    checkList(value, (item) => checkExtra(item, start), lines),
  components: (value) => checkList(value, checkComponent),
};

// lines has the number of the line by the name of the field, or an array of
// them for include, exclude and extra
const checkEvent = (data, lines = {}) => {
  const fields = pick(data, EVENT_KEYS);
  if (fields.uid === undefined) throw missing('UID');
  if (fields.rule !== undefined && fields.start === undefined) {
    throw missing('DTSTART');
  }
  const event = {};
  for (const key of EVENT_KEYS) {
    const value = fields[key];
    if (value === undefined) continue;
    const line = lines[key];
    const isList = Array.isArray(line);
    const check = () => EVENT_CHECKS[key](value, event, isList ? line : []);
    const result = locate(isList ? 0 : line, check);
    if (result !== null) event[key] = result;
  }
  if (event.end && event.duration !== undefined) {
    const line = Math.max(lines.end ?? 0, lines.duration ?? 0);
    throw new CalendarError(
      'INVALID_VALUE',
      'Event has both an end and a duration',
      line,
    );
  }
  return event;
};

const needsStart = (method) => !METHODS_WITHOUT_START.includes(method);

const checkCalendar = (data) => {
  const fields = pick(data, CALENDAR_KEYS);
  const { version, product, method } = fields;
  if (version !== undefined && version !== 1) {
    if (typeof version === 'number') throw invalid('Version must be 1');
    throw new TypeError('Version must be a number');
  }
  const calendar = {};
  if (product !== undefined) calendar.product = checkString(product);
  if (method !== undefined) calendar.method = checkName(method);
  const checkOne = (value) => {
    const event = checkEvent(value);
    if (!event.start && needsStart(method)) throw missing('DTSTART');
    return event;
  };
  const checks = {
    events: (value) => checkList(value, checkOne),
    zones: (value) => checkList(value, checkZone),
    params: (value) => checkFieldParams(value, CALENDAR_PARAMS, fields),
    extra: (value) => checkList(value, checkProperty),
    components: (value) => checkList(value, checkOther),
  };
  for (const key of Object.keys(checks)) {
    if (fields[key] === undefined) continue;
    const result = checks[key](fields[key]);
    if (result !== null) calendar[key] = result;
  }
  return calendar;
};

module.exports = {
  checkEvent,
  checkCalendar,
  // For format/tree.js and occurrence.js
  STATUSES,
  ROLES,
  PARTICIPATION,
  PERSON_PARAMS,
  CALENDAR_PARAMS,
  EVENT_PARAMS,
  ALARM_PARAMS,
  MAX_INTEGER,
  locate,
  needsStart,
  isSameZone,
  readType,
  parseDates,
  checkURI,
  checkUid,
  checkUTC,
  checkLength,
  checkTrigger,
};
