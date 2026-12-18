import { getService, assert } from './calendar.mjs';
const stamp = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const escape = text => text.replace(/\\/g, '\\\\').replace(/[\r\n]+/g, '\\n').replace(/[,;]/g, '\\$&');

// RFC 5545 §3.1: fold at 75 octets without splitting a Unicode character.
export function fold(line) {
  const rows = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    if (bytes + size > 75) {
      rows.push(current);
      current = ' ';
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  rows.push(current);
  return rows.join('\r\n');
}
export function asIcs(booking) {
  assert(booking.status === 'confirmed', '已取消的预约不能导出。', 409);
  const service = getService(booking.service);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Slotly//Appointments//ZH', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', 'UID:' + booking.id + '@slotly.local',
    'DTSTAMP:' + stamp(booking.updatedAt), 'SEQUENCE:' + (booking.version - 1),
    'DTSTART:' + stamp(booking.start), 'DTEND:' + stamp(booking.end),
    'SUMMARY:' + escape(service.title + ' · 林澈与' + booking.name),
    'LOCATION:线上会面（由双方另行确认）', 'STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR', ''
  ].map(fold).join('\r\n');
}
