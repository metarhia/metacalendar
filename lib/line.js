'use strict';

const { CalendarError, invalid } = require('./error.js');

const MAX_OCTETS = 75;
// A code unit of UTF-16 takes at most 3 octets in UTF-8
const SAFE_LENGTH = MAX_OCTETS / 3;

const NAME = /^[A-Z0-9-]+$/;
const ANY_CASE_NAME = /^[A-Za-z0-9-]+$/;
const NEXT_PARAM = /[A-Za-z0-9-]+=/y;
const NOT_ASCII = /[^\0-\x7F]/;
const CONTROL = /[^\t\x20-\x7E\x80-\uFFFF]/;
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;
const CARET = /\^[n'^]/g;
const TO_CARET = /\r\n|[\r\n"^]/g;
const NEEDS_QUOTES = /[:;,]/;

const BOM = 0xfeff;
const TAB = 0x09;
const CR = 0x0d;
const SPACE = 0x20;

const ignore = () => {};

const invalidLine = (message, line) =>
  new CalendarError('INVALID_LINE', message, line);

const isName = (name) => NAME.test(name);

// Checks before the conversion, because some letters outside ASCII
// become ASCII letters in upper case
const toName = (text) => (ANY_CASE_NAME.test(text) ? text.toUpperCase() : '');

// These two are lines of a component, not properties
const isDelimiter = (name) => name === 'BEGIN' || name === 'END';

const isUnsafe = (text) => CONTROL.test(text) || LONE_SURROGATE.test(text);

const checkRaw = (value) => {
  if (CONTROL.test(value)) throw invalid('Value has a control character');
  if (LONE_SURROGATE.test(value)) {
    throw invalid('Value has half of a surrogate pair');
  }
};

const isSurrogatePair = (text, index) => {
  const high = text.charCodeAt(index);
  if (high < 0xd800 || high > 0xdbff || index + 1 >= text.length) return false;
  const low = text.charCodeAt(index + 1);
  return low >= 0xdc00 && low <= 0xdfff;
};

const octetsAt = (text, index) => {
  const code = text.charCodeAt(index);
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  return isSurrogatePair(text, index) ? 4 : 3;
};

// The caller has checked that the text has at most MAX_OCTETS code units
const countOctets = (text) => {
  let octets = 0;
  let index = 0;
  while (index < text.length) {
    const size = octetsAt(text, index);
    octets += size;
    index += size === 4 ? 2 : 1;
  }
  return octets;
};

const isLong = (text) => {
  if (text.length <= SAFE_LENGTH) return false;
  if (text.length > MAX_OCTETS) return true;
  return NOT_ASCII.test(text) && countOctets(text) > MAX_OCTETS;
};

const isContinuation = (text, index) => {
  if (index >= text.length) return false;
  const code = text.charCodeAt(index);
  return code === SPACE || code === TAB;
};

const readLines = function* (text, report) {
  const { length } = text;
  let position = length > 0 && text.charCodeAt(0) === BOM ? 1 : 0;
  let physical = 0;
  let hasWrongEnding = false;
  while (position < length) {
    const line = physical + 1;
    let content = '';
    let isOpen = true;
    while (isOpen) {
      physical++;
      const found = text.indexOf('\n', position);
      const next = found === -1 ? length : found + 1;
      const isEnded = found > position && text.charCodeAt(found - 1) === CR;
      let end = next;
      if (isEnded) end = found - 1;
      else if (found !== -1) end = found;
      const part = text.slice(position, end);
      if (part.includes('\r')) {
        throw invalidLine('Carriage return without a line feed', line);
      }
      if (isLong(part)) {
        report('LINE_LENGTH', 'Line is longer than 75 octets', line);
      }
      if (!isEnded && !hasWrongEnding) {
        hasWrongEnding = true;
        report('LINE_ENDING', 'Line does not end with CRLF', line);
      }
      content = physical === line ? part : content + part.slice(1);
      position = next;
      isOpen = isContinuation(text, position);
    }
    if (content === '') report('BLANK_LINE', 'Line is empty', line);
    else yield { text: content, line };
  }
};

const decodeCaret = (sequence) => {
  if (sequence === '^n') return '\n';
  return sequence === '^^' ? '^' : '"';
};

const encodeCaret = (character) => {
  if (character === '"') return `^'`;
  return character === '^' ? '^^' : '^n';
};

const readParam = (raw, line) => {
  if (isUnsafe(raw)) {
    throw invalidLine('Parameter has a forbidden character', line);
  }
  return raw.includes('^') ? raw.replace(CARET, decodeCaret) : raw;
};

// Apple writes \; in a parameter without quotes. A backslash is an ordinary
// character there, so it is an escape only when no next parameter follows
const isEscaped = (text, index) => {
  if (text[index] !== ';' || text[index - 1] !== '\\') return false;
  NEXT_PARAM.lastIndex = index + 1;
  return !NEXT_PARAM.test(text);
};

const findDelimiter = (text, start) => {
  for (let i = start; i < text.length; i++) {
    const character = text[i];
    if (i > start && isEscaped(text, i)) continue;
    if (character === ':' || character === ';') return i;
    if (character === ',' || character === '"') return i;
  }
  return -1;
};

const parseLine = (text, line, report = ignore) => {
  let position = text.search(/[:;]/);
  if (position === -1) throw invalidLine('Line has no colon', line);
  const name = toName(text.slice(0, position));
  if (name === '') throw invalidLine('Wrong name of a property', line);
  const params = Object.create(null);
  while (text[position] === ';') {
    const equals = text.indexOf('=', position);
    if (equals === -1) throw invalidLine('Parameter has no value', line);
    const key = toName(text.slice(position + 1, equals));
    if (key === '') throw invalidLine('Wrong name of a parameter', line);
    const values = params[key] || [];
    params[key] = values;
    position = equals;
    do {
      const start = position + 1;
      const isQuoted = text[start] === '"';
      const from = isQuoted ? start + 1 : start;
      const end = isQuoted
        ? text.indexOf('"', from)
        : findDelimiter(text, from);
      if (end === -1) throw invalidLine('Parameter is not finished', line);
      let raw = text.slice(from, end);
      if (!isQuoted && raw.includes(';')) {
        raw = raw.replaceAll('\\;', ';');
        report('INVALID_LINE', 'Parameter needs quotes', line);
      }
      values.push(readParam(raw, line));
      position = isQuoted ? end + 1 : end;
    } while (text[position] === ',');
    if (text[position] !== ';' && text[position] !== ':') {
      throw invalidLine('Wrong quotes in a parameter', line);
    }
  }
  return { name, params, value: text.slice(position + 1), line };
};

const fold = (text) => {
  if (!isLong(text)) return `${text}\r\n`;
  let result = '';
  let start = 0;
  let octets = 0;
  let index = 0;
  while (index < text.length) {
    const size = octetsAt(text, index);
    if (octets + size > MAX_OCTETS) {
      result += `${text.slice(start, index)}\r\n `;
      start = index;
      octets = 1;
    }
    octets += size;
    index += size === 4 ? 2 : 1;
  }
  return `${result}${text.slice(start)}\r\n`;
};

const formatParam = (value) => {
  const encoded = value.replace(TO_CARET, encodeCaret);
  checkRaw(encoded);
  return NEEDS_QUOTES.test(encoded) ? `"${encoded}"` : encoded;
};

const formatLine = ({ name, params, value }) => {
  if (!isName(name)) throw invalid('Wrong name of a property');
  let head = name;
  for (const key of Object.keys(params)) {
    if (!isName(key)) throw invalid('Wrong name of a parameter');
    const values = params[key];
    if (values.length === 0) throw invalid('Parameter has no values');
    head += `;${key}=${values.map(formatParam).join(',')}`;
  }
  checkRaw(value);
  return fold(`${head}:${value}`);
};

module.exports = {
  readLines,
  parseLine,
  formatLine,
  isName,
  toName,
  isDelimiter,
  isUnsafe,
  checkRaw,
};
