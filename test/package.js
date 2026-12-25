'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const listCode = (folder) =>
  fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    return entry.isDirectory() ? listCode(file) : [file];
  });

test('NFR-12: no dependencies and no modules of Node.js', () => {
  const file = path.join(ROOT, 'package.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual(data.dependencies ?? {}, {});
  const files = listCode(path.join(ROOT, 'lib'));
  files.push(path.join(ROOT, 'metacalendar.js'));
  let count = 0;
  for (const item of files) {
    const code = fs.readFileSync(item, 'utf8');
    assert.ok(!/\bimport\(/.test(code), item);
    for (const [, name] of code.matchAll(/\brequire\((.*?)\)/g)) {
      assert.match(name, /^'\.\.?\//, item);
      count++;
    }
  }
  assert.ok(count > 0);
});
