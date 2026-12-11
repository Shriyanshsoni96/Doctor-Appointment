import {
  todayInIndia,
  type Account,
  type AppointmentStatus,
  type DoctorProfile,
  type Role,
  type WeeklySchedule,
} from '@careloop/shared';
import { DEMO_IDS, DEMO_LOGINS } from './accounts';
import type { DemoDb, StoredAppointment } from './db';
import { addDays, istToUtc, slotsFromSchedule } from './slots';

/** Invented people and records for the demo. Dates are relative to `now`. */

type DoctorRow = [
  name: string,
  specialty: string,
  city: string,
  qualifications: string[],
  years: number,
  feeRupees: number,
  bio: string,
];

const DOCTORS: DoctorRow[] = [
  [
    'Dr. Asha Mehta',
    'Cardiology',
    'Mumbai',
    ['MBBS', 'MD', 'DM Cardiology'],
    14,
    900,
    'Heart rhythm, blood pressure and preventive cardiology. Explains every test in plain language.',
  ],
  [
    'Dr. Vikram Nair',
    'Dermatology',
    'Bengaluru',
    ['MBBS', 'MD Dermatology'],
    9,
    700,
    'Acne, eczema and skin allergy care for adults and teenagers.',
  ],
  [
    'Dr. Neha Kulkarni',
    'Pediatrics',
    'Pune',
    ['MBBS', 'DCH'],
    11,
    600,
    'Newborn checks, vaccinations and everyday childhood illness.',
  ],
  [
    'Dr. Arjun Iyer',
    'Orthopedics',
    'Chennai',
    ['MBBS', 'MS Orthopedics'],
    17,
    850,
    'Sports injuries, knee pain and recovery after fractures.',
  ],
  [
    'Dr. Sana Qureshi',
    'Gynecology',
    'Hyderabad',
    ['MBBS', 'MS OBG'],
    13,
    800,
    'Pregnancy care, PCOS and routine screening.',
  ],
  [
    'Dr. Rohan Desai',
    'General Medicine',
    'Mumbai',
    ['MBBS', 'MD Medicine'],
    8,
    500,
    'Fever, diabetes, thyroid and long-term medicine reviews.',
  ],
  [
    'Dr. Priya Menon',
    'Neurology',
    'Kochi',
    ['MBBS', 'DM Neurology'],
    15,
    1100,
    'Migraine, epilepsy and nerve pain.',
  ],
  [
    'Dr. Karan Gill',
    'ENT',
    'Delhi',
    ['MBBS', 'MS ENT'],
    10,
    650,
    'Sinus problems, hearing tests and throat infections.',
  ],
];

