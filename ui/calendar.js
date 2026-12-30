/* Reads the calendars the user connected to a widget (src/WidgetCalendar.cs) and works out what falls into a time span.
   Part of the app and not of a widget, so that a mistake in here can be mended by an update. */
(function (root) {
  'use strict';
  var DAY = 86400000, WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], zones = {};

  // Days are counted in UTC here, where each has 24 hours. A "wall" time is what the clock shows, written as if it were UTC.
  function offset(zone, at) {
    var f = zones[zone];
    if (f === undefined) {
      try { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); }
      catch (e) { f = null; }      // shortcut: a name only Windows knows, as Outlook writes them, counts as the zone of this PC; needs a table of names
      zones[zone] = f;
    }
    if (!f) return null;
    var p = {};
    f.formatToParts(at).forEach(function (x) { p[x.type] = Number(x.value); });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
  }
  function toDate(wall, zone) {
    if (zone === 'UTC') return new Date(wall);
    var o = zone ? offset(zone, wall) : null;
    if (o === null) {
      var d = new Date(wall);
      return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
    }
    var at = wall - o, again = offset(zone, at);
    return new Date(again === o ? at : wall - again);      // near a change of the clocks the first guess can be an hour off
  }
  function wallOf(date, zone) {
    var o = zone ? offset(zone, date.getTime()) : null;
    return zone === 'UTC' ? date.getTime() : o === null ? date.getTime() - date.getTimezoneOffset() * 60000 : date.getTime() + o;
  }

  function time(value, params) {
    var m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim());
    if (!m) return null;
    var zone = m[7] ? 'UTC' : /TZID="?([^";:]+)/i.exec(params || '');
    return { wall: Date.UTC(m[1], m[2] - 1, m[3], m[4] || 0, m[5] || 0, m[6] || 0), zone: m[7] ? 'UTC' : zone ? zone[1] : '', allDay: !m[4] };
  }
  function times(line) { return line.value.split(',').map(function (v) { return time(v.split('/')[0], line.params); }).filter(Boolean); }
  function text(s) { return s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim(); }
  function span(s) {
    var m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s.trim());
    return m ? (((m[1] || 0) * 7 + Number(m[2] || 0)) * 24 * 60 + (m[3] || 0) * 60 + Number(m[4] || 0)) * 60000 + (m[5] || 0) * 1000 : 0;
  }

  function parse(ics) {
    var list = [], e = null;
    ics.replace(/\r/g, '').replace(/\n[ \t]/g, '').split('\n').forEach(function (raw) {
      if (raw === 'BEGIN:VEVENT') { e = { title: '', location: '', except: [], more: [] }; return; }
      if (!e) return;
      if (raw === 'END:VEVENT') {
        if (e.start) {
          e.length = e.end ? Math.max(0, e.start.zone === e.end.zone ? e.end.wall - e.start.wall : toDate(e.end.wall, e.end.zone) - toDate(e.start.wall, e.start.zone)) : e.lasts || (e.start.allDay ? DAY : 0);
          list.push(e);
        }
        e = null;
        return;
      }
      var m = /^([A-Z-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/i.exec(raw);
      if (!m) return;
      var line = { params: m[2], value: m[3] };
      switch (m[1].toUpperCase()) {
        case 'UID': e.uid = m[3]; break;
        case 'SUMMARY': e.title = text(m[3]); break;
        case 'LOCATION': e.location = text(m[3]); break;
        case 'STATUS': e.cancelled = m[3].toUpperCase() === 'CANCELLED'; break;
        case 'DTSTART': e.start = time(m[3], m[2]); break;
        case 'DTEND': e.end = time(m[3], m[2]); break;
        case 'DURATION': e.lasts = span(m[3]); break;
        case 'RECURRENCE-ID': e.instead = time(m[3], m[2]); break;
        case 'EXDATE': e.except = e.except.concat(times(line)); break;
        case 'RDATE': e.more = e.more.concat(times(line)); break;
        case 'RRULE':
          e.rule = {};
          m[3].toUpperCase().split(';').forEach(function (p) { p = p.split('='); e.rule[p[0]] = p[1]; });
      }
    });
    return list;
  }

  function numbers(s) { return s ? s.split(',').map(Number) : null; }

  // The start of every time a rule gives, as wall times, between about `since` and `until`. Looks at each period day by day, which covers every mix of BY… parts.
  function repeat(e, since, until) {
    var r = e.rule, every = Math.max(1, Number(r.INTERVAL) || 1), left = Number(r.COUNT) || Infinity, out = [];
    var first = new Date(e.start.wall), clock = e.start.wall % DAY, day0 = e.start.wall - clock, end = until;
    if (r.UNTIL) {
      var u = time(r.UNTIL);
      if (u) end = Math.min(end, u.allDay ? u.wall + DAY - 1 : u.zone === 'UTC' && e.start.zone !== 'UTC' && !e.start.allDay ? wallOf(new Date(u.wall), e.start.zone) : u.wall);
    }
    var months = numbers(r.BYMONTH), monthDays = numbers(r.BYMONTHDAY), places = numbers(r.BYSETPOS);
    var days = r.BYDAY ? r.BYDAY.split(',').map(function (d) { return { n: parseInt(d, 10) || 0, day: WEEKDAYS.indexOf(d.slice(-2)) }; }) : null;
    var weekStart = Math.max(0, WEEKDAYS.indexOf(r.WKST || 'MO')), y0 = first.getUTCFullYear(), m0 = first.getUTCMonth();

    function fits(at, from, to) {
      var d = new Date(at), month = d.getUTCMonth(), date = d.getUTCDate(), size = new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0)).getUTCDate();
      if (months && months.indexOf(month + 1) < 0) return false;
      if (monthDays && !monthDays.some(function (n) { return n === date || n === date - size - 1; })) return false;
      if (days) {
        // "2TU" counts inside the month, in a yearly rule without a month inside the year.
        var monthly = r.FREQ === 'MONTHLY' || months;
        return days.some(function (x) {
          if (x.day !== d.getUTCDay()) return false;
          if (!x.n) return true;
          var before = monthly ? date - 1 : (at - from) / DAY, after = monthly ? size - date : (to - at) / DAY - 1;
          return x.n > 0 ? Math.floor(before / 7) + 1 === x.n : Math.floor(after / 7) + 1 === -x.n;
        });
      }
      if (monthDays) return true;
      if (r.FREQ === 'WEEKLY') return d.getUTCDay() === first.getUTCDay();
      if (r.FREQ === 'MONTHLY') return date === first.getUTCDate();
      if (r.FREQ === 'YEARLY') return date === first.getUTCDate() && (months || month === m0);
      return true;
    }
    // Only a rule with a number of times has to be counted from its start.
    var longest = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[r.FREQ] * every * DAY, i = left < Infinity ? 0 : Math.max(0, Math.floor((since - day0) / longest) - 1);
    for (var stop = i + 20000; i < stop && left > 0; i++) {
      var from, to, n = i * every;
      if (r.FREQ === 'DAILY') { from = day0 + n * DAY; to = from + DAY; }
      else if (r.FREQ === 'WEEKLY') { from = day0 - (first.getUTCDay() - weekStart + 7) % 7 * DAY + n * 7 * DAY; to = from + 7 * DAY; }
      else if (r.FREQ === 'MONTHLY') { from = Date.UTC(y0, m0 + n, 1); to = Date.UTC(y0, m0 + n + 1, 1); }
      else if (r.FREQ === 'YEARLY') { from = Date.UTC(y0 + n, 0, 1); to = Date.UTC(y0 + n + 1, 0, 1); }
      else break;
      if (from > end) break;
      var found = [];
      for (var at = from; at < to; at += DAY) if (fits(at, from, to)) found.push(at + clock);
      if (places) found = found.filter(function (x, k) { return places.indexOf(k + 1) >= 0 || places.indexOf(k - found.length) >= 0; });
      for (var k = 0; k < found.length && left > 0; k++) {
        if (found[k] < e.start.wall) continue;
        if (found[k] > end) return out;
        out.push(found[k]);
        left--;
      }
    }
    return out;
  }

  function events(calendar, from, to, out) {
    var moved = {};
    calendar.list.forEach(function (e) { if (e.instead) moved[e.uid + '|' + toDate(e.instead.wall, e.instead.zone).getTime()] = 1; });
    calendar.list.forEach(function (e) {
      if (e.cancelled) return;
      var s = e.start, walls = [s.wall], skip = {};
      if (e.rule && !e.instead) {
        // A zone is at most 14 hours away from UTC.
        walls = repeat(e, from.getTime() - 2 * DAY - e.length, to.getTime() + 2 * DAY);
        if (walls.indexOf(s.wall) < 0) walls.unshift(s.wall);
      }
      if (!e.instead) {
        e.more.forEach(function (x) { if (walls.indexOf(x.wall) < 0) walls.push(x.wall); });
        e.except.forEach(function (x) { skip[toDate(x.wall, x.zone).getTime()] = 1; if (x.allDay) skip['d' + x.wall] = 1; });
      }
      walls.forEach(function (wall) {
        if (wall > to.getTime() + 2 * DAY || wall + e.length < from.getTime() - 2 * DAY) return;
        // All day means the day on the wall, wherever one is.
        var start = toDate(wall, s.allDay ? '' : s.zone), key = toDate(wall, s.zone).getTime();
        var end = s.allDay || e.length % DAY === 0 && e.length ? toDate(wall + e.length, s.allDay ? '' : s.zone) : new Date(start.getTime() + e.length);
        if (skip[key] || skip['d' + (wall - wall % DAY)] || (!e.instead && moved[e.uid + '|' + key])) return;
        if (start >= to || end < from || (end <= from && end > start)) return;
        out.push({ id: calendar.id + '|' + e.uid + '|' + key, title: e.title, location: e.location, start: start, end: end, allDay: s.allDay, calendar: calendar.name, color: calendar.color });
      });
    });
  }

  root.arkuzoCalendar = function (feeds) {
    var calendars = feeds.map(function (f) {
      var list = [];
      try { list = parse(f.ics); } catch (e) { console.warn('Calendar', e); }
      return { id: f.id, name: f.name, color: f.color, error: f.error, ready: f.ready, list: list };
    });
    return {
      calendars: calendars.map(function (c) { return { id: c.id, name: c.name, color: c.color, error: c.error, ready: c.ready }; }),
      /** Everything between two dates, sorted by start. The end of an all-day event is the first moment after it. */
      events: function (from, to) {
        var out = [];
        calendars.forEach(function (c) { events(c, from, to, out); });
        return out.sort(function (a, b) { return a.start - b.start || b.allDay - a.allDay || (a.title < b.title ? -1 : 1); });
      }
    };
  };
})(typeof window === 'undefined' ? globalThis : window);
