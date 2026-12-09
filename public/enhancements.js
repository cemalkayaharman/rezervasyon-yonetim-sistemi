// OtoRezerv Pro UI and workflow enhancements. Loaded by the service worker after login page HTML is served.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (value) => `${Number(value || 0).toLocaleString('tr-TR')} ${window.app?.data?.settings?.currency || '₺'}`;
  const localDateTime = (date, time = '00:00') => new Date(`${date || ''}T${time || '00:00'}`);
  const defaultRequirementsTemplate = 'Rezervasyon için lütfen şu bilgileri iletin:\n• Ad soyad ve telefon numarası\n• T.C. kimlik/pasaport ve ehliyet bilgileri\n• İstenen araç ve kiralama tarih/saatleri\n• Aracı teslim alma ve bırakma noktaları\n• Kapora/ön ödeme bilgisi\n\nBilgiler tamamlandığında rezervasyonunuzu oluşturabiliriz.';
  const defaultInstallmentTemplate = 'Sayın {musteri_adi}, {arac_plaka} plakalı araç için {borc_sebebi} borcunuz kapsamında {taksit_no}/{toplam_taksit}. taksitinizin vadesi gelmiştir.\nÖdenmesi gereken: {taksit_tutari}\nÖdenen taksit: {odenen_taksit}\nKalan taksit: {kalan_taksit}\nSon ödeme: {son_odeme_tarihi} {son_odeme_saati} kadar.\n{firma_adi}';

  function datePeriod(date) {
    const value = String(date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) };
  }

  function calculatePeriodTotals(app, year, month = null) {
    const rows = (app.data.reservations || []).filter((reservation) => {
      if (reservation.status === 'cancelled') return false;
      const period = datePeriod(reservation.pickupDate);
      return period && period.year === year && (month === null || period.month === month);
    });
    return rows.reduce((totals, reservation) => {
      totals.revenue += Number(reservation.totalAmount || 0);
      totals.collected += Number(reservation.paidAmount || 0);
      totals.remaining += Number(reservation.remainingAmount ?? Math.max(0, Number(reservation.totalAmount || 0) - Number(reservation.paidAmount || 0)));
      totals.deposit += Number(reservation.depositAmount || 0);
      return totals;
    }, { revenue: 0, collected: 0, remaining: 0, deposit: 0, count: rows.length });
  }

  function archiveClosedPeriods(app) {
    const settings = app.data.settings || (app.data.settings = {});
    const archive = settings.revenueArchive || (settings.revenueArchive = { months: [], years: [] });
    if (!Array.isArray(archive.months)) archive.months = [];
    if (!Array.isArray(archive.years)) archive.years = [];
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    const periods = (app.data.reservations || []).map((r) => datePeriod(r.pickupDate)).filter(Boolean);
    const previous = new Date(currentYear, currentMonth - 2, 1);
    const first = periods.reduce((min, p) => !min || p.year * 12 + p.month < min.year * 12 + min.month ? p : min, null);
    const startYear = first?.year ?? previous.getFullYear();
    const startMonth = first?.month ?? previous.getMonth() + 1;
    let changed = false;

    for (let year = startYear, month = startMonth; year < currentYear || (year === currentYear && month < currentMonth);) {
      if (!archive.months.some((entry) => entry.year === year && entry.month === month)) {
        archive.months.push({ year, month, ...calculatePeriodTotals(app, year, month), closedAt: now.toISOString() });
        changed = true;
      }
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }

    for (let year = startYear; year < currentYear; year += 1) {
      if (!archive.years.some((entry) => entry.year === year)) {
        archive.years.push({ year, ...calculatePeriodTotals(app, year), closedAt: now.toISOString() });
        changed = true;
      }
    }
    archive.months.sort((a, b) => b.year - a.year || b.month - a.month);
    archive.years.sort((a, b) => b.year - a.year);
    return changed;
  }

  function addLoginUsername() {
    const form = $('login-form');
    if (!form || $('login-username')) return;
    const password = $('login-password');
    const wrap = document.createElement('div');
    wrap.innerHTML = '<label for="login-username" class="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">Kullanıcı Adı</label><input id="login-username" name="username" type="text" required autocomplete="username" placeholder="Kullanıcı adınız" class="w-full rounded-xl border border-slate-700 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20">';
    password?.parentElement?.parentElement?.before(wrap);
  }

  function removePhoneConnect() {
    document.querySelectorAll('button[onclick*="openPhoneConnectModal"], #phone-connect-modal').forEach((el) => el.remove());
  }

  function ensureDetailModal() {
    if ($('record-detail-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'record-detail-modal';
    modal.className = 'hidden fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-sm p-4 items-center justify-center';
    modal.innerHTML = '<section class="bg-white w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl"><header class="sticky top-0 bg-slate-900 text-white p-4 flex justify-between items-center"><h2 id="record-detail-title" class="font-bold"></h2><button type="button" class="px-3 py-1 rounded-lg bg-slate-700" onclick="document.getElementById(\'record-detail-modal\').classList.add(\'hidden\')">Kapat</button></header><div id="record-detail-content" class="p-5"></div></section>';
    document.body.append(modal);
  }

  function showDetails(title, html) {
    ensureDetailModal();
    $('record-detail-title').textContent = title;
    $('record-detail-content').innerHTML = html;
    $('record-detail-modal').classList.remove('hidden');
    $('record-detail-modal').classList.add('flex');
  }

  function addCustomerAndVehicleDetails() {
    document.querySelectorAll('#customers-list-container button[onclick^="app.editCustomer"]:not([data-detail-added])').forEach((edit) => {
      const match = (edit.getAttribute('onclick') || '').match(/editCustomer\('([^']+)'\)/);
      if (!match) return;
      edit.dataset.detailAdded = 'true';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'px-2 h-8 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-bold';
      button.textContent = 'Bilgiler';
      button.title = 'Müşteri detayları ve kiralama/ödeme geçmişi';
      button.onclick = () => showCustomerDetails(match[1]);
      edit.parentElement.insertBefore(button, edit);
    });
    document.querySelectorAll('#vehicles-list-container button[onclick^="app.editVehicle"]:not([data-detail-added])').forEach((edit) => {
      const match = (edit.getAttribute('onclick') || '').match(/editVehicle\('([^']+)'\)/);
      if (!match) return;
      edit.dataset.detailAdded = 'true';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'px-2 h-8 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-bold';
      button.textContent = 'Bilgiler';
      button.onclick = () => showVehicleDetails(match[1]);
      edit.parentElement.insertBefore(button, edit);
    });
  }

  function showCustomerDetails(id) {
    const app = window.app;
    const customer = app.data.customers.find((item) => item.id === id);
    if (!customer) return;
    const reservations = app.data.reservations.filter((r) => r.customerId === id || (r.customerPhone && r.customerPhone === customer.phone));
    const paid = reservations.reduce((sum, r) => sum + Number(r.paidAmount || 0), 0);
    const debt = reservations.reduce((sum, r) => sum + Number(r.remainingAmount || 0), 0);
    const history = reservations.length ? reservations.map((r) => `<tr class="border-b"><td class="p-2">${escape(r.vehiclePlate)}<br><span class="text-slate-500">${escape(r.vehicleName)}</span></td><td class="p-2">${escape(app.formatDate(r.pickupDate))} – ${escape(app.formatDate(r.dropoffDate))}</td><td class="p-2">${escape(r.status)}</td><td class="p-2">${money(r.paidAmount)} / ${money(r.totalAmount)}</td></tr>`).join('') : '<tr><td class="p-3 text-slate-500" colspan="4">Henüz kiralama kaydı yok.</td></tr>';
    showDetails(`Müşteri: ${customer.name}`, `<div class="grid gap-3 sm:grid-cols-2"><p><b>Telefon:</b> ${escape(customer.phone)}</p><p><b>Kimlik No:</b> ${escape(customer.tcNo || '—')}</p><p><b>Doğum tarihi:</b> ${escape(customer.birthDate || '—')}</p><p><b>Ehliyet:</b> ${escape(customer.licenseNo || '—')}</p><p><b>Meslek:</b> ${escape(customer.occupation || '—')}</p><p><b>Adres:</b> ${escape(customer.address || '—')}</p></div>${customer.identityImage ? `<img src="${escape(customer.identityImage)}" alt="Kimlik görseli" class="mt-4 max-h-56 rounded-xl border object-contain">` : ''}<div class="grid sm:grid-cols-3 gap-3 my-5"><div class="p-3 rounded-xl bg-blue-50"><b>${reservations.length}</b><div class="text-xs">Kiralama</div></div><div class="p-3 rounded-xl bg-emerald-50"><b>${money(paid)}</b><div class="text-xs">Tahsilat</div></div><div class="p-3 rounded-xl bg-rose-50"><b>${money(debt)}</b><div class="text-xs">Açık bakiye</div></div></div><h3 class="font-bold mb-2">Kiralama ve ödeme geçmişi</h3><div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left bg-slate-50"><th class="p-2">Araç</th><th class="p-2">Tarih</th><th class="p-2">Durum</th><th class="p-2">Tahsilat / Toplam</th></tr></thead><tbody>${history}</tbody></table></div><div class="mt-4 flex gap-2"><button class="px-3 py-2 rounded-lg bg-blue-600 text-white text-sm" onclick="app.editCustomer('${escape(id)}');document.getElementById('record-detail-modal').classList.add('hidden')">Düzenle</button><button class="px-3 py-2 rounded-lg bg-rose-600 text-white text-sm" onclick="app.deleteCustomer('${escape(id)}');document.getElementById('record-detail-modal').classList.add('hidden')">Sil</button></div>`);
  }

  function showVehicleDetails(id) {
    const app = window.app;
    const vehicle = app.data.vehicles.find((item) => item.id === id);
    if (!vehicle) return;
    const reservations = app.data.reservations.filter((r) => r.vehicleId === id);
    const repairs = (vehicle.maintenanceRecords || []).map((r) => `<li class="py-2 border-b"><b>${escape(r.date || '')}</b> • ${escape(r.description || 'Bakım')}<div class="text-xs text-slate-500">Bakım km: ${escape(r.maintenanceKm ?? '—')} • Sonraki bakım: ${escape(r.nextServiceKm ?? '—')} km • Servis: ${escape(r.service || '—')} • Maliyet: ${money(r.cost)}</div>${r.parts?.length ? `<div class="text-xs text-slate-500">Parçalar: ${escape(r.parts.join(', '))}</div>` : ''}</li>`).join('') || '<li class="text-slate-500">Henüz bakım/tamir kaydı yok.</li>';
    const history = reservations.map((r) => `<tr class="border-b"><td class="p-2">${escape(r.customerName)}</td><td class="p-2">${escape(app.formatDate(r.pickupDate))} – ${escape(app.formatDate(r.dropoffDate))}</td><td class="p-2">${escape(r.status)}</td><td class="p-2">${money(r.totalAmount)}</td></tr>`).join('') || '<tr><td class="p-3 text-slate-500" colspan="4">Henüz kiralama yok.</td></tr>';
    const dieselParts = ['Motor yağı', 'Şanzıman yağı', 'Yağ filtresi', 'Mazot filtresi', 'Partikül filtresi', 'Triger kayışı'];
    const petrolParts = ['Motor yağı', 'Şanzıman yağı', 'Yağ filtresi', 'LPG bakımı', 'Hava filtresi', 'Triger kayışı'];
    const parts = /dizel/i.test(vehicle.fuel || '') ? dieselParts : petrolParts;
    const maintenanceForm = `<form class="mt-3 grid gap-2 sm:grid-cols-2" onsubmit="window.__app.addMaintenance('${escape(id)}',event)"><label class="text-xs">Bakım kilometresi<input name="maintenanceKm" type="number" min="0" value="${Number(vehicle.currentKm || 0)}" class="mt-1 w-full border rounded-lg px-2 py-1"></label><label class="text-xs">Bakım yapılacak kilometre<input name="nextServiceKm" type="number" min="0" class="mt-1 w-full border rounded-lg px-2 py-1"></label><fieldset class="sm:col-span-2 grid grid-cols-2 gap-1"><legend class="text-xs font-semibold mb-1">Değişen parçalar / yapılan bakım</legend>${parts.map((part) => `<label class="text-xs flex gap-1 items-center"><input type="checkbox" name="parts" value="${escape(part)}">${escape(part)}</label>`).join('')}</fieldset><label class="text-xs sm:col-span-2">Ek tamir / açıklama<textarea name="description" rows="2" class="mt-1 w-full border rounded-lg px-2 py-1"></textarea></label><label class="text-xs">Bakım/tamir maliyeti<input name="cost" type="number" min="0" step="0.01" placeholder="₺" class="mt-1 w-full border rounded-lg px-2 py-1"></label><label class="text-xs">Servis<input name="service" class="mt-1 w-full border rounded-lg px-2 py-1"></label><button class="sm:col-span-2 px-3 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold">Bakım kaydını ekle</button></form>`;
    showDetails(`Araç: ${vehicle.plate}`, `<div class="grid gap-3 sm:grid-cols-2"><p><b>Marka/Model:</b> ${escape(vehicle.brand)} ${escape(vehicle.model)}</p><p><b>Yıl:</b> ${escape(vehicle.year || '—')}</p><p><b>Yakıt/Vites:</b> ${escape(vehicle.fuel)} / ${escape(vehicle.transmission)}</p><p><b>Günlük fiyat:</b> ${money(vehicle.dailyPrice)}</p><p><b>Kilometre:</b> ${Number(vehicle.currentKm || 0).toLocaleString('tr-TR')} km</p><p><b>Durum:</b> ${escape(vehicle.status)}</p><p class="sm:col-span-2"><b>Notlar:</b> ${escape(vehicle.notes || '—')}</p></div><div class="grid sm:grid-cols-2 gap-5 mt-5"><section><h3 class="font-bold mb-2">Tamir ve bakım özeti</h3><ul>${repairs}</ul>${maintenanceForm}</section><section><h3 class="font-bold mb-2">Geçmiş kiralamalar</h3><div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left bg-slate-50"><th class="p-2">Müşteri</th><th class="p-2">Tarih</th><th class="p-2">Durum</th><th class="p-2">Tutar</th></tr></thead><tbody>${history}</tbody></table></div></section></div><div class="mt-4 flex gap-2"><button class="px-3 py-2 rounded-lg bg-blue-600 text-white text-sm" onclick="app.editVehicle('${escape(id)}');document.getElementById('record-detail-modal').classList.add('hidden')">Düzenle</button><button class="px-3 py-2 rounded-lg bg-rose-600 text-white text-sm" onclick="app.deleteVehicle('${escape(id)}');document.getElementById('record-detail-modal').classList.add('hidden')">Sil</button></div>`);
  }

  function addRentalFields() {
    const paidInput = $('form-res-paid');
    if (!paidInput || $('form-res-pickup-paid')) return;
    const paidWrap = paidInput.closest('div');
    if (paidWrap) {
      const label = paidWrap.querySelector('label');
      if (label) label.innerHTML = '<i class="fa-solid fa-hand-holding-dollar mr-1"></i>Alınan Kapora / Ön Ödeme (₺)';
      const pickupWrap = document.createElement('div');
      pickupWrap.innerHTML = '<label for="form-res-pickup-paid" class="block text-xs font-bold text-emerald-800 mb-1">Kira Günü Alınan Ücret (₺)</label><input type="number" id="form-res-pickup-paid" step="any" min="0" value="0" class="w-full px-3.5 py-2 bg-white border border-emerald-300 rounded-xl text-sm font-bold">';
      paidWrap.parentElement.insertBefore(pickupWrap, paidWrap.nextSibling);
      pickupWrap.querySelector('input').addEventListener('input', syncPaidAmount);
      paidInput.addEventListener('input', syncPaidAmount);
    }
    const paymentStatus = $('form-res-payment-status');
    if (paymentStatus) paymentStatus.addEventListener('change', () => { paymentStatus.dataset.manual = 'true'; });
    const status = $('form-res-status');
    if (status) status.addEventListener('change', () => { status.dataset.manual = 'true'; });
    const start = $('form-res-pickup-date');
    const end = $('form-res-dropoff-date');
    const startTime = $('form-res-pickup-time');
    const endTime = $('form-res-dropoff-time');
    [start, end, startTime, endTime].forEach((input) => input?.addEventListener('change', () => autoStatus(true)));
    document.querySelectorAll('#reservation-form input[id^="form-res-"]').forEach((input) => input.addEventListener('input', updatePaymentStatus));
    installCreditFields();
    renderInstallmentInputs();
  }

  function syncPaidAmount() {
    const deposit = Number($('form-res-paid')?.value || 0);
    const pickup = Number($('form-res-pickup-paid')?.value || 0);
    const hidden = $('form-res-paid');
    if (hidden) hidden.dataset.deposit = String(deposit);
    updatePaymentStatus();
  }

  function updatePaymentStatus() {
    const app = window.__app;
    const total = Number($('form-res-total')?.value || 0);
    const deposit = Number($('form-res-paid')?.dataset.deposit ?? $('form-res-paid')?.value ?? 0);
    const pickup = Number($('form-res-pickup-paid')?.value || 0);
    const collected = Math.min(total, deposit + pickup);
    const remaining = Math.max(0, total - collected);
    const remainingInput = $('form-res-remaining');
    if (remainingInput) remainingInput.value = String(remaining);
    const status = $('form-res-payment-status');
    if (status && status.dataset.manual !== 'true') status.value = total > 0 && remaining === 0 ? 'paid' : (collected > 0 ? 'partial' : 'unpaid');
    if (app) app.__rentalPayments = { deposit, pickup, collected, remaining };
  }

  function autoStatus(force = false) {
    const select = $('form-res-status');
    if (!select || (select.dataset.manual === 'true' && !force)) return;
    const start = localDateTime($('form-res-pickup-date')?.value, $('form-res-pickup-time')?.value);
    const end = localDateTime($('form-res-dropoff-date')?.value, $('form-res-dropoff-time')?.value);
    const now = new Date();
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return;
    select.value = now < start ? 'reserved' : (now < end ? 'active' : 'completed');
    select.dataset.manual = 'false';
  }

  function installCreditFields() {
    const section = $('form-res-payment-status')?.closest('[class~="bg-amber-50/70"]');
    if (!section || $('credit-rental-fields')) return;
    const block = document.createElement('div');
    block.id = 'credit-rental-fields';
    block.className = 'mt-3 p-3 rounded-xl bg-white border border-amber-200 grid grid-cols-1 sm:grid-cols-3 gap-3';
    block.innerHTML = '<label class="text-xs font-semibold text-slate-700">Ödeme planı<select id="form-res-credit-type" class="mt-1 w-full border rounded-lg px-2 py-2"><option value="standard">Normal ödeme</option><option value="credit">Veresiye</option><option value="installment">Taksitli</option></select></label><label class="text-xs font-semibold text-slate-700">Taksit sayısı<input id="form-res-installments" type="number" min="1" max="36" value="1" class="mt-1 w-full border rounded-lg px-2 py-2"></label><label class="text-xs font-semibold text-slate-700">İlk vade tarihi<input id="form-res-due-date" type="date" class="mt-1 w-full border rounded-lg px-2 py-2"></label><div id="installment-schedule-fields" class="hidden sm:col-span-3 space-y-2"></div><p class="sm:col-span-3 text-[11px] text-slate-500">Taksitli seçildiğinde her taksit için vade, tutar ve tahsilat bilgisi girin.</p>';
    section.append(block);
    $('form-res-installments').addEventListener('change', () => renderInstallmentInputs(true));
    $('form-res-credit-type').addEventListener('change', () => renderInstallmentInputs(true));
    $('form-res-due-date').addEventListener('change', () => renderInstallmentInputs(true));
    renderInstallmentInputs(true);
  }

  function readInstallmentInputs() {
    return [...document.querySelectorAll('#installment-schedule-fields [data-installment-row]')].map((row, index) => {
      const amount = Number(row.querySelector('[name="installmentAmount"]')?.value || 0);
      const paid = row.querySelector('[name="installmentPaid"]')?.checked || false;
      const paidAmount = Number(row.querySelector('[name="installmentPaidAmount"]')?.value || (paid ? amount : 0));
      return {
        number: index + 1,
        dueDate: row.querySelector('[name="installmentDueDate"]')?.value || '',
        dueTime: row.querySelector('[name="installmentDueTime"]')?.value || '18:00',
        amount,
        paid,
        paidAmount: Math.min(amount, paidAmount)
      };
    });
  }

  function renderInstallmentInputs(force = false) {
    const list = $('installment-schedule-fields');
    const app = window.__app;
    if (!list || !app) return;
    const isInstallment = $('form-res-credit-type')?.value === 'installment';
    list.classList.toggle('hidden', !isInstallment);
    if (!isInstallment) {
      list.replaceChildren();
      delete list.dataset.reservationId;
      return;
    }

    const count = Math.max(1, Math.min(36, Number($('form-res-installments')?.value || 1)));
    const reservationId = app.editingReservationId || 'new';
    if (!force && list.dataset.reservationId === reservationId && list.querySelectorAll('[data-installment-row]').length === count) return;
    const editedRows = list.dataset.reservationId === reservationId ? readInstallmentInputs() : [];
    const savedRows = app.data.reservations.find((r) => r.id === app.editingReservationId)?.installments || [];
    const firstDate = $('form-res-due-date')?.value || new Date().toISOString().slice(0, 10);
    const total = Number($('form-res-remaining')?.value || $('form-res-total')?.value || 0);
    const amountCents = Math.round(total * 100);
    const baseCents = Math.floor(amountCents / count);
    const dateFor = (index) => {
      const start = firstDate ? new Date(`${firstDate}T00:00:00`) : null;
      if (!start || !Number.isFinite(start.getTime())) return '';
      const day = start.getDate();
      const date = new Date(start.getFullYear(), start.getMonth() + index, 1);
      date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
      return date.toISOString().slice(0, 10);
    };
    list.innerHTML = Array.from({ length: count }, (_, index) => {
      const previous = editedRows[index] || savedRows[index] || {};
      const amount = previous.amount ?? ((baseCents + (index < amountCents % count ? 1 : 0)) / 100);
      const paidAmount = Number(previous.paidAmount || 0);
      return `<div data-installment-row class="rounded-lg border border-slate-200 p-3 grid grid-cols-1 sm:grid-cols-5 gap-2"><div class="sm:col-span-5 text-xs font-bold text-slate-700">Taksit ${index + 1} / ${count}</div><label class="text-xs">Ödeme tarihi<input name="installmentDueDate" type="date" value="${escape(previous.dueDate || dateFor(index))}" class="mt-1 w-full border rounded-lg px-2 py-1.5"></label><label class="text-xs">Ödeme saati<input name="installmentDueTime" type="time" value="${escape(previous.dueTime || '18:00')}" class="mt-1 w-full border rounded-lg px-2 py-1.5"></label><label class="text-xs">Ödenecek tutar<input name="installmentAmount" type="number" min="0" step="0.01" value="${Number(amount).toFixed(2)}" class="mt-1 w-full border rounded-lg px-2 py-1.5"></label><label class="text-xs">Ödenen tutar<input name="installmentPaidAmount" type="number" min="0" step="0.01" value="${paidAmount}" class="mt-1 w-full border rounded-lg px-2 py-1.5"></label><label class="text-xs flex items-center gap-2"><input name="installmentPaid" type="checkbox" ${previous.paid ? 'checked' : ''}> Ödeme yapıldı</label></div>`;
    }).join('');
    list.dataset.reservationId = reservationId;
  }

  function installSettingsPanels() {
    const section = $('tab-content-settings');
    if (!section || $('advanced-settings')) return;
    const card = document.createElement('div');
    card.id = 'advanced-settings';
    card.className = 'bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5';
    card.innerHTML = `<div><h3 class="text-lg font-bold">Gelişmiş Uygulama Ayarları</h3><p class="text-xs text-slate-500">Firma, operasyon, müşteri mesajları, güvenlik ve sözleşme/veri yedekleme ayarlarını yönetin.</p></div><div class="flex flex-wrap gap-2">${[['company','Firma & Kurumsal'],['ops','Operasyon, Km & Fiyat Kuralları'],['messages','Müşteri Mesaj Taslakları'],['security','Güvenlik & Giriş Bilgileri'],['contract','Sözleşme & Veri Yedekleme']].map(([key,label],i)=>`<button type="button" class="advanced-tab px-3 py-2 rounded-lg text-xs font-bold ${i?'bg-slate-100 text-slate-700':'bg-blue-700 text-white'}" data-panel="${key}">${label}</button>`).join('')}</div><div id="advanced-panel-company" class="advanced-panel grid gap-3 sm:grid-cols-2"><label class="text-xs font-semibold">Firma adı<input id="adv-company-name" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="text-xs font-semibold">Telefon<input id="adv-company-phone" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="text-xs font-semibold">E-posta<input id="adv-company-email" type="email" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="text-xs font-semibold">Vergi dairesi/no<input id="adv-company-tax" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="sm:col-span-2 text-xs font-semibold">Adres<input id="adv-company-address" class="mt-1 w-full border rounded-lg px-3 py-2"></label></div><div id="advanced-panel-ops" class="advanced-panel hidden grid gap-3 sm:grid-cols-3"><label class="text-xs font-semibold">Varsayılan günlük km sınırı<input id="adv-km-limit" type="number" min="0" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="text-xs font-semibold">Günlük km aşım ücreti (₺/km)<input id="adv-km-fee" type="number" min="0" step="0.5" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="text-xs font-semibold">İade toleransı (dakika)<input id="adv-grace" type="number" min="0" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="flex items-center gap-2 text-xs"><input id="adv-auto-status" type="checkbox"> Tarih/saate göre durumu otomatik seç</label><label class="flex items-center gap-2 text-xs"><input id="adv-auto-payment" type="checkbox"> Ödeme durumunu tahsilata göre otomatik seç</label></div><div id="advanced-panel-messages" class="advanced-panel hidden grid gap-3 sm:grid-cols-2"><label class="text-xs font-semibold">Rezervasyon mesajı<textarea id="adv-template-reservation" rows="4" class="mt-1 w-full border rounded-lg p-2"></textarea></label><label class="text-xs font-semibold">Ödeme hatırlatma mesajı<textarea id="adv-template-payment" rows="4" class="mt-1 w-full border rounded-lg p-2"></textarea></label><p class="sm:col-span-2 text-[11px] text-slate-500">Değişkenler: {musteri_adi}, {arac_plaka}, {alis_tarihi}, {iade_tarihi}, {tutar}, {kalan_bakiye}, {firma_adi}</p></div><div id="advanced-panel-security" class="advanced-panel hidden space-y-3"><p class="text-sm">Giriş bilgileri sunucu ortam değişkenlerinden yönetilir; istemci tarafında şifre saklanmaz.</p><p class="text-xs text-slate-500">Vercel/hosting ayarlarında APP_USERNAME ve APP_PASSWORD değerlerini güncelleyin. Değişiklikten sonra yeni oturum açın.</p></div><div id="advanced-panel-contract" class="advanced-panel hidden space-y-3"><label class="block text-xs font-semibold">Sözleşme görsel şablonu (PNG/JPG)<input id="adv-contract-image" type="file" accept="image/*" class="mt-2 block w-full"></label><div id="adv-contract-preview" class="hidden max-h-64 min-h-32 rounded-xl border bg-contain bg-no-repeat bg-center"></div><p class="text-xs text-slate-500">Sözleşme/şablon görselini yükleyip önizleyin; kayıtlardaki müşteri ve araç bilgileri mevcut sözleşme yazdırma ekranından kullanılabilir.</p><div class="flex flex-wrap gap-2"><button type="button" id="adv-export" class="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold">JSON yedeği indir</button><label class="px-3 py-2 rounded-lg bg-slate-100 text-xs font-bold cursor-pointer">Yedek geri yükle<input id="adv-import" type="file" accept="application/json,.json" class="hidden"></label></div></div><button type="button" id="advanced-settings-save" class="px-5 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-bold">Ayarları Kaydet</button>`;
    section.append(card);
    $('advanced-panel-company').insertAdjacentHTML('beforeend', '<label class="text-xs font-semibold">Özet üst başlığı<input id="adv-dashboard-kicker" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="text-xs font-semibold">Özet ana başlığı<input id="adv-dashboard-title" class="mt-1 w-full border rounded-lg px-3 py-2"></label><label class="sm:col-span-2 text-xs font-semibold">Uygulama simgesi (PNG/JPG)<input id="adv-app-icon" type="file" accept="image/*" class="mt-1 block w-full"><span id="adv-app-icon-preview" class="hidden mt-2 h-12 w-12 rounded-xl bg-cover bg-center border"></span></label>');
    $('advanced-panel-messages').insertAdjacentHTML('beforeend', `<label class="text-xs font-semibold">Rezervasyon için gerekli bilgiler<textarea id="adv-template-requirements" rows="5" class="mt-1 w-full border rounded-lg p-2"></textarea><button type="button" class="copy-message-template mt-2 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold" data-copy="adv-template-requirements">Mesajı Kopyala</button></label><label class="text-xs font-semibold">Taksit ve vadesi gelen borç hatırlatması<textarea id="adv-template-installment" rows="5" class="mt-1 w-full border rounded-lg p-2"></textarea><button type="button" class="copy-message-template mt-2 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold" data-copy="adv-template-installment">Mesajı Kopyala</button></label><p class="sm:col-span-2 text-[11px] text-slate-500">Taksit değişkenleri: {taksit_no}, {toplam_taksit}, {odenen_taksit}, {kalan_taksit}, {taksit_tutari}, {borc_sebebi}, {son_odeme_tarihi}, {son_odeme_saati}</p>`);
    card.querySelectorAll('.advanced-tab').forEach((button) => button.addEventListener('click', () => {
      card.querySelectorAll('.advanced-tab').forEach((b) => b.className = 'advanced-tab px-3 py-2 rounded-lg text-xs font-bold bg-slate-100 text-slate-700');
      button.className = 'advanced-tab px-3 py-2 rounded-lg text-xs font-bold bg-blue-700 text-white';
      card.querySelectorAll('.advanced-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `advanced-panel-${button.dataset.panel}`));
    }));
    $('advanced-settings-save').addEventListener('click', saveAdvancedSettings);
    $('adv-export').addEventListener('click', () => window.__app.exportBackupJSON());
    $('adv-import').addEventListener('change', (event) => window.__app.importBackupJSON({ target: event.target }));
    $('adv-contract-image').addEventListener('change', async (event) => {
      const file = event.target.files?.[0]; if (!file) return;
      const data = await compressImage(file, 1200, 0.75);
      window.__app.data.settings.contractTemplateImage = data;
      $('adv-contract-preview').style.backgroundImage = `url("${data}")`; $('adv-contract-preview').classList.remove('hidden');
    });
    $('adv-app-icon').addEventListener('change', async (event) => {
      const file = event.target.files?.[0]; if (!file) return;
      window.__app.pendingAppIcon = await compressImage(file, 256, 0.75);
      $('adv-app-icon-preview').style.backgroundImage = `url("${window.__app.pendingAppIcon}")`;
      $('adv-app-icon-preview').classList.remove('hidden');
    });
    card.querySelectorAll('.copy-message-template').forEach((button) => button.addEventListener('click', async () => {
      const text = $(button.dataset.copy)?.value || '';
      try {
        await navigator.clipboard.writeText(text);
        window.__app.showToast('Mesaj taslağı panoya kopyalandı', 'success');
      } catch (error) {
        window.__app.showToast('Panoya kopyalanamadı; mesajı seçip kopyalayın', 'error');
      }
    }));
  }

  function saveAdvancedSettings() {
    const app = window.__app;
    const s = app.data.settings;
    const messageTemplates = {
      ...s.messageTemplates,
      reservation: $('adv-template-reservation').value,
      payment: $('adv-template-payment').value,
      requirements: $('adv-template-requirements').value,
      installmentReminder: $('adv-template-installment').value
    };
    Object.assign(s, {
      businessName: $('adv-company-name').value.trim(),
      businessPhone: $('adv-company-phone').value.trim(),
      businessEmail: $('adv-company-email').value.trim(),
      taxInfo: $('adv-company-tax').value.trim(),
      businessAddress: $('adv-company-address').value.trim(),
      defaultKmLimit: Number($('adv-km-limit').value || 0),
      defaultKmOverageFee: Number($('adv-km-fee').value || 0),
      graceMinutes: Number($('adv-grace').value || 0),
      autoStatusByDateTime: $('adv-auto-status').checked,
      autoPaymentByAmount: $('adv-auto-payment').checked,
      messageTemplates
    });
    s.dashboardKicker = $('adv-dashboard-kicker').value.trim();
    s.dashboardTitle = $('adv-dashboard-title').value.trim();
    if (app.pendingAppIcon) {
      s.appIcon = app.pendingAppIcon;
      app.pendingAppIcon = null;
    }
    app.saveData(); app.render(); app.showToast('Gelişmiş ayarlar kaydedildi', 'success');
  }

  function fillAdvancedSettings() {
    const s = window.__app?.data?.settings;
    const card = $('advanced-settings');
    if (!s || !card || card.contains(document.activeElement)) return;
    $('adv-company-name').value = s.businessName || '';
    $('adv-company-phone').value = s.businessPhone || '';
    $('adv-company-email').value = s.businessEmail || '';
    $('adv-company-tax').value = s.taxInfo || '';
    $('adv-company-address').value = s.businessAddress || '';
    $('adv-dashboard-kicker').value = s.dashboardKicker ?? 'Rent A Car Yönetim Paneli';
    $('adv-dashboard-title').value = s.dashboardTitle ?? 'Filo ve Rezervasyon Durumu';
    $('adv-km-limit').value = s.defaultKmLimit ?? 250;
    $('adv-km-fee').value = s.defaultKmOverageFee ?? 0;
    $('adv-grace').value = s.graceMinutes ?? 0;
    $('adv-auto-status').checked = s.autoStatusByDateTime !== false;
    $('adv-auto-payment').checked = s.autoPaymentByAmount !== false;
    $('adv-template-reservation').value = s.messageTemplates?.reservation ?? 'Sayın {musteri_adi}, {arac_plaka} plakalı araç için rezervasyonunuz onaylandı. Alış: {alis_tarihi}, iade: {iade_tarihi}. {firma_adi}';
    $('adv-template-payment').value = s.messageTemplates?.payment ?? 'Sayın {musteri_adi}, kalan bakiyeniz {kalan_bakiye}. {firma_adi}';
    $('adv-template-requirements').value = s.messageTemplates?.requirements ?? defaultRequirementsTemplate;
    $('adv-template-installment').value = s.messageTemplates?.installmentReminder ?? defaultInstallmentTemplate;
    if (s.contractTemplateImage) { $('adv-contract-preview').style.backgroundImage = `url("${s.contractTemplateImage}")`; $('adv-contract-preview').classList.remove('hidden'); }
    if (s.appIcon) { $('adv-app-icon-preview').style.backgroundImage = `url("${s.appIcon}")`; $('adv-app-icon-preview').classList.remove('hidden'); }
  }

  function compressImage(file, maxDimension = 1000, quality = 0.7) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const image = new Image(); image.onerror = reject;
        image.onload = () => {
          const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas'); canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function attachOcrTools() {
    const customerForm = $('customer-form');
    if (customerForm && !$('identity-scan-tools')) {
      const tools = document.createElement('div'); tools.id = 'identity-scan-tools'; tools.className = 'p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-2';
      tools.innerHTML = '<label class="block text-xs font-bold text-blue-900">Kimlik/ehliyet görseli yükle ve alanları oku<input id="identity-file" type="file" accept="image/*" class="mt-2 block w-full text-xs"></label><div class="flex gap-2"><button id="identity-read" type="button" class="px-3 py-2 bg-blue-700 text-white rounded-lg text-xs font-bold">Görseli Oku</button><span id="identity-status" class="self-center text-xs"></span></div><div id="identity-preview" class="hidden h-32 w-32 rounded-lg bg-contain bg-no-repeat bg-center border"></div>';
      customerForm.querySelector('div.pt-2')?.before(tools);
      $('identity-file').addEventListener('change', async (e) => { const f=e.target.files?.[0]; if(!f)return; window.__app.pendingIdentityImage=await compressImage(f); $('identity-preview').style.backgroundImage=`url("${window.__app.pendingIdentityImage}")`; $('identity-preview').classList.remove('hidden'); });
      $('identity-read').addEventListener('click', readIdentityImage);
      const originalSave = window.__app.saveCustomerForm.bind(window.__app);
      window.__app.saveCustomerForm = function(event) {
        const customerId=this.editingCustomerId;
        const previousCount=this.data.customers.length;
        const birthDate=$('edit-cust-birth')?.value||'';
        originalSave(event);
        const customer=customerId?this.data.customers.find((item)=>item.id===customerId):this.data.customers[previousCount];
        if(!customer)return;
        let changed=false;
        if(this.pendingIdentityImage){customer.identityImage=this.pendingIdentityImage;this.pendingIdentityImage=null;changed=true;}
        if(this.pendingCustomerAvatar){customer.profileImage=this.pendingCustomerAvatar;changed=true;}
        if(birthDate)customer.birthDate=birthDate;
        if(changed||birthDate)this.saveData();
        this.pendingCustomerAvatar=null;
      };
      $('edit-cust-name').insertAdjacentHTML('afterend','<label class="mt-3 block text-xs font-bold text-slate-700">Doğum Tarihi<input id="edit-cust-birth" type="text" placeholder="GG.AA.YYYY" class="mt-1 w-full px-3 py-2 border rounded-xl text-sm"></label>');
      $('edit-cust-avatar').addEventListener('change', async (event) => {
        const file=event.target.files?.[0];
        if(!file)return;
        window.__app.pendingCustomerAvatar=await compressImage(file,512,0.78);
        const preview=$('edit-cust-avatar-preview');
        preview.style.backgroundImage=`url("${window.__app.pendingCustomerAvatar}")`;
        preview.classList.remove('hidden');
      });
    }
    const vehicleForm = $('vehicle-form');
    if (vehicleForm && !$('vehicle-scan-tools')) {
      const tools = document.createElement('div'); tools.id='vehicle-scan-tools'; tools.className='sm:col-span-2 p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-2';
      tools.innerHTML='<label class="block text-xs font-bold text-blue-900">Ruhsat/araç görseli yükle ve metni oku<input id="vehicle-image-file" type="file" accept="image/*" class="mt-2 block w-full text-xs"></label><div class="flex gap-2"><button id="vehicle-image-read" type="button" class="px-3 py-2 bg-blue-700 text-white rounded-lg text-xs font-bold">Görseli Oku</button><span id="vehicle-image-status" class="self-center text-xs"></span></div><div id="vehicle-image-preview" class="hidden h-32 w-32 rounded-lg bg-contain bg-no-repeat bg-center border"></div>';
      const actions=vehicleForm.querySelector('div.pt-2.border-t');
      if(actions)actions.before(tools);else vehicleForm.append(tools);
      $('vehicle-image-file').addEventListener('change', async(e)=>{const f=e.target.files?.[0];if(!f)return;window.__app.pendingVehicleImage=await compressImage(f);$('vehicle-image-preview').style.backgroundImage=`url("${window.__app.pendingVehicleImage}")`;$('vehicle-image-preview').classList.remove('hidden');});
      $('vehicle-image-read').addEventListener('click',readVehicleImage);
      const originalSave=window.__app.saveVehicleForm.bind(window.__app);
      window.__app.saveVehicleForm=function(event){originalSave(event);const v=this.data.vehicles.find((item)=>item.id===this.editingVehicleId)||this.data.vehicles[this.data.vehicles.length-1];if(v&&this.pendingVehicleImage){v.documentImage=this.pendingVehicleImage;this.pendingVehicleImage=null;this.saveData();}};
    }
  }

  async function recognize(fileOrData) {
    if (!window.Tesseract) throw new Error('OCR kitaplığı yüklenemedi. İnternet bağlantısını kontrol edin.');
    const result = await window.Tesseract.recognize(fileOrData, 'tur+eng', { logger: (m) => { const el=$('identity-status')||$('vehicle-image-status'); if(el&&m.status==='recognizing text')el.textContent=`Okunuyor: %${Math.round((m.progress||0)*100)}`; } });
    return result.data.text || '';
  }

  async function readIdentityImage() {
    const file=$('identity-file')?.files?.[0]; if(!file)return;
    const status=$('identity-status'); status.textContent='Kimlik analiz ediliyor…';
    try {
      const text=await recognize(file); const lines=text.split(/\n+/).map((v)=>v.trim()).filter(Boolean); const flat=lines.join(' ');
      const tc=flat.match(/\b[1-9][0-9]{10}\b/)?.[0] || '';
      const date=flat.match(/\b(0?[1-9]|[12][0-9]|3[01])[.\-/ ](0?[1-9]|1[0-2])[.\-/ ](19|20)\d{2}\b/)?.[0] || '';
      const phone=flat.match(/(?:\+?90\s*)?0?5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/)?.[0] || '';
      const nameLine=lines.find((line)=>/\b(AD|SOYAD|SURNAME|GIVEN|NAME)\b/i.test(line));
      let name=''; if(nameLine){name=nameLine.replace(/.*(?:AD|SOYAD|SURNAME|GIVEN\s*NAME)\s*[:.]?\s*/i,'').trim();}
      if(!name) name=lines.filter((line)=>/^[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ ]{4,}$/.test(line) && !/TURKIYE|REPUBLIC|IDENTITY|KIMLIK|CUMHURIYET/i.test(line)).slice(0,2).join(' ');
      if(name)$('edit-cust-name').value=name;
      if(tc)$('edit-cust-tc').value=tc;
      if(phone)$('edit-cust-phone').value=phone;
      if(date)$('edit-cust-birth').value=date;
      if(lines.some((line)=>/B SINIFI|DRIVING|EHLIYET/i.test(line))) $('edit-cust-license').value=lines.find((line)=>/B SINIFI|DRIVING|EHLIYET/i.test(line));
      window.__app.pendingIdentityImage=await compressImage(file);
      status.textContent='Okuma tamamlandı. Lütfen alanları doğrulayın.';
    } catch(error){status.textContent=error.message||'Görsel okunamadı.';}
  }

  async function readVehicleImage() {
    const file=$('vehicle-image-file')?.files?.[0];if(!file)return;
    const status=$('vehicle-image-status');status.textContent='Araç belgesi analiz ediliyor…';
    try {
      const text=await recognize(file);const flat=text.replace(/\n/g,' ');
      const plate=flat.match(/\b(?:0?[1-9]|[1-7][0-9]|8[01])\s?[A-ZÇĞİÖŞÜ]{1,3}\s?\d{2,4}\b/i)?.[0];
      const year=flat.match(/\b(?:19|20)\d{2}\b/)?.[0];const km=flat.match(/\b\d{2,3}[., ]?\d{3}\s*(?:KM|KILOMETRE)?\b/i)?.[0]?.replace(/\D/g,'');
      const make=['Toyota','Fiat','Renault','Volkswagen','Ford','Peugeot','Hyundai','Opel','BMW','Mercedes','Citroen','Skoda','Honda','Dacia'].find((brand)=>new RegExp(brand,'i').test(flat));
      if(plate)$('form-veh-plate').value=plate.toUpperCase();if(year)$('form-veh-year').value=year;if(km)$('form-veh-km').value=km;if(make)$('form-veh-brand').value=make;
      window.__app.pendingVehicleImage=await compressImage(file);status.textContent='Okuma tamamlandı; plakayı ve araç bilgilerini kontrol edin.';
    }catch(error){status.textContent=error.message||'Belge okunamadı.';}
  }

  function installFinanceAndStatusControls() {
    const app=window.__app;
    if (!app || app.__enhancementHooksInstalled) return;
    app.__enhancementHooksInstalled=true;
    const oldRender=app.render.bind(app);
    app.render=function(){
      const archiveChanged=archiveClosedPeriods(this);
      oldRender();
      if(archiveChanged)this.saveData();
      setTimeout(()=>{addCustomerAndVehicleDetails();fillAdvancedSettings();},0);
    };
    const oldDashboard=app.renderDashboard.bind(app);
    app.renderDashboard=function(){
      oldDashboard();
      const now=new Date();
      const totals=calculatePeriodTotals(this,now.getFullYear(),now.getMonth()+1);
      const currency=this.data.settings.currency||'₺';
      $('stat-total-ciro').textContent=`${totals.revenue.toLocaleString('tr-TR')} ${currency}`;
      $('stat-collected-sum').textContent=`${totals.collected.toLocaleString('tr-TR')} ${currency}`;
      $('stat-remaining-sum').textContent=`${totals.remaining.toLocaleString('tr-TR')} ${currency}`;
    };
    const oldReservationSave=app.saveReservationForm.bind(app);
    app.saveReservationForm=function(event){
      syncPaidAmount(); updatePaymentStatus();
      const status=$('form-res-status');
      if(status?.value!=='cancelled') autoStatus(true);
      const payments=this.__rentalPayments || {deposit:Number($('form-res-paid')?.value||0),pickup:0,collected:Number($('form-res-paid')?.value||0),remaining:Number($('form-res-remaining')?.value||0)};
      const creditType=$('form-res-credit-type')?.value||'standard';
      const installmentRows=creditType==='installment'?readInstallmentInputs():[];
      const installments=creditType==='installment'?installmentRows.length:0;
      const dueDate=$('form-res-due-date')?.value||'';
      const currentId=this.editingReservationId;
      oldReservationSave(event);
      const record=currentId?this.data.reservations.find((r)=>r.id===currentId):this.data.reservations[this.data.reservations.length-1];
      if(record){
        const installmentCollected=installmentRows.reduce((sum,row)=>sum+Number(row.paidAmount||0),0);
        record.depositPaidAmount=payments.deposit;
        record.pickupPaidAmount=payments.pickup;
        record.paidAmount=Math.min(Number(record.totalAmount||0),payments.collected+installmentCollected);
        record.remainingAmount=Math.max(0,Number(record.totalAmount||0)-record.paidAmount);
        record.creditType=creditType;
        record.installmentCount=installments;
        record.firstDueDate=dueDate||installmentRows[0]?.dueDate||'';
        record.installments=installmentRows;
        record.paymentStatus=record.remainingAmount<=0?'paid':(record.paidAmount>0?'partial':'unpaid');
        this.saveData();
        this.render();
      }
    };
    const oldEditReservation=app.editReservation.bind(app);
    app.editReservation=function(id){
      addRentalFields();
      oldEditReservation(id);
      const record=this.data.reservations.find((r)=>r.id===id);
      if(!record)return;
      $('form-res-credit-type').value=record.creditType||'standard';
      $('form-res-installments').value=record.installmentCount||record.installments?.length||1;
      $('form-res-due-date').value=record.firstDueDate||'';
      $('form-res-paid').value=record.depositPaidAmount??record.paidAmount??0;
      $('form-res-paid').dataset.deposit=String(record.depositPaidAmount??record.paidAmount??0);
      $('form-res-pickup-paid').value=record.pickupPaidAmount||0;
      updatePaymentStatus();
      renderInstallmentInputs(true);
    };
    app.addMaintenance=function(id,event){
      event.preventDefault();
      const form=event.target;
      const fields=new FormData(form);
      const vehicle=this.data.vehicles.find((v)=>v.id===id);
      if(!vehicle)return;
      const parts=fields.getAll('parts').map(String);
      const description=String(fields.get('description')||'').trim();
      if(!description&&!parts.length){this.showToast('Bakım parçası veya tamir açıklaması girin','error');return;}
      const maintenanceKm=Number(fields.get('maintenanceKm')||vehicle.currentKm||0);
      const nextServiceKm=Number(fields.get('nextServiceKm')||0);
      vehicle.currentKm=Math.max(Number(vehicle.currentKm||0),maintenanceKm);
      vehicle.maintenanceRecords=vehicle.maintenanceRecords||[];
      vehicle.maintenanceRecords.push({
        date:new Date().toISOString().slice(0,10),maintenanceKm,nextServiceKm,
        description,parts,cost:Number(fields.get('cost')||0),service:String(fields.get('service')||'').trim()
      });
      this.saveData();
      this.render();
      showVehicleDetails(id);
    };
    const originalFinance=app.renderFinance.bind(app);
    app.renderFinance=function(){originalFinance();renderRevenuePanel(this);renderCreditFinance(this);};
  }

  function getArchivedTotals(app, mode, year, month) {
    const archive=app.data.settings?.revenueArchive||{months:[],years:[]};
    if(mode==='archive')return archive.years.find((entry)=>entry.year===year)||{revenue:0,collected:0,remaining:0,deposit:0,count:0};
    if(mode==='monthly'){
      const saved=archive.months.find((entry)=>entry.year===year&&entry.month===month);
      if(saved)return saved;
      return calculatePeriodTotals(app,year,month);
    }
    return archive.years.find((entry)=>entry.year===year)||calculatePeriodTotals(app,year);
  }

  function renderRevenuePanel(app) {
    let panel=$('period-finance-panel');
    const section=$('tab-content-finance');
    if(!panel){
      panel=document.createElement('section');
      panel.id='period-finance-panel';
      panel.className='bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4';
      section.prepend(panel);
    }
    const mode=app.__financeMode||'monthly';
    const now=new Date();
    const archive=app.data.settings?.revenueArchive||{months:[],years:[]};
    const monthValue=app.__financeMonth||`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
    const selectedYear=Number(app.__financeYear||now.getFullYear());
    const totals=getArchivedTotals(app,mode,selectedYear,Number(monthValue.slice(5,7)));
    const monthNames=['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
    const annualRows=archive.years.map((entry)=>({label:`${entry.year} Yılı`,...entry}));
    const monthlyRows=archive.months.map((entry)=>({label:`${monthNames[entry.month-1]} ${entry.year}`,...entry}));
    const controls=mode==='monthly'
      ? `<label class="text-xs font-semibold">Ay seçin<input id="finance-month-select" type="month" value="${monthValue}" class="mt-1 block rounded-lg border border-slate-300 px-3 py-2"></label>`
      : `<label class="text-xs font-semibold">${mode==='archive'?'Arşiv yılı':'Yıl seçin'}<select id="finance-year-select" class="mt-1 block rounded-lg border border-slate-300 px-3 py-2">${(mode==='archive'?archive.years.map((e)=>e.year):Array.from({length:Math.max(1,now.getFullYear()-2019)},(_,i)=>now.getFullYear()-i)).map((year)=>`<option value="${year}" ${year===selectedYear?'selected':''}>${year}</option>`).join('')}</select></label>`;
    const renderArchiveTable=(title,rows)=>`<div class="space-y-2"><h4 class="font-bold">${title}</h4>${rows.length?`<div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="bg-slate-50 text-left"><th class="p-2">Dönem</th><th class="p-2">Toplam ciro</th><th class="p-2">Tahsil edilen</th><th class="p-2">Kalan</th></tr></thead><tbody>${rows.map((entry)=>`<tr class="border-t"><td class="p-2">${escape(entry.label)}</td><td class="p-2">${money(entry.revenue)}</td><td class="p-2">${money(entry.collected)}</td><td class="p-2">${money(entry.remaining)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="text-sm text-slate-500">Arşiv kaydı bulunmuyor.</p>'}</div>`;
    panel.innerHTML=`<div class="flex flex-wrap items-start justify-between gap-3"><div><h3 class="text-lg font-extrabold">Ciro ve Tahsilat Hesapları</h3><p class="text-xs text-slate-500">Dönem hesapları kiralama başlangıç tarihine göre yapılır; aylık arşivler ve kapanan yıllar ayrı saklanır.</p></div><div class="flex flex-wrap gap-2"><button type="button" data-revenue-mode="monthly" class="rounded-lg px-3 py-2 text-xs font-bold ${mode==='monthly'?'bg-blue-700 text-white':'bg-slate-100 text-slate-700'}">Aylık Ciro</button><button type="button" data-revenue-mode="yearly" class="rounded-lg px-3 py-2 text-xs font-bold ${mode==='yearly'?'bg-blue-700 text-white':'bg-slate-100 text-slate-700'}">Yıllık Ciro</button><button type="button" data-revenue-mode="archive" class="rounded-lg px-3 py-2 text-xs font-bold ${mode==='archive'?'bg-blue-700 text-white':'bg-slate-100 text-slate-700'}">Genel Arşiv</button></div></div><div class="flex flex-wrap items-end gap-3">${controls}<span class="text-xs text-slate-500">${mode==='monthly'?monthNames[Number(monthValue.slice(5,7))-1]+' '+monthValue.slice(0,4):`${selectedYear} yılı`}</span></div>${mode==='archive'?`<div class="space-y-5">${renderArchiveTable('Yıllık Arşiv',annualRows)}${renderArchiveTable('Aylık Arşiv',monthlyRows)}</div>`:''}`;
    panel.querySelectorAll('[data-revenue-mode]').forEach((button)=>button.addEventListener('click',()=>{
      app.__financeMode=button.dataset.revenueMode;
      if(app.__financeMode==='archive')app.__financeYear=archive.years[0]?.year??now.getFullYear()-1;
      app.renderFinance();
    }));
    $('finance-month-select')?.addEventListener('change',(event)=>{app.__financeMonth=event.target.value;app.renderFinance();});
    $('finance-year-select')?.addEventListener('change',(event)=>{app.__financeYear=Number(event.target.value);app.renderFinance();});

    const currency=app.data.settings.currency||'₺';
    $('fin-total-ciro').textContent=`${Number(totals.revenue||0).toLocaleString('tr-TR')} ${currency}`;
    $('fin-total-tahsilat').textContent=`${Number(totals.collected||0).toLocaleString('tr-TR')} ${currency}`;
    $('fin-total-alacak').textContent=`${Number(totals.remaining||0).toLocaleString('tr-TR')} ${currency}`;
    $('fin-total-depozito').textContent=`${Number(totals.deposit||0).toLocaleString('tr-TR')} ${currency}`;
    const label=mode==='monthly'?'Aylık':'Yıllık';
    $('fin-total-ciro').previousElementSibling.textContent=`${label} Toplam Ciro`;
    $('fin-total-tahsilat').previousElementSibling.textContent=`${label} Tahsil Edilen (Peşin + Kapora)`;
    $('fin-total-alacak').previousElementSibling.textContent=`${label} Toplam Kalan Alınacak`;
  }

  function renderCreditFinance(app) {
    const existing=$('credit-installments-panel');if(existing)existing.remove();
    const host=$('finance-debt-list')?.parentElement;if(!host)return;
    const rows=app.data.reservations.filter((r)=>r.creditType==='credit'||r.creditType==='installment');
    const panel=document.createElement('section');panel.id='credit-installments-panel';panel.className='bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3';
    panel.innerHTML=`<div class="flex items-center justify-between"><div><h3 class="font-extrabold">Veresiye & Taksitli İşlemler</h3><p class="text-xs text-slate-500">Toplam ${rows.length} işlem • açık bakiye ${money(rows.reduce((sum,r)=>sum+Number(r.remainingAmount||0),0))}</p></div></div>${rows.length?rows.map((r)=>`<div class="p-3 rounded-xl bg-slate-50 flex flex-wrap items-center justify-between gap-3"><div><b>${escape(r.customerName)}</b> • ${escape(r.vehiclePlate)}<div class="text-xs text-slate-500">${r.creditType==='installment'?`${r.installmentCount||1} taksit`:'Veresiye'} • Vade: ${escape(r.firstDueDate||'—')}</div>${r.installments?.length?`<div class="mt-2 space-y-1 text-xs text-slate-600">${r.installments.map((i,index)=>`<div>Taksit ${i.number}: ${escape(i.dueDate||'—')} ${escape(i.dueTime||'')} • ${money(i.amount)} • ${i.paid?'Ödendi':'Ödenmedi'} (${money(i.paidAmount)}) ${i.paid?'':`<button class="ml-1 rounded bg-emerald-600 px-2 py-1 text-white" onclick="window.__app.sendInstallmentReminder('${escape(r.id)}',${index})">WhatsApp hatırlat</button>`}</div>`).join('')}</div>`:''}</div><div class="text-right text-sm"><b>${money(r.remainingAmount)}</b><div class="text-xs text-slate-500">Tahsil: ${money(r.paidAmount)}</div></div><button class="px-3 py-2 bg-emerald-600 text-white rounded-lg text-xs" onclick="window.__app.collectCreditPayment('${escape(r.id)}')">Tahsilat gir</button><button class="px-3 py-2 bg-blue-600 text-white rounded-lg text-xs" onclick="window.__app.editReservation('${escape(r.id)}')">Düzenle</button></div>`).join(''):'<p class="text-sm text-slate-500">Veresiye/taksit kaydı bulunmuyor.</p>'}`;
    host.after(panel);
    app.collectCreditPayment=function(id){
      const record=this.data.reservations.find((item)=>item.id===id);
      if(!record)return;
      const amount=Number(prompt(`Tahsil edilen tutar (kalan ${Number(record.remainingAmount||0)}):`,record.remainingAmount)||0);
      if(!Number.isFinite(amount)||amount<=0)return;
      const collected=Math.min(Number(record.remainingAmount||0),amount);
      record.paidAmount=Number(record.paidAmount||0)+collected;
      record.remainingAmount=Math.max(0,Number(record.totalAmount||0)-record.paidAmount);
      const unpaid=(record.installments||[]).find((installment)=>!installment.paid);
      if(unpaid){
        unpaid.paidAmount=Math.min(Number(unpaid.amount||0),Number(unpaid.paidAmount||0)+collected);
        unpaid.paid=unpaid.paidAmount>=Number(unpaid.amount||0);
      }
      record.paymentStatus=record.remainingAmount===0?'paid':'partial';
      this.saveData();
      this.render();
    };
    app.sendInstallmentReminder=function(id,index){
      const record=this.data.reservations.find((item)=>item.id===id);
      const installment=record?.installments?.[index];
      if(!record||!installment)return;
      const phone=String(record.customerPhone||'').replace(/\D/g,'');
      if(!phone){this.showToast('Müşterinin telefon numarası kayıtlı değil','error');return;}
      const settings=this.data.settings||{};
      const template=settings.messageTemplates?.installmentReminder||defaultInstallmentTemplate;
      const values={
        musteri_adi:record.customerName||'',
        arac_plaka:record.vehiclePlate||'',
        borc_sebebi:record.notes||'Araç kiralama borcu',
        taksit_no:installment.number||index+1,
        toplam_taksit:record.installmentCount||record.installments.length,
        odenen_taksit:record.installments.filter((item)=>item.paid).length,
        kalan_taksit:record.installments.filter((item)=>!item.paid).length,
        taksit_tutari:money(Math.max(0,Number(installment.amount||0)-Number(installment.paidAmount||0))),
        son_odeme_tarihi:installment.dueDate||'',
        son_odeme_saati:installment.dueTime||'18:00',
        firma_adi:settings.businessName||'Rent A Car'
      };
      const message=Object.entries(values).reduce((text,[key,value])=>text.replaceAll(`{${key}}`,String(value)),template);
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`,'_blank','noopener');
    };
  }

  function init() {
    addLoginUsername(); removePhoneConnect(); ensureDetailModal();
    const app=window.app;
    if(!app){setTimeout(init,20);return;}
    window.__app=app;
    const apiFetch=app.apiFetch.bind(app);
    app.apiFetch=function(url,options={}){
      if(url==='/api/login'&&options.body){try{const body=JSON.parse(options.body);body.username=$('login-username')?.value?.trim()||'';options={...options,body:JSON.stringify(body)};}catch{}}
      return apiFetch(url,options);
    };
    installSettingsPanels();
    installFinanceAndStatusControls();
    attachOcrTools();
    addRentalFields();
    document.addEventListener('click',removePhoneConnect);
    document.addEventListener('change', (event)=>{if(event.target?.matches('#form-res-payment-status'))event.target.dataset.manual='true';});
    const observer=new MutationObserver(()=>{removePhoneConnect();addLoginUsername();attachOcrTools();addRentalFields();addCustomerAndVehicleDetails();});
    observer.observe(document.body,{childList:true,subtree:true});
    setInterval(()=>{if($('reservation-modal')&&!$('reservation-modal').classList.contains('hidden'))addRentalFields();},800);
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
