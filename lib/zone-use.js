'use strict';

const { parseDateTime, toWall } = require('./time.js');

// Properties that show the latest use of a zone, see FR-ZONE-40
const LATEST_USE = ['DTSTART', 'RDATE', 'RECURRENCE-ID'];
const DATE_LENGTH = 8;

// Wall times in a raw property, of a period only the start. A value that is
// not a date or a date-time shows no time of use
const wallsOf = ({ value }) => {
  const walls = [];
  for (const raw of value.split(',')) {
    const [first] = raw.split('/');
    const type = first.length === DATE_LENGTH ? 'DATE' : 'DATE-TIME';
    try {
      walls.push(toWall(parseDateTime(first, type)));
    } catch {
      continue;
    }
  }
  return walls;
};

// Zones that a calendar uses, and the wall times of their use
class ZoneUses {
  #uses = new Map();

  // Every TZID counts as a use, also one in the parameters of a property
  // without a time: it has no walls
  add(zone, propertyName, walls = []) {
    const use = this.#uses.get(zone) ?? { first: Infinity, last: -Infinity };
    const isLatest = LATEST_USE.includes(propertyName);
    for (const wall of walls) {
      use.first = Math.min(use.first, wall);
      if (isLatest) use.last = Math.max(use.last, wall);
    }
    this.#uses.set(zone, use);
  }

  has(zone) {
    return this.#uses.has(zone);
  }

  // Names of the zones in the order of the first use
  zones() {
    return this.#uses.keys();
  }

  // The first and the last wall time for buildZone and hasSameOffsets
  windowOf(zone) {
    const { first, last } = this.#uses.get(zone);
    // A zone may be used only by a value that is not a date
    const start = Number.isFinite(first) ? first : 0;
    return { first: start, last: Math.max(start, last) };
  }
}

module.exports = { ZoneUses, wallsOf };
