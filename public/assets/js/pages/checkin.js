/* =========================================================
   GPS check-in
   ========================================================= */

import { api } from '../api.js';
import { state } from '../state.js';
import {
  esc,
  icon,
  statusBadge,
  statusLabel,
  formatDate,
  formatTime,
  formatDateTime,
  formatNumber,
  toast,
  setLoading,
  openModal
} from '../ui.js';
import { pageHeader } from '../layout.js';

function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6_371_008.8;
  const rad = (value) => (value * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function resultPanel(record, settings) {
  const status = record.status;
  const warning = status === 'terlambat' || status === 'alpa';
  const info = status === 'izin' || status === 'sakit';
  const iconName = status === 'terlambat' ? 'clock' : status === 'alpa' ? 'x-circle' : info ? 'file-text' : 'check-circle';
  const headline =
    status === 'terlambat'
      ? 'Absensi tercatat, tetapi terlambat.'
      : status === 'hadir'
        ? 'Absensi berhasil!'
        : `Tercatat sebagai ${statusLabel(status).toLowerCase()}.`;
  const message =
    status === 'hadir'
      ? 'Kamu tercatat hadir tepat waktu. Notifikasi sudah dikirim ke orang tua.'
      : status === 'terlambat'
        ? 'Absensi sudah tercatat. Datang lebih awal besok, ya. Notifikasi keterlambatan sudah dikirim ke orang tua.'
        : 'Catatan ini dibuat oleh staf sekolah. Hubungi wali kelas bila ada kekeliruan.';

  return `
    <div class="result-panel">
      <div class="result-icon ${warning ? 'is-warning' : info ? 'is-danger' : ''}">${icon(iconName, 34)}</div>
      <h2>${esc(headline)}</h2>
      <p>${esc(message)}</p>
      <div class="result-details">
        <div><span>Tanggal</span><strong>${esc(formatDate(record.date, 'medium'))}</strong></div>
        <div><span>Waktu</span><strong>${record.time ? esc(formatTime(record.time)) : '—'}</strong></div>
        <div><span>Status</span><strong>${esc(statusLabel(status))}</strong></div>
        <div><span>Jarak</span><strong>${record.distance !== null && record.distance !== undefined ? `${formatNumber(record.distance)} m` : '—'}</strong></div>
        <div><span>Akurasi GPS</span><strong>${record.accuracy !== null && record.accuracy !== undefined ? `±${formatNumber(record.accuracy)} m` : '—'}</strong></div>
        ${
          record.lat !== null && record.lat !== undefined && record.lng !== null && record.lng !== undefined
            ? `<div><span>Koordinat</span><strong>${esc(`${Number(record.lat).toFixed(5)}, ${Number(record.lng).toFixed(5)}`)}</strong></div>`
            : ''
        }
        <div><span>Metode</span><strong>${record.method === 'gps' ? 'GPS sekolah' : 'Dicatat staf'}</strong></div>
      </div>
      <div class="row" style="justify-content:center;margin-top:20px;flex-wrap:wrap">
        <a class="btn btn-outline" href="#/app/riwayat">${icon('clipboard-list', 16)} Riwayat absensi</a>
        <a class="btn btn-ghost" href="#/papan">${icon('activity', 16)} Papan kehadiran</a>
      </div>
      <p class="tiny muted" style="margin-top:16px">${icon('shield-check', 13)} Sekolah: ${esc(settings?.name || 'SMA Trinitas Bandung')} · Jam masuk ${esc(settings?.startTime || '07.15')}</p>
    </div>
  `;
}

function pendingPanel(request, settings) {
  const label = statusLabel(request.status);
  return `
    <div class="result-panel">
      <div class="result-icon is-warning">${icon('file-text', 30)}</div>
      <h2>Pengajuan ${esc(label.toLowerCase())} menunggu konfirmasi</h2>
      <p>Wali kelas dan guru BK sudah menerima notifikasi. Mereka akan menghubungi kamu dan orang tua lewat WhatsApp untuk mengonfirmasi ketidakhadiran.</p>
      <div class="result-details">
        <div><span>Tanggal</span><strong>${esc(formatDate(request.date, 'medium'))}</strong></div>
        <div><span>Jenis</span><strong>${esc(label)}</strong></div>
        <div><span>Diajukan</span><strong>${esc(formatDateTime(request.createdAt))}</strong></div>
        <div><span>Status</span><strong>Menunggu konfirmasi</strong></div>
        <div><span>Jarak</span><strong>${request.distance !== null && request.distance !== undefined ? `${formatNumber(request.distance)} m` : '—'}</strong></div>
        <div><span>Akurasi GPS</span><strong>${request.accuracy !== null && request.accuracy !== undefined ? `±${formatNumber(request.accuracy)} m` : '—'}</strong></div>
        ${
          request.lat !== null && request.lat !== undefined && request.lng !== null && request.lng !== undefined
            ? `<div><span>Koordinat</span><strong>${esc(`${Number(request.lat).toFixed(5)}, ${Number(request.lng).toFixed(5)}`)}</strong></div>`
            : ''
        }
      </div>
      <div class="alert alert-info" style="margin-top:16px;text-align:left">
        ${icon('info', 18)}
        <div><strong>Alasan:</strong> ${esc(request.note)}</div>
      </div>
      <div class="row" style="justify-content:center;margin-top:16px;flex-wrap:wrap">
        <a class="btn btn-primary" href="#/app/notifikasi">${icon('bell', 16)} Lihat notifikasi</a>
        <a class="btn btn-ghost" href="#/app/riwayat">${icon('clipboard-list', 16)} Riwayat absensi</a>
      </div>
      <p class="tiny muted" style="margin-top:16px">${icon('shield-check', 13)} Sekolah: ${esc(settings?.name || 'SMA Trinitas Bandung')} · Jam masuk ${esc(settings?.startTime || '07.15')}</p>
    </div>
  `;
}

function rejectedNotice(request) {
  const label = statusLabel(request.status);
  return `
    <div class="alert alert-warning" style="margin-bottom:16px">
      ${icon('x-circle', 18)}
      <div>
        <strong>Pengajuan ${esc(label.toLowerCase())} tanggal ${esc(formatDate(request.date, 'long'))} ditolak.</strong>
        ${request.decisionNote ? `<div style="margin-top:4px">Alasan: ${esc(request.decisionNote)}</div>` : ''}
        <div style="margin-top:4px">Hubungi wali kelas bila kamu tetap berhalangan hadir, atau lakukan absensi GPS jika sudah berada di sekolah.</div>
      </div>
    </div>
  `;
}

function absenceModal(ctx, { status, position, distance, settings, date }) {
  const label = statusLabel(status);
  const footer = document.createElement('div');
  footer.className = 'row';
  footer.style.cssText = 'justify-content:flex-end;gap:10px;width:100%';
  footer.innerHTML = `
    <button class="btn btn-ghost" type="button" data-cancel>Batal</button>
    <button class="btn btn-primary" type="button" data-submit>${icon('send', 16)} Kirim pengajuan</button>
  `;

  const accuracy = position ? Math.round(position.accuracy) : null;
  const dialog = openModal({
    title: `Ajukan ${label.toLowerCase()}`,
    subtitle: `${esc(formatDate(date, 'long'))} · ${esc(settings.name)}`,
    body: `
      <div class="alert alert-info" style="margin-bottom:14px">
        ${icon('message', 18)}
        <div>
          Pengajuan ini dikirim ke <strong>wali kelas dan guru BK</strong>. Mereka akan menghubungi kamu dan orang tua lewat WhatsApp untuk mengonfirmasi ketidakhadiran.
        </div>
      </div>
      ${
        position
          ? `<div class="result-details" style="margin-bottom:14px">
               <div><span>Lokasi terdeteksi</span><strong>${esc(
                 `${Number(position.latitude).toFixed(5)}, ${Number(position.longitude).toFixed(5)}`
               )}</strong></div>
               <div><span>Jarak dari sekolah</span><strong>${distance !== null && distance !== undefined ? `${formatNumber(distance)} m` : '—'}</strong></div>
               <div><span>Akurasi GPS</span><strong>${accuracy !== null ? `±${formatNumber(accuracy)} m` : '—'}</strong></div>
             </div>`
          : `<div class="alert alert-warning" style="margin-bottom:14px">${icon('alert-triangle', 18)}<div>Lokasi GPS tidak tersedia. Pengajuan tetap dapat dikirim, tetapi verifikasi lokasi dilakukan manual oleh wali kelas/BK.</div></div>`
      }
      <div class="field">
        <label for="absence-note">Alasan ${esc(label.toLowerCase())} <span class="req">*</span></label>
        <textarea class="textarea" id="absence-note" rows="3" maxlength="300" placeholder="${
          status === 'izin'
            ? 'Contoh: ada acara keluarga di luar kota, surat izin menyusul.'
            : 'Contoh: demam sejak pagi dan orang tua menyarankan istirahat di rumah.'
        }"></textarea>
        <span class="field-error" data-error-for="absence-note"></span>
      </div>
    `,
    footer
  });

  const note = dialog.body.querySelector('#absence-note');
  const errorEl = dialog.body.querySelector('[data-error-for="absence-note"]');
  const submit = footer.querySelector('[data-submit]');
  footer.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());

  submit.addEventListener('click', async () => {
    const value = note.value.trim();
    errorEl.textContent = '';
    note.removeAttribute('aria-invalid');
    if (value.length < 5) {
      errorEl.textContent = 'Alasan minimal 5 karakter.';
      note.setAttribute('aria-invalid', 'true');
      note.focus();
      return;
    }

    submit.disabled = true;
    setLoading(submit, true, 'Mengirim…');
    try {
      const payload = { status, note: value };
      if (position) {
        payload.lat = position.latitude;
        payload.lng = position.longitude;
        payload.accuracy = Math.round(position.accuracy);
      }
      const result = await api.post('/attendance/absence-request', payload);
      if (result.server) state.server = result.server;
      toast(result.message || 'Pengajuan terkirim.', {
        type: 'success',
        title: `Pengajuan ${label.toLowerCase()} terkirim`
      });
      dialog.close();
      ctx.refresh();
    } catch (error) {
      submit.disabled = false;
      setLoading(submit, false);
      toast(error.message || 'Gagal mengirim pengajuan.', { type: 'error' });
    }
  });
}

