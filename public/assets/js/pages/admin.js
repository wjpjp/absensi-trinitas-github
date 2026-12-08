/* =========================================================
   Admin: users, school settings, activity log
   ========================================================= */

import { api } from '../api.js';
import { state } from '../state.js';
import {
  esc,
  icon,
  avatar,
  roleLabel,
  formatDate,
  formatDateTime,
  formatNumber,
  timeAgo,
  emptyState,
  toast,
  openModal,
  setLoading,
  setFieldError,
  clearFieldErrors,
  formError,
  debounce,
  copyText,
  downloadText,
  addDaysISO,
  todayISO
} from '../ui.js';
import { pageHeader, statCard } from '../layout.js';

const ALL_ROLES = ['siswa', 'ortu', 'guru', 'wali', 'bk', 'admin'];

function roleBadge(role) {
  const map = {
    siswa: 'badge-info',
    ortu: 'badge-warning',
    guru: 'badge-hadir',
    wali: 'badge-brand',
    bk: 'badge-sakit',
    admin: 'badge-brand'
  };
  return `<span class="badge ${map[role] || 'badge-neutral'}">${esc(roleLabel(role))}</span>`;
}

function generatePassword(prefix = 'Akun') {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digit = () => String(Math.floor(1000 + Math.random() * 9000));
  return `${prefix}#${digit()}${letters[Math.floor(Math.random() * letters.length)]}`;
}

function safeInt(value, fallback, min = 1, max = 9999) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
}

/* =========================================================
   USER FORM MODAL
   ========================================================= */

