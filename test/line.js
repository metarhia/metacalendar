'use strict';

const test = require('node:test');
const assert = require('node:assert');
const error = require('../lib/error.js');
const line = require('../lib/line.js');

const { createReport, invalid, missing, readLimits } = error;
const { readLines, parseLine, formatLine, isName, toName, checkRaw } = line;
const { isDelimiter, isUnsafe } = line;

const INVALID_LINE = { name: 'CalendarError', code: 'INVALID_LINE' };
const INVALID_VALUE = { name: 'CalendarError', code: 'INVALID_VALUE' };

const read = (text) => {
  const problems = [];
  const onProblem = ({ code, line }) => problems.push([code, line]);
  const lines = [...readLines(text, createReport({ onProblem }))];
  return { lines, problems };
};

const readStrict = (text) => [
  ...readLines(text, createReport({ strict: true })),
];

const dictionary = (fields) => Object.assign(Object.create(null), fields);

const property = (name, params, value) => ({
  name,
  params: dictionary(params),
  value,
});

const parse = (text) => {
  const { name, params, value } = parseLine(text, 1);
  return { name, params, value };
};

test('FR-ICS-2: one byte order mark is skipped', () => {
  assert.deepStrictEqual(read('\uFEFFA:1\r\n'), {
    lines: [{ text: 'A:1', line: 1 }],
    problems: [],
  });
  const { lines } = read('\uFEFF\uFEFFA:1\r\n');
  assert.strictEqual(lines[0].text, '\uFEFFA:1');
});

test('FR-ICS-7: CRLF ends a line', () => {
  assert.deepStrictEqual(readStrict('A:1\r\nB:2\r\n'), [
    { text: 'A:1', line: 1 },
    { text: 'B:2', line: 2 },
  ]);
  assert.deepStrictEqual(readStrict(''), []);
});

test('FR-ICS-8 AC-14: LF is reported once, for the first line', () => {
  const { lines, problems } = read('A:1\r\nB:2\nC:3\n');
  assert.deepStrictEqual(
    lines.map(({ text }) => text),
    ['A:1', 'B:2', 'C:3'],
  );
  assert.deepStrictEqual(problems, [['LINE_ENDING', 2]]);
  assert.throws(() => readStrict('A:1\n'), { code: 'LINE_ENDING', line: 1 });
});

test('FR-ICS-9: text without a line break at the end', () => {
  assert.deepStrictEqual(read('A:1\r\nB:2'), {
    lines: [
      { text: 'A:1', line: 1 },
      { text: 'B:2', line: 2 },
    ],
    problems: [['LINE_ENDING', 2]],
  });
  assert.deepStrictEqual(read('A:1\nB:2').problems, [['LINE_ENDING', 1]]);
});

test('FR-ICS-10: CR without LF is thrown', () => {
  const cases = ['A:1\rB:2\r\n', 'A:1\r\r\n', 'A:1\r', '\r'];
  for (const text of cases) {
    assert.throws(() => read(text), { ...INVALID_LINE, line: 1 });
  }
  const folded = 'A:1\r\nB:2\r\n 3\r4\r\n';
  assert.throws(() => read(folded), { ...INVALID_LINE, line: 2 });
});

test('FR-ICS-11 AC-4: unfolding removes one space or tab', () => {
  const cases = [
    ['DESCRIPTION:one \r\n two\r\n', 'DESCRIPTION:one two'],
    ['DESCRIPTION:on\r\n e\r\n', 'DESCRIPTION:one'],
    ['DESCRIPTION:on\r\n\te\r\n', 'DESCRIPTION:one'],
    ['DESCRIPTION:Meet\r\n  at 10:30\r\n', 'DESCRIPTION:Meet at 10:30'],
    ['DESCRIPTION:a\r\n \tb\r\n', 'DESCRIPTION:a\tb'],
    ['DESCRIPTION:a\r\n \r\n b\r\n', 'DESCRIPTION:ab'],
    ['DESCRIPTION: padded \r\n', 'DESCRIPTION: padded '],
  ];
  for (const [text, expected] of cases) {
    assert.deepStrictEqual(readStrict(text), [{ text: expected, line: 1 }]);
  }
  const example = [
    'DESCRIPTION:This is a lo',
    ' ng description',
    '  that exists on a long line.',
    '',
  ].join('\r\n');
  const description = 'This is a long description that exists on a long line.';
  const [{ text }] = readStrict(example);
  assert.strictEqual(text, `DESCRIPTION:${description}`);
});

