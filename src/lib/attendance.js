import db, { transaction } from '../db.js';
import { HttpError } from './errors.js';
import { distanceMeters } from './geo.js';
import { getSettingsRow } from './settings.js';
import { jakartaParts, isLate, datesBetween, lastSchoolDays, addDays } from './time.js';
import { notifyAttendance } from './notifications.js';
import { broadcast } from './events.js';
import { logActivity } from './audit.js';

export const STATUSES = ['hadir', 'terlambat', 'izin', 'sakit', 'alpa'];
export const STATUS_LABELS = {
  hadir: 'Hadir',
  terlambat: 'Terlambat',
  izin: 'Izin',
  sakit: 'Sakit',
  alpa: 'Alpa',
  belum: 'Belum absen'
};

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

export function sortClass(value) {
  return String(value || '').toUpperCase();
}

export function getStudents({ kelas = null, search = null, activeOnly = true } = {}) {
  const where = ["u.role = 'siswa'"];
  const params = [];
  if (activeOnly) where.push('u.is_active = 1');
  if (kelas) {
    where.push('u.kelas = ? COLLATE NOCASE');
    params.push(kelas);
  }
  if (search) {
    const term = `%${escapeLike(search)}%`;
    where.push("(u.name LIKE ? ESCAPE '\\' OR u.nis LIKE ? ESCAPE '\\')");
    params.push(term, term);
  }
  return db
    .prepare(`
      SELECT u.id, u.name, u.nis, u.kelas, u.is_active
      FROM users u
      WHERE ${where.join(' AND ')}
      ORDER BY u.kelas COLLATE NOCASE, u.name COLLATE NOCASE
    `)
    .all(...params);
}

export function getStudentByNis(nisValue) {
  return db.prepare("SELECT * FROM users WHERE role = 'siswa' AND nis = ? COLLATE NOCASE").get(nisValue);
}

export function getStudentById(id) {
  return db.prepare("SELECT * FROM users WHERE role = 'siswa' AND id = ?").get(id);
}