function openUserModal({ mode = 'create', row = null, classes = [], onDone }) {
  const editing = mode === 'edit' && row;
  const footer = document.createElement('div');
  footer.className = 'row';
  footer.style.cssText = 'justify-content:flex-end;gap:10px;width:100%';
  footer.innerHTML = `
    <button class="btn btn-ghost" type="button" data-cancel>Batal</button>
    <button class="btn btn-primary" type="submit" form="user-form" data-submit>${icon('check', 16)} ${editing ? 'Simpan perubahan' : 'Buat akun'}</button>
  `;

  const dialog = openModal({
    title: editing ? 'Edit akun pengguna' : 'Tambah akun pengguna',
    subtitle: editing ? `${esc(row.name)} · ${esc(row.email)}` : 'Buat akun untuk siswa, orang tua, atau staf sekolah.',
    size: 'modal-lg',
    body: `
      <form id="user-form" novalidate>
        <div class="form-error" role="alert">${icon('alert-circle', 17)}<span class="form-error-text"></span></div>
        <div class="form-grid">
          <div class="field span-2">
            <label for="user-name">Nama lengkap <span class="req">*</span></label>
            <input class="input" type="text" id="user-name" value="${editing ? esc(row.name) : ''}" autocomplete="name" placeholder="Nama lengkap pengguna" required>
          </div>
          <div class="field">
            <label for="user-email">Email <span class="req">*</span></label>
            <input class="input" type="email" id="user-email" value="${editing ? esc(row.email) : ''}" autocomplete="off" placeholder="nama@email.com" required>
          </div>
          <div class="field">
            <label for="user-phone">Nomor telepon</label>
            <input class="input" type="tel" id="user-phone" value="${editing ? esc(row.phone || '') : ''}" placeholder="08xx-xxxx-xxxx">
          </div>
          <div class="field">
            <label for="user-role">Peran <span class="req">*</span></label>
            <select class="select" id="user-role"${editing && row.role === 'admin' && row.id === state.user?.id ? ' disabled' : ''}>
              ${ALL_ROLES.map((role) => `<option value="${role}"${(editing ? row.role : 'siswa') === role ? ' selected' : ''}>${esc(roleLabel(role))}</option>`).join('')}
            </select>
          </div>
          ${
            editing
              ? `<div class="field" style="justify-content:flex-end">
                   <span class="label">Status akun</span>
                   <label class="checkbox" style="min-height:46px;align-items:center">
                     <input type="checkbox" id="user-active" ${row.isActive ? 'checked' : ''}>
                     Aktif (dapat masuk)
                   </label>
                 </div>`
              : `<div class="field">
                   <label for="user-password">Password awal <span class="req">*</span></label>
                   <div class="row" style="gap:6px;flex-wrap:nowrap">
                     <input class="input" type="text" id="user-password" autocomplete="off" placeholder="Minimal 8 karakter" style="flex:1">
                     <button class="btn btn-outline btn-icon" type="button" data-generate title="Buat password otomatis" aria-label="Buat password otomatis">${icon('refresh', 16)}</button>
                   </div>
                 </div>`
          }
          <div class="field span-2 hidden" data-field="siswa">
            <div class="form-grid">
              <div class="field">
                <label for="user-nis">NIS <span class="req">*</span></label>
                <input class="input" type="text" id="user-nis" value="${editing ? esc(row.nis || '') : ''}" placeholder="Nomor induk siswa">
              </div>
              <div class="field">
                <label for="user-kelas">Kelas <span class="req">*</span></label>
                <input class="input" type="text" id="user-kelas" value="${editing ? esc(row.kelas || '') : ''}" list="user-kelas-options" placeholder="Contoh: XII-4">
                <datalist id="user-kelas-options">${classes.map((item) => `<option value="${esc(item.name)}"></option>`).join('')}</datalist>
              </div>
            </div>
          </div>
          <div class="field span-2 hidden" data-field="ortu">
            <label for="user-child-nis">NIS anak <span class="req">*</span></label>
            <input class="input" type="text" id="user-child-nis" value="${editing ? esc(row.childNis || '') : ''}" placeholder="NIS siswa yang sudah terdaftar">
            <span class="hint">Akun orang tua akan tertaut ke siswa dengan NIS tersebut.</span>
          </div>
          <div class="field span-2 hidden" data-field="wali">
            <label for="user-wali-kelas">Kelas yang diampu <span class="req">*</span></label>
            <input class="input" type="text" id="user-wali-kelas" value="${editing && row.role === 'wali' ? esc(row.kelas || '') : ''}" list="user-kelas-options" placeholder="Contoh: XII-4">
          </div>
        </div>
        <p class="hint" style="margin-top:14px">${
          editing
            ? 'Perubahan peran atau penonaktifan akun akan mengakhiri sesi pengguna tersebut. Gunakan tombol Reset password untuk mengganti password.'
            : 'Bagikan email dan password awal kepada pengguna. Mereka dapat mengganti password melalui halaman Akun Saya.'
        }</p>
      </form>
    `,
    footer
  });

  const form = dialog.body.querySelector('#user-form');
  const roleSelect = form.querySelector('#user-role');
  const nameInput = form.querySelector('#user-name');
  const emailInput = form.querySelector('#user-email');
  const phoneInput = form.querySelector('#user-phone');
  const passwordInput = form.querySelector('#user-password');
  const nisInput = form.querySelector('#user-nis');
  const kelasInput = form.querySelector('#user-kelas');
  const childInput = form.querySelector('#user-child-nis');
  const waliKelasInput = form.querySelector('#user-wali-kelas');
  const activeInput = form.querySelector('#user-active');
  const submit = footer.querySelector('[data-submit]');

  const applyRole = () => {
    const role = roleSelect.value;
    form.querySelectorAll('[data-field]').forEach((section) => {
      section.classList.toggle('hidden', section.dataset.field !== role);
    });
  };
  applyRole();
  roleSelect.addEventListener('change', applyRole);

  footer.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
  form.querySelector('[data-generate]')?.addEventListener('click', () => {
    const role = roleSelect.value;
    const prefix = role === 'siswa' ? 'Siswa' : role === 'ortu' ? 'Ortu' : 'Staf';
    passwordInput.value = generatePassword(prefix);
    passwordInput.focus();
    passwordInput.select();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFieldErrors(form);
    const role = roleSelect.value;
    const name = nameInput.value.trim();
    const email = emailInput.value.trim();
    const phone = phoneInput.value.trim();
    const payload = { name, email, phone, role };

    let invalid = false;
    if (name.length < 2) {
      setFieldError(nameInput, 'Nama minimal 2 karakter.');
      invalid = true;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setFieldError(emailInput, 'Format email tidak valid.');
      invalid = true;
    }
    if (role === 'siswa') {
      payload.nis = nisInput.value.trim();
      payload.kelas = kelasInput.value.trim();
      if (!payload.nis) {
        setFieldError(nisInput, 'NIS wajib diisi.');
        invalid = true;
      }
      if (!payload.kelas) {
        setFieldError(kelasInput, 'Kelas wajib diisi.');
        invalid = true;
      }
    }
    if (role === 'ortu') {
      payload.childNis = childInput.value.trim();
      if (!payload.childNis) {
        setFieldError(childInput, 'NIS anak wajib diisi.');
        invalid = true;
      }
    }
    if (role === 'wali') {
      payload.kelas = waliKelasInput.value.trim();
      if (!payload.kelas) {
        setFieldError(waliKelasInput, 'Kelas yang diampu wajib diisi.');
        invalid = true;
      }
    }
    if (!editing) {
      payload.password = passwordInput.value;
      if (!payload.password) {
        setFieldError(passwordInput, 'Password awal wajib diisi.');
        invalid = true;
      } else if (payload.password.length < 8) {
        setFieldError(passwordInput, 'Password minimal 8 karakter.');
        invalid = true;
      } else if (!/[A-Za-z]/.test(payload.password) || !/\d/.test(payload.password)) {
        setFieldError(passwordInput, 'Password harus memuat huruf dan angka.');
        invalid = true;
      }
    } else {
      payload.isActive = activeInput.checked;
    }
    if (invalid) return;

    setLoading(submit, true, 'Menyimpan…');
    try {
      const result = editing
        ? await api.patch(`/admin/users/${row.id}`, payload)
        : await api.post('/admin/users', payload);
      toast(result.message || 'Akun berhasil disimpan.', { type: 'success', title: editing ? 'Perubahan tersimpan' : 'Akun dibuat' });
      dialog.close();
      if (typeof onDone === 'function') onDone();
    } catch (error) {
      formError(form, error.message || 'Gagal menyimpan akun.');
      setLoading(submit, false);
    }
  });

  return dialog;
}

/* =========================================================
   RESET PASSWORD MODAL
   ========================================================= */

