'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const metacalendar = require('..');

test('README: examples give the printed output', () => {
  const file = path.join(__dirname, '..', 'README.md');
  const readme = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const blocks = [...readme.matchAll(/```js\n(.*?)```/gs)];
  const code = blocks.map(([, block]) => block).join('\n');
  const expected = [...code.matchAll(/^\/\/ (.*)$/gm)].map(([, text]) => text);
  const output = [];
  const log = (...args) => void output.push(args.join(' '));
  const require = (name) => {
    assert.strictEqual(name, 'metacalendar');
    return metacalendar;
  };
  // Date of this realm, because options are checked with instanceof
  const run = vm.compileFunction(code, ['require', 'console', 'Date']);
  run(require, { log }, Date);
  assert.ok(expected.length > 0);
  assert.deepStrictEqual(output, expected);
});
