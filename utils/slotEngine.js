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
 * Does NOT account for buffers, booked slots, or blocked slots — those are handled
 * by higher-level functions in PR #19 and PR #20.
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

  const startMinutes = timeToMinutes(startHour);
  const endMinutes = timeToMinutes(endHour);

  if (startMinutes >= endMinutes) {
    throw new Error(`startHour (${startHour}) must be before endHour (${endHour})`);
  }

  const windowMinutes = endMinutes - startMinutes;
  if (windowMinutes < slotDuration) {
    return []; // Window too short for even one slot
  }

  const slots = [];
  let currentStart = startMinutes;

  while (currentStart + slotDuration <= endMinutes) {
    const slotStart = minutesToTime(currentStart);
    const slotEnd = minutesToTime(currentStart + slotDuration);

    slots.push({
      start: slotStart,
      end: slotEnd,
      duration: slotDuration,
    });

    currentStart += slotDuration;
  }

  return slots;
}

module.exports = {
  timeToMinutes,
  minutesToTime,
  generateBaseSlots,
};