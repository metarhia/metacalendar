'use strict';

const { CalendarError, invalid, missing } = require('./error.js');
const { exceeded, DEEPEST } = require('./error.js');
const { isName, isDelimiter } = require('./line.js');
const { isURI, typeOf, PROPERTY_TYPES } = require('./value.js');
const time = require('./time.js');
const { checkRule, RULE_FIELDS } = require('./recurrence.js');

// Version of the JSON form of a calendar and of an event
const JSON_VERSION = 1;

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

const PERSON_KEYS = ['address', 'name', 'params'];
const ATTENDEE_KEYS = [...PERSON_KEYS, 'role', 'status', 'rsvp'];
const PERIOD_KEYS = ['start', 'end', 'duration'];
const TIME_KEYS = ['kind', 'value', 'zone'];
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

// RFC 5546, 3.2
const METHODS_WITHOUT_START = ['REPLY', 'CANCEL', 'REFRESH', 'DECLINECOUNTER'];

const ignore = () => {};

const isRecord = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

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
  if (!isRecord(data)) throw new TypeError('Value must be an object');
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
  if (!isRecord(value)) throw new TypeError('Parameters must be an object');
  const params = Object.create(null);
  for (const name of Object.keys(value)) {
    checkName(name);
    const values = checkList(value[name], checkString);
    if (values) params[name] = values;
  }
  return params;
};

const checkFieldParams = (value, table, fields) => {
  if (!isRecord(value)) throw new TypeError('Parameters must be an object');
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
  if (isDelimiter(name)) throw invalid('Name of a property is reserved');
  const params = checkParams(fields.params);
  const raw = checkString(fields.value);
  if (/[\r\n]/.test(raw)) throw invalid('Raw value has a line break');
  return { name, params, value: raw };
};

// The level of the calendar is 1
const checkComponent = (value, level) => {
  if (level > DEEPEST) throw exceeded('Nesting is too deep');
  const fields = pick(value, COMPONENT_KEYS);
  const name = checkName(fields.name);
  if (name === 'VCALENDAR') throw invalid('Calendar inside a calendar');
  const properties = checkList(fields.properties, checkProperty) ?? [];
  const checkChild = (child) => checkComponent(child, level + 1);
  const components = checkList(fields.components, checkChild) ?? [];
  return { name, properties, components };
};

const checkZone = (value) => {
  const zone = checkComponent(value, 2);
  if (zone.name !== 'VTIMEZONE') throw invalid('Zone must be a VTIMEZONE');
  return zone;
};