test('FR-ICS-12: a fold may be in any part of a line', () => {
  const text = 'SUM\r\n MARY;LANGU\r\n AGE=e\r\n n:a\\\r\n nb\r\n';
  const [content] = readStrict(text);
  assert.deepStrictEqual(
    parse(content.text),
    property('SUMMARY', { LANGUAGE: ['en'] }, 'a\\nb'),
  );
});

test('FR-ICS-13 AC-14: a line longer than 75 octets is reported', () => {
  const long = [
    `A:${'x'.repeat(74)}`,
    `A:${'я'.repeat(36)}xx`,
    `A:${'€'.repeat(24)}xx`,
    `A:${'📅'.repeat(18)}xx`,
  ];
  for (const text of long) {
    assert.strictEqual(Buffer.byteLength(text), 76);
    assert.deepStrictEqual(readStrict(`${text.slice(0, -1)}\r\n`).length, 1);
    const { lines, problems } = read(`${text}\r\n`);
    assert.deepStrictEqual(lines, [{ text, line: 1 }]);
    assert.deepStrictEqual(problems, [['LINE_LENGTH', 1]]);
    assert.throws(() => readStrict(`${text}\r\n`), { code: 'LINE_LENGTH' });
  }
  const tail = 'x'.repeat(74);
  assert.deepStrictEqual(read(`A:1\r\n ${tail}\r\n`).problems, []);
  assert.deepStrictEqual(read(`A:1\r\n ${tail}x\r\n`).problems, [
    ['LINE_LENGTH', 1],
  ]);
});

test('FR-ICS-14 AC-14: an empty line is skipped and reported', () => {
  assert.deepStrictEqual(read('A:1\r\n\r\nB:2\r\n\r\n'), {
    lines: [
      { text: 'A:1', line: 1 },
      { text: 'B:2', line: 3 },
    ],
    problems: [
      ['BLANK_LINE', 2],
      ['BLANK_LINE', 4],
    ],
  });
  assert.throws(() => readStrict('A:1\r\n\r\n'), { code: 'BLANK_LINE' });
});

test('FR-ICS-15: number of the first physical line', () => {
  const { lines, problems } = read(`A:1\r\n 2\r\n${'B'.repeat(9)}:\r\n 3\n`);
  assert.deepStrictEqual(
    lines.map(({ line }) => line),
    [1, 3],
  );
  assert.deepStrictEqual(problems, [['LINE_ENDING', 3]]);
});

test('FR-ICS-16: names', () => {
  const wrong = [
    ':x',
    ' A:x',
    'A B:x',
    'A_B:x',
    '__proto__:a=1;b=2',
    'ИМЯ:x',
    '\u017FUMMARY:x',
    'A;:x',
    'A;=1:x',
    'A;X_Y=1:x',
    'A;X Y=1:x',
  ];
  for (const text of wrong) {
    assert.throws(() => parseLine(text, 7), { ...INVALID_LINE, line: 7 });
  }
  for (const name of ['A', 'X-1', '0', '-']) assert.ok(isName(name));
  for (const name of ['', 'a', 'A_', 'A\n', 'Ä']) assert.ok(!isName(name));
  assert.strictEqual(toName('x-Name'), 'X-NAME');
  assert.strictEqual(toName('\u017F'), '');
});

test('FR-ICS-17 AC-5: names are kept in upper case', () => {
  assert.deepStrictEqual(
    parse('dtstart;value=date:20260105'),
    property('DTSTART', { VALUE: ['date'] }, '20260105'),
  );
});

test('FR-ICS-18 AC-1: value starts after the first colon', () => {
  const url = 'https://example.com:8080/a?b=1;c=2';
  assert.deepStrictEqual(parse(`URL:${url}`), property('URL', {}, url));
  assert.deepStrictEqual(parse('A:'), property('A', {}, ''));
  assert.deepStrictEqual(parse('A:"b:c"'), property('A', {}, '"b:c"'));
  assert.deepStrictEqual(
    parse('constructor:a=1;b=2'),
    property('CONSTRUCTOR', {}, 'a=1;b=2'),
  );
});

