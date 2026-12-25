'use strict';

const { CalendarError, createReport } = require('../error.js');
const { isName, toName, checkRaw } = require('../line.js');
const { parseText, splitText, formatText } = require('../value.js');
const { typeOf, PROPERTY_TYPES } = require('../value.js');
const { readCalendar, writeCalendar } = require('./tree.js');

const MAX_LENGTH = 10 * 1024 * 1024;
const MAX_DEPTH = 8;
const MAX_COMPONENTS = 100000;

const ROOT = 'VCALENDAR';
const UNKNOWN = 'UNKNOWN';
const LISTS = ['CATEGORIES', 'RESOURCES', 'EXDATE', 'RDATE', 'FREEBUSY'];

const LINE_BREAK = /[\r\n]/;
const LINE_BREAKS = /[\r\n]/g;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const INTEGER = /^[+-]?\d+$/;
const FLOAT = /^[+-]?\d+(\.\d+)?$/;
const DURATION = /^[+-]?P[0-9WDTHMS]+$/;
const RULE_DELIMITER = /[;=]/;
const RULE_NUMBERS = ['COUNT', 'INTERVAL'];
const RULE_LISTS = [
  ...['BYSECOND', 'BYMINUTE', 'BYHOUR', 'BYMONTHDAY'],
  ...['BYYEARDAY', 'BYWEEKNO', 'BYMONTH', 'BYSETPOS'],
];

const invalidFormat = (message) => new CalendarError('INVALID_FORMAT', message);
const invalidValue = (message) => new CalendarError('INVALID_VALUE', message);
const exceeded = (message) => new CalendarError('LIMIT_EXCEEDED', message);
const wrongType = () => invalidFormat('Value has a wrong JSON type');

const isRecord = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isString = (value) => typeof value === 'string';

const isListOf = (value, type) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((item) => typeof item === type);

// Returns null for a text of another form
const replacer = (pattern, replacement) => (text) =>
  pattern.test(text) ? text.replace(pattern, replacement) : null;

