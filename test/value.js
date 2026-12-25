'use strict';

const test = require('node:test');
const assert = require('node:assert');
const value = require('../lib/value.js');

const { parseText, splitText, formatText } = value;
const { typeOf, PROPERTY_TYPES, isURI } = value;
const { LIST_PROPERTIES, INTEGER, FLOAT, isBase64, sameAddress } = value;

const property = (name, types) => {
  const params = Object.create(null);
  if (types) params.VALUE = types;
  return { name, params, value: '' };
};

test('FR-ICS-43 AC-2: escape sequences of TEXT', () => {
  const cases = [
    ['', ''],
    ['plain: "text"', 'plain: "text"'],
    ['Tea\\; cake\\, jam\\nBring C:\\\\cups', 'Tea; cake, jam\nBring C:\\cups'],
    ['a\\Nb', 'a\nb'],
    ['\\\\n', '\\n'],
    ['\\\\\\n', '\\\n'],
    ['\\\\\\,', '\\,'],
  ];
  for (const [raw, text] of cases) {
    assert.deepStrictEqual(parseText(raw), { text, valid: true });
  }
});

test('FR-ICS-44 AC-56: a wrong backslash stays', () => {
  const cases = [
    ['a\\xb', 'a\\xb'],
    ['a\\', 'a\\'],
    ['a\\:b\\nc', 'a\\:b\nc'],
    ['\\\\\\', '\\\\'],
  ];
  for (const [raw, text] of cases) {
    assert.deepStrictEqual(parseText(raw), { text, valid: false });
  }
});

test('FR-ICS-45: a plain semicolon or comma is read and invalid', () => {
  for (const raw of ['a;b', 'a,b', ';', ',']) {
    assert.deepStrictEqual(parseText(raw), { text: raw, valid: false });
  }
  const mixed = parseText('a\\,b,c');
  assert.deepStrictEqual(mixed, { text: 'a,b,c', valid: false });
});

test('FR-ICS-46 AC-7: the writer escapes TEXT', () => {
  const cases = [
    ['a, b; c\\d', 'a\\, b\\; c\\\\d'],
    ['a\r\nb\rc\nd', 'a\\nb\\nc\\nd'],
    ['a\n\rb', 'a\\n\\nb'],
    ['a: "b"', 'a: "b"'],
    ['\\n', '\\\\n'],
  ];
  for (const [text, raw] of cases) assert.strictEqual(formatText(text), raw);
  for (const text of ['\\n;,\\\\', 'a\nb', '\\', ',,;;']) {
    const result = parseText(formatText(text));
    assert.deepStrictEqual(result, { text, valid: true });
  }
});

test('FR-ICS-48: lists are split at plain commas', () => {
  const cases = [
    ['', ['']],
    ['a', ['a']],
    ['a,b', ['a', 'b']],
    ['a\\,b,c', ['a\\,b', 'c']],
    ['a\\\\,b', ['a\\\\', 'b']],
    ['a\\\\\\,b', ['a\\\\\\,b']],
    [',a\\;,', ['', 'a\\;', '']],
    ['a,\\', ['a', '\\']],
  ];
  for (const [raw, items] of cases) {
    assert.deepStrictEqual(splitText(raw), items);
  }
});

test('FR-ICS-39 FR-ICS-40: type of a property', () => {
  const cases = [
    ['DTSTART', undefined, 'DATE-TIME'],
    ['DTSTART', ['DATE'], 'DATE'],
    ['DTSTART', ['date'], 'DATE'],
    ['RDATE', ['Period'], 'PERIOD'],
    ['TRIGGER', undefined, 'DURATION'],
    ['ATTACH', ['BINARY'], 'BINARY'],
    ['SUMMARY', undefined, 'TEXT'],
    ['GEO', undefined, 'FLOAT'],
    ['X-A', ['X-Size'], 'X-SIZE'],
    ['X-A', undefined, ''],
    ['IMAGE', undefined, ''],
    ['IMAGE', ['URI'], 'URI'],
    ['CONSTRUCTOR', undefined, ''],
    ['DTSTART', ['DATE', 'DATE'], ''],
    ['DTSTART', [''], ''],
    ['DTSTART', ['DATE!'], ''],
  ];
  for (const [name, types, expected] of cases) {
    assert.strictEqual(typeOf(property(name, types)), expected);
  }
});