export function countStudents({ kelas = null } = {}) {
  if (kelas) {
    return Number(
      db.prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'siswa' AND is_active = 1 AND kelas = ? COLLATE NOCASE").get(kelas).total
    );
  }
  return Number(db.prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'siswa' AND is_active = 1").get().total);
}

export function getClasses() {
  return db
    .prepare(`
      SELECT kelas AS name, COUNT(*) AS total
      FROM users
      WHERE role = 'siswa' AND is_active = 1 AND kelas IS NOT NULL AND TRIM(kelas) <> ''
      GROUP BY kelas
      ORDER BY kelas COLLATE NOCASE
    `)
    .all()
    .map((row) => ({ name: row.name, total: Number(row.total) }));
}

export function dailyRoster({ date, kelas = null, search = null }) {
  const where = ["u.role = 'siswa'", 'u.is_active = 1'];
  const params = [date];
  if (kelas) {
    where.push('u.kelas = ? COLLATE NOCASE');
    params.push(kelas);
  }
  if (search) {
    const term = `%${escapeLike(search)}%`;
    where.push("(u.name LIKE ? ESCAPE '\\' OR u.nis LIKE ? ESCAPE '\\')");
    params.push(term, term);
  }

  const rows = db
    .prepare(`
      SELECT u.id AS user_id, u.name, u.nis, u.kelas,
             a.id AS attendance_id, a.date, a.time, a.status, a.lat, a.lng,
             a.distance, a.accuracy, a.method, a.note, a.created_at AS attendance_created_at
      FROM users u
      LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?
      WHERE ${where.join(' AND ')}
      ORDER BY u.kelas COLLATE NOCASE, u.name COLLATE NOCASE
    `)
    .all(...params);

  return rows.map((row) => ({
    userId: row.user_id,
    name: row.name,
    nis: row.nis,
    kelas: row.kelas,
    date,
    time: row.time || null,
    status: row.status || 'belum',
    lat: row.lat ?? null,
    lng: row.lng ?? null,
    distance: row.distance ?? null,
    accuracy: row.accuracy ?? null,
    method: row.method || null,
    note: row.note || null
  }));
}

export function summarizeRoster(rows) {
  const summary = {
    total: rows.length,
    hadir: 0,
    terlambat: 0,
    izin: 0,
    sakit: 0,
    alpa: 0,
    belum: 0
  };
  for (const row of rows) {
    if (Object.hasOwn(summary, row.status)) summary[row.status] += 1;
  }
  const present = summary.hadir + summary.terlambat;
  summary.recorded = summary.total - summary.belum;
  summary.present = present;
  summary.rate = summary.total ? Math.round((present / summary.total) * 1000) / 10 : 0;
  return summary;
}

export function getAttendance(userId, date) {
  return db.prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(userId, date);
}

export function getHistory(userId, { from, to, limit = 366 } = {}) {
  const params = [userId];
  const where = ['user_id = ?'];
  if (from) {
    where.push('date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('date <= ?');
    params.push(to);
  }
  params.push(limit);
  return db
    .prepare(`
      SELECT * FROM attendance
      WHERE ${where.join(' AND ')}
      ORDER BY date DESC
      LIMIT ?
    `)
    .all(...params)
    .map(serializeAttendance);
}

export function serializeAttendance(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    date: row.date,
    time: row.time || null,
    status: row.status,
    lat: row.lat ?? null,
    lng: row.lng ?? null,
    distance: row.distance ?? null,
    accuracy: row.accuracy ?? null,
    method: row.method,
    note: row.note || null,
    createdAt: row.created_at
  };
}

export function checkIn({ user, lat, lng, accuracy, ip = null }) {
  const settings = getSettingsRow();
  if (settings.latitude === null || settings.longitude === null) {
    throw new HttpError(409, 'Lokasi sekolah belum diatur oleh admin. Hubungi operator sekolah.');
  }

  if (!Number.isFinite(accuracy) || accuracy < 1) {
    throw new HttpError(422, 'Akurasi GPS 0 m tidak wajar. Matikan lokasi simulasi/DevTools dan aktifkan GPS asli sebelum absen.', {
      accuracy
    });
  }

  if (accuracy > settings.max_accuracy_m) {
    throw new HttpError(422, `Akurasi GPS terlalu rendah (${Math.round(accuracy)} m). Coba di area terbuka dan tunggu beberapa detik sebelum absen.`, {
      accuracy,
      maxAccuracy: settings.max_accuracy_m
    });
  }

  const distance = distanceMeters(lat, lng, settings.latitude, settings.longitude);
  if (distance > settings.radius_m) {
    throw new HttpError(
      403,
      `Kamu berada ${Math.round(distance)} m dari sekolah, di luar radius ${settings.radius_m} m.`,
      { distance, radius: settings.radius_m }
    );
  }

  const parts = jakartaParts();
  const existing = getAttendance(user.id, parts.date);
  if (existing) {
    throw new HttpError(409, `Kamu sudah absen hari ini pukul ${String(existing.time || '').slice(0, 5) || '-'} (${STATUS_LABELS[existing.status]}).`, {
      attendance: serializeAttendance(existing)
    });
  }

  const status = isLate(parts.time, settings.start_time) ? 'terlambat' : 'hadir';
  const now = new Date().toISOString();
  let inserted;

  transaction(() => {
    const result = db
      .prepare(`
        INSERT INTO attendance
          (user_id, date, time, status, lat, lng, distance, accuracy, method, note, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'gps', NULL, NULL, ?, ?)
      `)
      .run(user.id, parts.date, parts.time, status, lat, lng, distance, accuracy, now, now);
    inserted = serializeAttendance(db.prepare('SELECT * FROM attendance WHERE id = ?').get(Number(result.lastInsertRowid)));
    notifyAttendance({
      student: user,
      attendance: inserted,
      schoolName: settings.school_name
    });
  });

  broadcast('attendance', { date: parts.date, kelas: user.kelas, status, source: 'gps' });
  logActivity({
    actorId: user.id,
    action: 'checkin',
    detail: `${user.name} absen ${status} pukul ${parts.time} (${Math.round(distance)} m)`,
    ip
  });

  return {
    attendance: inserted,
    distance,
    radius: settings.radius_m,
    status,
    message: status === 'terlambat' ? 'Absen tercatat, tetapi kamu terlambat.' : 'Absen berhasil. Selamat belajar!'
  };
}

export function markAbsence({ student, date, status, note = null, time = null, actor, ip = null, notify = true }) {
  const now = new Date().toISOString();
  const settings = getSettingsRow();
  const existing = getAttendance(student.id, date);
  let record;

  transaction(() => {
    db.prepare(`
      INSERT INTO attendance
        (user_id, date, time, status, lat, lng, distance, accuracy, method, note, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, 'manual', ?, ?, ?, ?)
      ON CONFLICT(user_id, date) DO UPDATE SET
        time = excluded.time,
        status = excluded.status,
        lat = NULL,
        lng = NULL,
        distance = NULL,
        accuracy = NULL,
        method = 'manual',
        note = excluded.note,
        created_by = excluded.created_by,
        updated_at = excluded.updated_at
    `).run(student.id, date, time, status, note, actor.id, now, now);
    record = serializeAttendance(getAttendance(student.id, date));
    if (notify) {
      notifyAttendance({
        student,
        attendance: record,
        schoolName: settings.school_name
      });
    }
  });

  broadcast('attendance', { date, kelas: student.kelas, status, source: 'manual' });
  logActivity({
    actorId: actor.id,
    action: 'manual_attendance',
    detail: `${actor.name} menandai ${student.name} (${date}) sebagai ${status}${time ? ` pukul ${String(time).slice(0, 5)}` : ''}${existing ? ` (sebelumnya ${existing.status})` : ''}.`,
    ip
  });
  return record;
}

export function getDailySeries({ dates, kelas = null }) {
  if (!dates.length) return [];
  const placeholders = dates.map(() => '?').join(',');
  const params = [...dates];
  let classFilter = '';
  if (kelas) {
    classFilter = 'AND u.kelas = ? COLLATE NOCASE';
    params.push(kelas);
  }
  const rows = db
    .prepare(`
      SELECT a.date, a.status, COUNT(*) AS total
      FROM attendance a
      JOIN users u ON u.id = a.user_id
      WHERE u.role = 'siswa' AND u.is_active = 1
        AND a.date IN (${placeholders})
        ${classFilter}
      GROUP BY a.date, a.status
    `)
    .all(...params);

  const totalStudents = countStudents({ kelas });
  const map = new Map(dates.map((date) => [date, { date, hadir: 0, terlambat: 0, izin: 0, sakit: 0, alpa: 0, belum: 0, total: totalStudents }]));

  for (const row of rows) {
    const item = map.get(row.date);
    if (item && Object.hasOwn(item, row.status)) item[row.status] = Number(row.total);
  }

  return dates.map((date) => {
    const item = map.get(date);
    const recorded = item.hadir + item.terlambat + item.izin + item.sakit + item.alpa;
    item.belum = Math.max(0, item.total - recorded);
    item.recorded = recorded;
    item.rate = item.total ? Math.round(((item.hadir + item.terlambat) / item.total) * 1000) / 10 : 0;
    return item;
  });
}

export function getLastSchoolDaySeries({ days = 7, kelas = null, endDate } = {}) {
  const dates = lastSchoolDays(days, endDate);
  return getDailySeries({ dates, kelas });
}

export function getClassBreakdown({ date, kelas = null }) {
  const rows = dailyRoster({ date, kelas });
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.kelas)) groups.set(row.kelas, []);
    groups.get(row.kelas).push(row);
  }
  return [...groups.entries()]
    .map(([name, items]) => ({ kelas: name, ...summarizeRoster(items) }))
    .sort((a, b) => sortClass(a.kelas).localeCompare(sortClass(b.kelas)));
}

