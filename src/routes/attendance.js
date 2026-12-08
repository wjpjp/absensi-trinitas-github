import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import db from '../db.js';
import { config } from '../config.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { authenticate, requireRole, ensureClassAccess } from '../lib/auth.js';
import {
  number,
  dateString,
  integer,
  text,
  oneOf,
  clock,
  clean
} from '../lib/validate.js';
import { validLatitude, validLongitude } from '../lib/geo.js';
import {
  todayJakarta,
  addDays,
  diffDays,
  schoolNow,
  isLate
} from '../lib/time.js';
import { getPublicSettings, getSettingsRow } from '../lib/settings.js';
import {
  checkIn,
  markAbsence,
  dailyRoster,
  summarizeRoster,
  getRangeStats,
  getHistory,
  getStudentById,
  getPembinaan,
  getClasses,
  STATUS_LABELS
} from '../lib/attendance.js';
import { toCsv, sendCsv } from '../lib/csv.js';
import { publicUser } from '../lib/validate.js';
import {
  createAbsenceRequest,
  listAbsenceRequests,
  decideAbsenceRequest,
  countPendingRequests,
  getTodayRequest
} from '../lib/absence.js';

const router = Router();
router.use(authenticate);

const ABSENCE_STATUSES = ['izin', 'sakit', 'alpa'];
const PRESENCE_STATUSES = ['hadir', 'terlambat'];
const PRESENCE_ROLES = ['admin', 'wali'];

const checkinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => config.isTest,
  message: { error: 'Terlalu banyak percobaan absen. Coba lagi beberapa menit lagi.' }
});

function staffKelas(user, requested) {
  if (user.role === 'wali') {
    if (requested) ensureClassAccess(user, requested);
    return user.kelas;
  }
  return requested || null;
}

function rangeParams(req, { defaultDays = 30, maxDays = 120 } = {}) {
  const to = req.query.to ? dateString(req.query.to, 'Tanggal akhir') : todayJakarta();
  const from = req.query.from ? dateString(req.query.from, 'Tanggal awal') : addDays(to, -defaultDays);
  if (from > to) throw new HttpError(400, 'Tanggal awal tidak boleh melebihi tanggal akhir.');
  if (diffDays(from, to) > maxDays) throw new HttpError(400, `Rentang tanggal maksimal ${maxDays} hari.`);
  return { from, to };
}

function historySummary(rows) {
  const summary = { total: rows.length, hadir: 0, terlambat: 0, izin: 0, sakit: 0, alpa: 0 };
  for (const row of rows) {
    if (Object.hasOwn(summary, row.status)) summary[row.status] += 1;
  }
  summary.present = summary.hadir + summary.terlambat;
  summary.rate = summary.total ? Math.round((summary.present / summary.total) * 1000) / 10 : 0;
  return summary;
}

router.post('/checkin', checkinLimiter, requireRole('siswa'), asyncHandler(async (req, res) => {
  const lat = number(req.body?.lat, 'Latitude', { min: -90, max: 90 });
  const lng = number(req.body?.lng, 'Longitude', { min: -180, max: 180 });
  const accuracy = number(req.body?.accuracy, 'Akurasi GPS', { min: 0, max: 10_000 });
  if (!validLatitude(lat) || !validLongitude(lng)) throw new HttpError(400, 'Koordinat GPS tidak valid.');

  const result = checkIn({ user: req.user, lat, lng, accuracy, ip: req.ip });
  res.status(201).json({ ...result, server: schoolNow() });
}));

router.get('/me/today', requireRole('siswa'), asyncHandler(async (req, res) => {
  const date = todayJakarta();
  const row = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(req.user.id, date);
  res.json({
    date,
    attendance: row
      ? {
          date: row.date,
          time: row.time,
          status: row.status,
          distance: row.distance,
          accuracy: row.accuracy,
          method: row.method,
          note: row.note
        }
      : null,
    request: getTodayRequest(req.user.id, date),
    settings: getPublicSettings(),
    server: schoolNow()
  });
}));

router.post('/absence-request', requireRole('siswa'), asyncHandler(async (req, res) => {
  const status = oneOf(req.body?.status, ['izin', 'sakit'], 'Jenis pengajuan');
  const note = text(req.body?.note, 'Alasan', { min: 5, max: 300 });

  let lat = null;
  let lng = null;
  let accuracy = null;
  if (req.body?.lat !== undefined && req.body?.lat !== null && req.body?.lat !== '') {
    lat = number(req.body.lat, 'Latitude', { min: -90, max: 90 });
    if (!validLatitude(lat)) throw new HttpError(400, 'Koordinat GPS tidak valid.');
  }
  if (req.body?.lng !== undefined && req.body?.lng !== null && req.body?.lng !== '') {
    lng = number(req.body.lng, 'Longitude', { min: -180, max: 180 });
    if (!validLongitude(lng)) throw new HttpError(400, 'Koordinat GPS tidak valid.');
  }
  if (req.body?.accuracy !== undefined && req.body?.accuracy !== null && req.body?.accuracy !== '') {
    accuracy = number(req.body.accuracy, 'Akurasi GPS', { min: 0, max: 10_000 });
    if (!(accuracy >= 1)) {
      throw new HttpError(422, 'Akurasi GPS 0 m tidak wajar. Matikan lokasi simulasi/DevTools lalu coba lagi.');
    }
  }

  const result = createAbsenceRequest({
    user: req.user,
    status,
    note,
    lat,
    lng,
    accuracy,
    ip: req.ip
  });
  res.status(201).json({ ...result, server: schoolNow() });
}));