function openResetModal({ row, onDone }) {
  const suggested = generatePassword('Baru');
  const footer = document.createElement('div');
  footer.className = 'row';
  footer.style.cssText = 'justify-content:flex-end;gap:10px;width:100%';
  footer.innerHTML = `
    <button class="btn btn-ghost" type="button" data-cancel>Batal</button>
    <button class="btn btn-primary" type="button" data-submit>${icon('key', 16)} Reset password</button>
  `;
  const dialog = openModal({
    title: 'Reset password pengguna',
    subtitle: `${esc(row.name)} · ${esc(row.email)}`,
    body: `
      <div class="alert alert-warning" style="margin-bottom:16px">
        ${icon('alert-triangle', 17)}
        <span>Password lama akan langsung tidak berlaku dan semua sesi pengguna ini akan berakhir.</span>
      </div>
      <div class="field">
        <label for="reset-password">Password baru <span class="req">*</span></label>
        <div class="row" style="gap:6px;flex-wrap:nowrap">
          <input class="input" type="text" id="reset-password" value="${esc(suggested)}" autocomplete="off" style="flex:1">
          <button class="btn btn-outline btn-icon" type="button" data-generate title="Buat password baru" aria-label="Buat password baru">${icon('refresh', 16)}</button>
        </div>
        <span class="hint">Minimal 8 karakter dan memuat huruf serta angka. Salin password sebelum menutup dialog.</span>
      </div>
      <div data-reset-result></div>
    `,
    footer
  });

  const input = dialog.body.querySelector('#reset-password');
  const resultHost = dialog.body.querySelector('[data-reset-result]');
  const submit = footer.querySelector('[data-submit]');
  const cancel = footer.querySelector('[data-cancel]');

  dialog.body.querySelector('[data-generate]').addEventListener('click', () => {
    input.value = generatePassword('Baru');
    input.focus();
    input.select();
  });
  cancel.addEventListener('click', () => dialog.close());

  submit.addEventListener('click', async () => {
    const value = input.value.trim();
    if (value.length < 8 || !/[A-Za-z]/.test(value) || !/\d/.test(value)) {
      toast('Password minimal 8 karakter serta memuat huruf dan angka.', { type: 'warning' });
      input.focus();
      return;
    }
    setLoading(submit, true, 'Mereset…');
    try {
      await api.post(`/admin/users/${row.id}/reset-password`, { newPassword: value });
      submit.style.display = 'none';
      cancel.textContent = 'Tutup';
      resultHost.innerHTML = `
        <div class="alert alert-success" style="margin-top:14px;flex-direction:column;align-items:stretch">
          <div class="row" style="gap:8px">${icon('check-circle', 18)} <strong>Password berhasil direset.</strong></div>
          <div class="copy-code" style="margin-top:10px;justify-content:space-between">
            <span>${esc(value)}</span>
            <button type="button" data-copy>${icon('copy', 14)}</button>
          </div>
          <p class="hint" style="margin-top:8px">Berikan password ini kepada ${esc(row.name)}. Mereka dapat menggantinya lewat halaman Akun Saya.</p>
        </div>
      `;
      resultHost.querySelector('[data-copy]')?.addEventListener('click', () => copyText(value));
      toast('Password pengguna berhasil direset.', { type: 'success' });
      if (typeof onDone === 'function') onDone();
    } catch (error) {
      toast(error.message || 'Gagal mereset password.', { type: 'error' });
      setLoading(submit, false);
    }
  });

  return dialog;
}

/* =========================================================
   IMPORT MODAL
   ========================================================= */

function splitCsvLine(line, delimiter) {
  const out = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character === '"' && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        current += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === delimiter) {
      out.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }
  out.push(current.trim());
  return out;
}

function parseImport(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return { rows: [], error: null };
  const delimiter = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const header = splitCsvLine(lines[0], delimiter).map((cell) => cell.toLowerCase());
  const aliases = {
    name: ['nama', 'name', 'nama lengkap'],
    email: ['email', 'e-mail', 'surel'],
    nis: ['nis', 'nomor induk', 'nomor induk siswa'],
    kelas: ['kelas', 'class'],
    phone: ['telepon', 'phone', 'hp', 'no hp', 'nomor telepon'],
    password: ['password', 'sandi', 'kata sandi']
  };
  const indexOf = (key) => header.findIndex((cell) => aliases[key].includes(cell));
  const hasHeader = indexOf('email') >= 0 && indexOf('name') >= 0;
  const columns = hasHeader
    ? {
        name: indexOf('name'),
        email: indexOf('email'),
        nis: indexOf('nis'),
        kelas: indexOf('kelas'),
        phone: indexOf('phone'),
        password: indexOf('password')
      }
    : { name: 0, email: 1, nis: 2, kelas: 3, phone: 4, password: 5 };

  const rows = [];
  for (const line of hasHeader ? lines.slice(1) : lines) {
    const cells = splitCsvLine(line, delimiter);
    const pick = (index) => (index >= 0 && index < cells.length ? cells[index] : '');
    rows.push({
      name: pick(columns.name),
      email: pick(columns.email),
      nis: pick(columns.nis),
      kelas: pick(columns.kelas),
      phone: pick(columns.phone) || undefined,
      password: pick(columns.password) || undefined
    });
  }
  return { rows, error: null };
}

