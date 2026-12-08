/* =========================================================
   Reports: daily recap, date-range recap, manual marking
   ========================================================= */

import { api } from '../api.js';
import { state } from '../state.js';
import {
  esc,
  icon,
  avatar,
  statusBadge,
  statusLabel,
  formatDate,
  formatTime,
  formatNumber,
  formatPercent,
  dayName,
  todayISO,
  addDaysISO,
  emptyState,
  spinner,
  toast,
  openModal,
  setLoading,
  debounce
} from '../ui.js';
import { pageHeader } from '../layout.js';

const ABSENCE_OPTIONS = [
  { value: 'izin', label: 'Izin', icon: 'file-text' },
  { value: 'sakit', label: 'Sakit', icon: 'heart' },
  { value: 'alpa', label: 'Alpa', icon: 'x-circle' }
];

const PRESENCE_OPTIONS = [
  { value: 'hadir', label: 'Hadir', icon: 'check-circle' },
  { value: 'terlambat', label: 'Terlambat', icon: 'clock' }
];

const PRESENCE_ROLES = ['admin', 'wali'];

function canCorrectPresence() {
  return PRESENCE_ROLES.includes(state.user?.role);
}

function markOptions() {
  return canCorrectPresence() ? [...PRESENCE_OPTIONS, ...ABSENCE_OPTIONS] : ABSENCE_OPTIONS;
}

function safeDate(value, fallback) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : fallback;
}

function recapTiles(items) {
  return items
    .map(
      (item) => `
        <div class="recap-tile">
          <span>${esc(item.label)}</span>
          <strong>${item.value}</strong>
          ${item.note ? `<small class="tiny muted">${esc(item.note)}</small>` : ''}
        </div>
      `
    )
    .join('');
}

function classOptions(classes, selected) {
  return `<option value="">Semua kelas</option>${classes
    .map(
      (item) =>
        `<option value="${esc(item.name)}"${item.name === selected ? ' selected' : ''}>${esc(item.name)} · ${formatNumber(item.total)} siswa</option>`
    )
    .join('')}`;
}

function exportUrl(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, value);
  }
  return `/api/attendance/export.csv?${search.toString()}`;
}

/* =========================================================
   STUDENT DETAIL MODAL (shared with pembinaan)
   ========================================================= */

