'use strict';

const { toName } = require('./line.js');

const TYPES = {
  TEXT: [
    ...['CALSCALE', 'METHOD', 'PRODID', 'VERSION', 'CATEGORIES', 'CLASS'],
    ...['COMMENT', 'DESCRIPTION', 'LOCATION', 'RESOURCES', 'STATUS'],
    ...['SUMMARY', 'TRANSP', 'TZID', 'TZNAME', 'CONTACT', 'RELATED-TO', 'UID'],
    ...['ACTION', 'REQUEST-STATUS', 'NAME', 'COLOR'],
  ],
  'DATE-TIME': [
    ...['DTSTART', 'DTEND', 'DUE', 'RECURRENCE-ID', 'EXDATE', 'RDATE'],
    ...['COMPLETED', 'CREATED', 'DTSTAMP', 'LAST-MODIFIED'],
  ],
  DURATION: ['DURATION', 'TRIGGER'],
  URI: ['ATTACH', 'TZURL', 'URL'],
  'CAL-ADDRESS': ['ATTENDEE', 'ORGANIZER'],
  INTEGER: ['PERCENT-COMPLETE', 'PRIORITY', 'REPEAT', 'SEQUENCE'],
  FLOAT: ['GEO'],
  PERIOD: ['FREEBUSY'],
  RECUR: ['RRULE'],
  'UTC-OFFSET': ['TZOFFSETFROM', 'TZOFFSETTO'],
  // Known properties without a default type, they always have VALUE
  '': ['REFRESH-INTERVAL', 'SOURCE', 'IMAGE', 'CONFERENCE'],
};

const PROPERTY_TYPES = Object.create(null);
for (const [type, names] of Object.entries(TYPES)) {
  for (const name of names) PROPERTY_TYPES[name] = type;
}
Object.freeze(PROPERTY_TYPES);

// Properties whose value is a list with commas
const LIST_PROPERTIES = [
  'CATEGORIES',
  'RESOURCES',
  'EXDATE',
  'RDATE',
  'FREEBUSY',
];

const INTEGER = /^[+-]?\d+$/;
const FLOAT = /^[+-]?\d+(\.\d+)?$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const MAILTO = /^mailto:/i;

const HAS_SPECIAL = /[\\;,]/;
const ESCAPED = /\\([\\;,nN])|[\\;,]/g;
const TO_ESCAPE = /\r\n|[\\;,\r\n]/g;
const URI = /^[A-Za-z][A-Za-z0-9+.-]*:/;

const parseText = (raw) => {
  if (!HAS_SPECIAL.test(raw)) return { text: raw, valid: true };
  let valid = true;
  const text = raw.replace(ESCAPED, (sequence, escaped) => {
    if (escaped === undefined) {
      valid = false;
      return sequence;
    }
    return escaped === 'n' || escaped === 'N' ? '\n' : escaped;
  });
  return { text, valid };
};

// Splits before unescaping, so an escaped delimiter stays in its item
const splitText = (raw, delimiter = ',') => {
  if (!raw.includes('\\')) return raw.split(delimiter);
  const items = [];
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    const character = raw[i];
    if (character === '\\') {
      i++;
    } else if (character === delimiter) {
      items.push(raw.slice(start, i));
      start = i + 1;
    }
  }
  items.push(raw.slice(start));
  return items;
};

const escapeCharacter = (character) => {
  const isBreak = character[0] === '\r' || character === '\n';
  return isBreak ? '\\n' : `\\${character}`;
};

const formatText = (text) => text.replace(TO_ESCAPE, escapeCharacter);

const typeOf = ({ name, params }) => {
  const { VALUE: types } = params;
  if (types) return types.length === 1 ? toName(types[0]) : '';
  return Object.hasOwn(PROPERTY_TYPES, name) ? PROPERTY_TYPES[name] : '';
};

const isURI = (text) => URI.test(text);

const isBase64 = (text) => text.length % 4 === 0 && BASE64.test(text);

// Addresses of mail have no case, other URIs are compared as they are
const sameAddress = (left, right) => {
  if (left === right) return true;
  if (!MAILTO.test(left) || !MAILTO.test(right)) return false;
  return left.toLowerCase() === right.toLowerCase();
};

module.exports = {
  parseText,
  splitText,
  formatText,
  typeOf,
  PROPERTY_TYPES,
  LIST_PROPERTIES,
  INTEGER,
  FLOAT,
  isURI,
  isBase64,
  sameAddress,
};