export function getRangeStats({ from, to, kelas = null, search = null }) {
  const days = datesBetween(from, to, { weekdaysOnly: true });
  const students = getStudents({ kelas, search });
  if (!days.length) {
    return {
      from,
      to,
      days: [],
      rows: [],
      daily: [],
      summary: { total: 0, hadir: 0, terlambat: 0, izin: 0, sakit: 0, alpa: 0, belum: 0, recorded: 0, present: 0, rate: 0 }
    };
  }

  const daySet = new Set(days);
  const studentIds = new Set(students.map((student) => student.id));
  const params = [from, to];
  let classFilter = '';
  if (kelas) {
    classFilter = 'AND u.kelas = ? COLLATE NOCASE';
    params.push(kelas);
  }
  const attendanceRows = db
    .prepare(`
      SELECT a.user_id, a.date, a.time, a.status
      FROM attendance a
      JOIN users u ON u.id = a.user_id
      WHERE u.role = 'siswa' AND a.date >= ? AND a.date <= ? ${classFilter}
    `)
    .all(...params);

  const perStudent = new Map(students.map((student) => [student.id, {
    userId: student.id,
    name: student.name,
    nis: student.nis,
    kelas: student.kelas,
    hadir: 0,
    terlambat: 0,
    izin: 0,
    sakit: 0,
    alpa: 0,
    belum: 0,
    lastLate: null
  }]));
  const perDay = new Map(days.map((date) => [date, { hadir: 0, terlambat: 0, izin: 0, sakit: 0, alpa: 0 }]));

  for (const row of attendanceRows) {
    if (!studentIds.has(row.user_id) || !daySet.has(row.date)) continue;
    const student = perStudent.get(row.user_id);
    if (!student) continue;
    if (Object.hasOwn(student, row.status)) student[row.status] += 1;
    const day = perDay.get(row.date);
    if (day && Object.hasOwn(day, row.status)) day[row.status] += 1;
    if (row.status === 'terlambat' && (!student.lastLate || row.date > student.lastLate)) {
      student.lastLate = row.date;
    }
  }

  const rows = students.map((student) => {
    const item = perStudent.get(student.id);
    item.belum = Math.max(0, days.length - (item.hadir + item.terlambat + item.izin + item.sakit + item.alpa));
    item.totalDays = days.length;
    item.rate = Math.round(((item.hadir + item.terlambat) / days.length) * 1000) / 10;
    return item;
  });

  const daily = days.map((date) => {
    const day = perDay.get(date);
    const recorded = day.hadir + day.terlambat + day.izin + day.sakit + day.alpa;
    return {
      date,
      ...day,
      total: students.length,
      belum: Math.max(0, students.length - recorded),
      recorded,
      rate: students.length ? Math.round(((day.hadir + day.terlambat) / students.length) * 1000) / 10 : 0
    };
  });

  const summary = {
    total: students.length * days.length,
    hadir: rows.reduce((sum, row) => sum + row.hadir, 0),
    terlambat: rows.reduce((sum, row) => sum + row.terlambat, 0),
    izin: rows.reduce((sum, row) => sum + row.izin, 0),
    sakit: rows.reduce((sum, row) => sum + row.sakit, 0),
    alpa: rows.reduce((sum, row) => sum + row.alpa, 0),
    belum: rows.reduce((sum, row) => sum + row.belum, 0)
  };
  summary.recorded = summary.total - summary.belum;
  summary.present = summary.hadir + summary.terlambat;
  summary.rate = summary.total ? Math.round((summary.present / summary.total) * 1000) / 10 : 0;

  return { from, to, days, rows, daily, summary };
}