test('FR-ICS-39: table of types', () => {
  const table = [
    ['TEXT', 'CALSCALE METHOD PRODID VERSION CATEGORIES CLASS'],
    ['TEXT', 'COMMENT DESCRIPTION LOCATION RESOURCES STATUS SUMMARY'],
    ['TEXT', 'TRANSP TZID TZNAME CONTACT RELATED-TO UID'],
    ['TEXT', 'ACTION REQUEST-STATUS NAME COLOR'],
    ['DATE-TIME', 'DTSTART DTEND DUE RECURRENCE-ID EXDATE'],
    ['DATE-TIME', 'RDATE COMPLETED CREATED DTSTAMP LAST-MODIFIED'],
    ['DURATION', 'DURATION TRIGGER'],
    ['URI', 'ATTACH TZURL URL'],
    ['CAL-ADDRESS', 'ATTENDEE ORGANIZER'],
    ['INTEGER', 'PERCENT-COMPLETE PRIORITY REPEAT SEQUENCE'],
    ['FLOAT', 'GEO'],
    ['PERIOD', 'FREEBUSY'],
    ['RECUR', 'RRULE'],
    ['UTC-OFFSET', 'TZOFFSETFROM TZOFFSETTO'],
    ['', 'REFRESH-INTERVAL SOURCE IMAGE CONFERENCE'],
  ];
  let count = 0;
  for (const [type, names] of table) {
    for (const name of names.split(' ')) {
      assert.strictEqual(PROPERTY_TYPES[name], type);
      count++;
    }
  }
  assert.strictEqual(Object.keys(PROPERTY_TYPES).length, count);
  assert.strictEqual(PROPERTY_TYPES.constructor, undefined);
});

test('FR-EVENT-14: URI starts with a scheme', () => {
  const valid = ['mailto:a@x.org', 'https://x.org/a,b;c', 'urn:uuid:1', 'X+a:'];
  for (const text of valid) assert.ok(isURI(text));
  const wrong = ['', 'marcus@metarhia.com', ':a', '1a:b', 'a b:c', '//x.org'];
  for (const text of wrong) assert.ok(!isURI(text));
});

test('value: split at another delimiter', () => {
  assert.deepStrictEqual(splitText('2.0;a,b;c', ';'), ['2.0', 'a,b', 'c']);
  assert.deepStrictEqual(splitText('a\\;b;\\\\;', ';'), ['a\\;b', '\\\\', '']);
});

test('value: properties with lists are known', () => {
  for (const name of LIST_PROPERTIES) assert.ok(PROPERTY_TYPES[name]);
});

test('value: forms of numbers', () => {
  for (const text of ['0', '-1', '+20']) {
    assert.ok(INTEGER.test(text));
    assert.ok(FLOAT.test(text));
  }
  for (const text of ['', '1.5', '1e3', ' 1']) assert.ok(!INTEGER.test(text));
  for (const text of ['', '1.', '.5', '1e3']) assert.ok(!FLOAT.test(text));
  assert.ok(FLOAT.test('-1.50'));
});

test('value: BASE64', () => {
  for (const text of ['', 'TQ==', 'TWE=', 'T+/z']) assert.ok(isBase64(text));
  for (const text of ['TQ', 'T===', 'TQ=a', 'T-_z']) {
    assert.ok(!isBase64(text));
  }
});

test('value: only addresses of mail have no case', () => {
  assert.ok(sameAddress('mailto:a@x.org', 'MAILTO:A@X.org'));
  assert.ok(!sameAddress('mailto:a@x.org', 'mailto:b@x.org'));
  assert.ok(sameAddress('urn:a', 'urn:a'));
  assert.ok(!sameAddress('urn:a', 'urn:A'));
  assert.ok(!sameAddress('mailto:a', 'urn:a'));
});