function locationCard(settings) {
  return `
    <div class="location-card">
      <div class="map-art" aria-hidden="true">
        <span class="map-pin">${icon('map-pin', 38)}</span>
        <span class="map-label">${esc(settings?.name || 'SMA Trinitas Bandung')}</span>
        <span class="map-coords">${Number(settings?.latitude || 0).toFixed(5)}, ${Number(settings?.longitude || 0).toFixed(5)}</span>
      </div>
      <div class="location-info">
        <h3>${esc(settings?.name || 'SMA Trinitas Bandung')}</h3>
        <p>${esc(settings?.address || 'Alamat sekolah belum diatur.')}</p>
        <div class="location-meta">
          <span>${icon('crosshair', 14)} Radius ${formatNumber(settings?.radiusM || 0)} m</span>
          <span>${icon('clock', 14)} Masuk ${esc(settings?.startTime || '07.15')}</span>
          <span>${icon('shield-check', 14)} Akurasi maks ${formatNumber(settings?.maxAccuracyM || 0)} m</span>
        </div>
      </div>
    </div>
  `;
}

function tipsCard() {
  return `
    <div class="card card-pad">
      <div class="card-title" style="margin-bottom:10px">Agar absensi lancar</div>
      <div class="stack-sm" style="gap:11px">
        <div class="row" style="align-items:flex-start;gap:10px">
          <span class="quick-action-icon" style="width:32px;height:32px">${icon('crosshair', 15)}</span>
          <p class="small muted" style="line-height:1.5;margin:0">Aktifkan GPS dan izinkan browser membaca lokasi. Di luar localhost, browser mewajibkan HTTPS.</p>
        </div>
        <div class="row" style="align-items:flex-start;gap:10px">
          <span class="quick-action-icon" style="width:32px;height:32px">${icon('sun', 15)}</span>
          <p class="small muted" style="line-height:1.5;margin:0">Berdirilah di area terbuka dan tunggu beberapa detik sampai akurasi GPS membaik.</p>
        </div>
        <div class="row" style="align-items:flex-start;gap:10px">
          <span class="quick-action-icon" style="width:32px;height:32px">${icon('smartphone', 15)}</span>
          <p class="small muted" style="line-height:1.5;margin:0">Matikan aplikasi lokasi palsu atau VPN. Sistem menolak absensi di luar area sekolah.</p>
        </div>
      </div>
    </div>
  `;
}