router.get('/absence-requests', requireRole('wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const state = oneOf(req.query.state || 'pending', ['pending', 'confirmed', 'rejected', 'all'], 'Status pengajuan');
  const limit = integer(req.query.limit, 'Limit', { min: 1, max: 200, fallback: 50 });
  const rows = listAbsenceRequests({ user: req.user, state, limit });
  res.json({
    state,
    rows,
    pending: countPendingRequests(req.user),
    server: schoolNow()
  });
}));

router.post('/absence-requests/:id/confirm', requireRole('wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const note = text(req.body?.note, 'Catatan konfirmasi', { required: false, max: 300 });
  const result = decideAbsenceRequest({
    id: Number.parseInt(req.params.id, 10),
    actor: req.user,
    action: 'confirm',
    note,
    ip: req.ip
  });
  res.json({ ...result, server: schoolNow() });
}));

router.post('/absence-requests/:id/reject', requireRole('wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const note = text(req.body?.note, 'Alasan penolakan', { min: 5, max: 300 });
  const result = decideAbsenceRequest({
    id: Number.parseInt(req.params.id, 10),
    actor: req.user,
    action: 'reject',
    note,
    ip: req.ip
  });
  res.json({ ...result, server: schoolNow() });
}));

router.get('/me', requireRole('siswa'), asyncHandler(async (req, res) => {
  const { from, to } = rangeParams(req, { defaultDays: 30, maxDays: 366 });
  const rows = getHistory(req.user.id, { from, to });
  res.json({ from, to, rows, summary: historySummary(rows), server: schoolNow() });
}));

router.get('/child', requireRole('ortu'), asyncHandler(async (req, res) => {
  if (!req.user.child_nis) throw new HttpError(400, 'Akun belum terhubung dengan NIS anak.');
  const child = db
    .prepare("SELECT id, name, nis, kelas, is_active FROM users WHERE role = 'siswa' AND nis = ? COLLATE NOCASE")
    .get(req.user.child_nis);
  if (!child) throw new HttpError(404, 'Data anak tidak ditemukan. Hubungi admin sekolah.');

  const { from, to } = rangeParams(req, { defaultDays: 30, maxDays: 366 });
  const rows = getHistory(child.id, { from, to });
  res.json({
    child: { id: child.id, name: child.name, nis: child.nis, kelas: child.kelas, isActive: Boolean(child.is_active) },
    from,
    to,
    rows,
    summary: historySummary(rows),
    todayRequest: getTodayRequest(child.id, todayJakarta()),
    server: schoolNow()
  });
}));

router.get('/recap', requireRole('guru', 'wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const date = req.query.date ? dateString(req.query.date, 'Tanggal') : todayJakarta();
  const kelas = staffKelas(req.user, clean(req.query.kelas));
  const search = clean(req.query.search) || null;
  const rows = dailyRoster({ date, kelas, search });
  res.json({
    date,
    kelas,
    rows,
    summary: summarizeRoster(rows),
    classes: getClasses(),
    server: schoolNow()
  });
}));

router.get('/range', requireRole('guru', 'wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const { from, to } = rangeParams(req);
  const kelas = staffKelas(req.user, clean(req.query.kelas));
  const search = clean(req.query.search) || null;
  const data = getRangeStats({ from, to, kelas, search });
  res.json({ ...data, kelas, classes: getClasses(), server: schoolNow() });
}));