test('FR-ICS-19 AC-15: a line without a colon', () => {
  for (const text of ['SUMMARY', 'A;B=1', 'A;B="x:y"', 'A;B="x:y', 'A;B']) {
    assert.throws(() => parseLine(text, 3), { ...INVALID_LINE, line: 3 });
  }
});

test('FR-ICS-20 AC-3: delimiters in double quotes', () => {
  assert.deepStrictEqual(
    parse('ATTENDEE;CN="Smith: QA; Team, A";RSVP=TRUE:mailto:s@example.com'),
    property(
      'ATTENDEE',
      { CN: ['Smith: QA; Team, A'], RSVP: ['TRUE'] },
      'mailto:s@example.com',
    ),
  );
});

test('FR-ICS-21: broken parameters', () => {
  const wrong = [
    'A;B:x',
    'A;B;C=1:x',
    'A;B="x:y',
    'A;B=x"y":z',
    'A;B=x":z',
    'A;B="x"y:z',
    'A;B="x" :z',
    'A;B="x""y":z',
  ];
  for (const text of wrong) {
    assert.throws(() => parseLine(text, 1), INVALID_LINE);
  }
});

test('FR-ICS-22 AC-10: a list in a parameter', () => {
  assert.deepStrictEqual(
    parse('ATTENDEE;MEMBER="mailto:a@x.org","mailto:b@x.org":mailto:c@x.org'),
    property(
      'ATTENDEE',
      { MEMBER: ['mailto:a@x.org', 'mailto:b@x.org'] },
      'mailto:c@x.org',
    ),
  );
  assert.deepStrictEqual(
    parse('X-VENDOR-ID;X-KIND=a,b:raw\\,text'),
    property('X-VENDOR-ID', { 'X-KIND': ['a', 'b'] }, 'raw\\,text'),
  );
  assert.deepStrictEqual(
    parse('A;B=1,"2",3:x'),
    property('A', { B: ['1', '2', '3'] }, 'x'),
  );
});

test('FR-ICS-23: a repeated parameter', () => {
  assert.deepStrictEqual(
    parse('A;B=1,2;C=3;b=4:x'),
    property('A', { B: ['1', '2', '4'], C: ['3'] }, 'x'),
  );
});

test('FR-ICS-24: an empty parameter value', () => {
  assert.deepStrictEqual(parse('A;CN=:x'), property('A', { CN: [''] }, 'x'));
  assert.deepStrictEqual(
    parse('A;CN="";B=,:x'),
    property('A', { CN: [''], B: ['', ''] }, 'x'),
  );
});

test('FR-ICS-25: control characters in a parameter', () => {
  for (const character of ['\0', '\x08', '\x1F', '\x7F', '\uD800']) {
    for (const text of [`A;B=a${character}b:x`, `A;B="a${character}b":x`]) {
      assert.throws(() => parseLine(text, 2), { ...INVALID_LINE, line: 2 });
    }
  }
  assert.deepStrictEqual(
    parse('A;B=a\tb:x'),
    property('A', { B: ['a\tb'] }, 'x'),
  );
});

test('FR-ICS-26: case of a parameter value is kept', () => {
  assert.deepStrictEqual(
    parse('A;B=aBc:x'),
    property('A', { B: ['aBc'] }, 'x'),
  );
});

test('FR-ICS-27 FR-ICS-30: caret sequences are decoded', () => {
  const cases = [
    ['a^nb', 'a\nb'],
    [`^'a^'`, '"a"'],
    ['a^^b', 'a^b'],
    ['^^n', '^n'],
    [`^^^'`, '^"'],
  ];
  for (const [raw, expected] of cases) {
    for (const text of [`A;B=${raw}:^n`, `A;B="${raw}":^n`]) {
      assert.deepStrictEqual(
        parse(text),
        property('A', { B: [expected] }, '^n'),
      );
    }
  }
});

test('FR-ICS-28: unknown caret sequences stay', () => {
  for (const raw of ['^x', 'a^', '^N', '^ ^']) {
    assert.deepStrictEqual(
      parse(`A;B=${raw}:x`),
      property('A', { B: [raw] }, 'x'),
    );
  }
});

