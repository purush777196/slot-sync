const MOCK_DATA = {
  providers: [
    {
      id: 1,
      name: 'Dr. Sarah Chen',
      specialty: 'Dermatology',
      start_hour: 9,
      end_hour: 17,
      slot_duration: 30,
      color: '#3b82f6'
    },
    {
      id: 2,
      name: 'Dr. Marcus Johnson',
      specialty: 'Cardiology',
      start_hour: 8,
      end_hour: 16,
      slot_duration: 30,
      color: '#ef4444'
    },
    {
      id: 3,
      name: 'Dr. Emily Rodriguez',
      specialty: 'Pediatrics',
      start_hour: 10,
      end_hour: 18,
      slot_duration: 20,
      color: '#22c55e'
    },
    {
      id: 4,
      name: 'Dr. James Park',
      specialty: 'Orthopedics',
      start_hour: 7,
      end_hour: 15,
      slot_duration: 45,
      color: '#f59e0b'
    }
  ],

  services: [
    { id: 1, name: 'General Consultation', duration: 30, price: 150, provider_ids: [1, 2, 3, 4] },
    { id: 2, name: 'Follow-up Visit', duration: 20, price: 100, provider_ids: [1, 2, 3, 4] },
    { id: 3, name: 'Comprehensive Exam', duration: 60, price: 300, provider_ids: [1, 2, 4] },
    { id: 4, name: 'Pediatric Checkup', duration: 30, price: 120, provider_ids: [3] },
    { id: 5, name: 'Cardiac Stress Test', duration: 45, price: 400, provider_ids: [2] },
    { id: 6, name: 'Skin Biopsy', duration: 45, price: 350, provider_ids: [1] },
    { id: 7, name: 'Joint Injection', duration: 30, price: 250, provider_ids: [4] },
    { id: 8, name: 'Vaccination', duration: 15, price: 80, provider_ids: [3] }
  ],

  appointments: [
    {
      id: 1,
      provider_id: 1,
      client_name: 'Alice Thompson',
      client_email: 'alice.thompson@email.com',
      date: '2026-12-14',
      time_slot: '09:00',
      status: 'Confirmed',
      service_id: 1
    },
    {
      id: 2,
      provider_id: 1,
      client_name: 'Bob Williams',
      client_email: 'bob.williams@email.com',
      date: '2026-12-14',
      time_slot: '09:30',
      status: 'Confirmed',
      service_id: 2
    },
    {
      id: 3,
      provider_id: 1,
      client_name: 'Carol Davis',
      client_email: 'carol.davis@email.com',
      date: '2026-12-14',
      time_slot: '10:00',
      status: 'Completed',
      service_id: 3
    },
    {
      id: 4,
      provider_id: 2,
      client_name: 'David Miller',
      client_email: 'david.miller@email.com',
      date: '2026-12-14',
      time_slot: '08:00',
      status: 'Confirmed',
      service_id: 5
    },
    {
      id: 5,
      provider_id: 2,
      client_name: 'Eva Martinez',
      client_email: 'eva.martinez@email.com',
      date: '2026-12-14',
      time_slot: '08:30',
      status: 'In-Session',
      service_id: 1
    },
    {
      id: 6,
      provider_id: 3,
      client_name: 'Frank Anderson',
      client_email: 'frank.anderson@email.com',
      date: '2026-12-14',
      time_slot: '10:00',
      status: 'Confirmed',
      service_id: 4
    },
    {
      id: 7,
      provider_id: 3,
      client_name: 'Grace Taylor',
      client_email: 'grace.taylor@email.com',
      date: '2026-12-14',
      time_slot: '10:30',
      status: 'Waiting',
      service_id: 8
    },
    {
      id: 8,
      provider_id: 4,
      client_name: 'Henry Thomas',
      client_email: 'henry.thomas@email.com',
      date: '2026-12-14',
      time_slot: '07:00',
      status: 'Confirmed',
      service_id: 7
    }
  ],

  waitlist: [
    {
      id: 1,
      client_name: 'Iris Johnson',
      client_email: 'iris.johnson@email.com',
      client_phone: '(555) 123-4567',
      provider_id: 1,
      preferred_date: '2026-12-14',
      preferred_time: '09:00',
      service_id: 1,
      notes: 'Urgent - skin rash',
      status: 'Waiting',
      created_at: '2026-12-13T10:30:00Z',
      position: 1
    },
    {
      id: 2,
      client_name: 'Kevin White',
      client_email: 'kevin.white@email.com',
      client_phone: '(555) 234-5678',
      provider_id: 2,
      preferred_date: '2026-12-14',
      preferred_time: '08:00',
      service_id: 1,
      notes: 'Follow-up for blood pressure',
      status: 'Waiting',
      created_at: '2026-12-13T14:15:00Z',
      position: 1
    },
    {
      id: 3,
      client_name: 'Laura Harris',
      client_email: 'laura.harris@email.com',
      client_phone: '(555) 345-6789',
      provider_id: 3,
      preferred_date: '2026-12-14',
      preferred_time: '10:00',
      service_id: 4,
      notes: 'Annual checkup for 5yr old',
      status: 'Notified',
      created_at: '2026-12-13T09:00:00Z',
      position: 1
    }
  ],

  notifications: [
    {
      id: 1,
      type: 'email',
      recipient: 'alice.thompson@email.com',
      subject: 'Appointment Confirmed - Dr. Sarah Chen',
      message: 'Your appointment with Dr. Sarah Chen on Dec 14, 2026 at 9:00 AM has been confirmed.',
      status: 'Sent',
      sent_at: '2026-12-13T10:30:00Z',
      appointment_id: 1
    },
    {
      id: 2,
      type: 'sms',
      recipient: '(555) 123-4567',
      subject: '',
      message: 'SlotSync: A slot opened with Dr. Sarah Chen on Dec 14 at 9:00 AM. Reply YES to book.',
      status: 'Delivered',
      sent_at: '2026-12-14T07:45:00Z',
      waitlist_id: 1
    },
    {
      id: 3,
      type: 'email',
      recipient: 'david.miller@email.com',
      subject: 'Appointment Reminder - Dr. Marcus Johnson',
      message: 'Reminder: Your appointment with Dr. Marcus Johnson is tomorrow at 8:00 AM.',
      status: 'Sent',
      sent_at: '2026-12-13T16:00:00Z',
      appointment_id: 4
    },
    {
      id: 4,
      type: 'push',
      recipient: 'eva.martinez@email.com',
      subject: 'Check-in Reminder',
      message: 'Your appointment with Dr. Marcus Johnson starts in 15 minutes. Please check in.',
      status: 'Failed',
      sent_at: '2026-12-14T08:15:00Z',
      appointment_id: 5
    }
  ]
};

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTomorrowDateString() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const year = tomorrow.getFullYear();
  const month = String(tomorrow.getMonth() + 1).padStart(2, '0');
  const day = String(tomorrow.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatMinutes(totalMinutes) {
  const hours24 = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const time = `${String(hours24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;

  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const label = `${hours12}:${String(mins).padStart(2, '0')} ${period}`;

  return { time, label };
}

function generateProviderSlots(provider) {
  const slots = [];
  const startMinutes = provider.start_hour * 60;
  const endMinutes = provider.end_hour * 60;

  for (let mins = startMinutes; mins + provider.slot_duration <= endMinutes; mins += provider.slot_duration) {
    slots.push(formatMinutes(mins));
  }
  return slots;
}

function getAppointmentsForProviderDate(providerId, date) {
  return MOCK_DATA.appointments.filter(a => a.provider_id === providerId && a.date === date);
}

function getBookedSlots(providerId, date) {
  const appointments = getAppointmentsForProviderDate(providerId, date);
  return new Set(appointments.filter(a => a.status !== 'Cancelled').map(a => a.time_slot));
}

function getAvailableSlots(providerId, date) {
  const provider = MOCK_DATA.providers.find(p => p.id === providerId);
  if (!provider) return [];

  const allSlots = generateProviderSlots(provider);
  const bookedSet = getBookedSlots(providerId, date);

  return allSlots.map(slot => ({
    ...slot,
    available: !bookedSet.has(slot.time)
  }));
}

function getProviderById(id) {
  return MOCK_DATA.providers.find(p => p.id === id);
}

function getServiceById(id) {
  return MOCK_DATA.services.find(s => s.id === id);
}

function getAppointmentsByClientEmail(email) {
  return MOCK_DATA.appointments.filter(a => a.client_email.toLowerCase() === email.toLowerCase());
}

function getWaitlistForProviderDate(providerId, date) {
  return MOCK_DATA.waitlist.filter(w => w.provider_id === providerId && w.preferred_date === date && w.status === 'Waiting');
}

function getAllWaitlist() {
  return [...MOCK_DATA.waitlist].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

function getNotifications() {
  return [...MOCK_DATA.notifications].sort((a, b) => new Date(b.sent_at) - new Date(a.sent_at));
}

function getKPIStats() {
  const today = getTodayDateString();
  const todayAppointments = MOCK_DATA.appointments.filter(a => a.date === today);
  const confirmedToday = todayAppointments.filter(a => a.status === 'Confirmed').length;
  const completedToday = todayAppointments.filter(a => a.status === 'Completed').length;
  const waitingToday = MOCK_DATA.waitlist.filter(w => w.preferred_date === today && w.status === 'Waiting').length;
  const totalProviders = MOCK_DATA.providers.length;

  return {
    totalAppointmentsToday: todayAppointments.length,
    confirmedToday,
    completedToday,
    waitingToday,
    totalProviders,
    utilizationRate: todayAppointments.length > 0 ? Math.round((completedToday / todayAppointments.length) * 100) : 0
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MOCK_DATA,
    getTodayDateString,
    getTomorrowDateString,
    formatMinutes,
    generateProviderSlots,
    getAppointmentsForProviderDate,
    getBookedSlots,
    getAvailableSlots,
    getProviderById,
    getServiceById,
    getAppointmentsByClientEmail,
    getWaitlistForProviderDate,
    getAllWaitlist,
    getNotifications,
    getKPIStats
  };
}