export function getPembinaan({ days = 30, threshold = 3, kelas = null } = {}) {
  const endDate = jakartaParts().date;
  const cutoff = addDays(endDate, -days);

  const params = [];
  let classFilter = '';
  if (kelas) {
    classFilter = 'AND u.kelas = ? COLLATE NOCASE';
    params.push(kelas);
  }
  params.push(cutoff, endDate, threshold);

  return db
    .prepare(`
      SELECT u.id AS user_id, u.name, u.nis, u.kelas,
             SUM(CASE WHEN a.status = 'terlambat' THEN 1 ELSE 0 END) AS terlambat,
             SUM(CASE WHEN a.status = 'alpa' THEN 1 ELSE 0 END) AS alpa,
             SUM(CASE WHEN a.status = 'izin' THEN 1 ELSE 0 END) AS izin,
             SUM(CASE WHEN a.status = 'sakit' THEN 1 ELSE 0 END) AS sakit,
             MAX(CASE WHEN a.status = 'terlambat' THEN a.date END) AS last_late
      FROM users u
      JOIN attendance a ON a.user_id = u.id
      WHERE u.role = 'siswa' AND u.is_active = 1
        AND a.date >= ? AND a.date <= ?
        ${classFilter}
      GROUP BY u.id
      HAVING terlambat >= ?
      ORDER BY terlambat DESC, alpa DESC, u.name COLLATE NOCASE
    `)
    .all(...params)
    .map((row) => ({
      userId: row.user_id,
      name: row.name,
      nis: row.nis,
      kelas: row.kelas,
      terlambat: Number(row.terlambat || 0),
      alpa: Number(row.alpa || 0),
      izin: Number(row.izin || 0),
      sakit: Number(row.sakit || 0),
      lastLate: row.last_late || null
    }));
}

