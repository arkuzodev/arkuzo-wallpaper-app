// node tests/calendar.test.js: what ui/calendar.js makes of the entries Google and others write.
process.env.TZ = 'Europe/Berlin';
const assert = require('assert'), fs = require('fs'), path = require('path');
const code = fs.readFileSync(path.join(__dirname, '..', 'ui', 'calendar.js'), 'utf8');
(0, eval)(code);
const pad = n => String(n).padStart(2, '0');
const show = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
function read(lines, from, to) {
  const ics = [].concat(lines).map((e, i) => 'BEGIN:VEVENT\nUID:' + (e.includes('UID:') ? '' : 'e' + i) + '\n' + e.replace('UID:', '\nUID:') + '\nEND:VEVENT').join('\n');
  return arkuzoCalendar([{ id: 'c', name: 'C', color: '#fff', ics }]).events(new Date(from + 'T00:00'), new Date(to + 'T00:00'));
}
const starts = (...a) => read(...a).map(e => show(e.start));
let n = 0;
function test(name, got, want) { assert.deepStrictEqual(got, want, name); n++; }

test('UTC', starts('DTSTART:20270105T080000Z\nDTEND:20270105T090000Z', '2027-01-01', '2027-02-01'), ['2027-01-05 09:00']);
test('another zone', starts('DTSTART;TZID=America/New_York:20270105T200000', '2027-01-01', '2027-02-01'), ['2027-01-06 02:00']);
test('all day, the end is not part of it', read('DTSTART;VALUE=DATE:20270110\nDTEND;VALUE=DATE:20270112', '2027-01-01', '2027-02-01').map(e => [show(e.start), show(e.end), e.allDay]), [['2027-01-10 00:00', '2027-01-12 00:00', true]]);
test('over by then', starts('DTSTART;VALUE=DATE:20270110\nDTEND;VALUE=DATE:20270112', '2027-01-12', '2027-01-13'), []);
test('still going on', starts('DTSTART:20270110T220000Z\nDURATION:PT5H', '2027-01-11', '2027-01-12'), ['2027-01-10 23:00']);
test('weekly over the change of the clocks keeps its hour', starts('DTSTART;TZID=Europe/Berlin:20270315T180000\nDTEND;TZID=Europe/Berlin:20270315T190000\nRRULE:FREQ=WEEKLY;BYDAY=MO', '2027-03-20', '2027-04-07'), ['2027-03-22 18:00', '2027-03-29 18:00', '2027-04-05 18:00']);
test('a zone that changes on another day', starts('DTSTART;TZID=America/New_York:20270301T120000\nRRULE:FREQ=WEEKLY', '2027-03-01', '2027-04-06'), ['2027-03-01 18:00', '2027-03-08 18:00', '2027-03-15 17:00', '2027-03-22 17:00', '2027-03-29 18:00', '2027-04-05 18:00']);
test('every second week on two days', starts('DTSTART:20270106T080000Z\nRRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE', '2027-01-01', '2027-02-05'), ['2027-01-06 09:00', '2027-01-18 09:00', '2027-01-20 09:00', '2027-02-01 09:00', '2027-02-03 09:00']);
test('a number of times', starts('DTSTART:20270101T080000Z\nRRULE:FREQ=DAILY;COUNT=3', '2027-01-02', '2027-02-01'), ['2027-01-02 09:00', '2027-01-03 09:00']);
test('until, in UTC', starts('DTSTART;TZID=Europe/Berlin:20270101T090000\nRRULE:FREQ=DAILY;UNTIL=20270103T080000Z', '2027-01-01', '2027-02-01'), ['2027-01-01 09:00', '2027-01-02 09:00', '2027-01-03 09:00']);
test('until, a day', starts('DTSTART;VALUE=DATE:20270101\nRRULE:FREQ=DAILY;UNTIL=20270102', '2027-01-01', '2027-02-01'), ['2027-01-01 00:00', '2027-01-02 00:00']);
test('second Tuesday', starts('DTSTART:20270112T080000Z\nRRULE:FREQ=MONTHLY;BYDAY=2TU', '2027-01-01', '2027-04-01'), ['2027-01-12 09:00', '2027-02-09 09:00', '2027-03-09 09:00']);
test('last Friday', starts('DTSTART:20270129T080000Z\nRRULE:FREQ=MONTHLY;BYDAY=-1FR', '2027-01-01', '2027-04-01'), ['2027-01-29 09:00', '2027-02-26 09:00', '2027-03-26 09:00']);
test('the 31st leaves short months out', starts('DTSTART:20270131T080000Z\nRRULE:FREQ=MONTHLY', '2027-01-01', '2027-06-01'), ['2027-01-31 09:00', '2027-03-31 10:00', '2027-05-31 10:00']);
test('last day of the month', starts('DTSTART;VALUE=DATE:20270131\nRRULE:FREQ=MONTHLY;BYMONTHDAY=-1', '2027-01-01', '2027-04-01'), ['2027-01-31 00:00', '2027-02-28 00:00', '2027-03-31 00:00']);
test('last working day', starts('DTSTART;VALUE=DATE:20270129\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', '2027-01-01', '2027-04-01'), ['2027-01-29 00:00', '2027-02-26 00:00', '2027-03-31 00:00']);
test('a birthday from long ago', starts('DTSTART;VALUE=DATE:19850214\nRRULE:FREQ=YEARLY', '2027-01-01', '2028-01-01'), ['2027-02-14 00:00']);
test('29 February', starts('DTSTART;VALUE=DATE:20240229\nRRULE:FREQ=YEARLY', '2027-01-01', '2029-01-01'), ['2028-02-29 00:00']);
test('fourth Thursday of November', starts('DTSTART;VALUE=DATE:20261126\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=4TH', '2027-01-01', '2028-01-01'), ['2027-11-25 00:00']);
test('left out once', starts('DTSTART;TZID=Europe/Berlin:20270104T180000\nRRULE:FREQ=WEEKLY\nEXDATE;TZID=Europe/Berlin:20270111T180000', '2027-01-01', '2027-01-20'), ['2027-01-04 18:00', '2027-01-18 18:00']);
test('moved once, cancelled once', starts(['UID:a\nDTSTART;TZID=Europe/Berlin:20270104T180000\nRRULE:FREQ=WEEKLY', 'UID:a\nRECURRENCE-ID;TZID=Europe/Berlin:20270111T180000\nDTSTART;TZID=Europe/Berlin:20270112T200000', 'UID:a\nRECURRENCE-ID:20270118T170000Z\nDTSTART:20270118T170000Z\nSTATUS:CANCELLED'], '2027-01-01', '2027-01-27'), ['2027-01-04 18:00', '2027-01-12 20:00', '2027-01-25 18:00']);
test('text', read('DTSTART:20270105T080000Z\nSUMMARY:Lunch\\, then\\n Kino; Größe\nLOCATION:Berlin', '2027-01-01', '2027-02-01').map(e => [e.title, e.location, e.calendar]), [['Lunch, then  Kino; Größe', 'Berlin', 'C']]);
test('a zone nobody knows is the one of this PC', starts('DTSTART;TZID="W. Europe Standard Time":20270105T080000', '2027-01-01', '2027-02-01'), ['2027-01-05 08:00']);
test('nonsense', read(['DTSTART:soon', 'DTSTART:20270105T080000Z\nRRULE:FREQ=SOMETIMES'], '2027-01-01', '2027-02-01').length, 1);
const t = Date.now();
read(Array.from({ length: 500 }, (_, i) => 'DTSTART:20150105T080000Z\nRRULE:FREQ=' + ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'][i % 4]), '2027-01-01', '2027-02-01');
console.log('calendar: ' + n + ' ok, 500 old series in ' + (Date.now() - t) + ' ms');
