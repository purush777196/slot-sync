const test = require('node:test');
const assert = require('node:assert/strict');
const {
  timeToMinutes,
  minutesToTime,
  generateBaseSlots,
  generateSlots,
  slotsOverlap,
} = require('../../utils/slotEngine');

test('timeToMinutes and minutesToTime convert across day boundaries', () => {
  assert.equal(timeToMinutes('00:00'), 0);
  assert.equal(timeToMinutes('09:30'), 570);
  assert.equal(timeToMinutes('23:59'), 1439);
  assert.throws(() => timeToMinutes('25:00'));

  assert.equal(minutesToTime(0), '00:00');
  assert.equal(minutesToTime(570), '09:30');
  assert.equal(minutesToTime(1439), '23:59');
  assert.throws(() => minutesToTime(-1));
  assert.throws(() => minutesToTime(1440));
});

test('generateBaseSlots and generateSlots handle buffers, service durations, and short windows', () => {
  const base = generateBaseSlots({ startHour: '09:00', endHour: '10:30', slotDuration: 30 });
  assert.equal(base.length, 3);
  assert.deepEqual(base[0], { start: '09:00', end: '09:30', duration: 30, bufferMinutes: 0 });
  assert.deepEqual(base[2], { start: '10:00', end: '10:30', duration: 30, bufferMinutes: 0 });

  const buffered = generateSlots({
    startHour: '09:00',
    endHour: '11:00',
    slotDuration: 30,
    bufferMinutes: 10,
    serviceDuration: 45,
  });
  // 09:00-09:45 (+10 => 09:55), 09:55-10:40 (+10 => 10:50), remaining 10:50..11:00 < 45
  assert.equal(buffered.length, 2);
  assert.equal(buffered[0].start, '09:00');
  assert.equal(buffered[0].end, '09:45');
  assert.equal(buffered[1].start, '09:55');
  assert.equal(buffered[1].end, '10:40');

  const tooShort = generateSlots({ startHour: '09:00', endHour: '09:20', slotDuration: 30 });
  assert.deepEqual(tooShort, []);

  assert.throws(() => generateSlots({ startHour: '17:00', endHour: '09:00', slotDuration: 30 }));
  assert.throws(() => generateSlots({ startHour: '09:00', endHour: '17:00', slotDuration: 0 }));
});

test('slotsOverlap treats half-open intervals [start, end) accurately', () => {
  assert.equal(slotsOverlap('09:00', '09:30', '09:30', '10:00'), false);
  assert.equal(slotsOverlap('09:30', '10:00', '09:00', '09:30'), false);
  assert.equal(slotsOverlap('09:00', '09:45', '09:30', '10:00'), true);
  assert.equal(slotsOverlap(540, 600, 570, 585), true);
  assert.equal(slotsOverlap(540, 570, 570, 600), false);
});