export const checkinPage = {
  title: () => 'Absen GPS',

  async load() {
    const today = await api.get('/attendance/me/today');
    state.server = today.server;
    state.school = today.settings;
    return { today };
  },

  render(ctx, data) {
    const { today } = data;
    const settings = today.settings;
    const record = today.attendance;
    const request = today.request;
    const pending = request?.state === 'pending';
    const rejected = request?.state === 'rejected';
    const secure = window.isSecureContext || ['localhost', '127.0.0.1'].includes(location.hostname);

    const content = `
      ${pageHeader({
        eyebrow: 'Absensi siswa',
        title: record
          ? 'Absensi hari ini sudah tercatat'
          : pending
            ? 'Pengajuan izin/sakit menunggu konfirmasi'
            : 'Absen dengan lokasi GPS',
        subtitle: `${esc(formatDate(today.date, 'long'))} · ${esc(settings.name)} · Jam masuk ${esc(settings.startTime)}`,
        actions: `<a class="btn btn-ghost btn-sm" href="#/app/riwayat">${icon('clock', 16)} Riwayat</a>
                  <a class="btn btn-outline btn-sm" href="#/app">${icon('layout', 16)} Dasbor</a>`
      })}

      ${!secure ? `<div class="alert alert-warning" style="margin-bottom:16px">${icon('alert-triangle', 18)}<div><strong>Koneksi belum aman.</strong> Browser hanya mengizinkan GPS pada HTTPS atau localhost. Hubungi admin server untuk mengaktifkan HTTPS sebelum menggunakan absensi di perangkat siswa.</div></div>` : ''}
      ${rejected ? rejectedNotice(request) : ''}

      <div class="checkin-grid">
        <div class="gps-card">
          ${
            record
              ? resultPanel(record, settings)
              : pending
                ? pendingPanel(request, settings)
                : `<div class="gps-stage">
                   <div class="radar" aria-hidden="true">
                     <span class="radar-ring"></span>
                     <span class="radar-ring"></span>
                     <span class="radar-ring"></span>
                     <span class="radar-pin">${icon('map-pin', 26)}</span>
                     <div class="radar-halo">
                       <strong id="gps-distance">—</strong>
                       <span id="gps-distance-label">meter ke sekolah</span>
                     </div>
                   </div>
                   <h2 class="gps-title" id="gps-title">Mencari lokasimu…</h2>
                   <p class="gps-sub" id="gps-sub">Izinkan browser membaca lokasi. Proses ini biasanya membutuhkan beberapa detik.</p>
                   <div class="gps-meter">
                     <div class="gps-meter-head">
                       <span id="gps-status-label">Menunggu sinyal GPS</span>
                       <span>Radius ${formatNumber(settings.radiusM)} m</span>
                     </div>
                     <div class="progress" id="gps-progress"><span style="width:0%"></span></div>
                   </div>

                   <div class="card card-pad hidden" id="gps-fix" style="margin-top:12px;text-align:left">
                     <div class="tiny muted">Koordinat dari perangkat</div>
                     <div class="row" style="justify-content:space-between;gap:10px;margin-top:4px;align-items:baseline">
                       <strong id="gps-fix-coords" style="font-variant-numeric:tabular-nums">—</strong>
                       <span class="tiny muted" id="gps-fix-meta">—</span>
                     </div>
                     <div class="tiny muted" style="margin-top:6px;line-height:1.5">
                       Jika koordinat ini menunjuk ke sekolah padahal kamu sedang di rumah, matikan lokasi simulasi/DevTools lalu muat ulang halaman.
                     </div>
                   </div>
                 </div>

                 <div class="gps-actions">
                   <div class="alert alert-warning hidden" id="gps-alert" style="margin-bottom:4px">
                     ${icon('alert-triangle', 18)}<div id="gps-alert-text">Lokasi tidak dapat dibaca.</div>
                   </div>
                   <button class="btn btn-primary btn-checkin btn-block" type="button" id="checkin-btn" disabled>
                     ${icon('crosshair', 20)} <span id="checkin-btn-label">Menunggu lokasi…</span>
                   </button>
                   <p class="gps-note">${icon('shield-check', 14)} <span>Dengan menekan tombol absen, lokasi, jarak, dan akurasi GPS dicatat untuk verifikasi kehadiran. Data ini hanya dapat dilihat oleh staf sekolah.</span></p>

                   <div class="card card-pad hidden" id="outside-panel" style="margin-top:14px;border-color:var(--amber-300,#f0c36d)">
                     <div class="row" style="align-items:flex-start;gap:11px">
                       <span class="quick-action-icon" style="width:34px;height:34px">${icon('file-text', 16)}</span>
                       <div>
                         <div class="card-title" style="font-size:.92rem">Tidak bisa absen di sekolah?</div>
                         <p class="small muted" style="margin-top:4px;line-height:1.55">
                           Absensi GPS tidak dapat dilakukan — mungkin kamu berada di luar area sekolah atau GPS tidak aktif. Ajukan <strong>Izin</strong> atau <strong>Sakit</strong>. Wali kelas dan guru BK akan menerima notifikasi, lalu menghubungi kamu dan orang tua lewat WhatsApp untuk konfirmasi.
                         </p>
                       </div>
                     </div>
                     <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px">
                       <button class="btn btn-outline btn-sm" type="button" data-absence="izin">${icon('file-text', 15)} Ajukan Izin</button>
                       <button class="btn btn-outline btn-sm" type="button" data-absence="sakit">${icon('plus', 15)} Ajukan Sakit</button>
                     </div>
                   </div>
                 </div>

                 <div class="gps-steps" aria-hidden="true">
                   <div class="gps-step is-active" id="step-permission"><strong>1. Izin lokasi</strong><span>Aktifkan GPS</span></div>
                   <div class="gps-step" id="step-radius"><strong>2. Dalam radius</strong><span>Maks ${formatNumber(settings.radiusM)} m</span></div>
                   <div class="gps-step" id="step-submit"><strong>3. Tercatat</strong><span>Kirim absensi</span></div>
                 </div>`
          }
        </div>

        <div class="dash-col">
          ${locationCard(settings)}
          ${record || pending ? '' : tipsCard()}
          <div class="card card-pad">
            <div class="row" style="align-items:flex-start;gap:11px">
              <span class="quick-action-icon" style="width:36px;height:36px">${icon('bell', 17)}</span>
              <div>
                <div class="card-title">Orang tua ikut tahu</div>
                <p class="small muted" style="margin-top:4px;line-height:1.55">${
                  pending
                    ? 'Wali kelas/BK akan menghubungi orang tua untuk mengonfirmasi pengajuan izin atau sakit. Hasil konfirmasi juga dikirim sebagai notifikasi.'
                    : 'Setelah absensi tercatat, notifikasi otomatis dikirim ke akun orang tua yang tertaut dengan NIS kamu.'
                }</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    return content;
  },

  mount(ctx, data) {
    const { today } = data;
    if (today.attendance || today.request?.state === 'pending') return undefined;

    const settings = today.settings;
    const button = document.querySelector('#checkin-btn');
    const buttonLabel = document.querySelector('#checkin-btn-label');
    const distanceEl = document.querySelector('#gps-distance');
    const distanceLabel = document.querySelector('#gps-distance-label');
    const title = document.querySelector('#gps-title');
    const sub = document.querySelector('#gps-sub');
    const statusLabelEl = document.querySelector('#gps-status-label');
    const progress = document.querySelector('#gps-progress span');
    const alertBox = document.querySelector('#gps-alert');
    const alertText = document.querySelector('#gps-alert-text');
    const outsidePanel = document.querySelector('#outside-panel');
    const fixBox = document.querySelector('#gps-fix');
    const fixCoords = document.querySelector('#gps-fix-coords');
    const fixMeta = document.querySelector('#gps-fix-meta');
    const stepPermission = document.querySelector('#step-permission');
    const stepRadius = document.querySelector('#step-radius');
    const stepSubmit = document.querySelector('#step-submit');

    let position = null;
    let lastDistance = null;
    let submitting = false;

    const showOffer = () => outsidePanel?.classList.remove('hidden');
    const hideOffer = () => outsidePanel?.classList.add('hidden');

    document.querySelectorAll('[data-absence]').forEach((buttonEl) => {
      buttonEl.addEventListener('click', () => {
        absenceModal(ctx, {
          status: buttonEl.dataset.absence,
          position,
          distance: lastDistance,
          settings,
          date: today.date
        });
      });
    });

    const setAlert = (message) => {
      if (!alertBox) return;
      alertBox.classList.toggle('hidden', !message);
      if (alertText && message) alertText.textContent = message;
    };

    const setButton = (enabled, text) => {
      if (!button) return;
      button.disabled = !enabled || submitting;
      if (buttonLabel) buttonLabel.textContent = text;
    };

    const update = (coords) => {
      position = coords;
      const distance = distanceMeters(coords.latitude, coords.longitude, settings.latitude, settings.longitude);
      lastDistance = distance;
      const rawAccuracy = Number(coords.accuracy);
      const accuracy = Number.isFinite(rawAccuracy) ? Math.round(rawAccuracy) : 0;
      const accuracyMissing = !Number.isFinite(rawAccuracy) || rawAccuracy < 1;
      const accuracyGood = !accuracyMissing && accuracy <= settings.maxAccuracyM;
      const inside = distance <= settings.radiusM;

      if (distanceEl) distanceEl.textContent = formatNumber(distance);
      if (distanceLabel) distanceLabel.textContent = inside ? 'meter dari sekolah' : 'meter · di luar radius';
      if (fixBox) fixBox.classList.remove('hidden');
      if (fixCoords) {
        fixCoords.textContent = `${Number(coords.latitude).toFixed(5)}, ${Number(coords.longitude).toFixed(5)}`;
      }
      if (fixMeta) {
        fixMeta.textContent = accuracyMissing
          ? 'akurasi 0 m · tidak wajar'
          : `±${accuracy} m · ${formatNumber(distance)} m dari sekolah`;
      }
      if (progress) {
        const closeness = Math.max(0, Math.min(100, (1 - distance / (settings.radiusM * 2)) * 100));
        progress.style.width = `${closeness}%`;
      }

      stepPermission?.classList.add('is-done');
      stepPermission?.classList.remove('is-active');

      if (!inside) {
        if (statusLabelEl) statusLabelEl.textContent = `Di luar radius · ±${accuracy} m akurasi`;
        if (title) title.textContent = 'Kamu masih di luar area sekolah';
        if (sub) sub.textContent = `Jarak ${formatNumber(distance)} m dari titik sekolah. Kamu bisa mendekat untuk absen GPS, atau ajukan izin/sakit bila memang berhalangan hadir.`;
        stepRadius?.classList.remove('is-active', 'is-done');
        setAlert(`Lokasi terdeteksi ${formatNumber(distance)} m dari sekolah. Radius absensi ${formatNumber(settings.radiusM)} m.`);
        setButton(false, 'Di luar radius sekolah');
        showOffer();
        return;
      }

      if (accuracyMissing) {
        if (statusLabelEl) statusLabelEl.textContent = 'Akurasi GPS 0 m · tidak wajar';
        if (title) title.textContent = 'Lokasi tampak disimulasikan';
        if (sub) sub.textContent = 'Browser melaporkan akurasi 0 m. Matikan lokasi simulasi/DevTools dan aktifkan GPS asli, lalu muat ulang. Bila tetap tidak bisa, ajukan izin/sakit.';
        stepRadius?.classList.remove('is-active', 'is-done');
        setAlert('Akurasi GPS 0 m tidak wajar. Matikan lokasi simulasi/DevTools agar absensi tidak salah tercatat.');
        setButton(false, 'Gunakan GPS asli');
        showOffer();
        return;
      }

      if (!accuracyGood) {
        if (statusLabelEl) statusLabelEl.textContent = `Akurasi ±${accuracy} m · perlu lebih baik`;
        if (title) title.textContent = 'Akurasi GPS belum cukup';
        if (sub) sub.textContent = `Kamu sudah berada ${formatNumber(distance)} m dari sekolah, tetapi akurasi GPS masih ±${accuracy} m (maksimal ${formatNumber(settings.maxAccuracyM)} m). Coba di area terbuka dan tunggu sebentar.`;
        stepRadius?.classList.add('is-done');
        setAlert(`Akurasi GPS ±${accuracy} m. Minimal diperlukan akurasi ±${formatNumber(settings.maxAccuracyM)} m.`);
        setButton(false, 'Menunggu akurasi lebih baik');
        hideOffer();
        return;
      }

      setAlert('');
      hideOffer();
      stepRadius?.classList.add('is-done');
      if (statusLabelEl) statusLabelEl.textContent = `Siap absen · ±${accuracy} m akurasi`;
      if (title) title.textContent = 'Lokasi terverifikasi';
      if (sub) sub.textContent = `Kamu berada ${formatNumber(distance)} m dari titik sekolah. Tekan tombol di bawah untuk mencatat kehadiran.`;
      setButton(true, 'Absen sekarang');
    };

    const fail = (message) => {
      setAlert(message);
      if (title) title.textContent = 'Lokasi tidak tersedia';
      if (sub) sub.textContent = 'Periksa izin lokasi browser, aktifkan GPS, lalu muat ulang halaman ini. Bila memang berhalangan hadir, ajukan izin atau sakit di bawah.';
      if (statusLabelEl) statusLabelEl.textContent = 'GPS tidak aktif';
      setButton(false, 'GPS tidak tersedia');
      showOffer();
    };

    if (!('geolocation' in navigator)) {
      fail('Browser ini tidak mendukung Geolocation API. Gunakan Chrome, Safari, atau Edge versi terbaru.');
      return undefined;
    }

    if (!window.isSecureContext && !['localhost', '127.0.0.1'].includes(location.hostname)) {
      fail('GPS membutuhkan koneksi HTTPS. Hubungi admin sekolah untuk mengaktifkan sertifikat SSL.');
      return undefined;
    }

    const watchId = navigator.geolocation.watchPosition(
      (result) => {
        try {
          update(result.coords);
        } catch {
          fail('Data lokasi tidak dapat diproses.');
        }
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          fail('Izin lokasi ditolak. Buka pengaturan situs di browser dan izinkan akses lokasi untuk situs ini.');
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          fail('Lokasi tidak tersedia. Pastikan GPS aktif dan kamu berada di area dengan sinyal yang baik.');
        } else {
          fail('Waktu pencarian lokasi habis. Coba muat ulang halaman atau pindah ke area terbuka.');
        }
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000 }
    );

    button?.addEventListener('click', async () => {
      if (!position || submitting) return;
      submitting = true;
      setLoading(button, true, 'Mengirim absensi…');
      stepSubmit?.classList.add('is-active');
      try {
        const result = await api.post('/attendance/checkin', {
          lat: position.latitude,
          lng: position.longitude,
          accuracy: Math.round(position.accuracy)
        });
        if (result.server) state.server = result.server;
        toast(result.message || 'Absensi berhasil dicatat.', {
          type: result.status === 'terlambat' ? 'warning' : 'success',
          title: result.status === 'terlambat' ? 'Tercatat terlambat' : 'Absensi berhasil'
        });
        if (navigator.geolocation) navigator.geolocation.clearWatch(watchId);
        ctx.refresh();
      } catch (error) {
        submitting = false;
        setLoading(button, false);
        setButton(true, 'Coba absen lagi');
        stepSubmit?.classList.remove('is-active');
        if (error.status === 403 || error.status === 422 || error.status === 409) {
          setAlert(error.message);
          toast(error.message, { type: 'error', title: 'Absensi tidak dapat dicatat' });
        } else {
          setAlert(error.message || 'Gagal mengirim absensi.');
          toast(error.message || 'Gagal mengirim absensi.', { type: 'error' });
        }
      }
    });

    return () => {
      if (navigator.geolocation) navigator.geolocation.clearWatch(watchId);
    };
  }
};