const checkOther = (value) => {
  const component = checkComponent(value, 2);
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

// Checks the fields in the order of the table, so check(value, record, lines)
// gets a record with the fields checked before. A field is left out when its
// check returns null. lines has the number of the line by the name of the
// field, or an array of them for a list
const checkFields = (fields, checks, lines = {}) => {
  const record = {};
  for (const key of Object.keys(checks)) {
    const value = fields[key];
    if (value === undefined) continue;
    const line = lines[key];
    const isList = Array.isArray(line);
    const check = () => checks[key](value, record, isList ? line : []);
    const result = locate(isList ? 0 : line, check);
    if (result !== null) record[key] = result;
  }
  return record;
};

const checkRelated = (value, { trigger }) => {
  const related = checkEnum(value, ['START', 'END']);
  if (typeof trigger !== 'string') {
    throw invalid('Trigger with a date-time has no related side');
  }
  return related;
};

const checkAlarmParams = (value, alarm) => {
  const params = checkFieldParams(value, ALARM_PARAMS, alarm);
  if (typeof alarm.trigger !== 'string' && params?.TRIGGER?.TZID) {
    throw invalid('Parameter that belongs to the field');
  }
  return params;
};

const ALARM_CHECKS = {
  action: checkName,
  trigger: checkTrigger,
  related: checkRelated,
  description: checkString,
  params: checkAlarmParams,
  extra: (value) => checkList(value, checkProperty),
  components: (value) => checkList(value, (item) => checkComponent(item, 4)),
};
const ALARM_KEYS = Object.keys(ALARM_CHECKS);

const checkAlarm = (value) => {
  const fields = pick(value, ALARM_KEYS);
  if (fields.action === undefined) throw missing('ACTION');
  if (fields.trigger === undefined) throw missing('TRIGGER');
  return checkFields(fields, ALARM_CHECKS);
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
  const fields = pick(value, RULE_FIELDS);
  const given = {};
  for (const key of Object.keys(fields)) {
    const part = fields[key];
    const isEmpty = Array.isArray(part) && part.length === 0;
    if (part !== undefined && !isEmpty) given[key] = part;
  }
  if (given.until !== undefined) given.until = checkTime(given.until);
  return checkRule(given, start);
};

const checkDates =
  (checkDate) =>
  (value, { start }, lines) => {
    const check = (item) => {
      const result = checkDate(item);
      checkSameType(result, start);
      return result;
    };
    return checkList(value, check, lines);
  };

const checkVersion = (value) => {
  if (value === JSON_VERSION) return null;
  if (typeof value === 'number') throw invalid('Version must be 1');
  throw new TypeError('Version must be a number');
};

const EVENT_CHECKS = {
  version: checkVersion,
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
  include: checkDates(checkInclude),
  exclude: checkDates(checkTime),
  recurrenceId: checkTime,
  params: checkEventParams,
  extra: (value, { start }, lines) =>
    checkList(value, (item) => checkExtra(item, start), lines),
  components: (value) => checkList(value, (item) => checkComponent(item, 3)),
};
const EVENT_KEYS = Object.keys(EVENT_CHECKS);

const checkEvent = (data, lines = {}) => {
  const fields = pick(data, EVENT_KEYS);
  if (fields.uid === undefined) throw missing('UID');
  if (fields.rule !== undefined && fields.start === undefined) {
    throw missing('DTSTART');
  }
  const event = checkFields(fields, EVENT_CHECKS, lines);
  if (event.end && event.duration !== undefined) {
    const line = Math.max(lines.end ?? 0, lines.duration ?? 0);
    throw invalid('Event has both an end and a duration', line);
  }
  return event;
};

const DATE_FIELDS = { RDATE: 'include', EXDATE: 'exclude' };

// All dates of RDATE or EXDATE: of the field, and of the properties that are
// in extra because of their other parameters
const readDates = (event, name) => {
  const { [DATE_FIELDS[name]]: dates = [], extra = [] } = event;
  const properties = extra.filter((property) => property.name === name);
  return dates.concat(properties.flatMap((property) => parseDates(property)));
};

// An override of its instance and all the following ones
const isRange = ({ params }) => params?.['RECURRENCE-ID']?.RANGE !== undefined;

const revisionOf = ({ sequence = 0, stamp }) => ({
  sequence,
  stamp: stamp ? time.toWall(stamp) : -Infinity,
});

// Compares revisions of one event, RFC 5546, 2.1.5
const isNewer = (left, right) => {
  if (left.sequence !== right.sequence) return left.sequence > right.sequence;
  return left.stamp > right.stamp;
};

const needsStart = (method) => !METHODS_WITHOUT_START.includes(method);

const checkCalendar = (data, checkItem = checkEvent) => {
  const checkOne = (value, method) => {
    const event = checkItem(value);
    if (!event.start && needsStart(method)) throw missing('DTSTART');
    return event;
  };
  const checks = {
    version: checkVersion,
    product: checkString,
    method: checkName,
    events: (value, { method }) =>
      checkList(value, (item) => checkOne(item, method)),
    zones: (value) => checkList(value, checkZone),
    params: (value, fields) => checkFieldParams(value, CALENDAR_PARAMS, fields),
    extra: (value) => checkList(value, checkProperty),
    components: (value) => checkList(value, checkOther),
  };
  return checkFields(pick(data, Object.keys(checks)), checks);
};

module.exports = {
  checkEvent,
  checkCalendar,
  // For the files below
  JSON_VERSION,
  STATUSES,
  ROLES,
  PARTICIPATION,
  PERSON_PARAMS,
  CALENDAR_PARAMS,
  EVENT_PARAMS,
  ALARM_PARAMS,
  MAX_INTEGER,
  isRecord,
  readDates,
  isRange,
  revisionOf,
  isNewer,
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
