# User stories

Format: as a _role_, I want _something_, so that _reason_. The checks are in
[acceptance-criteria.md](acceptance-criteria.md). The roles are in
[vision.md](vision.md). These stories describe the target, not the current
state; see [plan.md](../plan.md).

## ICS

| Id   | Story                                                                                                                                    | Criteria                          |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| US-1 | As an application developer, I want to read ICS text from another calendar, so that I get exactly the values its author wrote.           | AC-1, AC-2, AC-3, AC-4, AC-5      |
| US-2 | As an application developer, I want to write ICS text that follows the standard, so that other calendars can read it.                    | AC-6, AC-7, AC-8                  |
| US-3 | As an application developer, I want repeated and unknown data to be kept, so that an event is not damaged when I send it back.           | AC-9, AC-10, AC-11, AC-12, AC-58  |
| US-4 | As an application developer, I want common deviations accepted and reported, so that a user sees the event and I can see what was wrong. | AC-13, AC-15, AC-55, AC-56, AC-57 |
| US-5 | As a library contributor, I want a strict mode, so that I can check files against the standard.                                          | AC-14                             |

## Events

| Id   | Story                                                                                                                     | Criteria                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| US-6 | As an application developer, I want to create an event from a plain object, so that a mistake is found before it is sent. | AC-16, AC-17, AC-18, AC-60 |
| US-7 | As an application developer, I want alarms as data, so that my application can show or fire them itself.                  | AC-19                      |

## JSON

| Id    | Story                                                                                                                          | Criteria            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| US-8  | As an application developer, I want JSON with named fields, so that I use events without knowing the ICS syntax.               | AC-20, AC-21, AC-22 |
| US-9  | As an application developer, I want to read and write jCal, so that I can exchange data with software that uses this standard. | AC-23               |
| US-10 | As an application developer, I want to choose a format by its name, so that I can map a content type to a parser.              | AC-24               |

## Time zones

| Id    | Story                                                                                                                                     | Criteria            |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| US-11 | As an application developer, I want the instant of a local time in its zone, so that a meeting is shown at the right time.                | AC-25, AC-26, AC-29 |
| US-12 | As an application developer, I want zones defined inside the file to work, so that invitations with names that are not IANA are readable. | AC-27, AC-28        |
| US-13 | As an application developer, I want zone definitions in the output, so that other calendars understand the time.                          | AC-30, AC-61        |

## Recurrence

| Id    | Story                                                                                                                | Criteria                          |
| ----- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| US-14 | As an application developer, I want the occurrences in a period, so that I can show a week or a month.               | AC-31, AC-32, AC-33, AC-34, AC-62 |
| US-15 | As an application developer, I want excluded and changed instances applied, so that the user sees the real schedule. | AC-35, AC-36, AC-63               |
| US-16 | As an application developer, I want each query to end, so that a rule from a stranger does not stop my process.      | AC-37, AC-38, AC-64               |

## Scheduling

| Id    | Story                                                                                                                                                        | Criteria                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| US-17 | As a developer of mail integration, I want to build an invitation, so that a mail client shows it as a meeting.                                              | AC-39, AC-40               |
| US-18 | As a developer of mail integration, I want to build a reply, so that the organizer learns the answer of one person.                                          | AC-41, AC-42               |
| US-19 | As a developer of mail integration, I want to apply a received message, so that the calendar has the current state.                                          | AC-43, AC-44, AC-46, AC-59 |
| US-20 | As a developer of mail integration, I want to cancel a whole meeting, so that attendees free their time.                                                     | AC-45                      |
| US-25 | As a developer of mail integration, I want to answer one instance of a series, with a comment, so that a person can miss one meeting and stay in the series. | AC-65, AC-66               |
| US-26 | As a developer of mail integration, I want to cancel one instance or uninvite some attendees, so that the rest of the meeting stays.                         | AC-67, AC-68               |

## Free/busy

| Id    | Story                                                                                                                     | Criteria     |
| ----- | ------------------------------------------------------------------------------------------------------------------------- | ------------ |
| US-21 | As an application developer, I want the busy periods of a calendar, so that I can propose a time without showing details. | AC-47, AC-48 |
| US-22 | As an application developer, I want to exchange `VFREEBUSY`, so that other calendars can use the busy periods.            | AC-49, AC-50 |
| US-27 | As an application developer, I want to leave out the events a person has declined, so that this time is shown as free.    | AC-69        |

## Safety and errors

| Id    | Story                                                                                                               | Criteria     |
| ----- | ------------------------------------------------------------------------------------------------------------------- | ------------ |
| US-23 | As a developer of mail integration, I want limits on input, so that I can read a file from a stranger.              | AC-51, AC-52 |
| US-24 | As an application developer, I want stable error codes without private data, so that I can handle and log failures. | AC-53, AC-54 |