const date = {
  toJSON: replacer(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'),
  toRaw: replacer(/^(\d{4})-(\d\d)-(\d\d)$/, '$1$2$3'),
};

const dateTime = {
  toJSON: replacer(
    /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(Z?)$/,
    '$1-$2-$3T$4:$5:$6$7',
  ),
  toRaw: replacer(
    /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(Z?)$/,
    '$1$2$3T$4$5$6$7',
  ),
};

const time = {
  toJSON: replacer(/^(\d\d)(\d\d)(\d\d)(Z?)$/, '$1:$2:$3$4'),
  toRaw: replacer(/^(\d\d):(\d\d):(\d\d)(Z?)$/, '$1$2$3$4'),
};

const shortOffset = replacer(/^([+-]\d\d)(\d\d)$/, '$1:$2');
const longOffset = replacer(/^([+-]\d\d)(\d\d)(\d\d)$/, '$1:$2:$3');

const utcOffset = {
  toJSON: (raw) => shortOffset(raw) ?? longOffset(raw),
  toRaw: (text) =>
    /^[+-]\d\d(:\d\d){1,2}$/.test(text) ? text.replace(/:/g, '') : null,
};

const toDuration = (text) => (DURATION.test(text) ? text : null);

const duration = { toJSON: toDuration, toRaw: toDuration };

const period = {
  toJSON: (raw) => {
    const parts = raw.split('/');
    if (parts.length !== 2) return null;
    const start = dateTime.toJSON(parts[0]);
    const end = dateTime.toJSON(parts[1]) ?? toDuration(parts[1]);
    if (start === null || end === null) return null;
    return [start, end];
  },
  toRaw: (parts) => parts.map((part) => dateTime.toRaw(part) ?? part).join('/'),
};

// Values with a form of their own in jCal. They are JSON strings, so a wrong
// form is not a wrong type
const FORMS = new Map([
  ['DATE', date],
  ['DATE-TIME', dateTime],
  ['TIME', time],
  ['UTC-OFFSET', utcOffset],
  ['DURATION', duration],
  ['PERIOD', period],
]);

// Adding zero turns -0 into 0
const toNumber = (raw) => Number(raw) + 0;

const toInteger = (raw) => {
  if (!INTEGER.test(raw)) return null;
  const number = toNumber(raw);
  return Number.isSafeInteger(number) ? number : null;
};

const toFloat = (raw) => {
  if (!FLOAT.test(raw)) return null;
  const number = toNumber(raw);
  return Number.isFinite(number) ? number : null;
};

const formatNumber = (number) => {
  if (typeof number !== 'number') throw wrongType();
  const text = String(number);
  const match = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (!match) return text;
  const [, sign, first, rest = '', exponent] = match;
  const digits = first + rest;
  const position = Number(exponent) + 1;
  if (position > 0) return sign + digits.padEnd(position, '0');
  return `${sign}0.${'0'.repeat(-position)}${digits}`;
};

const toBoolean = (raw) => {
  const word = toName(raw);
  return word === 'TRUE' || word === 'FALSE' ? word === 'TRUE' : null;
};

const formatBoolean = (value) => {
  if (typeof value !== 'boolean') throw wrongType();
  return value ? 'TRUE' : 'FALSE';
};

const convertAll = (items, convert) => {
  const result = [];
  for (const item of items) {
    const value = convert(item);
    if (value === null) return null;
    result.push(value);
  }
  return result;
};

const unwrap = (items) => (items?.length === 1 ? items[0] : items);

const partToJSON = (name, raw) => {
  if (name === 'UNTIL') return date.toJSON(raw) ?? dateTime.toJSON(raw);
  if (RULE_NUMBERS.includes(name)) return toInteger(raw);
  if (RULE_LISTS.includes(name)) {
    return unwrap(convertAll(raw.split(','), toInteger));
  }
  if (raw.includes('=')) return null;
  return name === 'BYDAY' ? unwrap(raw.split(',')) : raw;
};

const ruleToJSON = (raw) => {
  const rule = Object.create(null);
  for (const part of raw.split(';')) {
    const position = part.indexOf('=');
    const name = toName(part.slice(0, Math.max(position, 0)));
    const key = name.toLowerCase();
    // A key of digits would change the order of parts
    if (INTEGER.test(name) || name === '' || key in rule) return null;
    const value = partToJSON(name, part.slice(position + 1));
    if (value === null) return null;
    rule[key] = value;
  }
  return rule;
};

const formatUntil = (value) => {
  if (!isString(value)) throw wrongType();
  if (date.toJSON(value) || dateTime.toJSON(value)) {
    throw invalidValue('Rule until has a wrong form');
  }
  return date.toRaw(value) ?? dateTime.toRaw(value) ?? value;
};

const formatPart = (name, value) => {
  if (name === 'UNTIL') return formatUntil(value);
  if (RULE_NUMBERS.includes(name)) return formatNumber(value);
  if (RULE_LISTS.includes(name)) {
    if (!Array.isArray(value)) return formatNumber(value);
    if (value.length === 0) throw wrongType();
    return value.map(formatNumber).join(',');
  }
  if (name === 'BYDAY' && isListOf(value, 'string')) return value.join(',');
  if (!isString(value)) throw wrongType();
  return value;
};

const formatRule = (rule) => {
  if (!isRecord(rule)) throw wrongType();
  const parts = [];
  for (const key of Object.keys(rule)) {
    const name = toName(key);
    if (name === '') throw invalidValue('Wrong name of a part of a rule');
    const raw = formatPart(name, rule[key]);
    // Otherwise one part could add others
    if (RULE_DELIMITER.test(raw)) throw invalidValue('Rule has a wrong part');
    parts.push(`${name}=${raw}`);
  }
  return parts.join(';');
};

const SCALARS = new Map([
  ['INTEGER', { toJSON: toInteger, toRaw: formatNumber }],
  ['FLOAT', { toJSON: toFloat, toRaw: formatNumber }],
  ['BOOLEAN', { toJSON: toBoolean, toRaw: formatBoolean }],
  ['RECUR', { toJSON: ruleToJSON, toRaw: formatRule }],
]);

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

const toText = (raw) => parseText(raw).text;

const defaultType = (name) => PROPERTY_TYPES[name] ?? '';

// Types whose values a property may repeat after a comma, RFC 5545, 3.3
const canRepeat = (name, type) => {
  if (!LISTS.includes(name) && defaultType(name) !== '') return false;
  return (
    type === 'TEXT' ||
    FORMS.has(type) ||
    (SCALARS.has(type) && type !== 'RECUR')
  );
};

const textToJSON = (name, raw) => {
  if (name === 'REQUEST-STATUS') {
    const parts = splitAtSemicolon(raw);
    const isValid = parts.length === 2 || parts.length === 3;
    return isValid ? [parts.map(toText)] : null;
  }
  if (!canRepeat(name, 'TEXT')) return [toText(raw)];
  const items = splitText(raw);
  if (defaultType(name) !== '') return items.map(toText);
  return items.map((item) => unwrap(splitAtSemicolon(item).map(toText)));
};

// Returns null when jCal has no form for the raw value
const valuesToJSON = (name, type, raw) => {
  if (type === 'TEXT') return textToJSON(name, raw);
  if (name === 'GEO' && type === 'FLOAT') {
    const numbers = convertAll(raw.split(';'), toFloat);
    return numbers?.length === 2 ? [numbers] : null;
  }
  const codec = FORMS.get(type) ?? SCALARS.get(type);
  if (!codec) return [raw];
  const items = canRepeat(name, type) ? raw.split(',') : [raw];
  return convertAll(items, codec.toJSON);
};

const formatTextItem = (name, item) => {
  const isStatus = name === 'REQUEST-STATUS';
  if (isString(item) && !isStatus) return formatText(item);
  const canNest = isStatus || defaultType(name) === '';
  if (!canNest || !isListOf(item, 'string')) throw wrongType();
  return item.map(formatText).join(';');
};

// A period must be an array, but the example B.2 of RFC 7265 has one string.
// The writer gives a string when a raw value does not match its VALUE
const splitPeriod = (item, isDefault) => {
  if (isString(item) && (item.includes('/') || !isDefault)) {
    return item.split('/');
  }
  if (!isListOf(item, 'string') || item.length !== 2) throw wrongType();
  return item;
};

const formatForms = (name, type, items) => {
  const { toRaw } = FORMS.get(type);
  const isDefault = type === defaultType(name);
  const values =
    type === 'PERIOD'
      ? items.map((item) => splitPeriod(item, isDefault))
      : items;
  if (type !== 'PERIOD' && !values.every(isString)) throw wrongType();
  const raw = values.map((value) => toRaw(value) ?? value).join(',');
  // A wrong form stays as it is and the rules of ICS refuse it, but the
  // basic form of a date is right in ICS and wrong here
  const copy = valuesToJSON(name, type, raw);
  if (copy && JSON.stringify(copy) !== JSON.stringify(values)) {
    throw invalidValue('Value has a wrong form');
  }
  return raw;
};

const formatScalars = (name, type, items) => {
  const [first] = items;
  // The writer keeps a raw value like this when VALUE does not match it
  const isKept = isString(first) && items.length === 1;
  if (isKept && type !== defaultType(name)) {
    if (valuesToJSON(name, type, first)) throw wrongType();
    return first;
  }
  return items.map(SCALARS.get(type).toRaw).join(',');
};

const valuesToRaw = (name, type, items) => {
  if (items.length > 1 && !canRepeat(name, type)) {
    throw invalidFormat('Property must have one value');
  }
  if (type === 'TEXT') {
    return items.map((item) => formatTextItem(name, item)).join(',');
  }
  if (name === 'GEO' && type === 'FLOAT') {
    const [numbers] = items;
    if (!isListOf(numbers, 'number') || numbers.length !== 2) throw wrongType();
    return numbers.map(formatNumber).join(';');
  }
  if (FORMS.has(type)) return formatForms(name, type, items);
  if (SCALARS.has(type)) return formatScalars(name, type, items);
  if (!isString(items[0])) throw wrongType();
  return items[0];
};

const decodeBase64 = (value) => {
  if (value.length % 4 !== 0 || !BASE64.test(value)) return null;
  try {
    const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};

const isRaw = (value) => {
  try {
    checkRaw(value);
    return true;
  } catch {
    return false;
  }
};

// Only BINARY may be in BASE64, RFC 7265, 3.1. Data that is not a value of
// ICS after decoding stays as it is
const decodeProperty = (property, type) => {
  const { name, params, value } = property;
  const { ENCODING: encoding, ...others } = params;
  if (type === 'BINARY' || encoding?.length !== 1) return property;
  if (toName(encoding[0]) !== 'BASE64') return property;
  const text = decodeBase64(value);
  if (text === null) return property;
  const raw = type === 'TEXT' ? text.replace(/\r\n|[\r\n]/g, '\\n') : text;
  if (!isRaw(raw)) return property;
  const rest = Object.assign(Object.create(null), others);
  return { name, params: rest, value: raw };
};

const checkParam = (value) => void checkRaw(value.replace(LINE_BREAKS, ''));

const writeParams = (params) => {
  const result = Object.create(null);
  for (const name of Object.keys(params)) {
    if (name === 'VALUE') continue;
    const values = params[name];
    values.forEach(checkParam);
    result[name.toLowerCase()] = unwrap(values);
  }
  return result;
};

const writeProperty = (source) => {
  const type = typeOf(source);
  if (type === '' && source.params.VALUE) {
    throw invalidValue('VALUE is not a name of a type');
  }
  const { name, params, value } = decodeProperty(source, type);
  const head = [name.toLowerCase(), writeParams(params)];
  const values = valuesToJSON(name, type, value);
  if (values && type !== '') return [...head, type.toLowerCase(), ...values];
  // Without a known form a raw value is unknown, or keeps its own VALUE
  const isOwn = type !== '' && type !== defaultType(name);
  return [...head, (isOwn ? type : UNKNOWN).toLowerCase(), value];
};

const writeComponent = ({ name, properties, components }) => [
  name.toLowerCase(),
  properties.map(writeProperty),
  components.map(writeComponent),
];

const readName = (value) => {
  if (!isString(value)) throw invalidFormat('Name must be a string');
  const name = toName(value);
  if (!isName(name)) throw invalidValue('Name has a wrong form');
  return name;
};

const readParams = (source, type, name) => {
  if (!isRecord(source)) throw invalidFormat('Parameters must be an object');
  const params = Object.create(null);
  if (type !== UNKNOWN && type !== defaultType(name)) params.VALUE = [type];
  for (const key of Object.keys(source)) {
    const param = readName(key);
    if (param === 'VALUE') {
      throw invalidFormat('Type must not be in parameters');
    }
    const value = source[key];
    const values = isString(value) ? [value] : value;
    if (!isListOf(values, 'string')) throw wrongType();
    values.forEach(checkParam);
    params[param] = (params[param] ?? []).concat(values);
  }
  return params;
};

const readProperty = (source) => {
  if (!Array.isArray(source) || source.length < 4) {
    throw invalidFormat('Property must be an array of four items or more');
  }
  const name = readName(source[0]);
  if (name === 'BEGIN' || name === 'END') {
    throw invalidValue('Name of a property is reserved');
  }
  const type = readName(source[2]);
  const params = readParams(source[1], type, name);
  const value = valuesToRaw(name, type, source.slice(3));
  if (LINE_BREAK.test(value)) throw invalidValue('Value has a line break');
  return { ...decodeProperty({ name, params, value }, type), line: 0 };
};

const readTree = (root, { depth, components: maxComponents }) => {
  let count = 0;
  const readComponent = (source, level) => {
    if (!Array.isArray(source)) {
      throw invalidFormat('Component must be an array');
    }
    count++;
    if (count > maxComponents) throw exceeded('Too many components');
    if (level > depth) throw exceeded('Nesting is too deep');
    const [title, properties, components] = source;
    if (source.length !== 3) {
      throw invalidFormat('Component must have three items');
    }
    if (!Array.isArray(properties) || !Array.isArray(components)) {
      throw invalidFormat('Component must have two arrays');
    }
    const name = readName(title);
    if (level > 1 && name === ROOT) {
      throw new CalendarError(
        'MULTIPLE_CALENDARS',
        'Calendar is inside a calendar',
      );
    }
    return {
      name,
      properties: properties.map(readProperty),
      components: components.map((item) => readComponent(item, level + 1)),
      line: 0,
    };
  };
  return readComponent(root, 1);
};

const findRoot = (data) => {
  if (!Array.isArray(data)) throw invalidFormat('Root must be an array');
  if (data.length === 0) {
    throw new CalendarError('NO_CALENDAR', 'Array has no calendars');
  }
  const isStream = Array.isArray(data[0]);
  if (isStream && data.length > 1) {
    throw new CalendarError('MULTIPLE_CALENDARS', 'Array has many calendars');
  }
  const root = isStream ? data[0] : data;
  if (!isString(root[0])) throw invalidFormat('Name must be a string');
  if (toName(root[0]) !== ROOT) {
    throw new CalendarError('NO_CALENDAR', 'Array has no vcalendar');
  }
  return root;
};

// The error of JSON.parse has a part of the text in its message, so it is
// not passed on
const parseJSON = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    throw invalidFormat('Text is not JSON');
  }
};

const parse = (text, options = {}) => {
  if (!isString(text)) throw new TypeError('Text must be a string');
  const { limits = {} } = options;
  const { length = MAX_LENGTH, depth = MAX_DEPTH } = limits;
  const { components = MAX_COMPONENTS } = limits;
  if (text.length > length) throw exceeded('Text is too long');
  const root = findRoot(parseJSON(text));
  const tree = readTree(root, { depth, components });
  return readCalendar(tree, createReport(options));
};

const serialize = (data) => JSON.stringify(writeComponent(writeCalendar(data)));

module.exports = { parse, serialize };