function openImportModal({ onDone }) {
  const footer = document.createElement('div');
  footer.className = 'row';
  footer.style.cssText = 'justify-content:flex-end;gap:10px;width:100%';
  footer.innerHTML = `
    <button class="btn btn-ghost" type="button" data-cancel>Batal</button>
    <button class="btn btn-primary" type="button" data-submit>${icon('upload', 16)} Impor siswa</button>
  `;

  const dialog = openModal({
    title: 'Impor akun siswa',
    subtitle: 'Tambahkan banyak siswa sekaligus dari data CSV.',
    size: 'modal-lg',
    body: `
      <div class="alert alert-info" style="margin-bottom:16px">
        ${icon('info', 17)}
        <div>
          <strong>Format kolom:</strong> Nama, Email, NIS, Kelas, Telepon (opsional), Password (opsional).
          Boleh dengan baris judul. Pisahkan dengan koma, titik koma, atau tab. Maksimal 150 baris.
        </div>
      </div>
      <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <label class="btn btn-outline btn-sm" style="cursor:pointer">
          ${icon('upload', 15)} Pilih file CSV
          <input type="file" accept=".csv,.txt,text/csv,text/plain" data-file hidden>
        </label>
        <button class="btn btn-sm btn-ghost" type="button" data-sample>${icon('file-text', 15)} Isi contoh</button>
        <span class="hint">Atau tempel data langsung di bawah.</span>
      </div>
      <div class="field">
        <label for="import-text">Data siswa</label>
        <textarea class="textarea" id="import-text" style="min-height:190px;font-family:var(--font-mono);font-size:.8rem"
          placeholder="Nama,Email,NIS,Kelas,Telepon,Password&#10;Lionel Villarreal,lionel@student.trinitas.sch.id,261001,XII-4,08123456789,Siswa#12345"></textarea>
      </div>
      <div class="import-result" data-import-result></div>
    `,
    footer
  });

  const textarea = dialog.body.querySelector('#import-text');
  const fileInput = dialog.body.querySelector('[data-file]');
  const resultHost = dialog.body.querySelector('[data-import-result]');
  const submit = footer.querySelector('[data-submit]');
  const cancel = footer.querySelector('[data-cancel]');
  let imported = false;

  dialog.body.querySelector('[data-sample]').addEventListener('click', () => {
    textarea.value = [
      'Nama,Email,NIS,Kelas,Telepon,Password',
      'Contoh Siswa,contoh.siswa@student.trinitas.sch.id,262001,X-1,081234567890,Siswa#12345',
      'Contoh Siswa Dua,contoh.dua@student.trinitas.sch.id,262002,X-2,081234567891,'
    ].join('\n');
    textarea.focus();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      toast('Ukuran file maksimal 512 KB.', { type: 'warning' });
      fileInput.value = '';
      return;
    }
    try {
      textarea.value = await file.text();
      toast(`File ${file.name} dimuat. Periksa data lalu impor.`, { type: 'info' });
    } catch {
      toast('File tidak dapat dibaca.', { type: 'error' });
    }
  });

  cancel.addEventListener('click', () => {
    dialog.close();
    if (imported && typeof onDone === 'function') onDone();
  });

  submit.addEventListener('click', async () => {
    const parsed = parseImport(textarea.value);
    if (!parsed.rows.length) {
      toast('Tempel atau pilih data siswa terlebih dahulu.', { type: 'warning' });
      textarea.focus();
      return;
    }
    if (parsed.rows.length > 150) {
      toast('Maksimal 150 siswa per sekali impor.', { type: 'warning' });
      return;
    }

    setLoading(submit, true, 'Mengimpor…');
    try {
      const result = await api.post('/admin/users/import', { rows: parsed.rows });
      imported = result.createdCount > 0;
      submit.style.display = 'none';
      cancel.textContent = 'Tutup';

      const created = result.created || [];
      const errors = result.errors || [];
      resultHost.innerHTML = `
        <div class="alert ${created.length ? 'alert-success' : 'alert-danger'}" style="margin-bottom:14px">
          ${icon(created.length ? 'check-circle' : 'alert-circle', 17)}
          <span>${esc(result.message || `${created.length} akun dibuat.`)}</span>
        </div>
        ${
          created.length
            ? `<div class="row-between" style="margin-bottom:8px">
                 <strong class="small">Akun yang dibuat</strong>
                 <button class="btn btn-sm btn-outline" type="button" data-download>${icon('download', 14)} Unduh kredensial</button>
               </div>
               <div class="table-wrap">
                 <table class="table credential-table">
                   <thead><tr><th>Nama</th><th>Email</th><th>NIS</th><th>Password</th></tr></thead>
                   <tbody>
                     ${created
                       .map(
                         (item) => `<tr><td>${esc(item.name)}</td><td>${esc(item.email)}</td><td>${esc(item.nis)}</td><td>${esc(item.password)}</td></tr>`
                       )
                       .join('')}
                   </tbody>
                 </table>
               </div>`
            : ''
        }
        ${
          errors.length
            ? `<div class="alert alert-warning" style="margin-top:14px;flex-direction:column;align-items:stretch">
                 <div class="row" style="gap:8px">${icon('alert-triangle', 17)} <strong>${errors.length} baris gagal</strong></div>
                 <ul style="margin:8px 0 0 18px;font-size:.8rem;line-height:1.6">
                   ${errors.map((item) => `<li>Baris ${item.row}${item.name ? ` (${esc(item.name)})` : ''}: ${esc(item.message)}</li>`).join('')}
                 </ul>
               </div>`
            : ''
        }
      `;

      resultHost.querySelector('[data-download]')?.addEventListener('click', () => {
        const csv = ['Nama,Email,NIS,Kelas,Password']
          .concat(created.map((item) => [item.name, item.email, item.nis, item.kelas, item.password].map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')))
          .join('\n');
        downloadText(`kredensial-siswa-${todayISO()}.csv`, csv, 'text/csv;charset=utf-8');
      });

      toast(result.message || 'Impor selesai.', { type: created.length ? 'success' : 'error' });
    } catch (error) {
      resultHost.innerHTML = `<div class="alert alert-danger" style="margin-top:14px">${icon('alert-circle', 17)}<span>${esc(
        error.message || 'Impor gagal.'
      )}</span></div>`;
      toast(error.message || 'Impor gagal.', { type: 'error' });
      setLoading(submit, false);
    }
  });

  return dialog;
}

/* =========================================================
   USERS PAGE
   ========================================================= */

function paginationBar({ page, pages, total, limit }) {
  if (!total) return '';
  const start = (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);
  let from = Math.max(1, page - 2);
  let to = Math.min(pages, from + 4);
  from = Math.max(1, to - 4);
  const buttons = [];
  for (let number = from; number <= to; number += 1) {
    buttons.push(`<button class="page-btn ${number === page ? 'is-active' : ''}" type="button" data-page="${number}">${number}</button>`);
  }
  return `
    <div class="pagination">
      <span class="pagination-info">Menampilkan ${formatNumber(start)}–${formatNumber(end)} dari ${formatNumber(total)} akun</span>
      <button class="page-btn" type="button" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Halaman sebelumnya">${icon('chevron-left', 14)}</button>
      ${buttons.join('')}
      <button class="page-btn" type="button" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="Halaman berikutnya">${icon('chevron-right', 14)}</button>
    </div>
  `;
}

function userTable(rows, selfId) {
  if (!rows.length) {
    return `<div class="table-empty">${emptyState({
      iconName: 'users',
      title: 'Tidak ada akun',
      text: 'Ubah filter pencarian atau tambahkan akun baru.'
    })}</div>`;
  }
  return `
    <table class="table">
      <thead>
        <tr>
          <th scope="col">Pengguna</th>
          <th scope="col">Peran</th>
          <th scope="col">NIS / Kelas</th>
          <th scope="col">Telepon</th>
          <th scope="col">Status</th>
          <th scope="col">Login terakhir</th>
          <th scope="col" style="text-align:right">Aksi</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (row) => `
              <tr>
                <td>
                  <div class="cell-person">
                    ${avatar(row.name, row.role)}
                    <div>
                      <div class="name">${esc(row.name)}${row.id === selfId ? ' <span class="badge badge-brand" style="font-size:.6rem">Anda</span>' : ''}</div>
                      <div class="sub">${esc(row.email)}</div>
                    </div>
                  </div>
                </td>
                <td>${roleBadge(row.role)}</td>
                <td class="small">
                  ${
                    row.role === 'siswa'
                      ? `${esc(row.nis || '-')}<div class="tiny muted">${esc(row.kelas || '-')}</div>`
                      : row.role === 'ortu'
                        ? `<span class="muted">Anak</span><div class="tiny muted">${esc(row.childNis || '-')}</div>`
                        : row.role === 'wali'
                          ? `<span class="muted">Kelas</span><div class="tiny muted">${esc(row.kelas || '-')}</div>`
                          : '<span class="muted">—</span>'
                  }
                </td>
                <td class="small">${esc(row.phone || '—')}</td>
                <td>${row.isActive ? '<span class="badge badge-hadir"><span class="dot"></span>Aktif</span>' : '<span class="badge badge-alpa"><span class="dot"></span>Nonaktif</span>'}</td>
                <td class="small muted">${row.lastLoginAt ? esc(timeAgo(row.lastLoginAt)) : 'Belum pernah'}</td>
                <td>
                  <div class="table-actions">
                    <button class="btn btn-sm btn-outline" type="button" data-edit="${row.id}" title="Edit akun">${icon('edit', 14)}</button>
                    <button class="btn btn-sm btn-ghost" type="button" data-reset="${row.id}" title="Reset password">${icon('key', 14)}</button>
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

export const usersPage = {
  title: () => 'Manajemen Pengguna',

  async load(ctx) {
    const page = safeInt(ctx.query.get('page'), 1, 1, 999);
    const search = (ctx.query.get('search') || '').trim();
    const role = ctx.query.get('role') || '';
    const status = ctx.query.get('status') || '';
    const kelas = ctx.query.get('kelas') || '';
    const data = await api.get('/admin/users', {
      query: { page, limit: 25, search, role, status, kelas }
    });
    return { data, page, search, role, status, kelas };
  },

  render(ctx, data) {
    const result = data.data;
    const counts = result.counts || {};
    const classes = result.classes || [];
    const rows = result.rows || [];

    return `
      ${pageHeader({
        eyebrow: 'Administrasi',
        title: 'Manajemen Pengguna',
        subtitle: `${formatNumber(result.total)} akun sesuai filter · ${formatNumber(counts.total || 0)} akun terdaftar di sekolah`,
        actions: `<button class="btn btn-outline btn-sm" type="button" data-import>${icon('upload', 16)} Impor siswa</button>
                  <button class="btn btn-primary btn-sm" type="button" data-create>${icon('user-plus', 16)} Tambah akun</button>`
      })}

      <div class="stat-grid" style="margin-bottom:16px">
        ${statCard({ label: 'Siswa', value: formatNumber(counts.siswa || 0), iconName: 'graduation-cap', foot: 'Akun siswa terdaftar' })}
        ${statCard({ label: 'Orang tua', value: formatNumber(counts.ortu || 0), iconName: 'heart', accent: 'amber', foot: 'Tertaut ke NIS anak' })}
        ${statCard({ label: 'Staf sekolah', value: formatNumber(counts.staff || 0), iconName: 'users', accent: 'blue', foot: `${formatNumber(counts.guru || 0)} guru · ${formatNumber(counts.wali || 0)} wali` })}
        ${statCard({ label: 'Nonaktif', value: formatNumber(counts.inactive || 0), iconName: 'user-x', accent: 'red', foot: 'Tidak dapat masuk' })}
      </div>

      <form class="toolbar" data-user-filters>
        <div class="field field-wide">
          <label for="user-search">Cari</label>
          <div class="search-box">${icon('search', 16)}<input class="input" type="search" id="user-search" value="${esc(data.search)}" placeholder="Nama, email, atau NIS…"></div>
        </div>
        <div class="field">
          <label for="filter-role">Peran</label>
          <select class="select" id="filter-role">
            <option value="">Semua peran</option>
            ${ALL_ROLES.map((role) => `<option value="${role}"${data.role === role ? ' selected' : ''}>${esc(roleLabel(role))}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="filter-status">Status</label>
          <select class="select" id="filter-status">
            <option value="">Semua status</option>
            <option value="active"${data.status === 'active' ? ' selected' : ''}>Aktif</option>
            <option value="inactive"${data.status === 'inactive' ? ' selected' : ''}>Nonaktif</option>
          </select>
        </div>
        <div class="field">
          <label for="filter-kelas">Kelas</label>
          <select class="select" id="filter-kelas">
            <option value="">Semua kelas</option>
            ${classes.map((item) => `<option value="${esc(item.name)}"${data.kelas === item.name ? ' selected' : ''}>${esc(item.name)}</option>`).join('')}
          </select>
        </div>
        <div class="toolbar-end">
          <button class="btn btn-primary" type="submit">${icon('filter', 16)} Terapkan</button>
          <a class="btn btn-ghost btn-icon" href="#/app/pengguna" title="Reset filter" aria-label="Reset filter">${icon('rotate-ccw', 16)}</a>
        </div>
      </form>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Daftar akun</div>
            <div class="card-sub">Gunakan tombol edit untuk memperbarui data atau menonaktifkan akun.</div>
          </div>
          <span class="badge badge-neutral">${formatNumber(result.total)} hasil</span>
        </div>
        <div class="table-wrap" style="margin:14px 0 0;border:0;border-radius:0" data-user-table>
          ${userTable(rows, state.user?.id)}
        </div>
        <div class="card-foot">${paginationBar({ page: result.page, pages: result.pages, total: result.total, limit: 25 })}</div>
      </div>

      <div class="board-note">
        ${icon('shield-check', 15)}
        <span>Admin dapat mengelola semua akun, namun tidak dapat menonaktifkan akunnya sendiri atau menghapus admin aktif terakhir.</span>
      </div>
    `;
  },

  mount(ctx, data) {
    const result = data.data;
    const classes = result.classes || [];
    const rows = result.rows || [];
    const form = document.querySelector('[data-user-filters]');
    const tableHost = document.querySelector('[data-user-table]');
    const cardFoot = document.querySelector('.card-foot');

    document.querySelector('[data-create]')?.addEventListener('click', () => {
      openUserModal({ mode: 'create', classes, onDone: () => ctx.refresh() });
    });

    document.querySelector('[data-import]')?.addEventListener('click', () => {
      openImportModal({ onDone: () => ctx.refresh() });
    });

    const navigateWith = (params) => {
      const search = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '' && !(key === 'page' && value === 1)) search.set(key, value);
      });
      const query = search.toString();
      ctx.navigate(`/app/pengguna${query ? `?${query}` : ''}`);
    };

    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      navigateWith({
        search: form.querySelector('#user-search')?.value.trim() || '',
        role: form.querySelector('#filter-role')?.value || '',
        status: form.querySelector('#filter-status')?.value || '',
        kelas: form.querySelector('#filter-kelas')?.value || ''
      });
    });

    tableHost?.addEventListener('click', (event) => {
      const editButton = event.target.closest('[data-edit]');
      if (editButton) {
        const row = rows.find((item) => String(item.id) === editButton.dataset.edit);
        if (row) openUserModal({ mode: 'edit', row, classes, onDone: () => ctx.refresh() });
        return;
      }
      const resetButton = event.target.closest('[data-reset]');
      if (resetButton) {
        const row = rows.find((item) => String(item.id) === resetButton.dataset.reset);
        if (row) openResetModal({ row, onDone: () => ctx.refresh() });
      }
    });

    cardFoot?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-page]');
      if (!button || button.disabled) return;
      const page = Number(button.dataset.page);
      if (!Number.isFinite(page) || page < 1) return;
      navigateWith({ page, search: data.search, role: data.role, status: data.status, kelas: data.kelas });
    });

    return undefined;
  }
};

/* =========================================================
   SCHOOL SETTINGS PAGE
   ========================================================= */

function settingsPreview(settings) {
  const radius = Math.max(20, Math.min(2000, Number(settings.radiusM) || 150));
  const size = Math.round(46 + (Math.min(radius, 600) / 600) * 168);
  const latitude = Number(settings.latitude);
  const longitude = Number(settings.longitude);
  const hasLocation = Number.isFinite(latitude) && Number.isFinite(longitude) && latitude !== 0 && longitude !== 0;
  return `
    <div class="settings-preview">
      <div class="preview-map" style="--preview-size:${size}px">
        ${hasLocation ? `<span class="map-pin">${icon('map-pin', 34)}</span>` : ''}
        <span class="preview-radius"></span>
        <span class="map-coords">${hasLocation ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : 'Lokasi belum diatur'}</span>
        <span class="map-label" style="top:calc(50% + ${Math.round(size / 2) + 10}px)">${esc(settings.schoolName || 'SMA Trinitas Bandung')}</span>
      </div>
      <div class="preview-body">
        <h3>Pratinjau area absensi</h3>
        <div class="preview-list">
          <div class="preview-row"><span>Radius absensi</span><strong>${formatNumber(radius)} m</strong></div>
          <div class="preview-row"><span>Jam masuk</span><strong>${esc(settings.startTime || '06:45')}</strong></div>
          <div class="preview-row"><span>Akurasi GPS maks.</span><strong>±${formatNumber(settings.maxAccuracyM || 120)} m</strong></div>
          <div class="preview-row"><span>Koordinat</span><strong>${hasLocation ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : '—'}</strong></div>
        </div>
        <p class="hint" style="margin-top:12px">Titik di atas adalah ilustrasi. Radius terlalu lebar dapat memperlonggar verifikasi lokasi.</p>
      </div>
    </div>
  `;
}

export const schoolPage = {
  title: () => 'Pengaturan Sekolah',

  async load() {
    const data = await api.get('/admin/settings');
    return { settings: data.settings };
  },

  render(ctx, data) {
    const settings = data.settings;
    return `
      ${pageHeader({
        eyebrow: 'Administrasi',
        title: 'Pengaturan Sekolah',
        subtitle: 'Atur identitas sekolah, titik lokasi GPS, radius absensi, jam masuk, dan batas akurasi.',
        actions: `<a class="btn btn-ghost btn-sm" href="#/papan">${icon('external-link', 16)} Lihat papan publik</a>`
      })}

      <div class="settings-grid">
        <form id="school-form" class="card card-pad" novalidate>
          <div class="form-error" role="alert">${icon('alert-circle', 17)}<span class="form-error-text"></span></div>

          <section class="form-section">
            <div class="form-section-title">Identitas sekolah</div>
            <div class="form-section-sub">Nama dan alamat akan tampil pada halaman publik serta halaman absen.</div>
            <div class="stack" style="gap:14px">
              <div class="field">
                <label for="school-name">Nama sekolah <span class="req">*</span></label>
                <input class="input" type="text" id="school-name" value="${esc(settings.schoolName)}" maxlength="120" required>
              </div>
              <div class="field">
                <label for="school-address">Alamat <span class="req">*</span></label>
                <input class="input" type="text" id="school-address" value="${esc(settings.address)}" maxlength="240" required>
              </div>
            </div>
          </section>

          <section class="form-section">
            <div class="form-section-title">Titik lokasi GPS</div>
            <div class="form-section-sub">Siswa hanya dapat absen di dalam radius dari titik ini. Gunakan koordinat lokasi sekolah yang benar.</div>
            <div class="stack" style="gap:14px">
              <div class="latlng-grid">
                <div class="field">
                  <label for="school-latitude">Latitude <span class="req">*</span></label>
                  <input class="input" type="number" id="school-latitude" value="${esc(settings.latitude)}" step="0.0000001" min="-90" max="90" required>
                </div>
                <div class="field">
                  <label for="school-longitude">Longitude <span class="req">*</span></label>
                  <input class="input" type="number" id="school-longitude" value="${esc(settings.longitude)}" step="0.0000001" min="-180" max="180" required>
                </div>
              </div>
              <div class="row" style="gap:8px;flex-wrap:wrap">
                <button class="btn btn-outline btn-sm" type="button" id="use-my-location">${icon('locate', 15)} Gunakan lokasi saya</button>
                <a class="btn btn-ghost btn-sm" href="https://www.openstreetmap.org/?mlat=${esc(settings.latitude)}&mlon=${esc(settings.longitude)}#map=18/${esc(settings.latitude)}/${esc(settings.longitude)}" target="_blank" rel="noopener noreferrer">${icon('map', 15)} Buka peta</a>
              </div>
              <p class="hint">Tombol lokasi saya memakai GPS perangkat admin. Pastikan Anda berada di area sekolah saat mengambil titik.</p>
            </div>
          </section>

          <section class="form-section">
            <div class="form-section-title">Radius, jam, dan akurasi</div>
            <div class="form-section-sub">Atur seberapa ketat verifikasi lokasi dan kapan siswa dianggap terlambat.</div>
            <div class="stack" style="gap:16px">
              <div class="field">
                <label for="school-radius">Radius absensi <span class="range-value" id="radius-value">${formatNumber(settings.radiusM)} m</span></label>
                <input class="range" type="range" id="school-radius" min="20" max="600" step="10" value="${esc(settings.radiusM)}">
                <span class="hint">Disarankan 100–250 m agar mencakup area sekolah tanpa menjangkau jalan di luar pagar.</span>
              </div>
              <div class="time-grid">
                <div class="field">
                  <label for="school-start">Jam masuk <span class="req">*</span></label>
                  <input class="input" type="time" id="school-start" value="${esc(settings.startTime)}" required>
                </div>
                <div class="field">
                  <label for="school-accuracy">Akurasi GPS maksimal (m) <span class="req">*</span></label>
                  <input class="input" type="number" id="school-accuracy" value="${esc(settings.maxAccuracyM)}" min="10" max="1000" step="5" required>
                </div>
              </div>
            </div>
          </section>

          <div class="row-between" style="border-top:1px solid var(--line);padding-top:18px">
            <span class="hint">Terakhir diperbarui ${esc(settings.updatedAt ? formatDateTime(settings.updatedAt) : '—')}</span>
            <button class="btn btn-primary" type="submit" id="school-submit">${icon('check', 16)} Simpan pengaturan</button>
          </div>
        </form>

        <div data-settings-preview>${settingsPreview(settings)}</div>
      </div>

      <div class="alert alert-warning" style="margin-top:18px">
        ${icon('alert-triangle', 18)}
        <div>
          <strong>Perubahan langsung berlaku.</strong> Setelah disimpan, seluruh perangkat akan memakai titik, radius, jam masuk, dan batas akurasi baru pada absensi berikutnya. Uji terlebih dahulu dengan akun siswa di area sekolah.
        </div>
      </div>
    `;
  },

  mount(ctx, data) {
    const form = document.querySelector('#school-form');
    if (!form) return undefined;
    const settings = data.settings;
    const nameInput = form.querySelector('#school-name');
    const addressInput = form.querySelector('#school-address');
    const latitudeInput = form.querySelector('#school-latitude');
    const longitudeInput = form.querySelector('#school-longitude');
    const radiusInput = form.querySelector('#school-radius');
    const radiusValue = form.querySelector('#radius-value');
    const startInput = form.querySelector('#school-start');
    const accuracyInput = form.querySelector('#school-accuracy');
    const submit = form.querySelector('#school-submit');
    const previewHost = document.querySelector('[data-settings-preview]');

    const currentValues = () => ({
      schoolName: nameInput.value.trim() || 'SMA Trinitas Bandung',
      address: addressInput.value.trim(),
      latitude: Number(latitudeInput.value),
      longitude: Number(longitudeInput.value),
      radiusM: Number(radiusInput.value),
      startTime: startInput.value,
      maxAccuracyM: Number(accuracyInput.value)
    });

    const updatePreview = () => {
      const values = currentValues();
      if (radiusValue) radiusValue.textContent = `${formatNumber(values.radiusM)} m`;
      if (previewHost) previewHost.innerHTML = settingsPreview(values);
    };

    ['input', 'change'].forEach((eventName) => {
      form.addEventListener(eventName, updatePreview);
    });

    form.querySelector('#use-my-location')?.addEventListener('click', () => {
      if (!('geolocation' in navigator)) {
        toast('Browser ini tidak mendukung GPS.', { type: 'error' });
        return;
      }
      const button = form.querySelector('#use-my-location');
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      navigator.geolocation.getCurrentPosition(
        (position) => {
          latitudeInput.value = position.coords.latitude.toFixed(7);
          longitudeInput.value = position.coords.longitude.toFixed(7);
          updatePreview();
          toast(`Lokasi diambil (akurasi ±${Math.round(position.coords.accuracy)} m). Periksa koordinat sebelum menyimpan.`, {
            type: 'success',
            title: 'Lokasi terdeteksi'
          });
          button.disabled = false;
          button.removeAttribute('aria-busy');
        },
        (error) => {
          const message =
            error.code === error.PERMISSION_DENIED
              ? 'Izin lokasi ditolak. Aktifkan izin lokasi pada browser.'
              : 'Lokasi tidak tersedia. Coba di area terbuka atau isi koordinat manual.';
          toast(message, { type: 'error' });
          button.disabled = false;
          button.removeAttribute('aria-busy');
        },
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 1000 }
      );
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearFieldErrors(form);
      const values = currentValues();

      if (values.schoolName.length < 2) {
        setFieldError(nameInput, 'Nama sekolah minimal 2 karakter.');
        return;
      }
      if (values.address.length < 3) {
        setFieldError(addressInput, 'Alamat minimal 3 karakter.');
        return;
      }
      if (!Number.isFinite(values.latitude) || values.latitude < -90 || values.latitude > 90) {
        setFieldError(latitudeInput, 'Latitude harus antara -90 dan 90.');
        return;
      }
      if (!Number.isFinite(values.longitude) || values.longitude < -180 || values.longitude > 180) {
        setFieldError(longitudeInput, 'Longitude harus antara -180 dan 180.');
        return;
      }
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(values.startTime)) {
        setFieldError(startInput, 'Jam masuk tidak valid.');
        return;
      }

      setLoading(submit, true, 'Menyimpan…');
      try {
        const result = await api.put('/admin/settings', values);
        const saved = result.settings;
        state.school = {
          name: saved.schoolName,
          address: saved.address,
          latitude: saved.latitude,
          longitude: saved.longitude,
          radiusM: saved.radiusM,
          startTime: saved.startTime,
          maxAccuracyM: saved.maxAccuracyM
        };
        toast(result.message || 'Pengaturan sekolah disimpan.', { type: 'success', title: 'Tersimpan' });
        ctx.refresh();
      } catch (error) {
        formError(form, error.message || 'Gagal menyimpan pengaturan.');
        toast(error.message || 'Gagal menyimpan pengaturan.', { type: 'error' });
        setLoading(submit, false);
      }
    });

    return undefined;
  }
};

/* =========================================================
   ACTIVITY LOG PAGE
   ========================================================= */

const ACTION_ICONS = {
  login: 'log-in',
  logout: 'log-out',
  register: 'user-plus',
  checkin: 'map-pin',
  manual_attendance: 'clipboard-check',
  settings_update: 'settings',
  user_create: 'user-plus',
  user_update: 'edit',
  user_import: 'upload',
  password_reset: 'key',
  password_change: 'key',
  profile_update: 'user',
  backup: 'database'
};

function activityItem(row) {
  const iconName = ACTION_ICONS[row.action] || 'activity';
  return `
    <div class="activity-item">
      <span class="activity-dot">${icon(iconName, 15)}</span>
      <div class="activity-body">
        <div>${esc(row.detail || row.action)}</div>
        <div class="activity-meta">
          <span>${icon('user', 11)} ${esc(row.actorName || 'Sistem')} · ${esc(roleLabel(row.actorRole))}</span>
          <span title="${esc(formatDateTime(row.createdAt))}">${icon('clock', 11)} ${esc(timeAgo(row.createdAt))}</span>
          ${row.ip ? `<span class="mono">${esc(row.ip)}</span>` : ''}
        </div>
      </div>
    </div>
  `;
}

export const activityPage = {
  title: () => 'Log Aktivitas',

  async load(ctx) {
    const limit = safeInt(ctx.query.get('limit'), 100, 1, 200);
    const data = await api.get('/admin/activity', { query: { limit } });
    return { rows: data.rows || [], limit };
  },

  render(ctx, data) {
    const rows = data.rows || [];
    return `
      ${pageHeader({
        eyebrow: 'Administrasi',
        title: 'Log Aktivitas',
        subtitle: 'Jejak audit absensi, perubahan akun, dan pengaturan sekolah.',
        actions: `<a class="btn btn-outline btn-sm" href="/api/admin/backup" download>${icon('database', 16)} Unduh backup database</a>
                  <button class="btn btn-ghost btn-sm" type="button" data-refresh>${icon('refresh', 16)} Muat ulang</button>`
      })}

      <div class="alert alert-info" style="margin-bottom:16px">
        ${icon('shield-check', 17)}
        <div>Setiap absensi manual, perubahan pengguna, reset password, dan perubahan pengaturan dicatat lengkap dengan waktu dan alamat IP staf yang melakukan tindakan.</div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">Aktivitas terbaru</div>
            <div class="card-sub">${formatNumber(rows.length)} catatan terakhir</div>
          </div>
          <select class="select" id="activity-limit" style="max-width:180px">
            ${[50, 100, 200].map((value) => `<option value="${value}"${value === data.limit ? ' selected' : ''}>Tampilkan ${value}</option>`).join('')}
          </select>
        </div>
        ${
          rows.length
            ? `<div class="activity-list" style="margin-top:10px">${rows.map(activityItem).join('')}</div>`
            : `<div class="table-empty">${emptyState({ iconName: 'activity', title: 'Belum ada aktivitas', text: 'Aktivitas pengguna akan tercatat di sini.' })}</div>`
        }
      </div>
    `;
  },

  mount(ctx) {
    document.querySelector('[data-refresh]')?.addEventListener('click', () => ctx.refresh());
    document.querySelector('#activity-limit')?.addEventListener('change', (event) => {
      const limit = event.target.value;
      ctx.navigate(`/app/aktivitas?limit=${encodeURIComponent(limit)}`);
    });
    return undefined;
  }
};