const PATIENTS = [
  'Riya Shah',
  'Aman Verma',
  'Fatima Khan',
  'Joseph Dsouza',
  'Meera Pillai',
  'Dev Patel',
];
const DAY_MS = 86_400_000;
const userId = (kind: 1 | 2 | 3, n: number) =>
  `${kind}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const WEEKDAY_WINDOWS = [
  { start: '09:30', end: '13:00' },
  { start: '16:00', end: '19:00' },
];

export function createSeed(now: Date): DemoDb {
  const today = todayInIndia(now);
  const iso = (ms: number) => new Date(ms).toISOString();
  let sequence = 0;
  const id = (prefix: string) => `${prefix}-${String((sequence += 1)).padStart(5, '0')}`;

  const account = (idValue: string, role: Role, name: string, email: string, daysAgo: number) => {
    const at = iso(now.getTime() - daysAgo * DAY_MS);
    const value: Account = {
      id: idValue,
      role,
      status: 'ACTIVE',
      email,
      name,
      unreadNotifications: 0,
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    return value;
  };
  const emailFor = (role: Role) => DEMO_LOGINS.find((l) => l.role === role)?.email ?? '';

  const accounts: Account[] = [
    account(DEMO_IDS.admin, 'ADMIN', 'Kabir Rao', emailFor('ADMIN'), 200),
    ...DOCTORS.map(([name], i) =>
      account(
        userId(2, i + 1),
        'DOCTOR',
        name,
        i === 0 ? emailFor('DOCTOR') : `doctor${i + 1}@careloop.demo`,
        150 - i,
      ),
    ),
    ...PATIENTS.map((name, i) => ({
      ...account(
        userId(1, i + 1),
        'PATIENT',
        name,
        i === 0 ? emailFor('PATIENT') : `patient${i + 1}@careloop.demo`,
        25 - i * 4,
      ),
      ...(i === 0
        ? { phone: '+919800000001', dateOfBirth: '1994-03-18', gender: 'FEMALE' as const }
        : {}),
    })),
  ];

  const doctors: DoctorProfile[] = DOCTORS.map(
    ([name, specialty, city, qualifications, experienceYears, fee, bio], i) => ({
      id: userId(2, i + 1),
      name,
      specialty,
      city,
      qualifications,
      experienceYears,
      feePaise: fee * 100,
      currency: 'INR',
      bio,
      slotMinutes: 30,
      status: 'ACTIVE',
      version: 1,
    }),
  );

  const schedule: WeeklySchedule = {
    days: (['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const).map((weekday) => ({
      weekday,
      windows: weekday === 'SAT' ? WEEKDAY_WINDOWS.slice(0, 1) : WEEKDAY_WINDOWS,
    })),
    version: 1,
  };

  const db: DemoDb = {
    seededAt: now.toISOString(),
    accounts,
    passwordHashes: {},
    doctors,
    schedules: Object.fromEntries(doctors.map((d) => [d.id, schedule])),
    slots: Object.fromEntries(
      doctors.map((d) => [d.id, slotsFromSchedule(schedule, 30, today, addDays(today, 20))]),
    ),
    appointments: [],
    payments: [],
    refunds: [],
    reports: [],
    shares: [],
    prescriptions: [],
    notifications: [],
    audit: [],
  };

  function appointment(
    patient: number,
    doctor: number,
    startMs: number,
    status: AppointmentStatus,
    reason: string,
  ): StoredAppointment {
    const d = doctors[doctor]!;
    const createdMs = Math.min(startMs - 2 * DAY_MS, now.getTime() - 3 * 3_600_000);
    const at = iso(createdMs);
    const endAt = iso(startMs + 30 * 60_000);
    const later = iso(Math.min(Math.max(startMs, createdMs) + 30 * 60_000, now.getTime()));
    const path: StoredAppointment['statusHistory'] = [
      { status: 'PENDING_PAYMENT', at, byRole: 'PATIENT' },
      { status: 'REQUESTED', at: iso(createdMs + 3 * 60_000), byRole: 'SYSTEM' },
    ];
    if (status === 'CONFIRMED' || status === 'COMPLETED' || status === 'NO_SHOW') {
      path.push({ status: 'CONFIRMED', at: iso(createdMs + 60 * 60_000), byRole: 'DOCTOR' });
    }
    if (status === 'COMPLETED' || status === 'NO_SHOW')
      path.push({ status, at: later, byRole: 'DOCTOR' });
    const cancelledAt = iso(createdMs + 2 * 3_600_000);
    if (status === 'CANCELLED') path.push({ status, at: cancelledAt, byRole: 'PATIENT' });

    const row: StoredAppointment = {
      id: id('apt'),
      patientId: userId(1, patient + 1),
      patientName: PATIENTS[patient]!,
      doctorId: d.id,
      doctorName: d.name,
      specialty: d.specialty,
      startAt: iso(startMs),
      endAt,
      reason,
      status,
      feePaise: d.feePaise,
      currency: 'INR',
      statusHistory: path,
      version: path.length,
      createdAt: at,
      updatedAt: path.at(-1)!.at,
    };
    const refunded = status === 'CANCELLED';
    if (refunded) {
      row.cancellation = {
        byRole: 'PATIENT',
        reason: 'Travel plans changed',
        refundPercent: 100,
        refundPaise: d.feePaise,
        at: cancelledAt,
      };
    }
    const paymentId = id('pay');
    db.payments.push({
      id: paymentId,
      appointmentId: row.id,
      amountPaise: d.feePaise,
      refundedPaise: refunded ? d.feePaise : 0,
      currency: 'INR',
      status: refunded ? 'REFUNDED' : 'CAPTURED',
      razorpayOrderId: id('order_demo'),
      razorpayPaymentId: id('pay_demo'),
      createdAt: at,
      updatedAt: refunded ? cancelledAt : at,
    });
    if (refunded) {
      db.refunds.push({
        id: id('rfd'),
        paymentId,
        appointmentId: row.id,
        amountPaise: d.feePaise,
        percent: 100,
        status: 'PROCESSED',
        reason: 'Appointment cancelled',
        initiatedByRole: 'PATIENT',
        createdAt: cancelledAt,
        updatedAt: cancelledAt,
      });
    }
    const slot = db.slots[d.id]?.find((s) => s.startAt === row.startAt);
    if (slot && !refunded) slot.status = 'BOOKED';
    db.appointments.push(row);
    return row;
  }

  /** The n-th working slot of a doctor, at least `days` days from today. */
  const slotIn = (doctor: number, days: number, n: number) => {
    const from = istToUtc(addDays(today, days), '00:00');
    const free = db.slots[doctors[doctor]!.id]!.filter(
      (s) => Date.parse(s.startAt) >= from && s.status === 'AVAILABLE',
    );
    return Date.parse(free[n]!.startAt);
  };
  const past = (daysAgo: number, time: string) => istToUtc(addDays(today, -daysAgo), time);

  // A month of history for the admin charts.
  const reasons = [
    'Follow-up visit',
    'Recurring headache',
    'Routine check-up',
    'Skin rash',
    'Knee pain',
    'Review of test results',
  ];
  const times = ['10:00', '11:30', '16:30', '18:00'];
  for (let day = 28; day >= 2; day -= 1) {
    const visits = [1, 2, 3, 2, 4, 3, 1][day % 7]!;
    for (let k = 0; k < visits; k += 1) {
      const n = day * 3 + k;
      const status = n % 9 === 0 ? 'CANCELLED' : n % 13 === 0 ? 'NO_SHOW' : 'COMPLETED';
      // Riya's own history is written below, so that it reads as one story.
      appointment(
        1 + (n % 5),
        (n * 5 + k) % 8,
        past(day, times[k]!),
        status,
        reasons[n % reasons.length]!,
      );
    }
  }

  // Riya (patient login) and Dr. Mehta (doctor login).
  const firstVisit = appointment(
    0,
    0,
    past(21, '10:30'),
    'COMPLETED',
    'Palpitations after climbing stairs',
  );
  const skinVisit = appointment(
    0,
    1,
    past(9, '17:00'),
    'COMPLETED',
    'Itchy patches on both elbows',
  );
  const followUp = appointment(
    0,
    0,
    slotIn(0, 2, 2),
    'CONFIRMED',
    'Follow-up after the blood pressure medicine',
  );
  appointment(0, 5, slotIn(5, 4, 4), 'REQUESTED', 'Tired for the last two weeks');
  // Already started, so the doctor can complete it during a demo.
  appointment(
    2,
    0,
    Math.floor(now.getTime() / 1_800_000) * 1_800_000 - 1_800_000,
    'CONFIRMED',
    'Chest tightness when running',
  );
  const request = appointment(
    1,
    0,
    slotIn(0, 1, 1),
    'REQUESTED',
    'High blood pressure reading at home',
  );
  appointment(3, 0, slotIn(0, 1, 4), 'REQUESTED', 'Second opinion on an ECG');
  appointment(4, 0, slotIn(0, 3, 0), 'CONFIRMED', 'Cholesterol review');

  const report = (
    patient: number,
    title: string,
    fileName: string,
    sizeBytes: number,
    daysAgo: number,
  ) => {
    const at = iso(now.getTime() - daysAgo * DAY_MS);
    const value = {
      id: id('rep'),
      patientId: userId(1, patient + 1),
      title,
      fileName,
      contentType: 'application/pdf' as const,
      sizeBytes,
      reportDate: addDays(today, -daysAgo),
      status: 'AVAILABLE' as const,
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    db.reports.push(value);
    return value;
  };
  const blood = report(0, 'Lipid profile', 'lipid-profile.pdf', 248_310, 20);
  report(0, 'ECG', 'ecg-resting.pdf', 512_044, 21);
  const home = report(1, 'Home blood pressure log', 'bp-log.pdf', 96_220, 3);
  db.shares.push(
    { appointmentId: followUp.id, reportId: blood.id, sharedAt: iso(now.getTime() - DAY_MS) },
    { appointmentId: request.id, reportId: home.id, sharedAt: iso(now.getTime() - 2 * 3_600_000) },
  );

  const prescription = (
    visit: StoredAppointment,
    diagnosis: string,
    medicines: DemoDb['prescriptions'][number]['medicines'],
    advice: string,
    followUpDate?: string,
  ) =>
    db.prescriptions.push({
      id: id('rx'),
      appointmentId: visit.id,
      doctorId: visit.doctorId,
      doctorName: visit.doctorName,
      patientId: visit.patientId,
      patientName: visit.patientName,
      diagnosis,
      medicines,
      advice,
      ...(followUpDate ? { followUpDate } : {}),
      status: 'ACTIVE',
      version: 1,
      createdAt: visit.endAt,
      updatedAt: visit.endAt,
    });
  prescription(
    firstVisit,
    'Mild hypertension',
    [
      {
        name: 'Amlodipine',
        dosage: '5 mg',
        frequency: 'Once a day',
        durationDays: 30,
        instructions: 'After breakfast',
      },
    ],
    'Less salt, a 30-minute walk every day, and a home reading twice a week.',
    followUp.startAt.slice(0, 10),
  );
  prescription(
    skinVisit,
    'Atopic eczema',
    [
      {
        name: 'Hydrocortisone cream',
        dosage: '1 %',
        frequency: 'Twice a day',
        durationDays: 7,
        instructions: 'Thin layer on the patches',
      },
      { name: 'Cetirizine', dosage: '10 mg', frequency: 'At night', durationDays: 10 },
    ],
    'Use an unscented moisturiser after bathing.',
  );

  const notify = (
    user: string,
    type: 'APPOINTMENT_STATUS' | 'PRESCRIPTION' | 'REPORT_SHARED' | 'SYSTEM',
    title: string,
    body: string,
    entityType: string,
    entityId: string,
    hoursAgo: number,
    read = false,
  ) =>
    db.notifications.push({
      id: id('ntf'),
      userId: user,
      type,
      title,
      body,
      entityType,
      entityId,
      read,
      createdAt: iso(now.getTime() - hoursAgo * 3_600_000),
    });
  notify(
    DEMO_IDS.patient,
    'APPOINTMENT_STATUS',
    'Appointment confirmed',
    'Dr. Asha Mehta accepted your appointment.',
    'APPOINTMENT',
    followUp.id,
    2,
  );
  notify(
    DEMO_IDS.patient,
    'PRESCRIPTION',
    'New prescription',
    'Dr. Vikram Nair added a prescription.',
    'APPOINTMENT',
    skinVisit.id,
    24 * 9,
    true,
  );
  notify(
    DEMO_IDS.doctor,
    'APPOINTMENT_STATUS',
    'New appointment request',
    'Aman Verma is waiting for your answer.',
    'APPOINTMENT',
    request.id,
    3,
  );
  notify(
    DEMO_IDS.doctor,
    'REPORT_SHARED',
    'Report shared',
    'Aman Verma shared a report for an appointment.',
    'APPOINTMENT',
    request.id,
    2,
  );

  for (const a of db.appointments.slice(-12)) {
    const last = a.statusHistory.at(-1)!;
    db.audit.push({
      id: id('aud'),
      at: last.at,
      actorId: last.byRole === 'DOCTOR' ? a.doctorId : a.patientId,
      actorRole: last.byRole,
      action: `APPOINTMENT_${a.status}`,
      entityType: 'APPOINTMENT',
      entityId: a.id,
      changes: { status: { from: a.statusHistory.at(-2)!.status, to: a.status } },
      requestId: id('req'),
      sourceIp: '203.0.113.10',
    });
  }
  return db;
}