test('FR-ICS-29: the writer encodes parameters', () => {
  const cases = [
    ['^', '^^'],
    ['"a"', `^'a^'`],
    ['a\r\nb', 'a^nb'],
    ['a\rb', 'a^nb'],
    ['a\nb', 'a^nb'],
    ['a\n\rb', 'a^n^nb'],
    ['^n', '^^n'],
  ];
  for (const [value, expected] of cases) {
    const text = formatLine(property('A', { B: [value] }, 'x'));
    assert.strictEqual(text, `A;B=${expected}:x\r\n`);
  }
});

test('FR-ICS-58: checkRaw', () => {
  for (const value of ['', 'a\tb', 'я📅', '\u0085']) checkRaw(value);
  for (const value of ['\0', '\x0B', '\n', '\r', '\x7F', '\uD83D', '\uDCC5a']) {
    assert.throws(() => checkRaw(`a${value}`), INVALID_VALUE);
  }
});

const checkFolds = (text) => {
  assert.ok(text.endsWith('\r\n'));
  const lines = text.slice(0, -2).split('\r\n');
  for (let i = 0; i < lines.length; i++) {
    const octets = Buffer.byteLength(lines[i]);
    assert.ok(octets <= 75);
    if (i === 0) continue;
    assert.strictEqual(lines[i][0], ' ');
    const [first] = lines[i].slice(1);
    const previous = Buffer.byteLength(lines[i - 1]);
    assert.ok(previous + Buffer.byteLength(first) > 75);
  }
  return lines.map((part, i) => (i === 0 ? part : part.slice(1))).join('');
};

test('FR-ICS-67 FR-ICS-68 FR-ICS-69 AC-6: folding by octets', () => {
  const values = [
    'x'.repeat(200),
    'я'.repeat(79),
    `${'x'.repeat(79)}📅`,
    '€'.repeat(100),
    '📅'.repeat(100),
    `${'a'.repeat(79)} b`,
    `${'Привіт  '.repeat(25)}📅  кінець`,
    ' '.repeat(200),
  ];
  for (let shift = 0; shift < 5; shift++) {
    for (const value of values) {
      const source = `X${'-'.repeat(shift)}:${value}`;
      const text = formatLine(parse(source));
      assert.strictEqual(checkFolds(text), source);
      assert.deepStrictEqual(readStrict(text), [{ text: source, line: 1 }]);
    }
  }
  const exact = `A:${'x'.repeat(73)}`;
  assert.strictEqual(formatLine(parse(exact)), `${exact}\r\n`);
  assert.strictEqual(formatLine(parse(`${exact}y`)), `${exact}\r\n y\r\n`);
});

test('FR-ICS-69: a line with long parameters is folded', () => {
  const source = `SUMMARY;LANGUAGE=en;X-A=${'x'.repeat(200)}:y`;
  assert.strictEqual(checkFolds(formatLine(parse(source))), source);
});

test('FR-ICS-70: the writer refuses names out of the grammar', () => {
  for (const name of ['', 'a', 'A:B', 'A\r\nB', 'A_B']) {
    const named = property(name, {}, 'x');
    assert.throws(() => formatLine(named), INVALID_VALUE);
    const param = property('A', { [name]: ['1'] }, 'x');
    assert.throws(() => formatLine(param), INVALID_VALUE);
  }
  const empty = property('A', { B: [] }, 'x');
  assert.throws(() => formatLine(empty), INVALID_VALUE);
});

test('FR-ICS-71 AC-7: quotes in parameters', () => {
  const cases = [
    [['Doe: J; X'], '"Doe: J; X"'],
    [['a,b', 'c'], '"a,b",c'],
    [['mailto:a@x.org', 'mailto:b@x.org'], '"mailto:a@x.org","mailto:b@x.org"'],
    [['a b'], 'a b'],
    [[''], ''],
  ];
  for (const [values, expected] of cases) {
    const source = property('A', { B: values }, 'x');
    const text = formatLine(source);
    assert.strictEqual(text, `A;B=${expected}:x\r\n`);
    assert.deepStrictEqual(parse(text.slice(0, -2)), source);
  }
});

test('FR-ICS-73: a raw value is written as it is', () => {
  const text = formatLine(property('X-A', {}, 'raw\\,text;,:"^n'));
  assert.strictEqual(text, 'X-A:raw\\,text;,:"^n\r\n');
  assert.strictEqual(formatLine(property('A', {}, '')), 'A:\r\n');
});