router.post('/mark', requireRole('guru', 'wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const userId = integer(req.body?.userId, 'Siswa', { min: 1 });
  const date = dateString(req.body?.date, 'Tanggal');
  const status = oneOf(req.body?.status, [...ABSENCE_STATUSES, ...PRESENCE_STATUSES], 'Status');
  const note = text(req.body?.note, 'Catatan', { required: false, max: 300 });
  const student = getStudentById(userId);
  if (!student) throw new HttpError(404, 'Siswa tidak ditemukan.');

  if (req.user.role === 'wali') ensureClassAccess(req.user, student.kelas);

  const isPresence = PRESENCE_STATUSES.includes(status);
  if (isPresence && !PRESENCE_ROLES.includes(req.user.role)) {
    throw new HttpError(403, 'Koreksi kehadiran hanya dapat dilakukan oleh administrator atau wali kelas.');
  }
  if (isPresence && !note) {
    throw new HttpError(400, 'Catatan alasan wajib diisi untuk koreksi hadir/terlambat.');
  }

  let time = null;
  if (isPresence) {
    const arrivalTime = clock(req.body?.time, 'Jam kehadiran');
    const settings = getSettingsRow();
    const late = isLate(arrivalTime, settings.start_time);
    if (status === 'hadir' && late) {
      throw new HttpError(400, `Jam ${arrivalTime} melewati jam masuk ${settings.start_time}. Pilih status Terlambat.`);
    }
    if (status === 'terlambat' && !late) {
      throw new HttpError(400, `Jam ${arrivalTime} masih sebelum jam masuk ${settings.start_time}. Pilih status Hadir.`);
    }
    time = `${arrivalTime}:00`;
  }

  const today = todayJakarta();
  if (date > today) throw new HttpError(400, 'Tidak bisa mengubah kehadiran untuk tanggal yang akan datang.');
  if (diffDays(date, today) > 120) throw new HttpError(400, 'Tanggal maksimal 120 hari ke belakang.');

  const record = markAbsence({ student, date, status, note, time, actor: req.user, ip: req.ip });
  const label = STATUS_LABELS[status] || status;
  res.status(201).json({
    attendance: record,
    message: isPresence
      ? `${student.name} dikonfirmasi ${label.toLowerCase()} pukul ${String(time).slice(0, 5)} pada ${date}.`
      : `${student.name} ditandai ${label.toLowerCase()} pada ${date}.`
  });
}));

router.get('/pembinaan', requireRole('guru', 'wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const days = integer(req.query.days, 'Rentang hari', { min: 7, max: 120, fallback: 30 });
  const threshold = integer(req.query.threshold, 'Ambang keterlambatan', { min: 1, max: 20, fallback: 3 });
  const kelas = staffKelas(req.user, clean(req.query.kelas));
  const rows = getPembinaan({ days, threshold, kelas });
  res.json({ days, threshold, kelas, rows, classes: getClasses(), server: schoolNow() });
}));

router.get('/student/:id', requireRole('guru', 'wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const student = getStudentById(Number.parseInt(req.params.id, 10));
  if (!student) throw new HttpError(404, 'Siswa tidak ditemukan.');
  if (req.user.role === 'wali') ensureClassAccess(req.user, student.kelas);
  const { from, to } = rangeParams(req, { defaultDays: 30, maxDays: 366 });
  const rows = getHistory(student.id, { from, to });
  res.json({
    student: publicUser(student),
    from,
    to,
    rows,
    summary: historySummary(rows)
  });
}));

router.get('/export.csv', requireRole('guru', 'wali', 'bk', 'admin'), asyncHandler(async (req, res) => {
  const kelas = staffKelas(req.user, clean(req.query.kelas));
  const search = clean(req.query.search) || null;
  const hasRange = Boolean(req.query.from || req.query.to);

  if (hasRange) {
    const { from, to } = rangeParams(req);
    const data = getRangeStats({ from, to, kelas, search });
    const content = toCsv(
      [
        { key: 'nis', label: 'NIS' },
        { key: 'name', label: 'Nama' },
        { key: 'kelas', label: 'Kelas' },
        { key: 'totalDays', label: 'Hari Sekolah' },
        { key: 'hadir', label: 'Hadir' },
        { key: 'terlambat', label: 'Terlambat' },
        { key: 'izin', label: 'Izin' },
        { key: 'sakit', label: 'Sakit' },
        { key: 'alpa', label: 'Alpa' },
        { key: 'belum', label: 'Belum Tercatat' },
        { key: 'rate', label: 'Kehadiran (%)' }
      ],
      data.rows
    );
    sendCsv(res, `rekap-absensi-${from}-sd-${to}.csv`, content);
    return;
  }

  const date = req.query.date ? dateString(req.query.date, 'Tanggal') : todayJakarta();
  const rows = dailyRoster({ date, kelas, search });
  const content = toCsv(
    [
      { key: 'date', label: 'Tanggal' },
      { key: 'nis', label: 'NIS' },
      { key: 'name', label: 'Nama' },
      { key: 'kelas', label: 'Kelas' },
      { key: 'time', label: 'Jam' },
      { key: 'status', label: 'Status' },
      { key: 'distance', label: 'Jarak (m)' },
      { key: 'accuracy', label: 'Akurasi (m)' },
      { key: 'method', label: 'Metode' },
      { key: 'note', label: 'Catatan' }
    ],
    rows.map((row) => ({ ...row, time: row.time ? row.time.slice(0, 8) : '' }))
  );
  sendCsv(res, `absensi-${date}.csv`, content);
}));

export default router;
