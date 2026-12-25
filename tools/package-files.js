'use strict';

// Checks the size and the list of files of the npm package, see NFR-13
const { execSync } = require('node:child_process');

const MAX_SIZE = 250000;
const FILES = ['LICENSE', 'README.md', 'metacalendar.d.ts', 'package.json'];

const output = execSync('npm pack --dry-run --json --silent', {
  encoding: 'utf8',
});
// An array, or an object by the name of the package in newer versions of npm
const [{ unpackedSize, files }] = Object.values(JSON.parse(output));
const paths = files.map(({ path }) => path);
const extra = paths.filter((path) => {
  const isCode = path.startsWith('lib/') || path === 'metacalendar.js';
  return !isCode && !FILES.includes(path);
});
console.log(`${paths.length} files, ${unpackedSize} bytes unpacked`);
if (extra.length > 0) console.error(`Not expected: ${extra.join(', ')}`);
if (unpackedSize > MAX_SIZE) console.error(`Limit is ${MAX_SIZE} bytes`);
if (extra.length > 0 || unpackedSize > MAX_SIZE) process.exitCode = 1;