export async function openStudentDetail({ studentId, from, to, student = null }) {
  const dialog = openModal({
    title: student ? esc(student.name) : 'Detail siswa',
    subtitle: `${esc(formatDate(from, 'medium'))} – ${esc(formatDate(to, 'medium'))}`,
    size: 'modal-lg',
    body: spinner('Memuat riwayat siswa…')
  });

  try {
    const data = await api.get(`/attendance/student/${studentId}`, { query: { from, to } });
    const person = data.student || {};
    const summary = data.summary || {};
    const rows = data.rows || [];
    dialog.body.innerHTML = `
      <div class="row" style="gap:14px;flex-wrap:wrap;margin-bottom:16px">
        ${avatar(person.name || student?.name || 'Siswa', 'siswa', 'avatar-lg')}
        <div class="grow">
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <strong>${esc(person.name || '-')}</strong>
            <span class="badge badge-neutral">${esc(person.kelas || '-')}</span>
            <span class="badge ${person.isActive === false ? 'badge-alpa' : 'badge-hadir'}">${person.isActive === false ? 'Nonaktif' : 'Aktif'}</span>
          </div>
          <div class="small muted" style="margin-top:3px">NIS ${esc(person.nis || '-')} · ${esc(person.email || '')}</div>
        </div>
        <div style="text-align:right">
          <div class="stat-label">Kehadiran</div>
          <strong style="font-size:1.4rem">${formatPercent(summary.rate || 0, 1)}</strong>
        </div>
      </div>

      <div class="recap-summary" style="margin-bottom:16px">
        ${recapTiles([
          { label: 'Hadir', value: formatNumber(summary.hadir || 0), note: 'tepat waktu' },
          { label: 'Terlambat', value: formatNumber(summary.terlambat || 0), note: 'setelah jam masuk' },
          { label: 'Izin', value: formatNumber(summary.izin || 0), note: 'dengan keterangan' },
          { label: 'Sakit', value: formatNumber(summary.sakit || 0), note: 'dengan keterangan' },
          { label: 'Alpa', value: formatNumber(summary.alpa || 0), note: 'tanpa keterangan' },
          { label: 'Hari tercatat', value: formatNumber(summary.total || 0), note: 'catatan' }
        ])}
      </div>

      ${
        rows.length
          ? `<div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th scope="col">Tanggal</th>
                    <th scope="col">Jam</th>
                    <th scope="col">Status</th>
                    <th scope="col">Metode</th>
                    <th scope="col" class="num">Jarak</th>
                    <th scope="col" class="num">Akurasi</th>
                    <th scope="col">Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows
                    .map(
                      (row) => `
                        <tr>
                          <td>
                            <div style="font-weight:600">${esc(formatDate(row.date, 'medium'))}</div>
                            <div class="tiny muted">${esc(dayName(row.date, 'long'))}</div>
                          </td>
                          <td class="col-time">${row.time ? esc(formatTime(row.time)) : '—'}</td>
                          <td>${statusBadge(row.status)}</td>
                          <td class="small">${row.method === 'gps' ? 'GPS' : 'Staf'}</td>
                          <td class="num">${row.distance !== null && row.distance !== undefined ? `${formatNumber(row.distance)} m` : '—'}</td>
                          <td class="num">${row.accuracy !== null && row.accuracy !== undefined ? `±${formatNumber(row.accuracy)} m` : '—'}</td>
                          <td class="small muted" style="max-width:220px">${row.note ? esc(row.note) : '—'}</td>
                        </tr>
                      `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
            <p class="tiny muted" style="margin-top:10px">${icon('shield-check', 12)} Detail teknis (jarak, akurasi, koordinat) hanya untuk staf sekolah.</p>`
          : `<div class="table-empty">${emptyState({ iconName: 'calendar', title: 'Belum ada catatan', text: 'Tidak ada absensi pada rentang tanggal ini.' })}</div>`
      }
    `;
  } catch (error) {
    dialog.body.innerHTML = `<div class="alert alert-danger">${icon('alert-circle', 17)}<span>${esc(
      error.message || 'Gagal memuat detail siswa.'
    )}</span></div>`;
  }

  return dialog;
}

/* =========================================================
   MARK ABSENCE MODAL
   ========================================================= */

function openMarkModal({ userId, name, date, defaultStatus = 'izin', onDone }) {
  const options = markOptions();
  const initialStatus = options.some((option) => option.value === defaultStatus) ? defaultStatus : 'izin';
  const isPresence = (value) => PRESENCE_OPTIONS.some((option) => option.value === value);
  const statusButtons = options
    .map(
      (option) => `
      <button class="role-option ${option.value === initialStatus ? 'is-active' : ''}" type="button"
        role="radio" aria-checked="${option.value === initialStatus}" data-mark-status="${option.value}" style="flex-direction:row;gap:8px;padding:10px 12px">
        ${icon(option.icon, 17)}<span style="font-size:.8rem">${esc(option.label)}</span>
      </button>
    `
    )
    .join('');

  const footer = document.createElement('div');
  footer.className = 'row';
  footer.style.cssText = 'justify-content:flex-end;gap:10px;width:100%';
  footer.innerHTML = `
    <button class="btn btn-ghost" type="button" data-cancel>Batal</button>
    <button class="btn btn-primary" type="button" data-submit>${icon('check', 16)} Simpan status</button>
  `;

  const defaultTime = state.school?.startTime || '06:45';
  const dialog = openModal({
    title: 'Tandai atau koreksi kehadiran',
    subtitle: `${esc(name)} · ${esc(formatDate(date, 'long'))}`,
    body: `
      <form id="mark-form" novalidate>
        <div class="field" style="margin-bottom:16px">
          <span class="label">Status <span class="req">*</span></span>
          <div class="role-picker" style="grid-template-columns:repeat(3,minmax(0,1fr))" role="radiogroup" aria-label="Status kehadiran">
            ${statusButtons}
          </div>
        </div>
        <div class="field" id="mark-time-field" style="margin-bottom:14px;${isPresence(initialStatus) ? '' : 'display:none'}">
          <label for="mark-time">Jam kehadiran <span class="req">*</span></label>
          <input class="input" type="time" id="mark-time" value="${defaultTime}" step="60">
          <span class="hint">Isi jam siswa sebenarnya tiba di sekolah.</span>
        </div>
        <div class="field">
          <label for="mark-note">Catatan <span class="muted tiny">(wajib untuk koreksi hadir/terlambat)</span></label>
          <textarea class="textarea" id="mark-note" maxlength="300" placeholder="Contoh: surat dokter, izin acara keluarga, atau keterangan lain"></textarea>
          <span class="hint">Catatan akan terlihat oleh siswa dan orang tua serta tercatat pada log aktivitas staf.</span>
        </div>
        <div class="alert alert-warning" style="margin-top:14px">
          ${icon('alert-triangle', 17)}
          <span>Status ini akan menggantikan catatan absensi pada tanggal tersebut bila sudah ada. Koreksi Hadir/Terlambat ditandai sebagai catatan staf dan tidak menghapus jejak audit.</span>
        </div>
      </form>
    `,
    footer
  });

  let status = initialStatus;
  const selectedLabel = () => options.find((option) => option.value === status)?.label || status;

  const timeField = dialog.body.querySelector('#mark-time-field');
  const timeInput = dialog.body.querySelector('#mark-time');
  const noteInput = dialog.body.querySelector('#mark-note');

  const syncFields = () => {
    const presence = isPresence(status);
    if (timeField) timeField.style.display = presence ? '' : 'none';
    if (timeInput) timeInput.required = presence;
    if (noteInput) {
      noteInput.placeholder = presence
        ? 'Contoh: lupa absen, sudah berada di sekolah pukul 07.05'
        : 'Contoh: surat dokter, izin acara keluarga, atau keterangan lain';
    }
  };
  syncFields();

  dialog.body.querySelectorAll('[data-mark-status]').forEach((button) => {
    button.addEventListener('click', () => {
      status = button.dataset.markStatus;
      dialog.body.querySelectorAll('[data-mark-status]').forEach((item) => {
        const active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-checked', String(active));
      });
      syncFields();
    });
  });

  footer.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());

  const submit = footer.querySelector('[data-submit]');
  submit.addEventListener('click', async () => {
    const note = noteInput?.value.trim() || '';
    const presence = isPresence(status);
    if (presence && !timeInput?.value) {
      toast('Isi jam kehadiran terlebih dahulu.', { type: 'warning' });
      timeInput?.focus();
      return;
    }
    if (presence && !note) {
      toast('Catatan alasan wajib diisi untuk koreksi hadir/terlambat.', { type: 'warning' });
      noteInput?.focus();
      return;
    }
    setLoading(submit, true, 'Menyimpan…');
    try {
      await api.post('/attendance/mark', {
        userId,
        date,
        status,
        note: note || undefined,
        ...(presence ? { time: timeInput.value } : {})
      });
      toast(`${name} ditandai ${selectedLabel().toLowerCase()} pada ${formatDate(date, 'medium')}.`, {
        type: ['alpa', 'terlambat'].includes(status) ? 'warning' : 'success',
        title: 'Status tersimpan'
      });
      dialog.close();
      if (typeof onDone === 'function') onDone();
    } catch (error) {
      setLoading(submit, false);
      toast(error.message || 'Gagal menyimpan status.', { type: 'error', title: 'Tidak dapat menyimpan' });
    }
  });
}

