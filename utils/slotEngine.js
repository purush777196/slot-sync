const { isValidTime } = require('./validators');

/**
 * Converts a 24-hour HH:MM time string into total minutes since midnight.
 * @param {string} timeStr - Time in "HH:MM" format (e.g., "09:30")
 * @returns {number} Total minutes since midnight (e.g., 570)
 * @throws {Error} If timeStr is not a valid HH:MM format
 */
function timeToMinutes(timeStr) {
  if (!isValidTime(timeStr)) {
    throw new Error(`Invalid time format: ${timeStr}. Expected HH:MM (24-hour)`);
  }
  const [hours, minutes] = timeStr.split(':').map(Number);
  return hours * 60 + minutes;
}

/**
 * Converts total minutes since midnight into a zero-padded HH:MM time string.
 * @param {number} totalMinutes - Minutes since midnight (0-1439)
 * @returns {string} Time in "HH:MM" format (e.g., "09:30")
 * @throws {Error} If totalMinutes is not a valid number in range 0-1439
 */
function minutesToTime(totalMinutes) {
  if (!Number.isInteger(totalMinutes) || totalMinutes < 0 || totalMinutes >= 24 * 60) {
    throw new Error(`Invalid minutes value: ${totalMinutes}. Must be integer 0-1439`);
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Generates base time slots from a provider's working hours and slot duration.
 * Does NOT account for buffers, booked slots, or blocked slots.
 * Kept for backward compatibility.
 *
 * @param {Object} params - Slot generation parameters
 * @param {string} params.startHour - Provider start time in "HH:MM" format (e.g., "09:00")
 * @param {string} params.endHour - Provider end time in "HH:MM" format (e.g., "17:00")
 * @param {number} params.slotDuration - Duration of each slot in minutes (must be > 0)
 * @returns {Array<{start: string, end: string, duration: number}>} Array of slot objects
 *   Each slot: { start: "09:00", end: "09:30", duration: 30 }
 * @throws {Error} If inputs are invalid or window is too short
 */
function generateBaseSlots({ startHour, endHour, slotDuration }) {
  return generateSlots({ startHour, endHour, slotDuration, bufferMinutes: 0, serviceDuration: null });
}

/**
 * Generates time slots with support for provider buffer times and custom service durations.
 *
 * @param {Object} params - Slot generation parameters
 * @param {string} params.startHour - Provider start time in "HH:MM" format (e.g., "09:00")
 * @param {string} params.endHour - Provider end time in "HH:MM" format (e.g., "17:00")
 * @param {number} params.slotDuration - Default slot duration in minutes (must be > 0)
 * @param {number} [params.bufferMinutes=0] - Buffer time between appointments in minutes (must be >= 0)
 * @param {number} [params.serviceDuration=null] - Custom service duration in minutes. If provided and > 0, overrides slotDuration.
 * @returns {Array<{start: string, end: string, duration: number, bufferMinutes: number}>} Array of slot objects
 *   Each slot: { start: "09:00", end: "09:30", duration: 30, bufferMinutes: 10 }
 * @throws {Error} If inputs are invalid
 */
function generateSlots({ startHour, endHour, slotDuration, bufferMinutes = 0, serviceDuration = null }) {
  // Validate inputs
  if (!startHour || !isValidTime(startHour)) {
    throw new Error(`Invalid startHour: ${startHour}. Must be valid HH:MM time.`);
  }
  if (!endHour || !isValidTime(endHour)) {
    throw new Error(`Invalid endHour: ${endHour}. Must be valid HH:MM time.`);
  }
  if (!Number.isInteger(slotDuration) || slotDuration <= 0) {
    throw new Error(`Invalid slotDuration: ${slotDuration}. Must be positive integer.`);
  }
  if (!Number.isInteger(bufferMinutes) || bufferMinutes < 0) {
    throw new Error(`Invalid bufferMinutes: ${bufferMinutes}. Must be non-negative integer.`);
  }
  if (serviceDuration !== null && (!Number.isInteger(serviceDuration) || serviceDuration <= 0)) {
    throw new Error(`Invalid serviceDuration: ${serviceDuration}. Must be positive integer or null.`);
  }

  const effectiveDuration = (serviceDuration !== null && serviceDuration > 0) ? serviceDuration : slotDuration;
  const stepDuration = effectiveDuration + bufferMinutes;

  const startMinutes = timeToMinutes(startHour);
  const endMinutes = timeToMinutes(endHour);

  if (startMinutes >= endMinutes) {
    throw new Error(`startHour (${startHour}) must be before endHour (${endHour})`);
  }

  const windowMinutes = endMinutes - startMinutes;
  if (windowMinutes < effectiveDuration) {
    return []; // Window too short for even one slot
  }

  const slots = [];
  let currentStart = startMinutes;

  while (currentStart + effectiveDuration <= endMinutes) {
    const slotStart = minutesToTime(currentStart);
    const slotEnd = minutesToTime(currentStart + effectiveDuration);

    slots.push({
      start: slotStart,
      end: slotEnd,
      duration: effectiveDuration,
      bufferMinutes,
    });

    currentStart += stepDuration;
  }

  return slots;
}

/**
 * Checks if two time intervals overlap.
 * Intervals are half-open [start, end) — a slot ending at 09:30 does NOT overlap with one starting at 09:30.
 *
 * @param {string|number} startA - Start of first interval (HH:MM string or minutes since midnight)
 * @param {string|number} endA - End of first interval (HH:MM string or minutes since midnight)
 * @param {string|number} startB - Start of second interval (HH:MM string or minutes since midnight)
 * @param {string|number} endB - End of second interval (HH:MM string or minutes since midnight)
 * @returns {boolean} True if intervals overlap, false otherwise
 */
function slotsOverlap(startA, endA, startB, endB) {
  const toMinutes = (val) => {
    if (typeof val === 'string') return timeToMinutes(val);
    return val;
  };

  const aStart = toMinutes(startA);
  const aEnd = toMinutes(endA);
  const bStart = toMinutes(startB);
  const bEnd = toMinutes(endB);

  // Half-open intervals: [start, end) — overlap if neither ends before or at the other's start
  return aStart < bEnd && bStart < aEnd;
}

module.exports = {
  timeToMinutes,
  minutesToTime,
  generateBaseSlots,
  generateSlots,
  slotsOverlap,
};