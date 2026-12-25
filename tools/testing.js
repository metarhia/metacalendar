'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Not in test/, because node --test runs every file there
const FIXTURES = path.join(__dirname, '..', 'test', 'fixtures');
const KYIV = 'Europe/Kyiv';

const utc = (value) => ({ kind: 'utc', value, zone: 'UTC' });
const zoned = (value, zone = KYIV) => ({ kind: 'zoned', value, zone });
const floating = (value) => ({ kind: 'floating', value, zone: '' });
const day = (value) => ({ kind: 'date', value, zone: '' });

// Plain prototypes, for comparison with literals
const plain = (data) => JSON.parse(JSON.stringify(data));

const listFixtures = () => fs.readdirSync(FIXTURES).sort();
const loadFixture = (name) =>
  fs.readFileSync(path.join(FIXTURES, name), 'utf8');

module.exports = {
  KYIV,
  utc,
  zoned,
  floating,
  day,
  plain,
  listFixtures,
  loadFixture,
};