/* =========================================================
   TABLE RENDERERS
   ========================================================= */

function dailyTable(rows) {
  if (!rows.length) {
    return `<div class="table-empty">${emptyState({
      iconName: 'users',
      title: 'Tidak ada siswa',
      text: 'Tidak ada siswa yang cocok dengan filter ini.'
    })}</div>`;
  }
  return `
    <table class="table">
      <thead>
        <tr>
          <th scope="col">Siswa</th>
          <th scope="col">Kelas</th>
          <th scope="col">Jam</th>
          <th scope="col">Status</th>
          <th scope="col" class="num">Jarak</th>
          <th scope="col" class="num">Akurasi</th>
          <th scope="col">Metode</th>
          <th scope="col" style="text-align:right">Tandai</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
              <tr>
                <td>
                  <div class="cell-person">
                    ${avatar(row.name, 'siswa')}
                    <div>
                      <button class="student-link" type="button" data-student="${row.userId}" data-name="${esc(row.name)}">${esc(row.name)}</button>
                      <div class="sub">NIS ${esc(row.nis || '-')}</div>
                    </div>
                  </div>
                </td>
                <td>${esc(row.kelas || '-')}</td>
                <td class="col-time">${row.time ? esc(formatTime(row.time)) : '<span class="muted">—</span>'}</td>
                <td>${statusBadge(row.status)}</td>
                <td class="num">${row.distance !== null && row.distance !== undefined ? `${formatNumber(row.distance)} m` : '—'}</td>
                <td class="num">${row.accuracy !== null && row.accuracy !== undefined ? `±${formatNumber(row.accuracy)} m` : '—'}</td>
                <td class="small">${row.method === 'gps' ? 'GPS' : row.method === 'manual' ? 'Staf' : '—'}</td>
                <td>
                  <div class="mark-menu">
                    ${
                      canCorrectPresence()
                        ? `<button class="btn btn-sm btn-primary" type="button" data-mark="hadir" data-user="${row.userId}" data-name="${esc(row.name)}" title="Koreksi kehadiran">Hadir</button>`
                        : ''
                    }
                    <button class="btn btn-sm btn-outline" type="button" data-mark="izin" data-user="${row.userId}" data-name="${esc(row.name)}">Izin</button>
                    <button class="btn btn-sm btn-outline" type="button" data-mark="sakit" data-user="${row.userId}" data-name="${esc(row.name)}">Sakit</button>
                    <button class="btn btn-sm btn-ghost" type="button" data-mark="alpa" data-user="${row.userId}" data-name="${esc(row.name)}">Alpa</button>
                  </div>
                </td>
              </tr>
            `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

function rangeTable(rows) {
  if (!rows.length) {
    return `<div class="table-empty">${emptyState({
      iconName: 'users',
      title: 'Tidak ada siswa',
      text: 'Tidak ada siswa yang cocok dengan filter ini.'
    })}</div>`;
  }
  return `
    <table class="table">
      <thead>
        <tr>
          <th scope="col">Siswa</th>
          <th scope="col">Kelas</th>
          <th scope="col" class="num">Hadir</th>
          <th scope="col" class="num">Terlambat</th>
          <th scope="col" class="num">Izin</th>
          <th scope="col" class="num">Sakit</th>
          <th scope="col" class="num">Alpa</th>
          <th scope="col" class="num">Belum</th>
          <th scope="col">Kehadiran</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
              <tr>
                <td>
                  <div class="cell-person">
                    ${avatar(row.name, 'siswa')}
                    <div>
                      <button class="student-link" type="button" data-student="${row.userId}" data-name="${esc(row.name)}">${esc(row.name)}</button>
                      <div class="sub">NIS ${esc(row.nis || '-')} · ${formatNumber(row.totalDays)} hari sekolah</div>
                    </div>
                  </div>
                </td>
                <td>${esc(row.kelas || '-')}</td>
                <td class="num">${formatNumber(row.hadir)}</td>
                <td class="num">${formatNumber(row.terlambat)}</td>
                <td class="num">${formatNumber(row.izin)}</td>
                <td class="num">${formatNumber(row.sakit)}</td>
                <td class="num">${formatNumber(row.alpa)}</td>
                <td class="num">${formatNumber(row.belum)}</td>
                <td>
                  <div class="rate-cell">
                    <div class="progress ${row.rate < 70 ? 'progress-red' : row.rate < 90 ? 'progress-amber' : ''}"><span style="width:${Math.min(100, row.rate)}%"></span></div>
                    <span>${formatPercent(row.rate, 1)}</span>
                  </div>
                </td>
              </tr>
            `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

/* =========================================================
   PAGE
   ========================================================= */

export const reportsPage = {
  title: () => 'Rekap & Laporan',

  async load(ctx) {
    const today = state.server?.date || todayISO();
    const tab = ctx.query.get('tab') === 'rentang' ? 'rentang' : 'harian';
    const kelas = ctx.user.role === 'wali' ? ctx.user.kelas || '' : ctx.query.get('kelas') || '';
    const search = (ctx.query.get('search') || '').trim();

    if (tab === 'rentang') {
      let to = safeDate(ctx.query.get('to'), today);
      let from = safeDate(ctx.query.get('from'), addDaysISO(to, -29));
      if (from > to) {
        const swap = from;
        from = to;
        to = swap;
      }
      const data = await api.get('/attendance/range', { query: { from, to, kelas, search } });
      if (data.server) state.server = data.server;
      return { tab, from, to, kelas, search, data };
    }

    const date = safeDate(ctx.query.get('date'), today);
    const data = await api.get('/attendance/recap', { query: { date, kelas, search } });
    if (data.server) state.server = data.server;
    return { tab, date, kelas, search, data };
  },

  render(ctx, data) {
    const { tab, kelas, search } = data;
    const isWali = ctx.user.role === 'wali';
    const classes = data.data.classes || [];
    const scopeText = isWali ? `Kelas ${kelas || ctx.user.kelas || '-'}` : kelas ? `Kelas ${kelas}` : 'Seluruh sekolah';
    const tabBase = { tab };

    const tabButton = (value, label, iconName) => `
      <a class="btn btn-sm ${tab === value ? 'btn-primary' : 'btn-ghost'}" href="#/app/rekap?tab=${value}">
        ${icon(iconName, 15)} ${label}
      </a>
    `;

    if (tab === 'rentang') {
      const { from, to } = data;
      const range = data.data;
      const summary = range.summary || {};
      const daysCount = (range.days || []).length;
      return `
        ${pageHeader({
          eyebrow: 'Laporan staf',
          title: 'Rekap & Laporan Kehadiran',
          subtitle: `${esc(scopeText)} · ${esc(formatDate(from, 'medium'))} – ${esc(formatDate(to, 'medium'))} · ${formatNumber(daysCount)} hari sekolah`,
          actions: `<a class="btn btn-outline btn-sm" href="${exportUrl({ from, to, kelas, search })}" download>${icon('download', 16)} Unduh CSV</a>
                    <button class="btn btn-ghost btn-sm no-print" type="button" data-print>${icon('printer', 16)} Cetak</button>`
        })}

        <div class="segmented no-print" style="margin-bottom:16px">
          ${tabButton('harian', 'Rekap harian', 'clipboard-check')}
          ${tabButton('rentang', 'Rentang tanggal', 'calendar-days')}
        </div>

        <form class="toolbar no-print" data-range-form>
          <div class="field">
            <label for="range-from">Dari</label>
            <input class="input" type="date" id="range-from" value="${esc(from)}" max="${esc(state.server?.date || todayISO())}">
          </div>
          <div class="field">
            <label for="range-to">Sampai</label>
            <input class="input" type="date" id="range-to" value="${esc(to)}" max="${esc(state.server?.date || todayISO())}">
          </div>
          ${
            isWali
              ? `<div class="field"><label>Kelas</label><input class="input" value="${esc(kelas)}" disabled></div>`
              : `<div class="field"><label for="range-kelas">Kelas</label><select class="select" id="range-kelas">${classOptions(classes, kelas)}</select></div>`
          }
          <div class="field field-wide">
            <label for="range-search">Cari siswa</label>
            <div class="search-box">${icon('search', 16)}<input class="input" type="search" id="range-search" value="${esc(search)}" placeholder="Nama atau NIS…"></div>
          </div>
          <div class="row" style="gap:5px;padding-bottom:1px">
            <button class="btn btn-sm btn-ghost" type="button" data-quick="7">7 hari</button>
            <button class="btn btn-sm btn-ghost" type="button" data-quick="30">30 hari</button>
            <button class="btn btn-sm btn-ghost" type="button" data-quick="90">90 hari</button>
          </div>
          <div class="toolbar-end">
            <button class="btn btn-primary" type="submit">${icon('filter', 16)} Terapkan</button>
          </div>
        </form>

        <div class="recap-summary">
          ${recapTiles([
            { label: 'Hari sekolah', value: formatNumber(daysCount), note: 'Senin–Jumat' },
            { label: 'Hadir', value: formatNumber(summary.hadir || 0), note: 'tepat waktu' },
            { label: 'Terlambat', value: formatNumber(summary.terlambat || 0), note: 'setelah jam masuk' },
            { label: 'Izin', value: formatNumber(summary.izin || 0), note: 'dengan keterangan' },
            { label: 'Sakit', value: formatNumber(summary.sakit || 0), note: 'dengan keterangan' },
            { label: 'Kehadiran', value: formatPercent(summary.rate || 0, 1), note: `${formatNumber(summary.alpa || 0)} alpa` }
          ])}
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <div class="card-title">Rekap per siswa</div>
              <div class="card-sub">${formatNumber(range.rows?.length || 0)} siswa · ${formatNumber(daysCount)} hari sekolah · klik nama untuk detail</div>
            </div>
            <span class="badge badge-brand">${formatPercent(summary.rate || 0, 1)}</span>
          </div>
          <div class="table-wrap" style="margin:14px 0 0;border:0;border-radius:0" data-report-table>
            ${rangeTable(range.rows || [])}
          </div>
        </div>
      `;
    }

    const { date } = data;
    const recap = data.data;
    const summary = recap.summary || {};
    const rows = recap.rows || [];

    return `
      ${pageHeader({
        eyebrow: 'Laporan staf',
        title: 'Rekap & Laporan Kehadiran',
        subtitle: `${esc(scopeText)} · ${esc(dayName(date, 'long'))}, ${esc(formatDate(date, 'long'))} · ${formatNumber(summary.total || 0)} siswa`,
        actions: `<a class="btn btn-outline btn-sm" href="${exportUrl({ date, kelas, search })}" download>${icon('download', 16)} Unduh CSV</a>
                  <button class="btn btn-ghost btn-sm no-print" type="button" data-print>${icon('printer', 16)} Cetak</button>`
      })}

      <div class="segmented no-print" style="margin-bottom:16px">
        ${tabButton('harian', 'Rekap harian', 'clipboard-check')}
        ${tabButton('rentang', 'Rentang tanggal', 'calendar-days')}
      </div>

      <form class="toolbar no-print" data-daily-form>
        <div class="field">
          <label for="daily-date">Tanggal</label>
          <input class="input" type="date" id="daily-date" value="${esc(date)}" max="${esc(state.server?.date || todayISO())}">
        </div>
        ${
          isWali
            ? `<div class="field"><label>Kelas</label><input class="input" value="${esc(kelas)}" disabled></div>`
            : `<div class="field"><label for="daily-kelas">Kelas</label><select class="select" id="daily-kelas">${classOptions(classes, kelas)}</select></div>`
        }
        <div class="field field-wide">
          <label for="daily-search">Cari siswa</label>
          <div class="search-box">${icon('search', 16)}<input class="input" type="search" id="daily-search" value="${esc(search)}" placeholder="Nama atau NIS…"></div>
        </div>
        <div class="row" style="gap:6px;padding-bottom:1px">
          <button class="btn btn-sm btn-ghost" type="button" data-today>Hari ini</button>
        </div>
        <div class="toolbar-end">
          <button class="btn btn-primary" type="submit">${icon('filter', 16)} Terapkan</button>
        </div>
      </form>

      <div class="recap-summary">
        ${recapTiles([
          { label: 'Hadir', value: formatNumber(summary.hadir || 0), note: 'tepat waktu' },
          { label: 'Terlambat', value: formatNumber(summary.terlambat || 0), note: 'setelah jam masuk' },
          { label: 'Izin', value: formatNumber(summary.izin || 0), note: 'dengan keterangan' },
          { label: 'Sakit', value: formatNumber(summary.sakit || 0), note: 'dengan keterangan' },
          { label: 'Alpa', value: formatNumber(summary.alpa || 0), note: 'tanpa keterangan' },
          { label: 'Belum absen', value: formatNumber(summary.belum || 0), note: `${formatPercent(summary.rate || 0, 1)} kehadiran` }
        ])}
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Daftar kehadiran</div>
            <div class="card-sub">${formatNumber(summary.recorded || 0)} dari ${formatNumber(summary.total || 0)} siswa sudah tercatat · klik nama untuk detail</div>
          </div>
          <span class="badge badge-brand">${formatPercent(summary.rate || 0, 1)} hadir</span>
        </div>
        <div class="table-wrap" style="margin:14px 0 0;border:0;border-radius:0" data-report-table>
          ${dailyTable(rows)}
        </div>
      </div>

      <div class="board-note">
        ${icon('shield-check', 15)}
        <span>Gunakan tombol Hadir untuk mengoreksi siswa yang lupa absen, atau Izin/Sakit/Alpa untuk mencatat ketidakhadiran. Koreksi Hadir/Terlambat hanya tersedia untuk admin dan wali kelas, tercatat sebagai catatan staf, dan mengirim notifikasi ke siswa serta orang tua.</span>
      </div>
    `;
  },

  mount(ctx, data) {
    const navigateWith = (params) => {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') search.set(key, value);
      }
      const query = search.toString();
      ctx.navigate(`/app/rekap${query ? `?${query}` : ''}`);
    };

    if (data.tab === 'rentang') {
      const form = document.querySelector('[data-range-form]');
      const fromInput = form?.querySelector('#range-from');
      const toInput = form?.querySelector('#range-to');
      const kelasSelect = form?.querySelector('#range-kelas');
      const searchInput = form?.querySelector('#range-search');

      const apply = (from, to) => {
        if (!from || !to) {
          toast('Isi tanggal awal dan tanggal akhir.', { type: 'warning' });
          return;
        }
        if (from > to) {
          toast('Tanggal awal tidak boleh melebihi tanggal akhir.', { type: 'warning' });
          return;
        }
        navigateWith({
          tab: 'rentang',
          from,
          to,
          kelas: kelasSelect?.value || data.kelas,
          search: searchInput?.value.trim() || ''
        });
      };

      form?.addEventListener('submit', (event) => {
        event.preventDefault();
        apply(fromInput?.value, toInput?.value);
      });

      form?.querySelectorAll('[data-quick]').forEach((button) => {
        button.addEventListener('click', () => {
          const days = Number(button.dataset.quick);
          const to = state.server?.date || todayISO();
          const from = addDaysISO(to, -(days - 1));
          if (fromInput) fromInput.value = from;
          if (toInput) toInput.value = to;
          apply(from, to);
        });
      });
    } else {
      const form = document.querySelector('[data-daily-form]');
      const dateInput = form?.querySelector('#daily-date');
      const kelasSelect = form?.querySelector('#daily-kelas');
      const searchInput = form?.querySelector('#daily-search');

      const apply = () => {
        const date = dateInput?.value || state.server?.date || todayISO();
        if (date > (state.server?.date || todayISO())) {
          toast('Tanggal tidak boleh melebihi hari ini.', { type: 'warning' });
          return;
        }
        navigateWith({ tab: 'harian', date, kelas: kelasSelect?.value || data.kelas, search: searchInput?.value.trim() || '' });
      };

      form?.addEventListener('submit', (event) => {
        event.preventDefault();
        apply();
      });

      form?.querySelector('[data-today]')?.addEventListener('click', () => {
        if (dateInput) dateInput.value = state.server?.date || todayISO();
        if (kelasSelect) kelasSelect.value = '';
        if (searchInput) searchInput.value = '';
        apply();
      });
    }

    document.querySelector('[data-print]')?.addEventListener('click', () => window.print());

    const tableHost = document.querySelector('[data-report-table]');
    const from = data.tab === 'rentang' ? data.from : addDaysISO(data.date, -29);
    const to = data.tab === 'rentang' ? data.to : data.date;

    tableHost?.addEventListener('click', (event) => {
      const studentButton = event.target.closest('[data-student]');
      if (studentButton) {
        openStudentDetail({
          studentId: Number(studentButton.dataset.student),
          student: { name: studentButton.dataset.name },
          from,
          to
        });
        return;
      }

      const markButton = event.target.closest('[data-mark]');
      if (markButton && data.tab !== 'rentang') {
        openMarkModal({
          userId: Number(markButton.dataset.user),
          name: markButton.dataset.name,
          date: data.date,
          defaultStatus: markButton.dataset.mark,
          onDone: () => ctx.refresh()
        });
      }
    });

    let timer = 0;
    this._scheduleRefresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.querySelector('.modal-backdrop') || document.hidden) return;
        ctx.refresh();
      }, 1600);
    };

    return () => window.clearTimeout(timer);
  },

  onEvent(event) {
    if (event?.type === 'attendance' || event?.type === 'settings') {
      if (this._scheduleRefresh) this._scheduleRefresh();
    }
  }
};