export function getTopLate({ days = 30, kelas = null, limit = 5 } = {}) {
  const cutoff = addDays(jakartaParts().date, -days);
  const params = [cutoff];
  let classFilter = '';
  if (kelas) {
    classFilter = 'AND u.kelas = ? COLLATE NOCASE';
    params.push(kelas);
  }
  params.push(limit);
  return db
    .prepare(`
      SELECT u.id AS user_id, u.name, u.nis, u.kelas,
             COUNT(*) AS late_count, MAX(a.date) AS last_late
      FROM attendance a
      JOIN users u ON u.id = a.user_id
      WHERE u.role = 'siswa' AND u.is_active = 1 AND a.status = 'terlambat'
        AND a.date >= ? ${classFilter}
      GROUP BY u.id
      ORDER BY late_count DESC, last_late DESC
      LIMIT ?
    `)
    .all(...params)
    .map((row) => ({
      userId: row.user_id,
      name: row.name,
      nis: row.nis,
      kelas: row.kelas,
      lateCount: Number(row.late_count),
      lastLate: row.last_late
    }));
}

export function getUserCounts() {
  const rows = db
    .prepare(`
      SELECT role, COUNT(*) AS total,
             SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS inactive
      FROM users GROUP BY role
    `)
    .all();
  const out = { siswa: 0, ortu: 0, guru: 0, wali: 0, bk: 0, admin: 0, staff: 0, total: 0, inactive: 0 };
  for (const row of rows) {
    out[row.role] = Number(row.total);
    out.total += Number(row.total);
    out.inactive += Number(row.inactive || 0);
    if (['guru', 'wali', 'bk', 'admin'].includes(row.role)) out.staff += Number(row.total);
  }
  return out;
}

export function getRecentActivity(limit = 8) {
  return db
    .prepare(`
      SELECT al.id, al.action, al.detail, al.created_at, u.name AS actor_name, u.role AS actor_role
      FROM activity_log al
      LEFT JOIN users u ON u.id = al.actor_id
      ORDER BY al.id DESC
      LIMIT ?
    `)
    .all(limit)
    .map((row) => ({
      id: row.id,
      action: row.action,
      detail: row.detail,
      createdAt: row.created_at,
      actorName: row.actor_name || 'Sistem',
      actorRole: row.actor_role || 'sistem'
    }));
}