test('FR-ICS-74: the writer refuses control characters', () => {
  for (const text of ['\0', '\x1B', '\x7F', '\uD83D', '\uDCC5']) {
    const value = property('A', {}, text);
    assert.throws(() => formatLine(value), INVALID_VALUE);
    const param = property('A', { B: [text] }, 'x');
    assert.throws(() => formatLine(param), INVALID_VALUE);
  }
  const injection = property('SUMMARY', {}, 'a\nATTENDEE:mailto:b@x.org');
  assert.throws(() => formatLine(injection), INVALID_VALUE);
});

test('NFR-8: params have no prototype', () => {
  const { params } = parseLine('A;CONSTRUCTOR=1;toString=2:x', 1);
  assert.strictEqual(Object.getPrototypeOf(params), null);
  assert.deepStrictEqual(Object.keys(params), ['CONSTRUCTOR', 'TOSTRING']);
});

test('NFR-9: errors have no values from the calendar', () => {
  const texts = ['MARKER', 'A;MARKER:x', 'A;B="MARKER', 'A;B=MARKER"":x'];
  for (const text of texts) {
    assert.throws(
      () => parseLine(text, 1),
      (error) => !error.message.includes('MARKER'),
    );
  }
});

test('error: invalid value and missing property', () => {
  const wrong = invalid('Wrong', 3);
  assert.ok(wrong instanceof error.CalendarError);
  assert.strictEqual(wrong.code, 'INVALID_VALUE');
  assert.strictEqual(wrong.message, 'Wrong');
  assert.strictEqual(wrong.line, 3);
  const absent = missing('UID');
  assert.strictEqual(absent.code, 'MISSING_PROPERTY');
  assert.strictEqual(absent.message, 'UID is required');
  assert.strictEqual(absent.line, 0);
});

test('error: limits have defaults', () => {
  const defaults = {
    length: 10485760,
    depth: 8,
    components: 100000,
    items: 600000,
  };
  assert.deepStrictEqual(readLimits(), defaults);
  assert.deepStrictEqual(readLimits({ strict: true }), defaults);
  const limits = { depth: 2, components: 0 };
  assert.deepStrictEqual(readLimits({ limits }), { ...defaults, ...limits });
});

test('line: names of delimiters', () => {
  for (const name of ['BEGIN', 'END']) assert.ok(isDelimiter(name));
  for (const name of ['', 'begin', 'ENDS']) assert.ok(!isDelimiter(name));
});

test('line: unsafe texts are the ones that checkRaw refuses', () => {
  for (const text of ['', 'a\tb', '\u{1F600}', '\u0416']) {
    assert.ok(!isUnsafe(text));
    checkRaw(text);
  }
  for (const text of ['a\nb', '\r', '\0', '\x7F', '\uD83D']) {
    assert.ok(isUnsafe(text));
    assert.throws(() => checkRaw(text), INVALID_VALUE);
  }
});

test('FR-ICS-89: limits must be integers', () => {
  for (const name of ['length', 'depth', 'components', 'items']) {
    for (const value of [NaN, Infinity, 'a', '8', 1.5, -1, null]) {
      assert.throws(() => readLimits({ limits: { [name]: value } }), TypeError);
    }
  }
  assert.strictEqual(readLimits({ limits: { depth: 100 } }).depth, 100);
  assert.throws(() => readLimits({ limits: { depth: 101 } }), TypeError);
});

test('FR-ICS-93: a semicolon after a backslash', () => {
  const problems = [];
  const report = (code, message, line) => void problems.push([code, line]);
  const parse = (text) => parseLine(text, 5, report);
  const escaped = parse('X-A;X-B=1\\; 2\\; 3;X-C=4:v');
  assert.deepStrictEqual(
    { ...escaped.params },
    { 'X-B': ['1; 2; 3'], 'X-C': ['4'] },
  );
  assert.strictEqual(escaped.value, 'v');
  assert.deepStrictEqual(problems, [['INVALID_LINE', 5]]);
  // A backslash may be the last character of a value
  const plain = parse('X-A;X-B=C:v');
  assert.strictEqual(plain.value, 'v');
  const ordinary = parse('X-A;X-B=C\\;X-C=4:v');
  assert.deepStrictEqual(
    { ...ordinary.params },
    { 'X-B': ['C\\'], 'X-C': ['4'] },
  );
  assert.deepStrictEqual(parse('X-A;X-B="C\\;D":v').params['X-B'], ['C\\;D']);
  assert.strictEqual(problems.length, 1);
});
