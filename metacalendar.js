'use strict';

const { CalendarError } = require('./lib/error.js');
const calendar = require('./lib/calendar.js');

const { Calendar, CalendarEvent, parser, serializer } = calendar;

module.exports = {
  Calendar,
  CalendarEvent,
  CalendarError,
  parser,
  serializer,
};
