// =============================================
// CONFIG
// =============================================
const SUPABASE_URL = location.origin;
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoid2ViX2Fub24iLCJleHAiOjE4OTM0NTYwMDB9.wBdcXw4miwMTDPZiAVtuT-927Q0DuLOasNW0r-gDa6w';
const DAY_START_H  = 0;
const DAY_END_H    = 24;
const DAY_MINUTES  = (DAY_END_H - DAY_START_H) * 60; // 1440
const PX_PER_MIN   = 1; // 1 px pr. minut → kolonnehøjde = 960 px

const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_KEY);

// =============================================
// STATE
// =============================================
const state = {
  cars: [],
  bookings: [],
  enabledCars: new Set(),
  weekStart:     getMonday(new Date()),
  selectedDay:   (() => { const d = new Date(); d.setHours(0,0,0,0); return d; })(),
  currentMonth:  (() => { const d = new Date(); d.setDate(1); d.setHours(0,0,0,0); return d; })(),
  viewMode:      'week',       // 'day' | 'week' | 'month'
  currentView:   'calendar',
  adminUnlocked: false,
  editingBookingId: null,      // null = ny booking, string = redigering
};

window.membersCache = [];

// =============================================
// UTILS
// =============================================
function getMonday(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function fmtDayNum(date) {
  return new Date(date).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' });
}

function fmtWeekday(date) {
  return new Date(date).toLocaleDateString('da-DK', { weekday: 'long' });
}

function fmtWeekdayShort(date) {
  return new Date(date).toLocaleDateString('da-DK', { weekday: 'short' });
}

function fmtTime(date) {
  return new Date(date).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
}

function fmtDur(totalMins) {
  const h = Math.floor(totalMins / 60);
  const m = Math.round(totalMins % 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}

function fmtShortDate(date) {
  const d = new Date(date);
  return `${d.getDate()}/${d.getMonth()+1} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

function fmtDateTime(date) {
  return new Date(date).toLocaleDateString('da-DK', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function toLocal(date) {
  const d = new Date(date);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function roundTo15(date) {
  const d = new Date(date);
  d.setMinutes(Math.round(d.getMinutes() / 15) * 15, 0, 0);
  return d;
}

function getISOWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - y) / 86400000) + 1) / 7);
}

// =============================================
// SETTINGS (Supabase settings key/value-tabel)
// =============================================
window.appSettings = {};
const SETTINGS_DEFAULTS = {
  price_standard_low:       '3.0',
  price_standard_high:      '2.0',
  price_standard_threshold: '100',
  price_electric_low:       '2.5',
  price_electric_high:      '1.5',
  price_electric_threshold: '100',
  price_hour:               '15',
  price_day:                '150',
  price_monthly_fee:        '75',
  backup_frequency:         'monthly',   // weekly | biweekly | monthly
  backup_email:             '',
  smtp_host:                'smtp.gmail.com',
  smtp_port:                '587',
  smtp_user:                '',
  smtp_pass:                '',
  smtp_from:                '',
  watermark_enabled:        '0',
  watermark_text:           'PRØVEVERSION',
  watermark_size:           '12',   // % af skærmbredde (vw)
  watermark_opacity:        '13',   // % gennemsigtighed (0–100)
  club_name:                'Delebilsklub',
  booking_max_days:         '14',
  contact_email:            '',
  delivery_km_absurd:       '1000',  // enkelttur over dette antal km kræver bekræftelse ved aflevering
};
function getSetting(key)    { const v = window.appSettings[key]; return (v === undefined || v === null || v === '') ? (SETTINGS_DEFAULTS[key] ?? '') : v; }
async function currentSmtp() {
  await loadSettings();
  const field = (id) => document.getElementById(id)?.value.trim() || '';
  const pass = field('set-smtp_pass') || getSetting('smtp_pass');
  return {
    host: field('set-smtp_host') || getSetting('smtp_host'),
    port: field('set-smtp_port') || getSetting('smtp_port') || '587',
    user: field('set-smtp_user') || getSetting('smtp_user'),
    pass: String(pass || '').replace(/\s+/g, ''),
    from: field('set-smtp_from') || getSetting('smtp_from'),
  };
}
function getSettingNum(key) { return parseFloat(getSetting(key)) || 0; }
async function loadSettings() {
  const { data, error } = await db.from('settings').select('key, value');
  if (error) { console.error('loadSettings', error); return; }
  window.appSettings = {};
  (data || []).forEach(r => { window.appSettings[r.key] = r.value; });
  delete window.appSettings.smtp_pass;
  delete window.appSettings.admin_password;
}
async function saveSetting(key, value) {
  const { error } = await db.from('settings').upsert({ key, value: String(value) }, { onConflict: 'key' });
  if (error) throw error;
  window.appSettings[key] = String(value);
}

// Vandmærke (PRØVEVERSION) på alle sider
function applyWatermark() {
  let wm = document.getElementById('trial-watermark');
  const enabled = getSetting('watermark_enabled') === '1';
  const text    = getSetting('watermark_text') || 'PRØVEVERSION';
  if (!enabled) { if (wm) wm.remove(); return; }
  if (!wm) {
    wm = document.createElement('div');
    wm.id = 'trial-watermark';
    document.body.appendChild(wm);
  }
  wm.textContent = text;
  const size = getSettingNum('watermark_size') || 12;
  wm.style.fontSize = size + 'vw';
  const opacity = getSettingNum('watermark_opacity');
  wm.style.opacity = (opacity ? opacity : 13) / 100;
}

// Brugerens navn øverst ved menuen
function renderUserBadge() {
  const el = document.getElementById('nav-user-badge');
  if (!el) return;
  const prefs = loadPrefs();
  if (prefs?.navn) {
    el.textContent = '👤 ' + prefs.navn;
    el.classList.remove('hidden');
  } else {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

// Vejledning → Kalender: vis rigtige bilnavne og farver
function renderHelpCars() {
  const grid = document.getElementById('help-cars-grid');
  if (grid) {
    const cars = (state.cars || []).filter(c => c.active !== false);
    grid.innerHTML = cars.length
      ? cars.map(c => `<div class="help-car" style="background:${c.color}"><span>${c.name}</span></div>`).join('')
      : '<p style="color:var(--muted)">Ingen biler oprettet endnu.</p>';
  }
  const tip = document.getElementById('help-cars-tip');
  if (tip) {
    const cars = (state.cars || []).filter(c => c.active !== false);
    tip.innerHTML = cars.length
      ? 'Farverne svarer til bilerne: ' + cars.map(c =>
          `<strong style="color:${c.color}">${c.name}</strong>`).join(', ')
      : 'Farverne i kalenderen svarer til de enkelte biler.';
  }
}

// =============================================
// PRICING HELPERS
// =============================================
function getPrices() {
  return {
    hourRate: getSettingNum('price_hour'),
    dayRate:  getSettingNum('price_day'),
  };
}
function kmPriceOf(car) {
  if (car && typeof car === 'object' && car.price_km_low != null && car.price_km_low !== '') {
    return {
      low: Number(car.price_km_low),
      high: Number(car.price_km_high),
      threshold: Number(car.price_km_threshold),
    };
  }
  return {
    low: getSettingNum('price_standard_low'),
    high: getSettingNum('price_standard_high'),
    threshold: getSettingNum('price_standard_threshold'),
  };
}
function calcKmCost(km, car) {
  if (!km || km <= 0) return 0;
  const source = (car && typeof car === 'object')
    ? car
    : (state.cars || []).find(c => c.name === car);
  const p = kmPriceOf(source);
  if (![p.low, p.high, p.threshold].every(Number.isFinite)) return 0;
  return km <= p.threshold ? km * p.low : p.threshold * p.low + (km - p.threshold) * p.high;
}
function carPriceText(car) {
  const p = kmPriceOf(car);
  const kr = n => n.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `Standard km-pris: ${kr(p.low)} kr. op til ${p.threshold} km, derefter ${kr(p.high)} kr.`;
}
function calcTimeCost(durationMins) {
  const p = getPrices();
  const hours = durationMins / 60;
  const fullDays = Math.floor(hours / 24);
  const remHours = hours % 24;
  return fullDays * p.dayRate + remHours * p.hourRate;
}
function fmtKr(amount) {
  return amount.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kr.';
}
function priceFootnote() {
  const p = getPrices();
  const kr = n => n.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fee = getSettingNum('price_monthly_fee');
  const cars = (state.cars || []).map(c => {
    const pr = kmPriceOf(c);
    return `${c.name}: ${kr(pr.low)} kr./km (${kr(pr.high)} over ${pr.threshold} km)`;
  }).join(' · ');
  return (cars ? cars + ' · ' : '') +
    `${kr(p.hourRate)} kr./t · ${kr(p.dayRate)} kr./døgn` +
    (fee ? ` · Fast bidrag ${kr(fee)} kr./md (ikke inkluderet)` : '');
}
function lightenHex(hex, whiteMix = 0.82) {
  const r = parseInt(hex.slice(1,3), 16);
  const g = parseInt(hex.slice(3,5), 16);
  const b = parseInt(hex.slice(5,7), 16);
  return `rgb(${Math.round(r*(1-whiteMix)+255*whiteMix)},${Math.round(g*(1-whiteMix)+255*whiteMix)},${Math.round(b*(1-whiteMix)+255*whiteMix)})`;
}

// =============================================
// USER PREFERENCES (localStorage)
// =============================================
const PREFS_KEY      = 'bilbooking_prefs';
const CAR_FILTER_KEY = 'bilbooking_car_filter';

function loadPrefs() { return JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); }
function savePrefs(memberId, navn, telefon) { localStorage.setItem(PREFS_KEY, JSON.stringify({ memberId, navn, telefon })); if (typeof renderUserBadge === 'function') renderUserBadge(); }
function clearPrefs() { localStorage.removeItem(PREFS_KEY); if (typeof renderUserBadge === 'function') renderUserBadge(); }

// =============================================
// VISNING (skriftstørrelse + sollys-tilstand) — gemmes pr. enhed
// =============================================
const DISPLAY_KEY = 'bilbooking_display';
const DISPLAY_DEFAULTS = { week: 1, hour: 1, date: 1, booking: 1, invert: false };
const DISPLAY_PARTS = ['week', 'hour', 'date', 'booking'];

function loadDisplay() {
  try { return { ...DISPLAY_DEFAULTS, ...JSON.parse(localStorage.getItem(DISPLAY_KEY) || '{}') }; }
  catch { return { ...DISPLAY_DEFAULTS }; }
}
function saveDisplay(d) { localStorage.setItem(DISPLAY_KEY, JSON.stringify(d)); }

// Sæt CSS-variabler og invert-klassen ud fra de gemte værdier
function applyDisplay(d) {
  d = d || loadDisplay();
  const root = document.documentElement;
  DISPLAY_PARTS.forEach(p => root.style.setProperty('--scale-' + p, d[p]));
  root.classList.toggle('invert-mode', !!d.invert);
  const invBtn = document.getElementById('invert-btn');
  if (invBtn) {
    invBtn.classList.toggle('active', !!d.invert);
    invBtn.setAttribute('aria-pressed', d.invert ? 'true' : 'false');
  }
  const invChk = document.getElementById('disp-invert');
  if (invChk) invChk.checked = !!d.invert;
}

// Sæt slider-positioner og %-labels fra de gemte værdier
function syncDisplayControls(d) {
  d = d || loadDisplay();
  DISPLAY_PARTS.forEach(p => {
    const slider = document.getElementById('disp-' + p);
    const label  = document.getElementById('disp-' + p + '-val');
    const pct = Math.round(d[p] * 100);
    if (slider) slider.value = pct;
    if (label)  label.textContent = pct + '%';
  });
  // Masterslideren viser fælles værdi, hvis alle dele er ens — ellers "Blandet"
  const vals = DISPLAY_PARTS.map(p => d[p]);
  const allEqual = vals.every(v => v === vals[0]);
  const master = document.getElementById('disp-master');
  const masterVal = document.getElementById('disp-master-val');
  if (master) master.value = Math.round((allEqual ? vals[0] : 1) * 100);
  if (masterVal) masterVal.textContent = allEqual ? Math.round(vals[0] * 100) + '%' : 'Blandet';
}

function initDisplayControls() {
  const invBtn = document.getElementById('invert-btn');
  const dispBtn = document.getElementById('display-btn');
  const modal = document.getElementById('display-modal');
  if (!modal) return;

  // Sollys-knap på forsiden: slå invertering til/fra
  invBtn?.addEventListener('click', () => {
    const d = loadDisplay();
    d.invert = !d.invert;
    saveDisplay(d);
    applyDisplay(d);
    toast(d.invert ? 'Sollys-tilstand slået til' : 'Sollys-tilstand slået fra', 'info', 1500);
  });

  const openModal = () => { syncDisplayControls(); applyDisplay(); modal.classList.remove('hidden'); };
  const closeModal = () => modal.classList.add('hidden');
  dispBtn?.addEventListener('click', openModal);
  document.getElementById('disp-close')?.addEventListener('click', closeModal);
  document.getElementById('disp-done')?.addEventListener('click', closeModal);
  modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });

  // Masterslider: sætter alle fire dele til samme størrelse
  document.getElementById('disp-master')?.addEventListener('input', e => {
    const factor = Number(e.target.value) / 100;
    const d = loadDisplay();
    DISPLAY_PARTS.forEach(p => d[p] = factor);
    saveDisplay(d);
    applyDisplay(d);
    syncDisplayControls(d);
  });

  // Individuelle slidere
  DISPLAY_PARTS.forEach(p => {
    document.getElementById('disp-' + p)?.addEventListener('input', e => {
      const d = loadDisplay();
      d[p] = Number(e.target.value) / 100;
      saveDisplay(d);
      applyDisplay(d);
      syncDisplayControls(d);
    });
  });

  // Checkboks for sollys-tilstand inde i panelet
  document.getElementById('disp-invert')?.addEventListener('change', e => {
    const d = loadDisplay();
    d.invert = e.target.checked;
    saveDisplay(d);
    applyDisplay(d);
  });

  // "Tilpas hver del"
  document.getElementById('disp-advanced-toggle')?.addEventListener('click', () => {
    document.getElementById('disp-advanced')?.classList.toggle('hidden');
  });

  // Nulstil til standard
  document.getElementById('disp-reset')?.addEventListener('click', () => {
    const d = { ...DISPLAY_DEFAULTS };
    saveDisplay(d);
    applyDisplay(d);
    syncDisplayControls(d);
    toast('Visning nulstillet', 'info', 1500);
  });

  syncDisplayControls();
}

// Anvend straks, så der ikke blinker (scriptet kører nederst i body)
applyDisplay();

// Fyld et <select>-element med tidsintervaller á 15 min (00:00 – 23:45)
function buildTimeSelect(id) {
  const sel = document.getElementById(id);
  const pad = n => String(n).padStart(2, '0');
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 15) {
      const v = `${pad(h)}:${pad(m)}`;
      const opt = document.createElement('option');
      opt.value = opt.textContent = v;
      sel.appendChild(opt);
    }
  }
}
['bm-start-time', 'bm-end-time', 'dlm-end-time'].forEach(buildTimeSelect);

// Sæt dato+tid-inputs fra et Date-objekt (local time)
function setDT(dateId, timeId, date) {
  const local = toLocal(new Date(date)); // "YYYY-MM-DDTHH:MM" i lokaltid
  document.getElementById(dateId).value = local.slice(0, 10);
  const totalMins = parseInt(local.slice(11, 13)) * 60 + parseInt(local.slice(14, 16));
  const snapped = Math.round(totalMins / 15) * 15;
  const sh = Math.floor(snapped / 60) % 24;
  const sm = snapped % 60;
  const pad = n => String(n).padStart(2, '0');
  document.getElementById(timeId).value = `${pad(sh)}:${pad(sm)}`;
}

// Læs Date fra dato+tid-inputs (local time)
function getDT(dateId, timeId) {
  const d = document.getElementById(dateId).value;
  const t = document.getElementById(timeId).value;
  if (!d || !t) return null;
  return new Date(`${d}T${t}`);
}

// Finder konflikter og næste ledige tidspunkt for en bil
function findConflictInfo(carId, startTime, endTime, excludeId = null) {
  const s = new Date(startTime);
  const e = new Date(endTime);

  const conflicts = state.bookings
    .filter(b =>
      b.car_id === carId && bookingOccupiesTime(b.status) &&
      (!excludeId || b.id !== excludeId) &&
      new Date(b.start_time) < e && new Date(b.end_time) > s
    )
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));

  if (!conflicts.length) return null;

  const first = conflicts[0];

  // Rykker "ledig fra" fremad så længe der er sammenhængende bookinger
  let nextFree = new Date(first.end_time);
  let changed = true;
  while (changed) {
    changed = false;
    for (const b of state.bookings) {
      if (b.car_id !== carId || !bookingOccupiesTime(b.status)) continue;
      if (excludeId && b.id === excludeId) continue;
      const bs = new Date(b.start_time), be = new Date(b.end_time);
      if (bs <= nextFree && be > nextFree) { nextFree = be; changed = true; }
    }
  }

  return { first, nextFree };
}

function cap(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// =============================================
// TOAST
// =============================================
function toast(msg, type = 'info', duration = 3500) {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  document.getElementById('toast-container').appendChild(t);
  setTimeout(() => t.remove(), duration);
}

// =============================================
// DB FUNCTIONS
// =============================================
async function freshCar(carId) {
  const { data, error } = await db.from('cars').select('*').eq('id', carId).single();
  if (error) throw error;
  const idx = state.cars.findIndex(c => c.id === carId);
  if (idx >= 0) state.cars[idx] = { ...state.cars[idx], ...data };
  return data;
}

async function loadCars() {
  const { data, error } = await db.from('cars').select('*').eq('active', true).order('name');
  if (error) throw error;
  state.cars = data;
  if (state.enabledCars.size === 0) {
    const saved = JSON.parse(localStorage.getItem(CAR_FILTER_KEY) || 'null');
    if (saved?.length) {
      data.forEach(c => { if (saved.includes(c.id)) state.enabledCars.add(c.id); });
      if (state.enabledCars.size === 0) data.forEach(c => state.enabledCars.add(c.id));
    } else {
      data.forEach(c => state.enabledCars.add(c.id));
    }
  }
}

async function loadBookingsForCurrentView() {
  let from, to;
  if (state.viewMode === 'day') {
    from = addDays(state.selectedDay, -1);
    to   = addDays(state.selectedDay, 2);
  } else if (state.viewMode === 'week') {
    from = addDays(state.weekStart, -1);
    to   = addDays(state.weekStart, 8);
  } else {
    const y = state.currentMonth.getFullYear(), m = state.currentMonth.getMonth();
    from = getMonday(new Date(y, m, 1));
    to   = addDays(new Date(y, m + 1, 0), 7);
  }
  await loadBookings(from, to);
}

async function loadBookings(from, to) {
  const { data, error } = await db
    .from('bookings')
    .select('*, cars(name, color)')
    .gte('end_time',   from.toISOString())
    .lte('start_time', to.toISOString())
    .in('status', ['active', 'completed'])
    .order('start_time');
  if (error) throw error;
  state.bookings = data;
}


async function loadMembers() {
  const { data, error } = await db.from('members').select('*').order('navn');
  if (error) { console.error('loadMembers', error); return; }
  window.membersCache = data || [];
}

async function logActivity(actionType, carId, bookingId, userName, details) {
  const { error } = await db.from('activity_log').insert({
    action_type: actionType,
    car_id:      carId     || null,
    booking_id:  bookingId || null,
    user_name:   userName  || null,
    details:     details   || {},
  });
  if (error) console.error('Log error:', error);
}

function bookingOccupiesTime(status) {
  return status !== 'cancelled';
}
function bookingsOverlap(existingBookings, carId, startTime, endTime, excludeId = null) {
  const s = new Date(startTime), e = new Date(endTime);
  return existingBookings.some(b => {
    if (b.car_id !== carId || !bookingOccupiesTime(b.status)) return false;
    if (excludeId && b.id === excludeId) return false;
    return s < new Date(b.end_time) && e > new Date(b.start_time);
  });
}
function billableKm(startKm, endKm, claimed) {
  const start = Number(startKm), end = Number(endKm);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  let segments = [[start, end]];
  for (const range of claimed || []) {
    const cs = Number(range[0]), ce = Number(range[1]);
    if (!Number.isFinite(cs) || !Number.isFinite(ce) || ce <= cs) continue;
    const next = [];
    for (const [s, e] of segments) {
      if (ce <= s || cs >= e) { next.push([s, e]); continue; }
      if (cs > s) next.push([s, cs]);
      if (ce < e) next.push([ce, e]);
    }
    segments = next;
  }
  return segments.reduce((sum, [s, e]) => sum + (e - s), 0);
}
function deliveryClaimsFirst(a, b) {
  const ta = new Date(a.created_at || 0).getTime();
  const tb = new Date(b.created_at || 0).getTime();
  if (ta !== tb) return ta < tb;
  return String(a.id || '') < String(b.id || '');
}
function billableKmForDelivery(delivery, deliveries) {
  const earlier = (deliveries || []).filter(d =>
    d && d.car_id === delivery.car_id && d.id !== delivery.id && deliveryClaimsFirst(d, delivery)
  );
  return billableKm(delivery.start_km, delivery.end_km, earlier.map(d => [d.start_km, d.end_km]));
}

async function findDbBookingOverlap(carId, startTime, endTime, excludeId = null) {
  let q = db.from('bookings').select('id,user_name,start_time,end_time,status')
    .eq('car_id', carId)
    .neq('status', 'cancelled')
    .lt('start_time', new Date(endTime).toISOString())
    .gt('end_time', new Date(startTime).toISOString());
  if (excludeId) q = q.neq('id', excludeId);
  const { data, error } = await q.limit(1);
  if (error) throw error;
  return data?.[0] || null;
}

async function deliveriesForCars(carIds) {
  const ids = [...new Set((carIds || []).filter(Boolean))];
  if (!ids.length) return [];
  const { data, error } = await db.from('deliveries')
    .select('id,car_id,start_km,end_km,created_at,booking_id')
    .in('car_id', ids);
  if (error) return [];
  return data || [];
}

async function createBooking(data) {
  const { data: existing } = await db
    .from('bookings').select('id')
    .eq('car_id', data.car_id).neq('status', 'cancelled')
    .lt('start_time', data.end_time).gt('end_time', data.start_time);

  if (existing && existing.length > 0)
    throw new Error('Bilen er allerede booket i dette tidsrum — dobbelttjekket mod databasen.');

  const { data: created, error } = await db.from('bookings').insert(data).select().single();
  if (error) throw error;

  await logActivity('booking_oprettet', data.car_id, created.id, data.user_name, {
    start_time: data.start_time, end_time: data.end_time,
    expected_km: data.expected_km, start_km: data.start_km,
  });
  return created;
}

async function updateBooking(bookingId, data) {
  const { data: existing } = await db
    .from('bookings').select('id')
    .eq('car_id', data.car_id).neq('status', 'cancelled')
    .neq('id', bookingId)
    .lt('start_time', data.end_time).gt('end_time', data.start_time);

  if (existing && existing.length > 0)
    throw new Error('Bilen er allerede booket i dette tidsrum.');

  const { error } = await db.from('bookings').update({
    car_id: data.car_id,
    user_name: data.user_name, phone: data.phone,
    expected_km: data.expected_km, start_km: data.start_km,
    start_time: data.start_time, end_time: data.end_time, notes: data.notes,
    personal_note: data.personal_note ?? null,
  }).eq('id', bookingId);
  if (error) throw error;

  await logActivity('booking_aendret', data.car_id, bookingId, data.user_name, {
    start_time: data.start_time, end_time: data.end_time,
    expected_km: data.expected_km, start_km: data.start_km,
  });
}

async function cancelBooking(bookingId) {
  const booking = state.bookings.find(b => b.id === bookingId)
    || (await db.from('bookings').select('*').eq('id', bookingId).single()).data;

  const { error } = await db.from('bookings').update({ status: 'cancelled' }).eq('id', bookingId);
  if (error) throw error;

  await logActivity('booking_annulleret', booking.car_id, bookingId, booking.user_name, {
    start_time: booking.start_time, end_time: booking.end_time,
  });
}

// =============================================
// CALENDAR — CAR TOGGLES & NAVIGATION LABEL
// =============================================
function renderCarToggles() {
  const container = document.getElementById('car-toggles');
  container.innerHTML = state.cars.map(car => `
    <button class="toggle-btn ${state.enabledCars.has(car.id) ? 'on' : 'off'}"
      data-car-id="${car.id}"
      style="border-color:${car.color};color:${car.color}">
      <span class="dot" style="background:${car.color}"></span>
      ${car.name}
    </button>`).join('');

  container.querySelectorAll('.toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.carId;
      if (state.enabledCars.has(id)) { state.enabledCars.delete(id); btn.classList.replace('on','off'); }
      else                            { state.enabledCars.add(id);    btn.classList.replace('off','on'); }
      localStorage.setItem(CAR_FILTER_KEY, JSON.stringify([...state.enabledCars]));
      renderCalendarGrid();
    });
  });
}

function renderNavLabel() {
  const el = document.getElementById('week-label');
  if (state.viewMode === 'day') {
    el.textContent = cap(fmtWeekday(state.selectedDay)) + ', ' + fmtDayNum(state.selectedDay);
  } else if (state.viewMode === 'week') {
    const end = addDays(state.weekStart, 6);
    el.textContent = `Uge ${getISOWeek(state.weekStart)} · ${fmtDayNum(state.weekStart)} – ${fmtDayNum(end)} ${state.weekStart.getFullYear()}`;
  } else {
    el.textContent = cap(state.currentMonth.toLocaleDateString('da-DK', { month: 'long', year: 'numeric' }));
  }
}

// =============================================
// CALENDAR — MAIN RENDERING
// =============================================
function renderCalendar() {
  renderCarToggles();
  renderNavLabel();
  renderCalendarGrid();
}

function renderCalendarGrid() {
  const grid = document.getElementById('calendar-grid');
  const enabledCars = state.cars.filter(c => state.enabledCars.has(c.id));

  if (enabledCars.length === 0) {
    grid.innerHTML = `<div class="empty-cal">Slå mindst én bil til for at se kalenderen.</div>`;
    return;
  }

  if (state.viewMode === 'week') {
    const days = Array.from({ length: 7 }, (_, i) => addDays(state.weekStart, i));
    grid.innerHTML = buildTimeline(days, enabledCars);
  } else if (state.viewMode === 'day') {
    grid.innerHTML = buildTimeline([state.selectedDay], enabledCars);
  } else {
    grid.innerHTML = buildMonthView(enabledCars);
  }

  attachCalendarEvents(enabledCars);
}

// =============================================
// CALENDAR — TIMELINE (day & week views)
// =============================================
function buildTimeline(days, enabledCars) {
  const today = new Date(); today.setHours(0,0,0,0);

  // Car legend
  const legend = `
    <div class="car-legend">
      ${enabledCars.map(c => `
        <span class="legend-item">
          <span class="legend-dot" style="background:${c.color}"></span>${c.name}
        </span>`).join('')}
    </div>`;

  // Header: day names
  const headerCells = days.map(day => {
    const isToday = day.toDateString() === today.toDateString();
    return `
      <div class="cal-head-cell${isToday ? ' today' : ''}" data-date="${day.toISOString()}">
        <div class="head-wd">${cap(fmtWeekdayShort(day))}</div>
        <div class="head-num${isToday ? ' is-today' : ''}">${day.getDate()}</div>
        <div class="head-mo">${day.toLocaleDateString('da-DK',{month:'short'})}</div>
      </div>`;
  }).join('');

  // Time labels (left column)
  const timeLabels = Array.from({ length: DAY_END_H - DAY_START_H + 1 }, (_, i) => {
    const h = DAY_START_H + i;
    return `<div class="time-lbl" style="top:${i * 60}px">${String(h).padStart(2,'0')}:00</div>`;
  }).join('');

  // Day columns
  const dayCols = days.map(day => buildDayCol(day, enabledCars)).join('');

  const weekNumHtml = `<div class="week-num-label">Uge<br>${getISOWeek(days[0])}</div>`;

  return `
    ${legend}
    <div class="cal-header-row">
      <div class="cal-time-spacer">${weekNumHtml}</div>
      <div class="cal-head-cells" style="--num-days:${days.length}">${headerCells}</div>
    </div>
    <div class="cal-body">
      <div class="cal-time-col">${timeLabels}</div>
      <div class="cal-days-wrap" style="--num-days:${days.length}">${dayCols}</div>
    </div>`;
}

function buildDayCol(day, enabledCars) {
  const today = new Date(); today.setHours(0,0,0,0);
  const isPast    = day < today;
  const dayStart  = new Date(day); dayStart.setHours(0,0,0,0);
  const dayEnd    = new Date(day); dayEnd.setHours(23,59,59,999);

  // Grid lines
  const lines = Array.from({ length: DAY_END_H - DAY_START_H + 1 }, (_, i) =>
    `<div class="hour-line" style="top:${i*60}px"></div>`
  ).join('') +
  Array.from({ length: DAY_END_H - DAY_START_H }, (_, i) =>
    `<div class="half-line" style="top:${i*60+30}px"></div>`
  ).join('');

  // Bookings for this day, alle aktiverede biler
  const dayBookings = state.bookings.filter(b =>
    enabledCars.some(c => c.id === b.car_id) &&
    new Date(b.start_time) < dayEnd &&
    new Date(b.end_time) > dayStart
  );

  const blocks = dayBookings.map(b => {
    const car = enabledCars.find(c => c.id === b.car_id);
    if (!car) return '';

    const bStart     = new Date(b.start_time);
    const bEnd       = new Date(b.end_time);
    const startsHere = bStart >= dayStart;
    const endsHere   = bEnd   <= dayEnd;

    // Clip top/bottom to this day's boundaries for multi-day bookings
    const clampS = startsHere ? bStart.getHours()*60 + bStart.getMinutes() - DAY_START_H*60 : 0;
    const clampE = endsHere   ? bEnd.getHours()*60   + bEnd.getMinutes()   - DAY_START_H*60 : DAY_MINUTES;
    const h      = Math.max(clampE - clampS, 18);

    const carIdx = enabledCars.findIndex(c => c.id === b.car_id);
    const total  = enabledCars.length;
    const lPct   = (carIdx / total) * 100;
    const wPct   = 100 / total;

    // Visual span markers: dashed edge where the booking bleeds into another day
    let spanCls = '';
    if (!startsHere) spanCls += ' span-closed';
    if (!endsHere)   spanCls += ' span-open';

    // Time label — for multi-day show the actual start/end date so it's clear
    let timeLabel = '';
    if (h >= 28) {
      if (startsHere && endsHere) {
        timeLabel = `<span class="bb-time">${fmtTime(bStart)}–${fmtTime(bEnd)}</span>`;
      } else if (startsHere) {
        timeLabel = `<span class="bb-time">${fmtTime(bStart)} &#9658; ${fmtShortDate(bEnd)}</span>`;
      } else if (endsHere) {
        timeLabel = `<span class="bb-time">&#9668; ${fmtShortDate(bStart)} – ${fmtTime(bEnd)}</span>`;
      } else {
        timeLabel = `<span class="bb-time">&#9668; hele dagen &#9658;</span>`;
      }
    }

    const isCompleted = b.status === 'completed';
    const durLabel = isCompleted && h >= 28
      ? `<span class="bb-dur">${fmtDur(Math.round((bEnd - bStart) / 60000))}</span>` : '';
    return `
      <div class="booking-block${isCompleted ? ' completed' : ''}${spanCls}"
        style="top:${clampS}px;height:${h}px;left:calc(${lPct}% + 1px);width:calc(${wPct}% - 2px);${isCompleted ? `background:${lightenHex(car.color)};color:#1e293b;border-left:3px solid ${car.color};` : `background:${car.color};`}"
        data-booking-id="${b.id}">
        <span class="bb-name">${b.user_name}</span>
        ${timeLabel}
        ${durLabel}
        ${h >= 52 ? `<span class="bb-car">${car.name}</span>` : ''}
      </div>`;
  }).join('');

  // Current time line (today only)
  let nowLine = '';
  if (day.toDateString() === today.toDateString()) {
    const now = new Date();
    const nowMin = (now.getHours()*60 + now.getMinutes()) - DAY_START_H*60;
    if (nowMin > 0 && nowMin < DAY_MINUTES) {
      nowLine = `<div class="now-line" style="top:${nowMin}px"></div>`;
    }
  }

  return `
    <div class="day-col${isPast ? ' past' : ''}" style="height:${DAY_MINUTES}px" data-date="${day.toISOString()}">
      ${lines}${nowLine}${blocks}
      ${!isPast ? '<div class="click-hint">+</div>' : ''}
    </div>`;
}

// =============================================
// CALENDAR — MONTH VIEW
// =============================================
function buildMonthView(enabledCars) {
  const y = state.currentMonth.getFullYear();
  const m = state.currentMonth.getMonth();
  const weeks  = getMonthWeeks(y, m);
  const today  = new Date(); today.setHours(0,0,0,0);
  const dayNames = ['Ma','Ti','On','To','Fr','Lø','Sø'];

  const header = `<div class="month-week-num head">Uge</div>` + dayNames.map(d => `<div class="month-head">${d}</div>`).join('');

  const cells = weeks.flatMap(week => {
    const weekNumCell = `<div class="month-week-num">${getISOWeek(week[0])}</div>`;
    const dayCells = week.map(day => {
      const inMonth  = day.getMonth() === m;
      const isToday  = day.toDateString() === today.toDateString();
      const isPast   = day < today;
      const dStart   = new Date(day); dStart.setHours(0,0,0,0);
      const dEnd     = new Date(day); dEnd.setHours(23,59,59,999);

      const bkgs = state.bookings.filter(b =>
        enabledCars.some(c => c.id === b.car_id) &&
        new Date(b.start_time) < dEnd && new Date(b.end_time) > dStart
      );

      const bars = bkgs.slice(0,3).map(b => {
        const car = enabledCars.find(c => c.id === b.car_id);
        const mCompleted = b.status === 'completed';
        return `<div class="month-event" style="background:${mCompleted ? lightenHex(car?.color || '#94A3B8') : (car?.color || '#94A3B8')};${mCompleted ? 'color:#1e293b;' : ''}">${car?.name}: ${b.user_name}</div>`;
      }).join('');
      const more = bkgs.length > 3 ? `<div class="month-more">+${bkgs.length-3}</div>` : '';

      return `
        <div class="month-cell${!inMonth ? ' other-month' : ''}${isToday ? ' today' : ''}${isPast ? ' past' : ''}"
          data-date="${day.toISOString()}">
          <div class="month-day-num${isToday ? ' is-today' : ''}">${day.getDate()}</div>
          <div class="month-events">${bars}${more}</div>
        </div>`;
    });
    return [weekNumCell, ...dayCells];
  }).join('');

  return `<div class="month-grid">${header}${cells}</div>`;
}

function getMonthWeeks(year, month) {
  const firstDay = new Date(year, month, 1);
  const lastDay  = new Date(year, month + 1, 0);
  const start    = getMonday(firstDay);
  const weeks    = [];
  const cur      = new Date(start);
  do {
    weeks.push(Array.from({length:7}, () => { const d = new Date(cur); cur.setDate(cur.getDate()+1); return d; }));
  } while (cur <= lastDay);
  return weeks;
}

// =============================================
// CALENDAR — EVENT LISTENERS
// =============================================
function attachCalendarEvents(enabledCars) {
  // Klik på booking (aktiv eller afleveret) → detaljevisning
  document.querySelectorAll('.booking-block').forEach(block => {
    block.addEventListener('click', e => {
      e.stopPropagation();
      openDetailModal(block.dataset.bookingId);
    });
  });

  // Klik på fri plads i dagkolonne → booking-modal
  document.querySelectorAll('.day-col:not(.past)').forEach(col => {
    col.addEventListener('click', e => {
      if (e.target.closest('.booking-block')) return;
      const day  = new Date(col.dataset.date);
      const rect = col.getBoundingClientRect();
      const y    = e.clientY - rect.top;
      const mins = Math.round((y / DAY_MINUTES) * DAY_MINUTES / 15) * 15;
      const tot  = DAY_START_H * 60 + Math.max(0, Math.min(mins, DAY_MINUTES - 30));
      day.setHours(Math.floor(tot/60), tot%60, 0, 0);

      // Hvilken bil? Ud fra X-position indenfor kolonnens bredde
      const x      = e.clientX - rect.left;
      const carIdx = Math.max(0, Math.min(Math.floor((x / rect.width) * enabledCars.length), enabledCars.length - 1));
      openBookingModal(enabledCars[carIdx].id, day);
    });
  });

  // Månedvisning: klik på dag → dagvisning
  document.querySelectorAll('.month-cell:not(.other-month)').forEach(cell => {
    cell.addEventListener('click', () => {
      state.selectedDay = new Date(cell.dataset.date);
      state.selectedDay.setHours(0,0,0,0);
      setViewMode('day');
    });
  });
}

// =============================================
// VIEW MODE SWITCHER
// =============================================
function setViewMode(mode) {
  state.viewMode = mode;
  if (mode === 'week') state.weekStart = getMonday(state.selectedDay);
  if (mode === 'month') state.currentMonth = new Date(state.selectedDay.getFullYear(), state.selectedDay.getMonth(), 1);

  document.querySelectorAll('.view-mode-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.mode === mode));

  loadBookingsForCurrentView().then(() => {
    renderNavLabel();
    renderCalendarGrid();
  });
}

document.querySelectorAll('.view-mode-btn').forEach(btn =>
  btn.addEventListener('click', () => setViewMode(btn.dataset.mode)));

// =============================================
// BOOKING MODAL — OPRET & REDIGER
// =============================================
function openBookingModal(carId, suggestedStart, editingBooking = null) {
  const car = state.cars.find(c => c.id === carId);
  if (!car) return;

  state.editingBookingId = editingBooking ? editingBooking.id : null;

  const suggestedEnd = new Date(suggestedStart);
  suggestedEnd.setHours(suggestedEnd.getHours() + 1);

  const selectorWrap  = document.getElementById('bm-car-selector-wrap');
  const badgeWrap     = document.getElementById('bm-car-badge-wrap');

  // Bilvælgeren vises altid — også ved redigering, så man kan skifte bil
  selectorWrap.classList.remove('hidden');
  badgeWrap.classList.add('hidden');

  let listCars = state.cars.filter(c => state.enabledCars.has(c.id));
  // Sørg for at bookingens egen bil altid er med (også hvis den er fravalgt i kalenderen)
  if (!listCars.some(c => c.id === carId)) {
    const ownCar = state.cars.find(c => c.id === carId);
    if (ownCar) listCars = [ownCar, ...listCars];
  }
  const selector = document.getElementById('bm-car-selector');
  selector.innerHTML = listCars.map(c => `
    <button type="button" class="car-select-btn${c.id === carId ? ' selected' : ''}"
      data-car-id="${c.id}" style="background:${c.color}">
      ${c.name}
    </button>`).join('');

  document.getElementById('bm-car-id').value = carId;

  // Hent og vis bilens aktuelle km-stand live (aldrig en frossen værdi)
  const showLiveKm = (cId) => {
    const stateCar = state.cars.find(c => c.id === cId);
    document.getElementById('bm-start-km').value = stateCar?.current_km ?? 0;
    freshCar(cId).then(fc => {
      if (document.getElementById('bm-car-id').value === cId)
        document.getElementById('bm-start-km').value = fc?.current_km ?? 0;
    }).catch(() => {});
  };

  selector.querySelectorAll('.car-select-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selector.querySelectorAll('.car-select-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      const selectedId = btn.dataset.carId;
      document.getElementById('bm-car-id').value = selectedId;
      showLiveKm(selectedId);
      refreshCarButtons();
    });
  });

  refreshCarButtons();
  showLiveKm(carId);

  setDT('bm-start-date', 'bm-start-time', editingBooking ? new Date(editingBooking.start_time) : roundTo15(suggestedStart));
  setDT('bm-end-date',   'bm-end-time',   editingBooking ? new Date(editingBooking.end_time)   : roundTo15(suggestedEnd));

  // Populate member dropdown
  const memberSel = document.getElementById('bm-member');
  if (memberSel) {
    memberSel.innerHTML = '<option value="">Vælg dit navn...</option>';
    (window.membersCache || []).forEach(m => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.navn;
      memberSel.appendChild(opt);
    });
    const prefs = loadPrefs();
    if (editingBooking) {
      const match = (window.membersCache || []).find(m => m.navn === editingBooking.user_name);
      if (match) memberSel.value = match.id;
    } else if (prefs?.memberId) {
      memberSel.value = prefs.memberId;
    }
    const selMember = (window.membersCache || []).find(m => m.id === memberSel.value);
    document.getElementById('bm-phone').value = selMember ? selMember.telefon : (editingBooking?.phone || '');
    document.getElementById('bm-email').value = selMember?.email || '';
    document.getElementById('bm-remember').checked = !!prefs;
  }

  document.getElementById('bm-exp-km').value = editingBooking ? editingBooking.expected_km : '';
  document.getElementById('bm-notes').value  = editingBooking ? (editingBooking.notes || '') : '';
  document.getElementById('bm-personal-note').value = editingBooking ? (editingBooking.personal_note || '') : '';

  // Show warning if editing a completed booking
  document.getElementById('bm-completed-warn')?.classList.toggle(
    'hidden', !editingBooking || editingBooking.status !== 'completed');

  document.getElementById('bm-submit').textContent = editingBooking ? 'Gem ændringer' : 'Book bil';
  document.getElementById('bm-modal-title').textContent = editingBooking ? 'Rediger booking' : 'Ny booking';

  showError('bm-error', '');
  onStartChange(); // trigger past-date warning if needed
  document.getElementById('booking-modal').classList.remove('hidden');
  document.getElementById('bm-member')?.focus();
}


function refreshCarButtons() {
  const selector = document.getElementById('bm-car-selector');
  if (!selector || document.getElementById('bm-car-selector-wrap').classList.contains('hidden')) return;
  const start = getDT('bm-start-date', 'bm-start-time');
  const end   = getDT('bm-end-date',   'bm-end-time');
  if (!start || !end || end <= start) return;
  const startISO = start.toISOString();
  const endISO   = end.toISOString();
  selector.querySelectorAll('.car-select-btn').forEach(btn => {
    const cId = btn.dataset.carId;
    const occupied = !!findConflictInfo(cId, startISO, endISO, state.editingBookingId);
    btn.disabled = occupied;
    btn.classList.toggle('occupied', occupied);
    if (occupied && btn.classList.contains('selected')) {
      btn.classList.remove('selected');
      const firstFree = selector.querySelector('.car-select-btn:not([disabled])');
      if (firstFree) {
        firstFree.classList.add('selected');
        document.getElementById('bm-car-id').value = firstFree.dataset.carId;
        const fc = state.cars.find(c => c.id === firstFree.dataset.carId);
        if (fc) document.getElementById('bm-start-km').value = fc.current_km || 0;
      } else {
        document.getElementById('bm-car-id').value = '';
      }
    }
  });
}

function onStartChange() {
  const start = getDT('bm-start-date', 'bm-start-time');
  if (!start) return;

  const minsInPast = (Date.now() - start.getTime()) / 60000;
  document.getElementById('bm-past-warn')?.classList.toggle('hidden', minsInPast <= 30);

  const end = getDT('bm-end-date', 'bm-end-time');
  if (!end || end <= start) {
    const newEnd = new Date(start);
    newEnd.setHours(newEnd.getHours() + 1);
    setDT('bm-end-date', 'bm-end-time', newEnd);
  }
}
['bm-start-date', 'bm-start-time'].forEach(id =>
  document.getElementById(id).addEventListener('change', onStartChange));

['bm-start-date','bm-start-time','bm-end-date','bm-end-time'].forEach(id => {
  document.getElementById(id)?.addEventListener('change', refreshCarButtons);
});

document.getElementById('bm-member')?.addEventListener('change', function() {
  const m = (window.membersCache || []).find(mb => mb.id === this.value);
  document.getElementById('bm-phone').value = m ? m.telefon : '';
  document.getElementById('bm-email').value = m?.email || '';
});

function closeBookingModal() {
  document.getElementById('booking-modal').classList.add('hidden');
  state.editingBookingId = null;
}
document.getElementById('bm-close').addEventListener('click', closeBookingModal);
document.getElementById('bm-cancel').addEventListener('click', closeBookingModal);

document.getElementById('bm-submit').addEventListener('click', async () => {
  const memberId = document.getElementById('bm-member')?.value;
  const member   = (window.membersCache || []).find(m => m.id === memberId);
  if (!member) return showError('bm-error', 'Vælg dit navn på listen.');
  const email = document.getElementById('bm-email').value.trim();
  if (!email) return showError('bm-error', 'Skriv mailadressen. Den gemmes på brugeren og bruges til kalenderen.');
  if (!validEmail(email)) return showError('bm-error', 'Mailadressen er ikke gyldig.');

  requirePin(memberId, async () => {
    const carId        = document.getElementById('bm-car-id').value;
    const name         = member.navn  || '';
    const phone        = member.telefon || '';
    const expKm        = parseInt(document.getElementById('bm-exp-km').value, 10);
    const freshCarRow  = await freshCar(carId);
    const existingBooking = state.editingBookingId
      ? state.bookings.find(x => x.id === state.editingBookingId)
      : null;
    // Start-km er altid bilens aktuelle (live) km-stand — aldrig frosset ved booking
    const startKm = freshCarRow.current_km ?? 0;
    document.getElementById('bm-start-km').value = startKm;
    const notes        = document.getElementById('bm-notes').value.trim();
    const personalNote = document.getElementById('bm-personal-note').value.trim();

    const emailError = await saveMemberEmail(member, email);
    if (emailError) return showError('bm-error', emailError);

    if (!expKm || expKm < 0) return showError('bm-error', 'Forventet km skal være større end 0.');

    const startTime = getDT('bm-start-date', 'bm-start-time');
    const endTime   = getDT('bm-end-date', 'bm-end-time');
    if (!startTime || !endTime) return showError('bm-error', 'Vælg start- og sluttidspunkt.');
    if (endTime <= startTime)   return showError('bm-error', 'Sluttidspunkt skal være efter starttidspunkt.');

    const conflict = findConflictInfo(carId, startTime.toISOString(), endTime.toISOString(), state.editingBookingId);
    if (conflict) {
      const { first, nextFree } = conflict;
      const el = document.getElementById('bm-error');
      el.innerHTML =
        `Bilen er optaget <strong>${fmtDateTime(first.start_time)} – ${fmtTime(first.end_time)}</strong>` +
        ` (booket af ${first.user_name}).<br>` +
        `<strong>Ledig fra: ${fmtDateTime(nextFree)}</strong>`;
      el.classList.remove('hidden');
      return;
    }

    const btn = document.getElementById('bm-submit');
    btn.disabled = true;

    try {
      const bookingData = {
        car_id: carId, user_name: name, phone,
        expected_km: expKm, start_km: startKm,
        start_time: startTime.toISOString(), end_time: endTime.toISOString(), notes,
        personal_note: personalNote || null,
      };

      if (state.editingBookingId) {
        await updateBooking(state.editingBookingId, bookingData);
        toast('Booking opdateret', 'success');
      } else {
        await createBooking(bookingData);
        toast(`Booking oprettet for ${state.cars.find(c=>c.id===carId)?.name}`, 'success');
      }

      if (document.getElementById('bm-remember').checked && member) savePrefs(member.id, member.navn, member.telefon);
      else clearPrefs();

      closeBookingModal();
      await loadBookingsForCurrentView();
      renderCalendarGrid();
      if (state.adminUnlocked) loadAllBookingsAdmin();
    } catch (err) {
      showError('bm-error', err.message || 'Fejl — prøv igen.');
    } finally {
      btn.disabled = false;
      btn.textContent = state.editingBookingId ? 'Gem ændringer' : 'Book bil';
    }
  });
});

// =============================================
// DETAIL MODAL
// =============================================
async function openDetailModal(bookingId) {
  let b = state.bookings.find(x => x.id === bookingId);
  if (!b) {
    const res = await db.from('bookings').select('*, cars(name,color)').eq('id', bookingId).single();
    b = res.data;
  }
  if (!b) return;
  const car = b.cars || state.cars.find(c => c.id === b.car_id);

  const isActive = b.status === 'active';
  let deliveryHtml = '';
  if (!isActive) {
    const { data: del } = await db.from('deliveries').select('*').eq('booking_id', bookingId).maybeSingle();
    if (del) {
      deliveryHtml = `
        <div class="dm-row"><label>Afleveret</label><span>${fmtDateTime(del.created_at)}</span></div>
        <div class="dm-row"><label>Km kørt</label><span>${del.km_driven?.toLocaleString('da-DK')} km</span></div>
        <div class="dm-row"><label>Km-stand ved aflevering</label><span>${del.end_km?.toLocaleString('da-DK')} km</span></div>
        ${del.comments ? `<div class="dm-row"><label>Kommentar</label><span>${del.comments}</span></div>` : ''}
      `;
    }
  }

  // Vis bilens aktuelle (live) km-stand øverst for bookinger, der endnu ikke er afsluttet
  let kmTopHtml = '';
  if (isActive) {
    let liveKm = car?.current_km;
    try { const fc = await freshCar(b.car_id); liveKm = fc?.current_km ?? liveKm; } catch {}
    if (liveKm != null) {
      kmTopHtml =
        `<div class="dm-row"><label>Bilens km-stand nu</label><span>${Number(liveKm).toLocaleString('da-DK')} km</span></div>` +
        `<div class="km-note-red" style="margin:0 0 10px">Aflæs bilens km-stand, når du starter turen. Passer den ikke med tallet her, så skriv det i en note på bookingen og kontakt en administrator.</div>`;
    }
  }

  document.getElementById('dm-content').innerHTML = `
    <div style="margin-bottom:14px">
      <span class="car-badge" style="background:${car?.color}">${car?.name}</span>
    </div>
    ${kmTopHtml}
    <div class="dm-row"><label>Booket af</label><span>${b.user_name}</span></div>
    <div class="dm-row"><label>Telefon</label><span>${b.phone}</span></div>
    <div class="dm-row"><label>Periode</label><span>${fmtDateTime(b.start_time)} → ${fmtDateTime(b.end_time)}</span></div>
    <div class="dm-row"><label>Tidsrum</label><span>${fmtDur(Math.round((new Date(b.end_time) - new Date(b.start_time)) / 60000))}</span></div>
    <div class="dm-row"><label>Forventet km</label><span>${b.expected_km} km</span></div>
    ${deliveryHtml}
    ${b.notes ? `<div class="dm-row"><label>Bemærkninger</label><span>${b.notes}</span></div>` : ''}
    <div class="dm-row"><label>Oprettet</label><span>${fmtDateTime(b.created_at)}</span></div>
  `;

  document.getElementById('dm-edit-btn').dataset.bookingId = bookingId;
  document.getElementById('dm-cancel-booking').dataset.bookingId = bookingId;
  document.getElementById('dm-deliver-btn').dataset.bookingId = bookingId;
  document.getElementById('dm-calendar-btn').dataset.bookingId = bookingId;
  ['dm-cal-google', 'dm-cal-outlook', 'dm-cal-other'].forEach(id => {
    document.getElementById(id).dataset.bookingId = bookingId;
  });
  document.getElementById('dm-calendar-choices').classList.toggle('hidden', !isActive);
  document.getElementById('dm-email-ask').classList.add('hidden');
  showError('dm-email-error', '');

  const now        = new Date();
  const hasStarted = now >= new Date(b.start_time);
  const hasExpired = now > new Date(b.end_time);
  const canDeliver = hasStarted || hasExpired;

  const deliverBtn = document.getElementById('dm-deliver-btn');
  const editBtn    = document.getElementById('dm-edit-btn');
  const cancelBtn  = document.getElementById('dm-cancel-booking');

  deliverBtn.classList.toggle('hidden', !isActive);
  editBtn.classList.remove('hidden');
  cancelBtn.classList.toggle('hidden', !isActive);

  deliverBtn.disabled = !canDeliver;
  deliverBtn.title = canDeliver ? '' : `Bookingen starter ${fmtDateTime(b.start_time)} — kan først afleveres da`;

  document.getElementById('detail-modal').classList.remove('hidden');
}

document.getElementById('dm-close').addEventListener('click', () =>
  document.getElementById('detail-modal').classList.add('hidden'));
document.getElementById('dm-close-btn').addEventListener('click', () =>
  document.getElementById('detail-modal').classList.add('hidden'));

document.getElementById('dm-edit-btn').addEventListener('click', async function () {
  const bookingId = this.dataset.bookingId;

  let b = state.bookings.find(x => x.id === bookingId);
  if (!b) {
    const res = await db.from('bookings').select('*').eq('id', bookingId).single();
    b = res.data;
  }
  if (!b) return;

  const msg = b.status === 'completed'
    ? 'Denne booking er allerede afleveret.\nVil du alligevel redigere den?'
    : 'Vil du ændre bookingen?';
  if (!confirm(msg)) return;

  const owner = findMemberByName(b.user_name);
  requirePin(owner?.id, () => {
    document.getElementById('detail-modal').classList.add('hidden');
    openBookingModal(b.car_id, new Date(b.start_time), b);
  });
});

document.getElementById('dm-cancel-booking').addEventListener('click', async function () {
  const bookingId = this.dataset.bookingId;
  let b = state.bookings.find(x => x.id === bookingId);
  if (!b) {
    const res = await db.from('bookings').select('*').eq('id', bookingId).single();
    b = res.data;
  }
  if (!b) return;

  if (!confirm('Er du sikker på, at du vil annullere denne booking?')) return;

  const owner = findMemberByName(b.user_name);
  requirePin(owner?.id, async () => {
    try {
      await cancelBooking(bookingId);
      document.getElementById('detail-modal').classList.add('hidden');
      toast('Booking annulleret', 'info');
      await loadBookingsForCurrentView();
      renderCalendarGrid();
    } catch (err) {
      toast('Fejl: ' + err.message, 'error');
    }
  });
});

document.getElementById('dm-deliver-btn').addEventListener('click', function () {
  openDeliveryModal(this.dataset.bookingId);
});

document.getElementById('dm-cal-google').addEventListener('click', async function () {
  const event = await bookingCalendarEvent(this.dataset.bookingId);
  if (event) window.open(googleCalendarUrl(event), '_blank', 'noopener');
});
document.getElementById('dm-cal-outlook').addEventListener('click', async function () {
  const event = await bookingCalendarEvent(this.dataset.bookingId);
  if (event) window.open(outlookCalendarUrl(event), '_blank', 'noopener');
});
document.getElementById('dm-cal-other').addEventListener('click', async function () {
  const event = await bookingCalendarEvent(this.dataset.bookingId);
  if (event) openBookingIcs(event);
});
document.getElementById('dm-calendar-btn').addEventListener('click', function () {
  sendBookingToCalendar(this.dataset.bookingId, this);
});
document.getElementById('dm-email-save').addEventListener('click', async () => {
  const member = (window.membersCache || []).find(m => m.id === document.getElementById('dm-email-ask').dataset.memberId);
  if (!member) return showError('dm-email-error', 'Brugeren blev ikke fundet.');
  const emailError = await saveMemberEmail(member, document.getElementById('dm-email-input').value);
  if (emailError) return showError('dm-email-error', emailError);
  document.getElementById('dm-email-ask').classList.add('hidden');
  sendBookingToCalendar(document.getElementById('dm-calendar-btn').dataset.bookingId, document.getElementById('dm-calendar-btn'));
});

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}
async function saveMemberEmail(member, email) {
  const trimmed = String(email || '').trim();
  if (!validEmail(trimmed)) return 'Mailadressen er ikke gyldig.';
  if ((member.email || '').trim() === trimmed) return '';
  const { error } = await db.from('members').update({ email: trimmed }).eq('id', member.id);
  if (error) return 'Kunne ikke gemme mail: ' + error.message;
  member.email = trimmed;
  const cached = (window.membersCache || []).find(m => m.id === member.id);
  if (cached) cached.email = trimmed;
  return '';
}
function askMemberEmail(member) {
  const box = document.getElementById('dm-email-ask');
  const input = document.getElementById('dm-email-input');
  if (!box || !input) return;
  box.classList.remove('hidden');
  box.dataset.memberId = member.id;
  input.value = member.email || '';
  showError('dm-email-error', 'Skriv mailadressen og tryk Gem og send.');
  input.focus();
}

function calendarStamp(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}
function googleCalendarUrl({ summary, description, location, start, end }) {
  return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({
    action: 'TEMPLATE',
    text: summary || 'Booking',
    dates: `${calendarStamp(start)}/${calendarStamp(end)}`,
    details: description || '',
    location: location || 'Stamplads',
  }).toString();
}
function outlookCalendarUrl({ summary, description, location, start, end }) {
  return 'https://outlook.live.com/calendar/0/deeplink/compose?' + new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: summary || 'Booking',
    startdt: new Date(start).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    enddt: new Date(end).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    body: description || '',
    location: location || 'Stamplads',
  }).toString();
}
function buildBookingIcs({ summary, description, location, start, end, uid }) {
  const esc = (value) => String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\n|\r/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Delebilsklub//Booking//DA',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${esc(uid || 'booking@bilbooking')}`,
    `DTSTAMP:${calendarStamp(new Date().toISOString())}`,
    `DTSTART:${calendarStamp(start)}`,
    `DTEND:${calendarStamp(end)}`,
    `SUMMARY:${esc(summary || 'Booking')}`,
    `DESCRIPTION:${esc(description || '')}`,
    `LOCATION:${esc(location || 'Stamplads')}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
function openBookingIcs(event) {
  const blob = new Blob([buildBookingIcs(event)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'booking.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
async function bookingCalendarEvent(bookingId) {
  let b = state.bookings.find(x => x.id === bookingId);
  if (!b) {
    const res = await db.from('bookings').select('*, cars(name)').eq('id', bookingId).single();
    b = res.data;
  }
  if (!b) { toast('Booking blev ikke fundet', 'error'); return null; }
  const carName = b.cars?.name || state.cars.find(c => c.id === b.car_id)?.name || 'Bil';
  const club = getSetting('club_name') || 'Delebilsklub';
  return {
    summary: `${carName} — ${club}`,
    description: [
      `${b.user_name} har booket ${carName}.`,
      `${fmtDateTime(b.start_time)} – ${fmtDateTime(b.end_time)}`,
      b.notes ? `Bemærkning: ${b.notes}` : '',
    ].filter(Boolean).join('\n'),
    location: 'Stamplads',
    start: b.start_time,
    end: b.end_time,
    uid: `${b.id}@bilbooking`,
  };
}

async function sendBookingToCalendar(bookingId, btn) {
  let b = state.bookings.find(x => x.id === bookingId);
  if (!b) {
    const res = await db.from('bookings').select('*, cars(name)').eq('id', bookingId).single();
    b = res.data;
  }
  if (!b) return toast('Booking blev ikke fundet', 'error');

  const member = findMemberByName(b.user_name);
  if (!member) return toast('Brugeren står ikke på medlemslisten', 'error');

  const email = (member.email || '').trim();
  if (!email) return askMemberEmail(member);

  const carName = b.cars?.name || state.cars.find(c => c.id === b.car_id)?.name || 'Bil';
  const club = getSetting('club_name') || 'Delebilsklub';
  const summary = `${carName} — ${club}`;
  const description = [
    `${b.user_name} har booket ${carName}.`,
    `${fmtDateTime(b.start_time)} – ${fmtDateTime(b.end_time)}`,
    b.notes ? `Bemærkning: ${b.notes}` : '',
  ].filter(Boolean).join('\n');

  const smtp = await currentSmtp();
  if (!smtp.host || !smtp.from) {
    return toast('SMTP er ikke udfyldt under Indstillinger. Udfyld SMTP-server og afsender, og gem.', 'error');
  }

  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Sender...';
  try {
    const res = await fetch('/api/calendar-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: email,
        bookingId: b.id,
        summary,
        description,
        location: 'Stamplads',
        start: b.start_time,
        end: b.end_time,
        status: b.status,
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Kunne ikke sende mail');
    toast(b.status === 'cancelled'
      ? `Aflysning sendt til ${email}`
      : `Links til Google, Outlook og andre kalendere er sendt til ${email}`, 'success');
  } catch (err) {
    toast('Fejl: ' + (err.message || 'Kunne ikke sende'), 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = prev;
  }
}

// =============================================
// DELIVERY MODAL
// =============================================
let deliveryBookingId = null;
let deliveryKmConfirmed = false;   // sat når brugeren har bekræftet et usædvanligt km-tal

async function openDeliveryModal(bookingId) {
  const b   = state.bookings.find(x => x.id === bookingId);
  if (!b) return;
  let car = state.cars.find(c => c.id === b.car_id);
  try { car = await freshCar(b.car_id); } catch { /* vis den km-stand, vi allerede har */ }

  deliveryBookingId = bookingId;

  const badge = document.getElementById('dlm-car-badge');
  badge.textContent  = car?.name || '';
  badge.style.background = car?.color || '#666';

  document.getElementById('dlm-booking-info').innerHTML =
    `<strong>${b.user_name}</strong> &mdash; ${b.phone}<br>` +
    `${fmtDateTime(b.start_time)} → ${fmtDateTime(b.end_time)}<br>` +
    `Forventet: ${b.expected_km} km`;

  // Default end time: now rounded to 15 min
  setDT('dlm-end-date', 'dlm-end-time', roundTo15(new Date()));
  document.getElementById('dlm-start-km').value = car?.current_km ?? 0;
  document.getElementById('dlm-end-km').value   = '';
  document.getElementById('dlm-km-driven').value = '';
  document.getElementById('dlm-comments').value  = '';
  document.getElementById('dlm-personal-note').value = b.personal_note || '';
  showError('dlm-error', '');
  resetDeliveryKmWarn();

  document.getElementById('detail-modal').classList.add('hidden');
  document.getElementById('delivery-modal').classList.remove('hidden');
  document.getElementById('dlm-end-km').focus();
}

function resetDeliveryKmWarn() {
  deliveryKmConfirmed = false;
  const warn = document.getElementById('dlm-km-warn');
  if (warn) warn.classList.add('hidden');
  const btn = document.getElementById('dlm-submit');
  if (btn) btn.innerHTML = '&#10003; Registrer aflevering';
}

document.getElementById('dlm-end-km').addEventListener('input', function () {
  const startKm = parseInt(document.getElementById('dlm-start-km').value, 10);
  const endKm   = parseInt(this.value, 10);
  document.getElementById('dlm-km-driven').value =
    (!isNaN(startKm) && !isNaN(endKm) && endKm >= startKm) ? endKm - startKm : '';
  // Ændrer brugeren tallet, skal det bekræftes på ny
  resetDeliveryKmWarn();
});

function closeDeliveryModal() {
  document.getElementById('delivery-modal').classList.add('hidden');
  deliveryBookingId = null;
}
document.getElementById('dlm-close').addEventListener('click', closeDeliveryModal);
document.getElementById('dlm-cancel').addEventListener('click', closeDeliveryModal);

document.getElementById('dlm-submit').addEventListener('click', async () => {
  const b       = state.bookings.find(x => x.id === deliveryBookingId);
  if (!b) return;
  const car     = await freshCar(b.car_id).catch(() => state.cars.find(c => c.id === b.car_id));
  const startKm = car?.current_km ?? 0;
  const endKm   = parseInt(document.getElementById('dlm-end-km').value, 10);
  const endTime = getDT('dlm-end-date', 'dlm-end-time');
  const comments   = document.getElementById('dlm-comments').value.trim();
  const personalNote = document.getElementById('dlm-personal-note').value.trim();

  if (!endTime)               return showError('dlm-error', 'Vælg afleveringstidspunkt.');
  if (isNaN(endKm) || endKm < 0) return showError('dlm-error', 'Indtast en gyldig km-stand.');
  if (endKm < startKm) return showError('dlm-error', `Aflæst km (${endKm}) er lavere end bilens aktuelle km-stand (${startKm}). Skriv det som en note på bookingen og kontakt en administrator.`);

  // Advarsel ved usædvanligt mange km — kræv bekræftelse før aflevering
  const kmDriven = endKm - startKm;
  const expected = Number(b.expected_km) || 0;
  const over50   = expected > 0 && kmDriven > expected * 1.5;
  const absurdCap = getSettingNum('delivery_km_absurd') || 1000;
  const absurd   = kmDriven > absurdCap;
  if ((over50 || absurd) && !deliveryKmConfirmed) {
    deliveryKmConfirmed = true;
    const warn = document.getElementById('dlm-km-warn');
    const pct  = expected > 0 ? Math.round((kmDriven / expected - 1) * 100) : null;
    warn.innerHTML = `&#9888; Du har aflæst <strong>${endKm.toLocaleString('da-DK')} km</strong>, dvs. <strong>${kmDriven.toLocaleString('da-DK')} kørte km</strong>.` +
      (over50 && pct != null ? ` Det er <strong>${pct}% mere</strong> end de ${expected} km, du forventede ved bookingen.` : '') +
      (absurd ? ` Det er usædvanligt mange km for én tur.` : '') +
      ` Tjek at km-standen er skrevet korrekt — klik "Bekræft aflevering" for at fortsætte alligevel.`;
    warn.classList.remove('hidden');
    document.getElementById('dlm-submit').innerHTML = 'Bekræft aflevering';
    return;
  }

  const startTime = new Date(b.start_time);
  if (!state.adminUnlocked && endTime <= startTime)
    return showError('dlm-error', 'Afleveringstidspunktet skal være efter starttidspunktet.');

  // DB constraint kræver end_time > start_time — brug mindst start + 1 min
  const safeEndTime      = endTime > startTime ? endTime : new Date(startTime.getTime() + 60000);
  const durationQuarters = Math.max(1, Math.round((safeEndTime - startTime) / (15 * 60 * 1000)));
  const durTxt = fmtDur(durationQuarters * 15);

  const btn = document.getElementById('dlm-submit');
  btn.disabled = true; btn.textContent = 'Registrerer…';

  try {
    const overlap = await findDbBookingOverlap(b.car_id, b.start_time, safeEndTime.toISOString(), b.id);
    if (overlap) {
      return showError('dlm-error', `Afleveringstidspunktet overlapper ${overlap.user_name}s booking, som starter ${fmtDateTime(overlap.start_time)}. Vælg et tidspunkt senest dér.`);
    }

    const { data: earlier } = await db.from('deliveries')
      .select('id,car_id,start_km,end_km,created_at')
      .eq('car_id', b.car_id);
    const billedKm = billableKm(startKm, endKm, (earlier || []).map(d => [d.start_km, d.end_km]));

    const { error: delErr } = await db.from('deliveries').insert({
      booking_id: b.id, car_id: b.car_id,
      start_km: startKm, end_km: endKm,
      duration_quarters: durationQuarters, comments,
    });
    if (delErr) throw delErr;

    if (endKm > (car?.current_km || 0)) {
      await db.from('cars').update({ current_km: endKm }).eq('id', b.car_id).lt('current_km', endKm);
    }
    await db.from('bookings').update({ status: 'completed', end_time: safeEndTime.toISOString(), personal_note: personalNote || null }).eq('id', b.id);

    await logActivity('aflevering', b.car_id, b.id, b.user_name, {
      end_km: endKm, start_km: startKm, km_driven: endKm - startKm,
      duration_quarters: durationQuarters, duration_text: durTxt, comments,
    });

    const rawKm = endKm - startKm;
    const note = billedKm < rawKm
      ? ` ${billedKm} km tælles med. Resten ligger allerede på en tur, der blev afleveret først, og den tur er ikke ændret.`
      : '';
    toast(`${car?.name} afleveret — ${rawKm} km aflæst.${note}`, 'success');
    closeDeliveryModal();
    await loadCars();
    await loadBookingsForCurrentView();
    renderCalendarGrid();
    renderCarToggles();
  } catch (err) {
    showError('dlm-error', err.message || 'Fejl ved registrering.');
  } finally {
    btn.disabled = false; btn.textContent = '✓ Registrer aflevering';
  }
});

// =============================================
// ADMIN ALL-BOOKINGS + ALL-DELIVERIES
// =============================================
async function loadAllBookingsAdmin() {
  const carFilter    = document.getElementById('ab-filter-car').value;
  const statusFilter = document.getElementById('ab-filter-status').value;
  let query = db.from('bookings').select('*, cars(name, color), deliveries(start_km, end_km, km_driven)')
    .order('start_time', { ascending: false }).limit(200);
  if (carFilter)    query = query.eq('car_id', carFilter);
  if (statusFilter) query = query.eq('status', statusFilter);
  const { data, error } = await query;
  if (error) { toast('Fejl ved indlæsning', 'error'); return; }
  adminData.bookings = data || [];
  const st = editState.bookings;
  const tbody = document.getElementById('ab-body');
  const theadRow = document.getElementById('ab-thead-row');
  const kmCols = `<th>Start km</th><th>Slut km</th><th>Forv. km</th>`;
  if (st.active) {
    theadRow.innerHTML = `<th class="check-col"></th><th>Bil</th><th>Bruger</th><th>Telefon</th><th>Start</th><th>Slut</th>${kmCols}<th>Status</th><th class="act-col"></th>`;
  } else {
    theadRow.innerHTML = `<th>Bil</th><th>Bruger</th><th>Telefon</th><th>Start</th><th>Slut</th>${kmCols}<th>Status</th>`;
  }
  if (!adminData.bookings.length) {
    tbody.innerHTML = `<tr><td colspan="${st.active?11:9}" style="text-align:center;padding:24px;color:var(--muted)">Ingen bookinger.</td></tr>`;
    return;
  }
  const carDot = car => car ? `<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:8px;height:8px;border-radius:50%;background:${car.color};display:inline-block"></span>${car.name}</span>` : '–';
  const kmFmt = v => (v || v === 0) ? Number(v).toLocaleString('da-DK') : '–';
  tbody.innerHTML = adminData.bookings.map(b => {
    const statusLabel = { active:'Aktiv', completed:'Afsluttet', cancelled:'Annulleret' }[b.status] || b.status;
    const statusCls   = { active:'badge-blue', completed:'badge-green', cancelled:'badge-red' }[b.status] || 'badge-gray';
    const checked     = st.selected.has(b.id);
    const del         = b.deliveries?.[0];
    // Start km: bookingens start_km (km-stand på det bookede tidspunkt).
    // Slut km: fra afleveringen hvis den findes.
    const startKm = del?.start_km ?? b.start_km;
    const endKm   = del?.end_km;
    return `<tr data-id="${b.id}" class="${checked ? 'row-selected' : ''}">
      ${st.active ? `<td class="check-col"><input type="checkbox" class="row-check" data-id="${b.id}" ${checked?'checked':''}></td>` : ''}
      <td>${carDot(b.cars)}</td>
      <td>${b.user_name}</td><td>${b.phone}</td>
      <td style="white-space:nowrap">${fmtDateTime(b.start_time)}</td>
      <td style="white-space:nowrap">${fmtDateTime(b.end_time)}</td>
      <td>${kmFmt(startKm)}</td>
      <td>${kmFmt(endKm)}</td>
      <td>${b.expected_km}</td>
      <td><span class="badge ${statusCls}">${statusLabel}</span></td>
      ${st.active ? `<td class="act-col"><button class="btn-icon" onclick="adminEditBooking('${b.id}')">&#9998;</button></td>` : ''}
    </tr>`;
  }).join('');
  if (st.active) {
    tbody.querySelectorAll('.row-check').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) st.selected.add(cb.dataset.id);
        else st.selected.delete(cb.dataset.id);
        cb.closest('tr').classList.toggle('row-selected', cb.checked);
        updateSelCount('bookings');
      });
    });
  }
  updateSelCount('bookings');
}

async function loadAllDeliveriesAdmin() {
  const carFilter = document.getElementById('ad-filter-car').value;
  let query = db.from('deliveries').select('*, cars(name, color), bookings(user_name)')
    .order('created_at', { ascending: false }).limit(200);
  if (carFilter) query = query.eq('car_id', carFilter);
  const { data, error } = await query;
  if (error) { toast('Fejl ved indlæsning', 'error'); return; }
  adminData.deliveries = data || [];
  const st = editState.deliveries;
  const tbody = document.getElementById('ad-body');
  const theadRow = document.getElementById('ad-thead-row');
  if (st.active) {
    theadRow.innerHTML = `<th class="check-col"></th><th>Bil</th><th>Bruger</th><th>Tidspunkt</th><th>Start km</th><th>Slut km</th><th>Km kørt</th><th>Varighed</th><th>Kommentarer</th>`;
  } else {
    theadRow.innerHTML = `<th>Bil</th><th>Bruger</th><th>Tidspunkt</th><th>Start km</th><th>Slut km</th><th>Km kørt</th><th>Varighed</th><th>Kommentarer</th>`;
  }
  if (!adminData.deliveries.length) {
    tbody.innerHTML = `<tr><td colspan="${st.active?9:8}" style="text-align:center;padding:24px;color:var(--muted)">Ingen afleveringer.</td></tr>`;
    return;
  }
  const carDot = car => car ? `<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:8px;height:8px;border-radius:50%;background:${car.color};display:inline-block"></span>${car.name}</span>` : '–';
  tbody.innerHTML = adminData.deliveries.map(d => {
    const checked = st.selected.has(d.id);
    return `<tr data-id="${d.id}" class="${checked ? 'row-selected' : ''}">
      ${st.active ? `<td class="check-col"><input type="checkbox" class="row-check" data-id="${d.id}" ${checked?'checked':''}></td>` : ''}
      <td>${carDot(d.cars)}</td>
      <td>${d.bookings?.user_name || '–'}</td>
      <td style="white-space:nowrap">${fmtDateTime(d.created_at)}</td>
      <td>${d.start_km?.toLocaleString('da-DK')}</td>
      <td>${d.end_km?.toLocaleString('da-DK')}</td>
      <td>${d.km_driven?.toLocaleString('da-DK')}</td>
      <td>${fmtDur(d.duration_quarters * 15)}</td>
      <td>${d.comments || '–'}</td>
    </tr>`;
  }).join('');
  if (st.active) {
    tbody.querySelectorAll('.row-check').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) st.selected.add(cb.dataset.id);
        else st.selected.delete(cb.dataset.id);
        cb.closest('tr').classList.toggle('row-selected', cb.checked);
        updateSelCount('deliveries');
      });
    });
  }
  updateSelCount('deliveries');
}

// =============================================
// ADMIN DATA CACHE + EDIT STATE
// =============================================
const adminData = { bookings: [], deliveries: [], log: [] };

const editState = {
  bookings:   { active: false, selected: new Set() },
  deliveries: { active: false, selected: new Set() },
  log:        { active: false, selected: new Set() },
};

function tabPrefix(tab) {
  return { bookings: 'ab', deliveries: 'ad', log: 'log' }[tab] || tab;
}

function updateSelCount(tab) {
  const st  = editState[tab];
  const pfx = tabPrefix(tab);
  const countEl = document.getElementById(`${pfx}-sel-count`);
  if (countEl) countEl.textContent = `${st.selected.size} valgte`;
  const editBtn = document.getElementById(`${pfx}-edit-selected`);
  if (editBtn) editBtn.disabled = st.selected.size !== 1;
  const delBtn = document.getElementById(`${pfx}-delete-selected`);
  if (delBtn) delBtn.disabled = st.selected.size === 0;
}

function toggleEditMode(tab) {
  const st  = editState[tab];
  const pfx = tabPrefix(tab);
  st.active = !st.active;
  st.selected.clear();
  const bar = document.getElementById(`${pfx}-edit-bar`);
  const btn = document.getElementById(`${pfx}-edit-toggle`);
  if (bar) bar.classList.toggle('hidden', !st.active);
  if (btn) {
    btn.style.background = st.active ? 'var(--primary)' : '';
    btn.style.color       = st.active ? '#fff' : '';
  }
  if (tab === 'bookings')   loadAllBookingsAdmin();
  if (tab === 'deliveries') loadAllDeliveriesAdmin();
  if (tab === 'log')        loadLog();
}

function adminEditBooking(bookingId) {
  const b = adminData.bookings.find(x => x.id === bookingId);
  if (!b) return;
  openBookingModal(b.car_id, new Date(b.start_time), b);
}

// =============================================
// DELETE WITH TRASH
// =============================================
async function deleteRowsWithTrash(tab, ids) {
  if (!ids.length) return;
  const noun = tab === 'bookings' ? 'booking' : tab === 'deliveries' ? 'aflevering' : 'log-post';
  if (!confirm(`Flytte ${ids.length} ${noun}${ids.length > 1 ? 'er' : ''} til skraldespanden?`)) return;
  try {
    if (tab === 'bookings') {
      for (const b of adminData.bookings.filter(b => ids.includes(b.id))) {
        addToTrash('booking', b, `${b.user_name} — ${b.cars?.name || ''} ${fmtDateTime(b.start_time)}`);
      }
      await db.from('bookings').delete().in('id', ids);
      await loadBookingsForCurrentView(); renderCalendarGrid();
      await loadAllBookingsAdmin();
    } else if (tab === 'deliveries') {
      for (const d of adminData.deliveries.filter(d => ids.includes(d.id))) {
        addToTrash('delivery', d, `${d.bookings?.user_name || '–'} — ${d.cars?.name || ''} ${fmtDateTime(d.created_at)}`);
      }
      await db.from('deliveries').delete().in('id', ids);
      await loadAllDeliveriesAdmin();
    } else {
      for (const l of adminData.log.filter(l => ids.includes(l.id))) {
        addToTrash('log', l, `${actionBadge(l.action_type).label} — ${fmtDateTime(l.created_at)}`);
      }
      await db.from('activity_log').delete().in('id', ids);
      await loadLog();
    }
    editState[tab].selected.clear();
    updateSelCount(tab);
    toast(`${ids.length} post${ids.length > 1 ? 'er' : ''} flyttet til skraldespanden`, 'info');
  } catch (err) {
    toast('Fejl: ' + (err.message || 'Ukendt'), 'error');
  }
}

// Edit-bar button wiring (runs after DOM ready, called from initAdminFilters)
function initEditBars() {
  // Bookings
  document.getElementById('ab-edit-toggle').addEventListener('click', () => toggleEditMode('bookings'));
  document.getElementById('ab-select-all').addEventListener('click', () => {
    adminData.bookings.forEach(b => editState.bookings.selected.add(b.id));
    loadAllBookingsAdmin();
  });
  document.getElementById('ab-edit-selected').addEventListener('click', () => {
    const ids = [...editState.bookings.selected];
    if (ids.length !== 1) return;
    adminEditBooking(ids[0]);
  });
  document.getElementById('ab-delete-selected').addEventListener('click', () =>
    deleteRowsWithTrash('bookings', [...editState.bookings.selected]));
  document.getElementById('ab-delete-all').addEventListener('click', () => {
    if (!confirm(`Flytte ALLE ${adminData.bookings.length} synlige bookinger til skraldespanden?`)) return;
    deleteRowsWithTrash('bookings', adminData.bookings.map(b => b.id));
  });

  // Deliveries
  document.getElementById('ad-edit-toggle').addEventListener('click', () => toggleEditMode('deliveries'));
  document.getElementById('ad-select-all').addEventListener('click', () => {
    adminData.deliveries.forEach(d => editState.deliveries.selected.add(d.id));
    loadAllDeliveriesAdmin();
  });
  document.getElementById('ad-delete-selected').addEventListener('click', () =>
    deleteRowsWithTrash('deliveries', [...editState.deliveries.selected]));
  document.getElementById('ad-delete-all').addEventListener('click', () => {
    if (!confirm(`Flytte ALLE ${adminData.deliveries.length} afleveringer til skraldespanden?`)) return;
    deleteRowsWithTrash('deliveries', adminData.deliveries.map(d => d.id));
  });

  // Log
  document.getElementById('log-edit-toggle').addEventListener('click', () => toggleEditMode('log'));
  document.getElementById('log-select-all').addEventListener('click', () => {
    adminData.log.forEach(l => editState.log.selected.add(l.id));
    loadLog();
  });
  document.getElementById('log-delete-selected').addEventListener('click', () =>
    deleteRowsWithTrash('log', [...editState.log.selected]));
  document.getElementById('log-delete-all').addEventListener('click', () => {
    if (!confirm(`Flytte ALLE ${adminData.log.length} log-poster til skraldespanden?`)) return;
    deleteRowsWithTrash('log', adminData.log.map(l => l.id));
  });
}

// =============================================
// EXPORT
// =============================================
function downloadCSV(headers, rows, filename) {
  const BOM = '﻿';
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = BOM + [headers, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' })),
    download: filename,
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

function downloadJSON(data, filename) {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })),
    download: filename,
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

function todayStr() { return new Date().toISOString().slice(0, 10); }

function exportAdminData(tab, fmt) {
  document.querySelectorAll('.export-menu').forEach(m => m.classList.add('hidden'));
  if (tab === 'bookings') {
    const rows = adminData.bookings.map(b => {
      const del = b.deliveries?.[0];
      return [
        b.cars?.name || '', b.user_name, b.phone,
        fmtDateTime(b.start_time), fmtDateTime(b.end_time),
        del?.start_km ?? b.start_km ?? '', del?.end_km ?? '', b.expected_km,
        { active: 'Aktiv', completed: 'Afsluttet', cancelled: 'Annulleret' }[b.status] || b.status,
        b.notes || '',
      ];
    });
    if (fmt === 'csv') downloadCSV(['Bil','Bruger','Telefon','Start','Slut','Start km','Slut km','Forv. km','Status','Bemærkninger'], rows, `bookinger-${todayStr()}.csv`);
    else downloadJSON(adminData.bookings, `bookinger-${todayStr()}.json`);
  } else if (tab === 'deliveries') {
    const rows = adminData.deliveries.map(d => [
      d.cars?.name || '', d.bookings?.user_name || '', fmtDateTime(d.created_at),
      d.start_km, d.end_km, d.km_driven, fmtDur(d.duration_quarters * 15), d.comments || '',
    ]);
    if (fmt === 'csv') downloadCSV(['Bil','Bruger','Tidspunkt','Start km','Slut km','Km kørt','Varighed','Kommentarer'], rows, `afleveringer-${todayStr()}.csv`);
    else downloadJSON(adminData.deliveries, `afleveringer-${todayStr()}.json`);
  } else {
    const rows = adminData.log.map(l => [
      fmtDateTime(l.created_at), actionBadge(l.action_type).label,
      l.cars?.name || '', l.user_name || '', formatLogDetails(l.action_type, l.details),
    ]);
    if (fmt === 'csv') downloadCSV(['Tidspunkt','Handling','Bil','Bruger','Detaljer'], rows, `log-${todayStr()}.csv`);
    else downloadJSON(adminData.log, `log-${todayStr()}.json`);
  }
}

function exportTrashData(fmt) {
  document.querySelectorAll('.export-menu').forEach(m => m.classList.add('hidden'));
  const items = getTrash();
  if (!items.length) return toast('Skraldespanden er tom', 'info');
  if (fmt === 'csv') {
    const rows = items.map(t => [t.type, t.label, fmtDateTime(t.deletedAt), JSON.stringify(t.data)]);
    downloadCSV(['Type','Beskrivelse','Slettet','Data (JSON)'], rows, `skraldespand-${todayStr()}.csv`);
  } else {
    downloadJSON(items, `skraldespand-${todayStr()}.json`);
  }
}

// Eksportér brugerliste
function exportMembers(fmt) {
  document.querySelectorAll('.export-menu').forEach(m => m.classList.add('hidden'));
  const members = window.membersCache || [];
  if (!members.length) return toast('Ingen brugere at eksportere', 'info');
  if (fmt === 'csv') {
    const rows = members.map(m => [
      m.navn || '', m.adresse || '', m.bogruppe || '', m.husstand || '', m.telefon || '',
      m.active === false ? 'Nej' : 'Ja', m.pin_code ? 'Ja' : 'Nej',
    ]);
    downloadCSV(['Navn','Adresse','Bogruppe','Husstand','Telefon','Aktiv','PIN'], rows, `brugere-${todayStr()}.csv`);
  } else {
    // Undlad at eksportere PIN-koder i klartekst
    const safe = members.map(({ pin_code, ...rest }) => ({ ...rest, has_pin: !!pin_code }));
    downloadJSON(safe, `brugere-${todayStr()}.json`);
  }
}

// Export dropdown toggle (close-on-outside-click)
function initExportDropdowns() {
  ['ab','ad','log','trash','mbr'].forEach(pfx => {
    const btn  = document.getElementById(`${pfx}-export-btn`);
    const menu = document.getElementById(`${pfx}-export-menu`);
    if (!btn || !menu) return;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const wasHidden = menu.classList.contains('hidden');
      document.querySelectorAll('.export-menu').forEach(m => m.classList.add('hidden'));
      if (wasHidden) menu.classList.remove('hidden');
    });
  });
  document.addEventListener('click', () =>
    document.querySelectorAll('.export-menu').forEach(m => m.classList.add('hidden')));
}

// =============================================
// TRASH (localStorage)
// =============================================
const TRASH_KEY = 'bilbooking_trash';
function getTrash() { return JSON.parse(localStorage.getItem(TRASH_KEY) || '[]'); }
function saveTrash(t) { localStorage.setItem(TRASH_KEY, JSON.stringify(t)); }

function newTrashId() {
  // randomUUID findes kun på HTTPS. Siden kan også køre på HTTP.
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function addToTrash(type, data, label) {
  const trash = getTrash();
  trash.unshift({ id: newTrashId(), type, data, label, deletedAt: new Date().toISOString() });
  saveTrash(trash);
}

function escHtml(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function renderTrash() {
  const items   = getTrash();
  const container = document.getElementById('trash-content');
  if (!items.length) {
    container.innerHTML = `<div class="trash-empty">&#128465; Skraldespanden er tom</div>`;
    return;
  }
  const groups  = { booking: [], delivery: [], log: [], member: [] };
  items.forEach(item => { (groups[item.type] = groups[item.type] || []).push(item); });
  const labels  = { booking: '&#128197; Bookinger', delivery: '&#9989; Afleveringer', log: '&#128221; Log-poster', member: '👥 Brugere' };
  let html = '';
  for (const [type, group] of Object.entries(groups)) {
    if (!group?.length) continue;
    html += `<div class="trash-section">
      <div class="trash-section-header">${labels[type] || type} &mdash; ${group.length} post${group.length > 1 ? 'er' : ''}</div>
      ${group.map(item => `
        <div class="trash-item">
          <div class="trash-item-label">
            <div>${escHtml(item.label)}</div>
            <div class="trash-item-meta">Slettet ${fmtDateTime(item.deletedAt)}</div>
          </div>
          <div class="trash-item-actions">
            <button class="btn-sm" onclick="restoreFromTrash('${item.id}')">&#8629; Gendan</button>
            <button class="btn-sm btn-danger" onclick="permanentDeleteTrashItem('${item.id}')">&#10005; Slet</button>
          </div>
        </div>`).join('')}
    </div>`;
  }
  container.innerHTML = html;
}

function permanentDeleteTrashItem(trashId) {
  if (!confirm('Slette permanent? Dette kan IKKE fortrydes.')) return;
  saveTrash(getTrash().filter(t => t.id !== trashId));
  renderTrash();
  toast('Permanent slettet', 'info');
}

document.getElementById('trash-empty-all').addEventListener('click', () => {
  const items = getTrash();
  if (!items.length) return toast('Skraldespanden er allerede tom', 'info');
  if (!confirm(`Slette alle ${items.length} elementer PERMANENT? Dette kan ikke fortrydes.`)) return;
  saveTrash([]);
  renderTrash();
  toast('Skraldespand tømt', 'info');
});

async function restoreFromTrash(trashId) {
  const trash = getTrash();
  const item  = trash.find(t => t.id === trashId);
  if (!item) return;
  if (!confirm(`Gendanne "${escHtml(item.label)}"?`)) return;

  try {
    if (item.type === 'booking') {
      const b = item.data;
      // Reload state.bookings for accurate conflict detection
      await loadBookingsForCurrentView();
      const conflict = await findDbBookingOverlap(b.car_id, b.start_time, b.end_time, b.id);
      if (conflict) {
        alert(`Kan ikke gendanne — konflikt med booking af ${conflict.user_name}\n(${fmtDateTime(conflict.start_time)} – ${fmtTime(conflict.end_time)})`);
        return;
      }
      const { error } = await db.from('bookings').insert({
        id: b.id, car_id: b.car_id, user_name: b.user_name, phone: b.phone,
        start_time: b.start_time, end_time: b.end_time,
        expected_km: b.expected_km, start_km: b.start_km || 0,
        notes: b.notes || null, status: b.status || 'active',
      });
      if (error) throw error;
      await loadBookingsForCurrentView(); renderCalendarGrid();
    } else if (item.type === 'delivery') {
      const d = item.data;
      const existing = await deliveriesForCars([d.car_id]);
      const rawKm = Number(d.end_km) - Number(d.start_km);
      const freeKm = billableKm(d.start_km, d.end_km, existing.map(x => [x.start_km, x.end_km]));
      if (rawKm > 0 && freeKm < rawKm) {
        alert('Kan ikke gendanne — km-intervallet overlapper en aflevering, der allerede er gemt. Den eksisterende tur ændres ikke.');
        return;
      }
      const { error } = await db.from('deliveries').insert({
        id: d.id, booking_id: d.booking_id || null, car_id: d.car_id,
        start_km: d.start_km, end_km: d.end_km,
        duration_quarters: d.duration_quarters, comments: d.comments || null,
        created_at: d.created_at,
      });
      if (error) throw error;
    } else if (item.type === 'log') {
      const l = item.data;
      const { error } = await db.from('activity_log').insert({
        id: l.id, car_id: l.car_id || null, action_type: l.action_type,
        user_name: l.user_name || null, details: l.details || null,
        created_at: l.created_at,
      });
      if (error) throw error;
    } else if (item.type === 'member') {
      const m = item.data;
      const { error } = await db.from('members').insert({
        id: m.id, navn: m.navn, adresse: m.adresse || null,
        bogruppe: m.bogruppe || null, telefon: m.telefon || null,
        email: m.email || null,
        active: m.active !== undefined ? m.active : true,
        created_at: m.created_at,
      });
      if (error) throw error;
      await loadMembers();
      renderMembers();
    }

    saveTrash(trash.filter(t => t.id !== trashId));
    renderTrash();
    toast('Gendannet', 'success');

    // Reload relevant tab if active
    const activeTab = document.querySelector('.admin-tab.active')?.dataset.tab;
    if (activeTab === 'bookings')   loadAllBookingsAdmin();
    if (activeTab === 'deliveries') loadAllDeliveriesAdmin();
    if (activeTab === 'log')        loadLog();
  } catch (err) {
    toast('Fejl ved gendannelse: ' + (err.message || 'Ukendt'), 'error');
  }
}

// =============================================
// MINE BOOKINGER
// =============================================
async function openMineBookinger() {
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  document.getElementById('mine-bookinger-overlay').classList.remove('hidden');

  const sel = document.getElementById('mb-member');
  sel.innerHTML = '<option value="">Vælg bruger...</option>';
  (window.membersCache || []).forEach(m => {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.dataset.navn = m.navn;
    opt.textContent = m.navn;
    sel.appendChild(opt);
  });

  document.querySelectorAll('#mine-bookinger-overlay .mb-tab').forEach(t => t.classList.remove('active'));
  document.querySelector('#mine-bookinger-overlay .mb-tab[data-mbtab="upcoming"]').classList.add('active');
  document.getElementById('mb-tab-upcoming').classList.remove('hidden');
  document.getElementById('mb-tab-past').classList.add('hidden');

  const prefs = loadPrefs();
  if (prefs?.memberId) {
    sel.value = prefs.memberId;
    const opt = sel.options[sel.selectedIndex];
    if (opt) {
      const navn = opt.dataset.navn || prefs.navn || '';
      requirePin(prefs.memberId, () => loadMineBookinger(navn));
    }
  }
}

function mbCurrentNavn() {
  const sel = document.getElementById('mb-member');
  const opt = sel?.options[sel.selectedIndex];
  return opt ? (opt.dataset.navn || '') : '';
}

async function loadMineBookinger(memberNavn) {
  const upcomingEl = document.getElementById('mb-upcoming-list');
  const pastEl     = document.getElementById('mb-past-list');
  if (!memberNavn) {
    upcomingEl.innerHTML = '';
    pastEl.innerHTML = '';
    return;
  }
  upcomingEl.innerHTML = '<p style="padding:8px;color:var(--muted,#6b7280)">Henter...</p>';
  pastEl.innerHTML     = '<p style="padding:8px;color:var(--muted,#6b7280)">Henter...</p>';

  const { data: bookings } = await db.from('bookings')
    .select('*, cars(id,name)')
    .eq('user_name', memberNavn)
    .order('start_time', { ascending: true });

  const now = new Date();
  const all = bookings || [];
  const upcoming = all
    .filter(b => b.status !== 'cancelled' && new Date(b.end_time) >= now);
  const past = all
    .filter(b => b.status === 'cancelled' || new Date(b.end_time) < now)
    .sort((a, b) => new Date(b.start_time) - new Date(a.start_time));

  const statusLabel = b => {
    if (b.status === 'cancelled') return '<span style="color:var(--danger,#dc2626)">Annulleret</span>';
    if (new Date(b.end_time) < now) return '<span style="color:var(--muted,#6b7280)">Afsluttet</span>';
    return '<span style="color:#16a34a">Aktiv</span>';
  };

  const renderList = (list, emptyMsg) => {
    if (!list.length) return `<p style="padding:16px;color:var(--muted,#6b7280)">${emptyMsg}</p>`;
    return `<table class="admin-table" style="margin-top:8px"><thead><tr>
      <th>Dato</th><th>Bil</th><th>Tid</th><th>Status</th><th>Note</th>
    </tr></thead><tbody>${list.map(b => {
      const start = new Date(b.start_time);
      const dateStr = start.toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' });
      const timeStr = start.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' }) + '–' +
        new Date(b.end_time).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
      const noteCell = b.personal_note ? `<span style="color:var(--muted,#6b7280);font-style:italic">${b.personal_note}</span>` : '';
      return `<tr>
        <td style="white-space:nowrap">${dateStr}</td>
        <td>${b.cars?.name || '–'}</td>
        <td style="white-space:nowrap;font-size:11px">${timeStr}</td>
        <td>${statusLabel(b)}</td>
        <td>${noteCell}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
  };

  upcomingEl.innerHTML = renderList(upcoming, 'Ingen kommende bookinger.');
  pastEl.innerHTML     = renderList(past, 'Ingen tidligere bookinger.');
}

document.getElementById('nav-mine-bookinger')?.addEventListener('click', openMineBookinger);
const closeMineBookinger = () => {
  document.getElementById('mine-bookinger-overlay').classList.add('hidden');
  setView(['calendar', 'help', 'admin'].includes(state.currentView) ? state.currentView : 'calendar');
};
document.getElementById('mb-close')?.addEventListener('click', closeMineBookinger);
document.getElementById('mb-back')?.addEventListener('click', closeMineBookinger);
document.getElementById('mb-member')?.addEventListener('change', () => {
  const sel = document.getElementById('mb-member');
  const memberId = sel.value;
  if (!memberId) { loadMineBookinger(''); return; }
  requirePin(memberId, () => loadMineBookinger(mbCurrentNavn()));
});
document.querySelectorAll('#mine-bookinger-overlay .mb-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#mine-bookinger-overlay .mb-tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#mine-bookinger-overlay .mb-tab-content').forEach(c => c.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById('mb-tab-' + btn.dataset.mbtab)?.classList.remove('hidden');
  });
});

// =============================================
// MIT REGNSKAB
// =============================================
async function openRegnskab() {
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  document.getElementById('regnskab-overlay').classList.remove('hidden');

  // Populate member dropdown
  const sel = document.getElementById('rsk-member');
  sel.innerHTML = '<option value="">Vælg bruger...</option>';
  (window.membersCache || []).forEach(m => {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.dataset.navn = m.navn;
    opt.textContent = m.navn;
    sel.appendChild(opt);
  });

  // Populate car filter
  const carSel = document.getElementById('rsk-car');
  if (carSel) {
    carSel.innerHTML = '<option value="">Alle biler</option>';
    (state.cars || []).forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      carSel.appendChild(opt);
    });
  }

  // Pre-select from Husk mig
  const prefs = loadPrefs();
  if (prefs?.memberId) {
    sel.value = prefs.memberId;
    const opt = sel.options[sel.selectedIndex];
    if (opt) {
      const navn = opt.dataset.navn || prefs.navn || '';
      requirePin(prefs.memberId, () => loadRegnskab(navn));
    }
  }
}

async function loadRegnskab(memberNavn) {
  if (!memberNavn) {
    document.getElementById('rsk-summary').innerHTML = '';
    document.getElementById('rsk-list').innerHTML = '';
    return;
  }
  document.getElementById('rsk-summary').innerHTML = '<p style="padding:8px;color:var(--muted,#6b7280)">Henter...</p>';
  document.getElementById('rsk-list').innerHTML = '';

  const fra    = document.getElementById('rsk-fra')?.value;
  const til    = document.getElementById('rsk-til')?.value;
  const carId  = document.getElementById('rsk-car')?.value;

  // Husstand: find alle navne i samme husstand som den valgte bruger
  const myKey = householdKeyForName(memberNavn);
  let householdNames = (window.membersCache || [])
    .filter(m => householdKeyForName(m.navn) === myKey)
    .map(m => m.navn);
  if (!householdNames.includes(memberNavn)) householdNames.push(memberNavn);
  const isHousehold = householdNames.length > 1;

  // Vis/skjul "kun mine egne ture"-knappen
  const hhRow  = document.getElementById('rsk-household-row');
  const hhNote = document.getElementById('rsk-household-note');
  if (hhRow)  hhRow.classList.toggle('hidden', !isHousehold);
  const ownOnly = isHousehold && document.getElementById('rsk-own-only')?.checked;
  if (isHousehold && hhNote) {
    const others = householdNames.filter(n => n !== memberNavn);
    hhNote.textContent = ownOnly
      ? 'Viser kun dine egne ture.'
      : `Viser hele husstanden: ${householdNames.join(', ')}.`;
  }

  const queryNames = ownOnly ? [memberNavn] : householdNames;
  const showUser = isHousehold && !ownOnly;   // vis "Bruger"-kolonne for husstand

  // Fetch bookings with delivery data
  let q = db.from('bookings')
    .select('*, cars(id,name,price_km_low,price_km_high,price_km_threshold), deliveries(booking_id, km_driven, end_km, start_km, duration_quarters, comments)')
    .in('user_name', queryNames)
    .order('start_time', { ascending: false });
  if (fra)   q = q.gte('start_time', fra);
  if (til)   q = q.lte('start_time', til + 'T23:59:59');
  if (carId) q = q.eq('car_id', carId);

  const { data: bookings } = await q;
  const carDeliveries = await deliveriesForCars((bookings || []).map(b => b.car_id));

  const headingName = showUser ? householdLabel(myKey, householdNames) : memberNavn;

  if (!bookings || bookings.length === 0) {
    document.getElementById('rsk-summary').innerHTML = '';
    document.getElementById('rsk-list').innerHTML = `<p style="padding:16px;color:var(--muted,#6b7280)">Ingen bookinger fundet for ${escHtml(headingName)}${fra||til||carId ? ' med de valgte filtre' : ''}.</p>`;
    return;
  }

  const fmtMins = m => { const h = Math.floor(m / 60); const min = Math.round(m % 60); return h + ' t' + (min ? ' ' + min + ' min' : ''); };

  let totalMins = 0, totalKm = 0, totalKmCost = 0, totalTimeCost = 0;
  const delivered = [], active = [];

  bookings.forEach(b => {
    const dur = Math.round((new Date(b.end_time) - new Date(b.start_time)) / 60000);
    totalMins += dur;
    const del = b.deliveries?.[0];
    const isDelivered = !!del;
    const km = del ? billableKmForDelivery({ ...del, car_id: b.car_id }, carDeliveries) : null;
    const durationMins = del ? (del.duration_quarters || 0) * 15 : dur;
    const carName = b.cars?.name || '';
    const kmCost   = isDelivered && km != null ? calcKmCost(km, b.cars) : null;
    const timeCost = isDelivered ? calcTimeCost(durationMins) : null;
    if (km != null) totalKm += km;
    if (kmCost != null)   totalKmCost   += kmCost;
    if (timeCost != null) totalTimeCost += timeCost;
    (isDelivered ? delivered : active).push({ b, del, dur, km, kmCost, timeCost, carName });
  });

  const deliveredCount = delivered.length;
  document.getElementById('rsk-summary').innerHTML = `
    <p style="font-size:15px;font-weight:600;margin-bottom:${showUser ? '2' : '10'}px">${showUser ? '🏠 ' : ''}${escHtml(headingName)}</p>
    ${showUser ? `<p style="font-size:12px;color:var(--muted,#6b7280);margin-bottom:10px">Samlet for husstanden (${householdNames.length} personer). Sæt hak i "Vis kun mine egne ture" for at se dine egne.</p>` : ''}
    <div class="rsk-summary-box">
      <div class="rsk-stat"><span class="rsk-stat-val">${bookings.length}</span><span class="rsk-stat-lbl">bookinger</span></div>
      <div class="rsk-stat"><span class="rsk-stat-val">${deliveredCount}</span><span class="rsk-stat-lbl">afleveret</span></div>
      <div class="rsk-stat"><span class="rsk-stat-val">${totalKm.toLocaleString('da-DK')} km</span><span class="rsk-stat-lbl">km kørt</span></div>
      <div class="rsk-stat"><span class="rsk-stat-val">${fmtMins(totalMins)}</span><span class="rsk-stat-lbl">reserveret tid</span></div>
      <div class="rsk-stat"><span class="rsk-stat-val">${fmtKr(totalKmCost + totalTimeCost)}</span><span class="rsk-stat-lbl">beløb i alt</span></div>
    </div>`;

  const buildRows = (list) => list.map(({ b, del, dur, km, kmCost, timeCost, carName }) => {
    const start = new Date(b.start_time);
    const dateStr = start.toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' });
    const timeStr = start.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' }) + '–' +
      new Date(b.end_time).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
    const kmCell       = km != null ? km.toLocaleString('da-DK') + ' km' : '–';
    const kmCostCell   = kmCost != null ? fmtKr(kmCost) : '–';
    const timeCostCell = timeCost != null ? fmtKr(timeCost) : '–';
    const totalCell    = kmCost != null ? `<strong>${fmtKr(kmCost + timeCost)}</strong>` : '–';
    const statusCell   = del ? '<span style="color:#16a34a">✓ Afleveret</span>' : '<span style="color:var(--muted,#6b7280)">Aktiv</span>';
    const noteCell     = b.personal_note ? `<span style="color:var(--muted,#6b7280);font-style:italic">${b.personal_note}</span>` : '';
    const commentsCell = del?.comments ? `<span style="font-size:11px">${del.comments}</span>` : '';
    return `<tr>
      ${showUser ? `<td style="white-space:nowrap">${escHtml(b.user_name || '')}</td>` : ''}
      <td style="white-space:nowrap">${dateStr}</td>
      <td>${carName || '–'}</td>
      <td style="white-space:nowrap;font-size:11px">${timeStr}</td>
      <td style="text-align:right">${fmtMins(dur)}</td>
      <td style="text-align:right">${kmCell}</td>
      <td style="text-align:right">${kmCostCell}</td>
      <td style="text-align:right">${timeCostCell}</td>
      <td style="text-align:right">${totalCell}</td>
      <td>${statusCell}</td>
      <td>${noteCell}</td>
      <td>${commentsCell}</td>
    </tr>`;
  }).join('');

  const thead = `<tr>
    ${showUser ? '<th>Bruger</th>' : ''}
    <th>Dato</th><th>Bil</th><th>Tid</th><th style="text-align:right">Varighed</th>
    <th style="text-align:right">Km kørt</th><th style="text-align:right">Km-pris</th>
    <th style="text-align:right">Tids-pris</th><th style="text-align:right">I alt</th>
    <th>Status</th><th>Personlig note</th><th>Kommentarer</th>
  </tr>`;

  const totalRow = `<tr style="background:var(--bg);border-top:2px solid var(--border)">
    <td colspan="${showUser ? 5 : 4}"><strong>Total (afleverede ture)</strong></td>
    <td style="text-align:right"><strong>${totalKm.toLocaleString('da-DK')} km</strong></td>
    <td style="text-align:right"><strong>${fmtKr(totalKmCost)}</strong></td>
    <td style="text-align:right"><strong>${fmtKr(totalTimeCost)}</strong></td>
    <td style="text-align:right"><strong>${fmtKr(totalKmCost + totalTimeCost)}</strong></td>
    <td colspan="3"></td>
  </tr>`;

  document.getElementById('rsk-list').innerHTML =
    `<table class="admin-table" style="margin-top:12px"><thead>${thead}</thead><tbody>
      ${buildRows([...delivered, ...active])}
      ${totalRow}
    </tbody></table>
    <p style="font-size:11px;color:var(--muted,#6b7280);margin-top:8px">
      ${priceFootnote()}
    </p>`;
}

// =============================================
// MEMBERS (Brugere tab)
// =============================================
function renderMembers() {
  const wrap = document.getElementById('mbr-table-wrap');
  if (!wrap) return;
  const members = window.membersCache;
  if (!members.length) {
    wrap.innerHTML = '<p style="padding:16px;color:var(--text-muted,#6b7280)">Ingen brugere fundet. Kør SQL-migrationen i Supabase Dashboard.</p>';
    return;
  }
  const editMode = state.editMode && state.editMode['brugere'];
  const esc = s => (s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

  // Sortering efter kolonne (klik på overskrift skifter kolonne/retning)
  const SORT = state.memberSort || (state.memberSort = { col: 'navn', dir: 1 });
  const sortVal = (m, col) => {
    if (col === 'active') return m.active === false ? 0 : 1;
    if (col === 'pin')    return m.pin_code ? 1 : 0;
    return (m[col] || '').toString().trim();
  };
  const sorted = [...members].sort((a, b) => {
    const va = sortVal(a, SORT.col), vb = sortVal(b, SORT.col);
    if (typeof va === 'number' || typeof vb === 'number') return (Number(va) - Number(vb)) * SORT.dir;
    if (!va && vb) return 1;          // tomme felter sorteres altid nederst
    if (va && !vb) return -1;
    if (!va && !vb) return 0;
    return va.localeCompare(vb, 'da', { numeric: true, sensitivity: 'base' }) * SORT.dir;
  });
  const arrow = c => SORT.col === c ? (SORT.dir === 1 ? ' ▲' : ' ▼') : '';
  const th = (c, label) => `<th class="mbr-sort" data-sort="${c}" style="cursor:pointer;user-select:none;white-space:nowrap">${label}${arrow(c)}</th>`;

  let html = '<table class="admin-table"><thead><tr>';
  if (editMode) html += '<th style="width:32px"><input type="checkbox" id="mbr-check-all"></th>';
  html += th('navn','Navn') + th('adresse','Adresse') + th('bogruppe','Bogruppe') + th('husstand','Husstand') + th('telefon','Telefon') + th('email','Kalender-mail') + th('active','Aktiv') + th('pin','PIN');
  if (editMode) html += '<th style="width:60px"></th>';
  html += '</tr></thead><tbody>';
  sorted.forEach(m => {
    const pinCell = m.pin_code
      ? `<span style="color:var(--success);font-size:12px">✓ Sat</span> <button class="btn-sm btn-danger mbr-pin-del-btn" data-id="${m.id}" data-navn="${esc(m.navn)}" style="font-size:10px;padding:1px 5px;margin-left:4px">Slet</button>`
      : '<span style="color:var(--muted)">–</span>';
    html += `<tr data-id="${m.id}">`;
    if (editMode) {
      html += `<td><input type="checkbox" class="mbr-check" data-id="${m.id}"></td>`;
      html += `<td><input class="mbr-inp" data-field="navn"     value="${esc(m.navn)}"          style="width:100%"></td>`;
      html += `<td><input class="mbr-inp" data-field="adresse"  value="${esc(m.adresse || '')}"  style="width:100%"></td>`;
      html += `<td><input class="mbr-inp" data-field="bogruppe" value="${esc(m.bogruppe || '')}" style="width:60px"></td>`;
      html += `<td><input class="mbr-inp" data-field="husstand" value="${esc(m.husstand || '')}" style="width:70px"></td>`;
      html += `<td><input class="mbr-inp" data-field="telefon"  value="${esc(m.telefon || '')}"  style="width:100%"></td>`;
      html += `<td><input class="mbr-inp" data-field="email"    value="${esc(m.email || '')}"    style="width:100%"></td>`;
      html += `<td style="text-align:center"><input type="checkbox" class="mbr-inp-active" ${m.active ? 'checked' : ''}></td>`;
      html += `<td>${pinCell}</td>`;
      html += `<td><button class="btn-sm mbr-save-btn" data-id="${m.id}">Gem</button></td>`;
    } else {
      html += `<td>${m.navn}</td><td>${m.adresse || ''}</td><td>${m.bogruppe || ''}</td><td>${m.husstand ? '🏠 ' + esc(m.husstand) : '<span style="color:var(--muted)">–</span>'}</td><td>${m.telefon || ''}</td><td>${m.email || ''}</td><td style="text-align:center">${m.active ? '✓' : '–'}</td><td>${pinCell}</td>`;
    }
    html += '</tr>';
  });
  html += '</tbody></table>';
  wrap.innerHTML = html;

  // Sorterbare kolonneoverskrifter
  wrap.querySelectorAll('.mbr-sort').forEach(thEl => {
    thEl.addEventListener('click', () => {
      const c = thEl.dataset.sort;
      if (SORT.col === c) SORT.dir = -SORT.dir;
      else { SORT.col = c; SORT.dir = 1; }
      renderMembers();
    });
  });

  if (editMode) {
    document.getElementById('mbr-check-all')?.addEventListener('change', e => {
      document.querySelectorAll('.mbr-check').forEach(cb => cb.checked = e.target.checked);
    });
    wrap.querySelectorAll('.mbr-save-btn').forEach(btn => {
      btn.addEventListener('click', async function() {
        const row = this.closest('tr');
        const id = this.dataset.id;
        const updates = {};
        row.querySelectorAll('.mbr-inp').forEach(inp => {
          if (inp.dataset.field) updates[inp.dataset.field] = inp.value.trim();
        });
        updates.active = row.querySelector('.mbr-inp-active')?.checked ?? true;
        const { error } = await db.from('members').update(updates).eq('id', id);
        if (error) { toast('Fejl: ' + error.message, 'error'); return; }
        await loadMembers();
        renderMembers();
        toast('Bruger opdateret', 'success');
      });
    });
  }

  // PIN delete buttons — visible in both normal and edit mode
  wrap.querySelectorAll('.mbr-pin-del-btn').forEach(btn => {
    btn.addEventListener('click', async function() {
      const navn = this.dataset.navn || 'brugeren';
      if (!confirm(`Slet PIN-kode for ${navn}?`)) return;
      const { error } = await db.from('members').update({ pin_code: null }).eq('id', this.dataset.id);
      if (error) { toast('Fejl: ' + error.message, 'error'); return; }
      await loadMembers();
      sessionStorage.removeItem('pin_verified_' + this.dataset.id);
      renderMembers();
      toast(`PIN-kode for ${navn} slettet`, 'info');
    });
  });
}

function initMembersTab() {
  if (!state.editMode) state.editMode = {};

  document.getElementById('mbr-edit-btn')?.addEventListener('click', function() {
    state.editMode['brugere'] = !state.editMode['brugere'];
    this.textContent = state.editMode['brugere'] ? 'Færdig' : 'Rediger';
    document.getElementById('mbr-new-btn').style.display = state.editMode['brugere'] ? '' : 'none';
    document.getElementById('mbr-delete-btn').style.display = state.editMode['brugere'] ? '' : 'none';
    document.getElementById('mbr-import-btn').style.display = state.editMode['brugere'] ? '' : 'none';
    renderMembers();
  });

  document.getElementById('mbr-new-btn')?.addEventListener('click', async () => {
    const navn = prompt('Navn:');
    if (!navn) return;
    const adresse = prompt('Adresse:') || '';
    const bogruppe = prompt('Bogruppe:') || '';
    const telefon = prompt('Telefon:') || '';
    const { error } = await db.from('members').insert({ navn, adresse, bogruppe, telefon, active: true });
    if (error) { toast('Fejl: ' + error.message, 'error'); return; }
    await loadMembers();
    renderMembers();
    toast('Bruger oprettet', 'success');
  });

  document.getElementById('mbr-delete-btn')?.addEventListener('click', async () => {
    const checked = [...document.querySelectorAll('.mbr-check:checked')].map(cb => cb.dataset.id);
    if (!checked.length) { toast('Vælg mindst én bruger', 'info'); return; }
    if (!confirm(`Slet ${checked.length} bruger(e)? De flyttes til Skraldespand.`)) return;
    const toDelete = window.membersCache.filter(m => checked.includes(m.id));
    toDelete.forEach(m => addToTrash('member', m, m.navn));
    const { error } = await db.from('members').delete().in('id', checked);
    if (error) { toast('Fejl: ' + error.message, 'error'); return; }
    await loadMembers();
    renderMembers();
    toast(`${checked.length} bruger(e) slettet`, 'info');
  });

  document.getElementById('mbr-import-btn')?.addEventListener('click', () => {
    document.getElementById('mbr-csv-input')?.click();
  });

  document.getElementById('mbr-csv-input')?.addEventListener('change', async function() {
    const file = this.files[0];
    if (!file) return;
    const text = await file.text();
    const sep = text.includes(';') ? ';' : ',';
    let rows = text.trim().split(/\r?\n/).map(r => r.split(sep).map(c => c.trim().replace(/^"|"$/g, '')));
    // Header-bevidst kolonnekortlægning: hvis første række indeholder kendte
    // kolonnenavne, bruges de; ellers falder vi tilbage til positionerne
    // navn, adresse, bogruppe, telefon (det gamle format uden husstand).
    let col = { navn: 0, adresse: 1, bogruppe: 2, husstand: -1, telefon: 3 };
    const header = rows[0] || [];
    const looksLikeHeader = header.some(c => /^(navn|adresse|bogruppe|husstand|telefon)$/i.test(c));
    if (looksLikeHeader) {
      const idx = name => header.findIndex(c => c.trim().toLowerCase() === name);
      col = { navn: idx('navn'), adresse: idx('adresse'), bogruppe: idx('bogruppe'), husstand: idx('husstand'), telefon: idx('telefon') };
      rows = rows.slice(1);
    }
    const pick = (r, i) => (i >= 0 && r[i] != null ? r[i] : '');
    rows = rows.filter(r => pick(r, col.navn).trim());
    if (!rows.length) { toast('Ingen brugere fundet i filen', 'error'); return; }
    if (!confirm(`Importér ${rows.length} brugere? Dette sletter alle eksisterende brugere (de flyttes til Skraldespand).`)) return;
    // Move all to trash first
    window.membersCache.forEach(m => addToTrash('member', m, m.navn));
    await db.from('members').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    // Insert new members
    const newMembers = rows.map(r => ({
      navn: pick(r, col.navn), adresse: pick(r, col.adresse), bogruppe: pick(r, col.bogruppe),
      husstand: pick(r, col.husstand) || null, telefon: pick(r, col.telefon), active: true,
    })).filter(m => m.navn);
    const { error } = await db.from('members').insert(newMembers);
    if (error) { toast('Fejl ved import: ' + error.message, 'error'); return; }
    await loadMembers();
    renderMembers();
    toast(`${newMembers.length} brugere importeret`, 'success');
    this.value = '';
  });
}

function initAdminFilters() {
  const carOptions = `<option value="">Alle biler</option>` +
    state.cars.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
  document.getElementById('ab-filter-car').innerHTML = carOptions;
  document.getElementById('ad-filter-car').innerHTML = carOptions;
  document.getElementById('ab-refresh').addEventListener('click', loadAllBookingsAdmin);
  document.getElementById('ab-filter-car').addEventListener('change', loadAllBookingsAdmin);
  document.getElementById('ab-filter-status').addEventListener('change', loadAllBookingsAdmin);
  document.getElementById('ad-refresh').addEventListener('click', loadAllDeliveriesAdmin);
  document.getElementById('ad-filter-car').addEventListener('change', loadAllDeliveriesAdmin);

  // Populate regnskab period dropdown dynamically
  const periodSel = document.getElementById('ad-regnskab-period');
  if (periodSel) {
    const now = new Date();
    const year = now.getFullYear();
    const quarters = ['Q1 (jan–mar)', 'Q2 (apr–jun)', 'Q3 (jul–sep)', 'Q4 (okt–dec)'];
    // Show last 8 quarters
    for (let i = 0; i < 8; i++) {
      const q = ((now.getMonth() / 3 | 0) - i + 16) % 4;
      const y = year - Math.floor((i - (now.getMonth() / 3 | 0) + 16) / 4 - 3);
      const opt = document.createElement('option');
      opt.value = `${y}-${q + 1}`;
      opt.textContent = `${quarters[q]} ${y}`;
      periodSel.appendChild(opt);
    }
  }

  document.getElementById('ad-regnskab-calc')?.addEventListener('click', loadAdminRegnskab);
}

// Eksporter kun afleveringer i den valgte regnskabsperiode
async function exportDeliveriesPeriod(fmt) {
  document.querySelectorAll('.export-menu').forEach(m => m.classList.add('hidden'));
  const periodSel = document.getElementById('ad-regnskab-period');
  const periodVal = periodSel?.value;
  if (!periodVal) {
    toast('Vælg først en periode under 📊 Komplet regnskab', 'info');
    const panel = document.getElementById('ad-regnskab-panel');
    panel.classList.remove('hidden');
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const [y, q] = periodVal.split('-').map(Number);
  const from = new Date(y, (q - 1) * 3, 1).toISOString();
  const to   = new Date(y, q * 3, 1).toISOString();
  const { data, error } = await db.from('deliveries')
    .select('*, cars(name, color), bookings(user_name)')
    .gte('created_at', from).lt('created_at', to)
    .order('created_at', { ascending: false });
  if (error) { toast('Fejl ved eksport', 'error'); return; }
  const list = data || [];
  if (!list.length) { toast('Ingen afleveringer i den valgte periode', 'info'); return; }
  const label = (periodSel.selectedOptions[0]?.textContent || periodVal).replace(/\s+/g, '_');
  if (fmt === 'csv') {
    const rows = list.map(d => [
      d.cars?.name || '', d.bookings?.user_name || '', fmtDateTime(d.created_at),
      d.start_km, d.end_km, d.km_driven, fmtDur(d.duration_quarters * 15), d.comments || '',
    ]);
    downloadCSV(['Bil','Bruger','Tidspunkt','Start km','Slut km','Km kørt','Varighed','Kommentarer'], rows, `afleveringer-${label}.csv`);
  } else {
    downloadJSON(list, `afleveringer-${label}.json`);
  }
}

// =============================================
// HUSSTANDE
// Medlemmer med samme (ikke-tomme) husstand afregnes samlet.
// Tom husstand = medlemmet er sin egen husstand.
// =============================================
let adminRegnskabCache = null;   // seneste beregnede husstands-regnskab (til udsendelse)
function memberByName(navn) {
  return (window.membersCache || []).find(m => m.navn === navn) || null;
}
// Stabil grupperingsnøgle for et brugernavn
function householdKeyForName(navn) {
  const m = memberByName(navn);
  const h = (m?.husstand || '').trim();
  return h ? 'H:' + h.toLowerCase() : 'N:' + navn;
}
// Visningsnavn for en husstand ud fra dens medlemmer
function householdLabel(key, navne) {
  if (key.startsWith('H:')) {
    const h = memberByName(navne[0])?.husstand || key.slice(2);
    return `Husstand ${h}`;
  }
  return navne[0] || '—';
}
// Alle mailadresser i en husstand (til udsendelse af regning)
function householdEmails(navne) {
  const emails = [];
  (navne || []).forEach(n => {
    const m = memberByName(n);
    const e = (m?.email || '').trim();
    if (e && !emails.includes(e)) emails.push(e);
  });
  return emails;
}
// Husstandens adresse fra medlemslisten (til at adressere regningen).
// Flere forskellige adresser slås sammen; tom hvis ingen er registreret.
function householdAddress(navne) {
  const addrs = [];
  (navne || []).forEach(n => {
    const a = (memberByName(n)?.adresse || '').trim();
    if (a && !addrs.includes(a)) addrs.push(a);
  });
  return addrs.join(' / ');
}

async function loadAdminRegnskab() {
  const content = document.getElementById('ad-regnskab-content');
  content.innerHTML = '<p style="color:var(--muted)">Beregner...</p>';

  const periodVal = document.getElementById('ad-regnskab-period')?.value;
  let query = db.from('deliveries')
    .select('*, cars(name,price_km_low,price_km_high,price_km_threshold), bookings(user_name, start_time)');

  if (periodVal) {
    const [y, q] = periodVal.split('-').map(Number);
    const from = new Date(y, (q - 1) * 3, 1).toISOString();
    const to   = new Date(y, q * 3, 1).toISOString();
    query = query.gte('created_at', from).lt('created_at', to);
  }

  const { data, error } = await query;
  if (error) { content.innerHTML = `<p style="color:var(--danger)">Fejl: ${error.message}</p>`; return; }
  if (!data?.length) { content.innerHTML = '<p style="color:var(--muted)">Ingen afleveringer i den valgte periode.</p>'; return; }

  const allDeliveries = await deliveriesForCars(data.map(d => d.car_id));
  const members = {};
  data.forEach(d => {
    const user = d.bookings?.user_name || 'Ukendt';
    const km   = billableKmForDelivery(d, allDeliveries.length ? allDeliveries : data);
    const durationMins = (d.duration_quarters || 0) * 15;
    const kmCost   = calcKmCost(km, d.cars);
    const timeCost = calcTimeCost(durationMins);
    if (!members[user]) members[user] = { ture: 0, km: 0, kmCost: 0, timeCost: 0, trips: [] };
    members[user].ture++;
    members[user].km      += km;
    members[user].kmCost   += kmCost;
    members[user].timeCost += timeCost;
    members[user].trips.push({
      date: d.bookings?.start_time || d.created_at,
      carName: d.cars?.name || '',
      startKm: d.start_km, endKm: d.end_km,
      km, kmCost, durationMins, timeCost,
    });
  });

  // Grupér i husstande. En husstand medtages, hvis mindst ét af dens medlemmer
  // har kørt i perioden — men så vises ALLE husstandens medlemmer (også dem
  // uden ture, med 0).
  const households = {};
  // Aktive husstands-nøgler = dem der har mindst én bruger med ture
  Object.keys(members).forEach(user => {
    const key = householdKeyForName(user);
    if (!households[key]) households[key] = { key, navne: [], ture: 0, km: 0, kmCost: 0, timeCost: 0, perUser: {} };
  });
  Object.values(households).forEach(hh => {
    const names = new Set();
    // Alle tildelte medlemmer med denne husstands-nøgle
    (window.membersCache || []).forEach(mem => {
      if (householdKeyForName(mem.navn) === hh.key) names.add(mem.navn);
    });
    // Brugere der har kørt og mapper til nøglen (inkl. navne uden for medlemslisten)
    Object.keys(members).forEach(user => {
      if (householdKeyForName(user) === hh.key) names.add(user);
    });
    hh.navne = [...names];
    hh.navne.forEach(u => {
      const m = members[u] || { ture: 0, km: 0, kmCost: 0, timeCost: 0, trips: [] };
      hh.perUser[u] = m;
      hh.ture += m.ture; hh.km += m.km; hh.kmCost += m.kmCost; hh.timeCost += m.timeCost;
    });
  });

  const hhList = Object.entries(households)
    .map(([key, hh]) => ({ key, ...hh, label: householdLabel(key, hh.navne) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'da'));

  let totTure = 0, totKm = 0, totKmCost = 0, totTimeCost = 0;
  hhList.forEach(hh => { totTure += hh.ture; totKm += hh.km; totKmCost += hh.kmCost; totTimeCost += hh.timeCost; });

  // Gem data til manuel udsendelse
  adminRegnskabCache = {
    households: hhList,
    periodLabel: document.getElementById('ad-regnskab-period')?.selectedOptions[0]?.textContent || 'Alle perioder',
  };

  const kr = n => fmtKr(n);
  const memberRow = (user, m) => `<tr>
    <td style="padding-left:22px">${escHtml(user)}</td>
    <td style="text-align:right">${m.ture}</td>
    <td style="text-align:right">${m.km.toLocaleString('da-DK')} km</td>
    <td style="text-align:right">${kr(m.kmCost)}</td>
    <td style="text-align:right">${kr(m.timeCost)}</td>
    <td style="text-align:right">${kr(m.kmCost + m.timeCost)}</td>
    <td></td>
  </tr>`;

  const blocks = hhList.map((hh, i) => {
    const multi = hh.navne.length > 1;
    const emails = householdEmails(hh.navne);
    const sendBtn = emails.length
      ? `<button class="btn-sm btn-primary hh-send-btn" data-hh="${i}">✉ Send regning</button>`
      : `<span class="muted" style="font-size:11px">Ingen mail registreret</span>`;
    // Husstands-/overskriftsrække
    const head = `<tr style="background:var(--bg);border-top:2px solid var(--border2)">
      <td><strong>🏠 ${escHtml(hh.label)}</strong>${multi ? ` <span class="muted" style="font-size:11px">(${hh.navne.length} personer)</span>` : ''}</td>
      <td style="text-align:right"><strong>${hh.ture}</strong></td>
      <td style="text-align:right"><strong>${hh.km.toLocaleString('da-DK')} km</strong></td>
      <td style="text-align:right"><strong>${kr(hh.kmCost)}</strong></td>
      <td style="text-align:right"><strong>${kr(hh.timeCost)}</strong></td>
      <td style="text-align:right"><strong>${kr(hh.kmCost + hh.timeCost)}</strong></td>
      <td style="text-align:right">${sendBtn}</td>
    </tr>`;
    // Vis per-person-linjer kun når husstanden har flere personer
    const subRows = multi
      ? hh.navne.sort((a, b) => a.localeCompare(b, 'da')).map(u => memberRow(u, hh.perUser[u])).join('')
      : '';
    return head + subRows;
  }).join('');

  content.innerHTML = `
    <table class="admin-table">
      <thead><tr>
        <th>Husstand / bruger</th>
        <th style="text-align:right">Ture</th>
        <th style="text-align:right">Km kørt</th>
        <th style="text-align:right">Km-pris</th>
        <th style="text-align:right">Tids-pris</th>
        <th style="text-align:right">Beløb i alt</th>
        <th style="text-align:right">Udsend</th>
      </tr></thead>
      <tbody>
        ${blocks}
        <tr style="background:var(--border);border-top:2px solid var(--border2)">
          <td><strong>I alt</strong></td>
          <td style="text-align:right"><strong>${totTure}</strong></td>
          <td style="text-align:right"><strong>${totKm.toLocaleString('da-DK')} km</strong></td>
          <td style="text-align:right"><strong>${kr(totKmCost)}</strong></td>
          <td style="text-align:right"><strong>${kr(totTimeCost)}</strong></td>
          <td style="text-align:right"><strong>${kr(totKmCost + totTimeCost)}</strong></td>
          <td></td>
        </tr>
      </tbody>
    </table>
    <p style="font-size:11px;color:var(--muted);margin-top:8px">
      En husstand samler alle medlemmer med samme husstands-mærkat (sættes under Brugere). Regningen sendes til alle husstandens mailadresser. ${priceFootnote()}
    </p>`;

  content.querySelectorAll('.hh-send-btn').forEach(btn => {
    btn.addEventListener('click', () => sendHouseholdStatement(Number(btn.dataset.hh), btn));
  });
}

// Byg og send regnskab til én husstand (manuel udsendelse)
async function sendHouseholdStatement(index, btn) {
  const cache = adminRegnskabCache;
  const hh = cache?.households?.[index];
  if (!hh) { toast('Beregn regnskabet igen, før du sender', 'info'); return; }
  const emails = householdEmails(hh.navne);
  if (!emails.length) { toast('Ingen mailadresser i husstanden', 'error'); return; }

  const periodLabel = cache.periodLabel || 'Alle perioder';
  const club = getSetting('club_name') || 'Delebilsklub';
  const total = hh.kmCost + hh.timeCost;
  // Adressér regningen til husstandens adresse fra medlemslisten; fald tilbage
  // til husstands-mærkaten, hvis ingen adresse er registreret.
  const addr = householdAddress(hh.navne);
  const billTo = addr || hh.label;
  if (!confirm(`Send regnskab for ${billTo} (${periodLabel}) til:\n${emails.join('\n')}\n\nBeløb i alt: ${fmtKr(total)}?`)) return;

  const kr = n => fmtKr(n);
  const fmtDate = s => s ? new Date(s).toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const sortedNames = hh.navne.slice().sort((a, b) => a.localeCompare(b, 'da'));
  const multi = sortedNames.length > 1;

  // Detaljeret opgørelse: en tur-for-tur-tabel pr. person med delsummer
  const memberSections = sortedNames.map(u => {
    const m = hh.perUser[u];
    const trips = (m.trips || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date));
    const tripRows = trips.map(t => `<tr>
      <td style="padding:5px 8px;border-bottom:1px solid #eee;white-space:nowrap">${fmtDate(t.date)}</td>
      <td style="padding:5px 8px;border-bottom:1px solid #eee">${escHtml(t.carName)}</td>
      <td style="padding:5px 8px;border-bottom:1px solid #eee;text-align:right">${(t.km || 0).toLocaleString('da-DK')} km</td>
      <td style="padding:5px 8px;border-bottom:1px solid #eee;text-align:right">${kr(t.kmCost)}</td>
      <td style="padding:5px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${fmtDur(t.durationMins)}</td>
      <td style="padding:5px 8px;border-bottom:1px solid #eee;text-align:right">${kr(t.timeCost)}</td>
      <td style="padding:5px 8px;border-bottom:1px solid #eee;text-align:right">${kr(t.kmCost + t.timeCost)}</td>
    </tr>`).join('');
    return `
      ${multi ? `<h3 style="margin:18px 0 6px;font-size:15px">${escHtml(u)}</h3>` : ''}
      <table style="border-collapse:collapse;width:100%;font-size:13px;margin-bottom:4px">
        <thead><tr style="background:#f3f4f6;text-align:right">
          <th style="padding:6px 8px;text-align:left">Dato</th>
          <th style="padding:6px 8px;text-align:left">Bil</th>
          <th style="padding:6px 8px;text-align:right">Km kørt</th>
          <th style="padding:6px 8px;text-align:right">Km-pris</th>
          <th style="padding:6px 8px;text-align:right">Varighed</th>
          <th style="padding:6px 8px;text-align:right">Tids-pris</th>
          <th style="padding:6px 8px;text-align:right">I alt</th>
        </tr></thead>
        <tbody>${tripRows || `<tr><td colspan="7" style="padding:6px 8px;color:#6b7280">Ingen afleverede ture i perioden</td></tr>`}</tbody>
        <tfoot><tr style="background:#fafafa;border-top:2px solid #d1d5db">
          <td style="padding:7px 8px" colspan="2">${escHtml(u)} i alt (${m.ture} ${m.ture === 1 ? 'tur' : 'ture'})</td>
          <td style="padding:7px 8px;text-align:right">${m.km.toLocaleString('da-DK')} km</td>
          <td style="padding:7px 8px;text-align:right">${kr(m.kmCost)}</td>
          <td></td>
          <td style="padding:7px 8px;text-align:right">${kr(m.timeCost)}</td>
          <td style="padding:7px 8px;text-align:right">${kr(m.kmCost + m.timeCost)}</td>
        </tr></tfoot>
      </table>`;
  }).join('');

  const householdTotalBlock = multi ? `
    <table style="border-collapse:collapse;width:100%;font-size:14px;margin-top:18px;border-top:3px solid #111">
      <tr style="font-weight:700">
        <td style="padding:10px 8px">🏠 Husstanden i alt (${hh.ture} ${hh.ture === 1 ? 'tur' : 'ture'})</td>
        <td style="padding:10px 8px;text-align:right">${hh.km.toLocaleString('da-DK')} km</td>
        <td style="padding:10px 8px;text-align:right">Km: ${kr(hh.kmCost)}</td>
        <td style="padding:10px 8px;text-align:right">Tid: ${kr(hh.timeCost)}</td>
        <td style="padding:10px 8px;text-align:right;font-size:17px">${kr(total)}</td>
      </tr>
    </table>` : `
    <p style="font-size:17px;font-weight:700;margin:16px 0 0;border-top:3px solid #111;padding-top:12px">At betale: ${kr(total)}</p>`;

  const topTotalBlock = `
    <div style="margin:12px 0 18px;padding:12px 14px;background:#f3f4f6;border-radius:8px">
      <div style="font-size:18px;font-weight:700">At betale i alt: ${kr(total)}</div>
      <div style="color:#6b7280;font-size:12px;margin-top:2px">Km-pris ${kr(hh.kmCost)} + tids-pris ${kr(hh.timeCost)} · ${hh.ture} ${hh.ture === 1 ? 'tur' : 'ture'} · ${hh.km.toLocaleString('da-DK')} km. Se specifikationen nedenfor.</div>
    </div>`;

  const html = `
    <div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:680px;color:#111;line-height:1.45">
      <h2 style="margin:0 0 4px">${escHtml(club)} — regnskab</h2>
      <p style="color:#6b7280;margin:0 0 2px">${escHtml(billTo)} · ${escHtml(periodLabel)}</p>
      ${multi ? `<p style="color:#6b7280;margin:0 0 8px;font-size:13px">Fælles regnskab for husstanden: ${sortedNames.map(escHtml).join(', ')}.</p>` : ''}
      ${topTotalBlock}
      ${memberSections}
      ${householdTotalBlock}
      <div style="color:#6b7280;font-size:12px;margin-top:18px;line-height:1.55">
        <p style="margin:0 0 6px"><strong>Sådan er beløbet beregnet:</strong> <em>Km-pris</em> dækker de kilometer, du reelt har kørt på hver tur (kilometer, der allerede er talt med på en anden afleveret tur i samme bil, tælles ikke dobbelt). <em>Tids-pris</em> beregnes som hele døgn × døgnpris + resterende timer × timepris.</p>
        <p style="margin:0"><strong>Gældende priser:</strong> ${priceFootnote()}</p>
        <p style="margin:6px 0 0">Spørgsmål til regnskabet rettes til bilklubben.</p>
      </div>
    </div>`;

  const text = `${club} — regnskab\n${billTo} · ${periodLabel}\n` +
    (multi ? `Fælles for husstanden: ${sortedNames.join(', ')}\n` : '') +
    `\nAT BETALE I ALT: ${fmtKr(total)}  (km ${fmtKr(hh.kmCost)} + tid ${fmtKr(hh.timeCost)}, ${hh.ture} ture, ${hh.km} km)\n` +
    `Specifikation:\n\n` +
    sortedNames.map(u => {
      const m = hh.perUser[u];
      const lines = (m.trips || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date))
        .map(t => `  ${fmtDate(t.date)}  ${t.carName}  ${t.km || 0} km (${fmtKr(t.kmCost)})  ${fmtDur(t.durationMins)} (${fmtKr(t.timeCost)})  = ${fmtKr(t.kmCost + t.timeCost)}`)
        .join('\n');
      return `${u} — ${m.ture} ture, ${m.km} km, ${fmtKr(m.kmCost + m.timeCost)}\n${lines || '  (ingen afleverede ture)'}`;
    }).join('\n\n') +
    `\n\n========================================\n` +
    `Husstanden i alt: ${hh.ture} ture, ${hh.km} km\n` +
    `  Km-pris: ${fmtKr(hh.kmCost)}\n  Tids-pris: ${fmtKr(hh.timeCost)}\n  AT BETALE: ${fmtKr(total)}\n\n` +
    `Km-pris dækker reelt kørte km (ikke dobbelttalt). Tids-pris = hele døgn × døgnpris + resterende timer × timepris.\n` +
    `Priser: ${priceFootnote()}`;

  btn.disabled = true; const prev = btn.textContent; btn.textContent = 'Sender…';
  try {
    const res = await fetch('/api/account-statement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: emails, subject: `${club} — regnskab (${periodLabel})`, html, text }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Kunne ikke sende');
    toast(`Regnskab sendt til ${billTo} (${emails.length} modtager${emails.length > 1 ? 'e' : ''})`, 'success');
  } catch (err) {
    toast('Fejl: ' + (err.message || 'Kunne ikke sende'), 'error');
  } finally {
    btn.disabled = false; btn.textContent = prev;
  }
}

// =============================================
// INDSTILLINGER-FANEN
// =============================================
const SETTINGS_TEXT_KEYS = [
  'price_hour','price_day','price_monthly_fee',
  'backup_frequency','backup_email',
  'smtp_host','smtp_port','smtp_user','smtp_pass','smtp_from',
  'watermark_text','watermark_size','watermark_opacity','club_name','contact_email','booking_max_days',
  'delivery_km_absurd',
];

function renderSettingsForm() {
  SETTINGS_TEXT_KEYS.forEach(k => {
    const el = document.getElementById('set-' + k);
    if (!el) return;
    el.value = k === 'smtp_pass' ? '' : getSetting(k);
  });
  const wm = document.getElementById('set-watermark_enabled');
  if (wm) wm.checked = getSetting('watermark_enabled') === '1';
  renderCarPriceFields();
  const status = document.getElementById('set-status');
  if (status) status.textContent = '';
}

function renderCarPriceFields() {
  const host = document.getElementById('car-price-list');
  if (!host) return;
  const cars = state.cars || [];
  if (!cars.length) {
    host.innerHTML = '<p class="muted">Ingen biler endnu. Opret en bil under Biler, så kommer den med her.</p>';
    return;
  }
  host.innerHTML = cars.map(car => {
    const p = kmPriceOf(car);
    return `<div class="car-price-block">
      <strong>${escHtml(car.name)}</strong>
      <div class="settings-grid">
        <label>Standard km-pris (op til grænsen)<input type="number" step="0.01" id="car-price-low-${car.id}" value="${p.low}"></label>
        <label>Standard km-pris (over grænsen)<input type="number" step="0.01" id="car-price-high-${car.id}" value="${p.high}"></label>
        <label>Km-grænse<input type="number" step="1" id="car-price-thr-${car.id}" value="${p.threshold}"></label>
      </div>
    </div>`;
  }).join('');
}

async function saveCarPrices() {
  for (const car of state.cars || []) {
    const lowEl = document.getElementById('car-price-low-' + car.id);
    const highEl = document.getElementById('car-price-high-' + car.id);
    const thrEl = document.getElementById('car-price-thr-' + car.id);
    if (!lowEl || !highEl || !thrEl) continue;
    const patch = {
      price_km_low: parseFloat(lowEl.value),
      price_km_high: parseFloat(highEl.value),
      price_km_threshold: parseInt(thrEl.value, 10),
    };
    if (![patch.price_km_low, patch.price_km_high, patch.price_km_threshold].every(Number.isFinite)) {
      throw new Error('Udfyld km-pris og grænse for ' + car.name);
    }
    const { error } = await db.from('cars').update(patch).eq('id', car.id);
    if (error) throw error;
    Object.assign(car, patch);
  }
}

async function saveSettingsForm() {
  const btn    = document.getElementById('set-save');
  const status = document.getElementById('set-status');
  btn.disabled = true;
  if (status) status.textContent = 'Gemmer...';
  try {
    for (const k of SETTINGS_TEXT_KEYS) {
      const el = document.getElementById('set-' + k);
      if (!el) continue;
      if (k === 'smtp_pass' && !el.value.trim()) continue;
      await saveSetting(k, el.value.trim());
    }
    await saveCarPrices();
    renderAdminCars();
    const wm = document.getElementById('set-watermark_enabled');
    await saveSetting('watermark_enabled', wm && wm.checked ? '1' : '0');
    applyWatermark();
    renderHelpCars();
    if (status) status.textContent = 'Gemt ✓';
    toast('Indstillinger gemt', 'success');
  } catch (err) {
    if (status) status.textContent = '';
    toast('Fejl ved gem: ' + (err.message || 'Ukendt'), 'error');
  } finally {
    btn.disabled = false;
  }
}

document.getElementById('set-smtp-test')?.addEventListener('click', async () => {
  const status = document.getElementById('set-smtp-test-status');
  const { host, from } = await currentSmtp();
  const to = document.getElementById('set-smtp-test-to').value.trim() || from;
  if (!host || !from) {
    if (status) status.textContent = 'Udfyld SMTP-server og afsender.';
    return;
  }
  if (!validEmail(from) || !validEmail(to)) {
    if (status) status.textContent = 'Mailadressen er ikke gyldig.';
    return;
  }
  const btn = document.getElementById('set-smtp-test');
  btn.disabled = true;
  if (status) status.textContent = 'Sender...';
  try {
    const res = await fetch('/api/calendar-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ test: true, to }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || 'Kunne ikke sende mail');
    if (status) status.textContent = `Testmail sendt til ${to}`;
    toast(`Testmail sendt til ${to}`, 'success');
  } catch (err) {
    if (status) status.textContent = '';
    toast('Fejl: ' + (err.message || 'Kunne ikke sende'), 'error');
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('set-admin-password-save')?.addEventListener('click', async () => {
  const status = document.getElementById('set-admin-password-status');
  const current = document.getElementById('set-admin-password-current').value;
  const first = document.getElementById('set-admin-password-1').value;
  const second = document.getElementById('set-admin-password-2').value;
  if (!current.trim()) {
    if (status) status.textContent = 'Skriv den nuværende adgangskode.';
    return;
  }
  if (!first.trim()) {
    if (status) status.textContent = 'Skriv en ny adgangskode.';
    return;
  }
  if (first !== second) {
    if (status) status.textContent = 'De to adgangskoder er ikke ens.';
    return;
  }
  if (!confirm('Er du sikker?')) return;
  const btn = document.getElementById('set-admin-password-save');
  btn.disabled = true;
  if (status) status.textContent = 'Gemmer...';
  try {
    const { error } = await db.rpc('set_admin_password', { current_password: current, new_password: first });
    if (error) throw error;
    document.getElementById('set-admin-password-current').value = '';
    document.getElementById('set-admin-password-1').value = '';
    document.getElementById('set-admin-password-2').value = '';
    if (status) status.textContent = 'Adgangskode ændret';
    toast('Admin-adgangskode ændret', 'success');
  } catch (err) {
    if (status) status.textContent = '';
    toast('Fejl: ' + (err.message || 'Kunne ikke gemme'), 'error');
  } finally {
    btn.disabled = false;
  }
});

async function downloadBackupNow() {
  try {
    const { data, error } = await db.from('bookings')
      .select('*, cars(name), deliveries(*)')
      .order('start_time', { ascending: true });
    if (error) throw error;
    const payload = {
      generated_at: new Date().toISOString(),
      club: getSetting('club_name'),
      count: (data || []).length,
      bookings: data || [],
    };
    downloadJSON(payload, `backup-bookinger-${todayStr()}.json`);
    toast(`Backup med ${payload.count} bookinger hentet`, 'success');
  } catch (err) {
    toast('Fejl ved backup: ' + (err.message || 'Ukendt'), 'error');
  }
}

document.getElementById('set-save')?.addEventListener('click', saveSettingsForm);
document.getElementById('set-backup-now')?.addEventListener('click', downloadBackupNow);

// Admin tab switching
document.querySelectorAll('.admin-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.add('hidden'));
    tab.classList.add('active');
    document.getElementById(`admin-tab-${tab.dataset.tab}`)?.classList.remove('hidden');
    if (tab.dataset.tab === 'settings')    renderSettingsForm();
    if (tab.dataset.tab === 'log')         loadLog();
    if (tab.dataset.tab === 'bookings')    loadAllBookingsAdmin();
    if (tab.dataset.tab === 'deliveries')  loadAllDeliveriesAdmin();
    if (tab.dataset.tab === 'regnskab')    loadAdminRegnskab();
    if (tab.dataset.tab === 'charging')    (async () => { await loadChargers(); await loadChargingHistory(); renderChargingTab(); })();
    if (tab.dataset.tab === 'trash')       renderTrash();
    if (tab.dataset.tab === 'brugere')     renderMembers();
  });
});

// =============================================
// LOG VIEW
// =============================================
async function loadLog() {
  const carFilter    = document.getElementById('log-filter-car').value;
  const actionFilter = document.getElementById('log-filter-action').value;
  let query = db.from('activity_log').select('*, cars(name, color)')
    .order('created_at', { ascending: false }).limit(200);
  if (carFilter)    query = query.eq('car_id', carFilter);
  if (actionFilter) query = query.eq('action_type', actionFilter);
  const { data, error } = await query;
  if (error) { toast('Fejl ved indlæsning af log', 'error'); return; }
  adminData.log = data || [];
  const st = editState.log;
  const tbody = document.getElementById('log-body');
  const theadRow = document.getElementById('log-thead-row');
  if (st.active) {
    theadRow.innerHTML = `<th class="check-col"></th><th>Tidspunkt</th><th>Handling</th><th>Bil</th><th>Bruger</th><th>Detaljer</th>`;
  } else {
    theadRow.innerHTML = `<th>Tidspunkt</th><th>Handling</th><th>Bil</th><th>Bruger</th><th>Detaljer</th>`;
  }
  if (!adminData.log.length) {
    tbody.innerHTML = `<tr><td colspan="${st.active?6:5}" style="text-align:center;padding:24px;color:var(--muted)">Ingen log-poster endnu.</td></tr>`;
    return;
  }
  const carDot = car => car ? `<span style="display:inline-flex;align-items:center;gap:5px"><span style="width:8px;height:8px;border-radius:50%;background:${car.color};display:inline-block"></span>${car.name}</span>` : '–';
  tbody.innerHTML = adminData.log.map(row => {
    const badge = actionBadge(row.action_type);
    const checked = st.selected.has(row.id);
    return `<tr data-id="${row.id}" class="${checked ? 'row-selected' : ''}">
      ${st.active ? `<td class="check-col"><input type="checkbox" class="row-check" data-id="${row.id}" ${checked?'checked':''}></td>` : ''}
      <td style="white-space:nowrap;color:var(--muted)">${fmtDateTime(row.created_at)}</td>
      <td><span class="badge ${badge.cls}">${badge.label}</span></td>
      <td>${carDot(row.cars)}</td>
      <td>${row.user_name || '–'}</td>
      <td class="log-details">${formatLogDetails(row.action_type, row.details)}</td>
    </tr>`;
  }).join('');
  if (st.active) {
    tbody.querySelectorAll('.row-check').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) st.selected.add(cb.dataset.id);
        else st.selected.delete(cb.dataset.id);
        cb.closest('tr').classList.toggle('row-selected', cb.checked);
        updateSelCount('log');
      });
    });
  }
  updateSelCount('log');
}

function actionBadge(type) {
  return ({
    booking_oprettet:   { label:'Booking oprettet',  cls:'badge-blue'   },
    booking_annulleret: { label:'Booking annulleret', cls:'badge-red'    },
    booking_aendret:    { label:'Booking ændret',     cls:'badge-yellow' },
    aflevering:         { label:'Aflevering',         cls:'badge-green'  },
    km_override:        { label:'KM ændret',          cls:'badge-yellow' },
    bil_oprettet:       { label:'Bil oprettet',       cls:'badge-purple' },
    bil_slettet:        { label:'Bil slettet',        cls:'badge-red'    },
    bil_aendret:        { label:'Bil ændret',         cls:'badge-gray'   },
  })[type] || { label: type, cls: 'badge-gray' };
}

function formatLogDetails(type, d) {
  if (!d) return '';
  try {
    if (type === 'booking_oprettet' || type === 'booking_aendret')
      return `${fmtDateTime(d.start_time)} → ${fmtDateTime(d.end_time)}, start km: ${d.start_km?.toLocaleString('da-DK')}`;
    if (type === 'booking_annulleret')
      return `${fmtDateTime(d.start_time)} → ${fmtDateTime(d.end_time)}`;
    if (type === 'aflevering')
      return `${d.km_driven} km kørt, ${d.duration_text}, slut km: ${d.end_km?.toLocaleString('da-DK')}${d.comments ? ` — ${d.comments}` : ''}`;
    if (type === 'km_override')
      return `Foreslået: ${d.suggested_km?.toLocaleString('da-DK')} → Indtastet: ${d.entered_km?.toLocaleString('da-DK')} km`;
    if (type === 'bil_aendret')
      return Object.entries(d).map(([k,v]) => `${k}: ${v}`).join(', ');
    return JSON.stringify(d);
  } catch { return ''; }
}

function initLogFilters() {
  const sel = document.getElementById('log-filter-car');
  sel.innerHTML = `<option value="">Alle biler</option>` +
    state.cars.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
  document.getElementById('log-refresh').addEventListener('click', loadLog);
  document.getElementById('log-filter-car').addEventListener('change', loadLog);
  document.getElementById('log-filter-action').addEventListener('change', loadLog);
}

// =============================================
// ADMIN VIEW
// =============================================
function unlockAdminPanel() {
  document.getElementById('admin-gate').classList.add('hidden');
  document.getElementById('admin-panel').classList.remove('hidden');
  state.adminUnlocked = true;
  renderAdminCars(); loadAdminBookings(); initAdminFilters(); initLogFilters();
  initEditBars(); initExportDropdowns(); initMembersTab(); loadMembers();
}

document.getElementById('admin-pw-btn').addEventListener('click', async () => {
  const input = document.getElementById('admin-pw').value;
  const errorEl = document.getElementById('admin-pw-error');
  errorEl.classList.add('hidden');
  const { data, error } = await db.rpc('check_admin_password', { password: input });
  if (!error && data === true) {
    unlockAdminPanel();
  } else {
    errorEl.classList.remove('hidden');
  }
});

document.getElementById('admin-pw').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('admin-pw-btn').click();
});

document.getElementById('admin-logout-btn').addEventListener('click', () => {
  state.adminUnlocked = false;
  document.getElementById('admin-panel').classList.add('hidden');
  document.getElementById('admin-gate').classList.remove('hidden');
  document.getElementById('admin-pw').value = '';
});

function renderAdminCars() {
  const list = document.getElementById('admin-car-list');
  list.innerHTML = state.cars.map(car => `
    <div class="car-admin-row">
      <div class="car-info">
        <span class="car-dot" style="background:${car.color}"></span>
        <div><strong>${escHtml(car.name)}</strong><small style="display:block">${car.current_km.toLocaleString('da-DK')} km</small><small class="car-price-readonly">${escHtml(carPriceText(car))}</small></div>
      </div>
      <div class="car-actions">
        <button class="btn-icon" data-action="edit" data-car-id="${car.id}">✏ Rediger</button>
        <button class="btn-icon danger" data-action="delete" data-car-id="${car.id}">🗑 Slet</button>
      </div>
    </div>`).join('');
  list.querySelectorAll('[data-action="edit"]').forEach(b => b.addEventListener('click', () => openEditCarModal(b.dataset.carId)));
  list.querySelectorAll('[data-action="delete"]').forEach(b => b.addEventListener('click', () => deleteCarPrompt(b.dataset.carId)));
}

async function loadAdminBookings() {
  const { data } = await db.from('bookings').select('*, cars(name, color)')
    .eq('status', 'active').gte('end_time', new Date().toISOString())
    .order('start_time').limit(20);
  const c = document.getElementById('admin-bookings');
  if (!data?.length) { c.innerHTML = '<p style="color:var(--muted)">Ingen kommende bookinger.</p>'; return; }
  c.innerHTML = data.map(b => `
    <div class="booking-admin-row">
      <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px">
        <span style="width:8px;height:8px;border-radius:50%;background:${b.cars?.color};display:inline-block"></span>
        <strong>${b.cars?.name}</strong><span style="color:var(--muted)">— ${b.user_name}</span>
      </div>
      <div style="color:var(--muted)">${fmtDateTime(b.start_time)} → ${fmtDateTime(b.end_time)}</div>
    </div>`).join('');
}

document.getElementById('new-car-btn').addEventListener('click', async () => {
  const name  = document.getElementById('new-car-name').value.trim();
  const color = document.getElementById('new-car-color').value;
  const km    = parseInt(document.getElementById('new-car-km').value, 10) || 0;
  if (!name) return showError('new-car-error', 'Indtast et navn.');
  try {
    const { data, error } = await db.from('cars').insert({
      name, color, current_km: km,
      price_km_low: getSettingNum('price_standard_low'),
      price_km_high: getSettingNum('price_standard_high'),
      price_km_threshold: getSettingNum('price_standard_threshold'),
    }).select().single();
    if (error) throw error;
    await logActivity('bil_oprettet', data.id, null, null, { name, color, km });
    toast(`${name} tilføjet`, 'success');
    document.getElementById('new-car-name').value = '';
    document.getElementById('new-car-km').value = '0';
    showError('new-car-error', '');
    await loadCars(); renderAdminCars(); renderCarToggles(); renderCalendarGrid(); renderHelpCars();
  } catch (err) { showError('new-car-error', err.message); }
});

function openEditCarModal(carId) {
  const car = state.cars.find(c => c.id === carId);
  if (!car) return;
  document.getElementById('ecm-car-id').value = carId;
  document.getElementById('ecm-name').value   = car.name;
  document.getElementById('ecm-color').value  = car.color;
  document.getElementById('ecm-km').value     = car.current_km;
  showError('ecm-error', '');
  document.getElementById('edit-car-modal').classList.remove('hidden');
}

document.getElementById('ecm-close').addEventListener('click',  () => document.getElementById('edit-car-modal').classList.add('hidden'));
document.getElementById('ecm-cancel').addEventListener('click', () => document.getElementById('edit-car-modal').classList.add('hidden'));

document.getElementById('ecm-save').addEventListener('click', async () => {
  const carId = document.getElementById('ecm-car-id').value;
  const name  = document.getElementById('ecm-name').value.trim();
  const color = document.getElementById('ecm-color').value;
  const km    = parseInt(document.getElementById('ecm-km').value, 10) || 0;
  if (!name) return showError('ecm-error', 'Navn må ikke være tomt.');
  const car = state.cars.find(c => c.id === carId);
  const changes = {};
  if (car.name !== name) changes.name = `${car.name} → ${name}`;
  if (car.color !== color) changes.color = `${car.color} → ${color}`;
  if (car.current_km !== km) changes.current_km = `${car.current_km} → ${km}`;
  try {
    const { error } = await db.from('cars').update({ name, color, current_km: km }).eq('id', carId);
    if (error) throw error;
    if (Object.keys(changes).length) await logActivity('bil_aendret', carId, null, null, changes);
    document.getElementById('edit-car-modal').classList.add('hidden');
    toast(`${name} opdateret`, 'success');
    await loadCars(); renderAdminCars(); renderCarToggles(); renderCalendarGrid(); renderHelpCars();
  } catch (err) { showError('ecm-error', err.message); }
});

async function deleteCarPrompt(carId) {
  const car = state.cars.find(c => c.id === carId);
  if (!confirm(`Vil du slette "${car?.name}"?\n\nAlle bookinger for denne bil slettes også.`)) return;
  try {
    await db.from('cars').update({ active: false }).eq('id', carId);
    await logActivity('bil_slettet', carId, null, null, { name: car?.name });
    toast(`${car?.name} slettet`, 'info');
    state.enabledCars.delete(carId);
    await loadCars(); renderAdminCars(); renderCarToggles(); renderCalendarGrid(); renderHelpCars();
  } catch (err) { toast('Fejl: ' + err.message, 'error'); }
}

// =============================================
// PIN — HELPERS & LOCK OVERLAY
// =============================================
function setupPinDigitInputs(inputs) {
  inputs.forEach((input, i) => {
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '').slice(-1);
      if (input.value && i < inputs.length - 1) inputs[i + 1].focus();
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Backspace' && !input.value && i > 0) inputs[i - 1].focus();
    });
    input.addEventListener('paste', e => {
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '');
      text.split('').slice(0, 4 - i).forEach((digit, j) => {
        if (inputs[i + j]) inputs[i + j].value = digit;
      });
      const nextEmpty = [...inputs].findIndex(inp => !inp.value);
      (nextEmpty >= 0 ? inputs[nextEmpty] : inputs[inputs.length - 1]).focus();
    });
  });
}

function getPinFromContainer(containerId) {
  return [...document.querySelectorAll(`#${containerId} .pin-digit`)].map(i => i.value).join('');
}

function clearPinContainer(containerId) {
  document.querySelectorAll(`#${containerId} .pin-digit`).forEach(i => { i.value = ''; });
}

function findMemberByName(navn) {
  return (window.membersCache || []).find(m => m.navn === navn);
}

function requirePin(memberId, onSuccess) {
  if (!memberId || state.adminUnlocked) { onSuccess(); return; }
  const member = (window.membersCache || []).find(m => m.id === memberId);
  if (!member?.pin_code) { onSuccess(); return; }
  if (sessionStorage.getItem('pin_verified_' + memberId) === '1') { onSuccess(); return; }

  document.getElementById('pin-lock-name').textContent = member.navn;
  clearPinContainer('pin-lock-inputs');
  document.getElementById('pin-lock-error').classList.add('hidden');
  window._pinLockCode     = member.pin_code;
  window._pinLockMemberId = memberId;
  window._pinLockCallback = onSuccess;
  document.getElementById('pin-lock-overlay').classList.remove('hidden');
  document.querySelector('#pin-lock-inputs .pin-digit')?.focus();
}

function checkPinOnLoad() {
  const prefs = loadPrefs();
  if (!prefs?.memberId) return;
  requirePin(prefs.memberId, () => {});
}

function verifyPinLock() {
  const pin = getPinFromContainer('pin-lock-inputs');
  if (pin.length < 4) return;
  if (pin === window._pinLockCode) {
    sessionStorage.setItem('pin_verified_' + window._pinLockMemberId, '1');
    document.getElementById('pin-lock-overlay').classList.add('hidden');
    document.getElementById('pin-lock-error').classList.add('hidden');
    window._pinLockCode = null;
    const cb = window._pinLockCallback;
    window._pinLockCallback = null;
    window._pinLockMemberId = null;
    if (cb) cb();
  } else {
    document.getElementById('pin-lock-error').classList.remove('hidden');
    clearPinContainer('pin-lock-inputs');
    document.querySelector('#pin-lock-inputs .pin-digit')?.focus();
  }
}

function initPinLock() {
  setupPinDigitInputs(document.querySelectorAll('#pin-lock-inputs .pin-digit'));

  document.getElementById('pin-lock-submit').addEventListener('click', verifyPinLock);

  document.getElementById('pin-lock-inputs').addEventListener('keydown', e => {
    if (e.key === 'Enter') verifyPinLock();
  });

  const lockDigits = document.querySelectorAll('#pin-lock-inputs .pin-digit');
  lockDigits[3].addEventListener('input', () => {
    if (lockDigits[3].value) setTimeout(verifyPinLock, 80);
  });

  document.getElementById('pin-lock-other').addEventListener('click', () => {
    document.getElementById('pin-lock-overlay').classList.add('hidden');
    window._pinLockCode     = null;
    window._pinLockCallback = null;
    window._pinLockMemberId = null;
  });
}

// =============================================
// PIN — WIZARD
// =============================================
let _pinWizardMemberId = null;
let _pinWizardHasPin   = false;

function updatePinWizardMember(memberId) {
  _pinWizardMemberId = memberId;
  const member = (window.membersCache || []).find(m => m.id === memberId);
  _pinWizardHasPin = !!(member?.pin_code);
  document.getElementById('pin-confirm-text').textContent = _pinWizardHasPin
    ? `${member?.navn || ''} har allerede en PIN-kode. Vil du ændre den?`
    : `Vil du oprette en PIN-kode til ${member?.navn || ''}?`;
  document.getElementById('pin-email').value = member?.email || '';
  document.getElementById('pin-email-save').disabled = false;
  document.getElementById('pin-email-status').textContent = '';
  document.getElementById('pin-confirm-yes').disabled = false;
  document.getElementById('pin-delete-section').classList.toggle('hidden', !_pinWizardHasPin);
}

function openPinWizard() {
  // Udfyld rullemenu
  const sel = document.getElementById('pin-member-select');
  sel.innerHTML = '<option value="">Vælg dit navn...</option>';
  (window.membersCache || []).filter(m => m.active !== false).forEach(m => {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.navn;
    sel.appendChild(opt);
  });

  // Forhåndsvælg husket bruger
  const prefs = loadPrefs();
  _pinWizardMemberId = null;
  _pinWizardHasPin   = false;
  if (prefs?.memberId) {
    sel.value = prefs.memberId;
    if (sel.value) updatePinWizardMember(sel.value);
  } else {
    document.getElementById('pin-confirm-text').textContent = 'Vælg dit navn for at fortsætte.';
    document.getElementById('pin-confirm-yes').disabled = true;
    document.getElementById('pin-email').value = '';
    document.getElementById('pin-email-save').disabled = true;
    document.getElementById('pin-email-status').textContent = '';
  }

  document.getElementById('pin-step-confirm').classList.remove('hidden');
  document.getElementById('pin-step-create').classList.add('hidden');
  document.getElementById('pin-step-cancelled').classList.add('hidden');
  clearPinContainer('pin-create-inputs');
  clearPinContainer('pin-confirm-inputs');
  clearPinContainer('pin-delete-inputs');
  document.getElementById('pin-delete-verify').classList.add('hidden');
  document.getElementById('pin-delete-btn').classList.remove('hidden');
  document.getElementById('pin-delete-error').classList.add('hidden');
  showError('pin-create-error', '');

  document.getElementById('pin-wizard-modal').classList.remove('hidden');
}

function initPinWizard() {
  setupPinDigitInputs(document.querySelectorAll('#pin-create-inputs .pin-digit'));
  setupPinDigitInputs(document.querySelectorAll('#pin-confirm-inputs .pin-digit'));

  document.getElementById('nav-pin').addEventListener('click', openPinWizard);

  document.getElementById('pin-member-select').addEventListener('change', function() {
    if (this.value) {
      updatePinWizardMember(this.value);
    } else {
      _pinWizardMemberId = null;
      document.getElementById('pin-confirm-text').textContent = 'Vælg dit navn for at fortsætte.';
      document.getElementById('pin-confirm-yes').disabled = true;
      document.getElementById('pin-email').value = '';
      document.getElementById('pin-email-save').disabled = true;
      document.getElementById('pin-email-status').textContent = '';
    }
  });

  document.getElementById('pin-email-save').addEventListener('click', async () => {
    const status = document.getElementById('pin-email-status');
    const member = (window.membersCache || []).find(m => m.id === _pinWizardMemberId);
    if (!member) {
      if (status) status.textContent = 'Vælg dit navn først.';
      return;
    }
    const emailError = await saveMemberEmail(member, document.getElementById('pin-email').value);
    if (status) status.textContent = emailError || 'Mail gemt';
  });

  document.getElementById('pin-wizard-close').addEventListener('click', () =>
    document.getElementById('pin-wizard-modal').classList.add('hidden'));

  document.getElementById('pin-wizard-modal').addEventListener('click', function(e) {
    if (e.target === this) this.classList.add('hidden');
  });

  document.getElementById('pin-confirm-yes').addEventListener('click', () => {
    document.getElementById('pin-step-confirm').classList.add('hidden');
    document.getElementById('pin-step-create').classList.remove('hidden');
    document.querySelector('#pin-create-inputs .pin-digit')?.focus();
  });

  document.getElementById('pin-confirm-no').addEventListener('click', () => {
    document.getElementById('pin-step-confirm').classList.add('hidden');
    document.getElementById('pin-step-cancelled').classList.remove('hidden');
  });

  document.getElementById('pin-cancelled-close').addEventListener('click', () =>
    document.getElementById('pin-wizard-modal').classList.add('hidden'));

  document.getElementById('pin-create-cancel').addEventListener('click', () =>
    document.getElementById('pin-wizard-modal').classList.add('hidden'));

  document.getElementById('pin-create-save').addEventListener('click', async () => {
    const pin1 = getPinFromContainer('pin-create-inputs');
    const pin2 = getPinFromContainer('pin-confirm-inputs');
    if (pin1.length < 4) return showError('pin-create-error', 'Udfyld alle 4 cifre i det første felt.');
    if (pin2.length < 4) return showError('pin-create-error', 'Bekræft PIN-koden i det andet felt.');
    if (pin1 !== pin2)   return showError('pin-create-error', 'De to PIN-koder er ikke ens — prøv igen.');
    const btn = document.getElementById('pin-create-save');
    btn.disabled = true;
    try {
      const { error } = await db.from('members').update({ pin_code: pin1 }).eq('id', _pinWizardMemberId);
      if (error) throw error;
      await loadMembers();
      sessionStorage.setItem('pin_verified_' + _pinWizardMemberId, '1');
      document.getElementById('pin-wizard-modal').classList.add('hidden');
      toast(_pinWizardHasPin ? 'PIN-kode ændret' : 'PIN-kode oprettet', 'success');
    } catch (err) {
      showError('pin-create-error', err.message || 'Fejl ved gem');
    } finally {
      btn.disabled = false;
    }
  });

  setupPinDigitInputs(document.querySelectorAll('#pin-delete-inputs .pin-digit'));

  document.getElementById('pin-delete-btn').addEventListener('click', () => {
    document.getElementById('pin-delete-btn').classList.add('hidden');
    document.getElementById('pin-delete-verify').classList.remove('hidden');
    clearPinContainer('pin-delete-inputs');
    document.getElementById('pin-delete-error').classList.add('hidden');
    document.querySelector('#pin-delete-inputs .pin-digit')?.focus();
  });

  document.getElementById('pin-delete-cancel-verify').addEventListener('click', () => {
    document.getElementById('pin-delete-verify').classList.add('hidden');
    document.getElementById('pin-delete-btn').classList.remove('hidden');
    clearPinContainer('pin-delete-inputs');
    document.getElementById('pin-delete-error').classList.add('hidden');
  });

  const confirmDeletePin = async () => {
    const entered = getPinFromContainer('pin-delete-inputs');
    if (entered.length < 4) return;
    const member = (window.membersCache || []).find(m => m.id === _pinWizardMemberId);
    if (entered !== member?.pin_code) {
      document.getElementById('pin-delete-error').classList.remove('hidden');
      clearPinContainer('pin-delete-inputs');
      document.querySelector('#pin-delete-inputs .pin-digit')?.focus();
      return;
    }
    const btn = document.getElementById('pin-delete-confirm');
    btn.disabled = true;
    try {
      const { error } = await db.from('members').update({ pin_code: null }).eq('id', _pinWizardMemberId);
      if (error) throw error;
      await loadMembers();
      sessionStorage.removeItem('pin_verified_' + _pinWizardMemberId);
      document.getElementById('pin-wizard-modal').classList.add('hidden');
      toast('PIN-kode slettet', 'info');
    } catch (err) {
      toast('Fejl: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  };

  document.getElementById('pin-delete-confirm').addEventListener('click', confirmDeletePin);

  // Auto-submit på 4. ciffer
  const delDigits = document.querySelectorAll('#pin-delete-inputs .pin-digit');
  delDigits[3].addEventListener('input', () => {
    if (delDigits[3].value) setTimeout(confirmDeletePin, 80);
  });
}

// =============================================
// HELPERS
// =============================================
function showError(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = msg;
  el.classList.toggle('hidden', !msg);
}

// =============================================
// NAVIGATION
// =============================================
function setView(view) {
  if (!view) return;
  state.currentView = view;
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  document.getElementById(`view-${view}`)?.classList.remove('hidden');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.querySelector(`.nav-btn[data-view="${view}"]`)?.classList.add('active');
  if (view === 'admin' && state.adminUnlocked) { renderAdminCars(); loadAdminBookings(); }

  // Knappen skifter label afhængigt af om hjælpevisningen er aktiv
  const helpBtn = document.querySelector('.nav-btn[data-view="help"]');
  if (helpBtn) helpBtn.textContent = (view === 'help') ? 'Kalender' : 'Vejledning';
}
// Help sub-tab switching
document.addEventListener('click', e => {
  const btn = e.target.closest('.help-tab-btn');
  if (!btn) return;
  document.querySelectorAll('.help-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.help-tab-content').forEach(c => c.classList.add('hidden'));
  btn.classList.add('active');
  document.getElementById('htab-' + btn.dataset.htab)?.classList.remove('hidden');
});

document.querySelectorAll('.nav-btn').forEach(btn =>
  btn.addEventListener('click', () => {
    // Help-knappen fungerer som toggle: åbner vejledning eller vender tilbage til kalender
    if (btn.dataset.view === 'help' && state.currentView === 'help') {
      setView('calendar');
    } else {
      setView(btn.dataset.view);
    }
  }));

// Regnskab nav button + filters
document.getElementById('nav-regnskab')?.addEventListener('click', openRegnskab);
const closeRegnskab = () => {
  document.getElementById('regnskab-overlay').classList.add('hidden');
  setView(['calendar', 'help', 'admin'].includes(state.currentView) ? state.currentView : 'calendar');
};
document.getElementById('regnskab-close')?.addEventListener('click', closeRegnskab);
document.getElementById('regnskab-back')?.addEventListener('click', closeRegnskab);
function rskCurrentNavn() {
  const sel = document.getElementById('rsk-member');
  const opt = sel?.options[sel.selectedIndex];
  return opt ? (opt.dataset.navn || '') : '';
}
document.getElementById('rsk-member')?.addEventListener('change', () => {
  const sel = document.getElementById('rsk-member');
  const memberId = sel.value;
  if (!memberId) { loadRegnskab(''); return; }
  requirePin(memberId, () => loadRegnskab(rskCurrentNavn()));
});
document.getElementById('rsk-fra')?.addEventListener('change', () => loadRegnskab(rskCurrentNavn()));
document.getElementById('rsk-til')?.addEventListener('change', () => loadRegnskab(rskCurrentNavn()));
document.getElementById('rsk-car')?.addEventListener('change', () => loadRegnskab(rskCurrentNavn()));
document.getElementById('rsk-own-only')?.addEventListener('change', () => loadRegnskab(rskCurrentNavn()));

// Logo: enkelt klik → kalender; 5 hurtige klik → admin
(function () {
  let clicks = 0, timer;
  document.getElementById('logo-btn').addEventListener('click', () => {
    clicks++;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (clicks === 1) setView('calendar');
      clicks = 0;
    }, 400);
    if (clicks >= 5) { clearTimeout(timer); clicks = 0; setView('admin'); }
  });
})();

document.getElementById('prev-week').addEventListener('click', async () => {
  if (state.viewMode === 'day')   state.selectedDay   = addDays(state.selectedDay, -1);
  else if (state.viewMode==='week') state.weekStart   = addDays(state.weekStart, -7);
  else state.currentMonth = new Date(state.currentMonth.getFullYear(), state.currentMonth.getMonth()-1, 1);
  await loadBookingsForCurrentView();
  renderNavLabel(); renderCalendarGrid();
});

document.getElementById('next-week').addEventListener('click', async () => {
  if (state.viewMode === 'day')   state.selectedDay   = addDays(state.selectedDay, 1);
  else if (state.viewMode==='week') state.weekStart   = addDays(state.weekStart, 7);
  else state.currentMonth = new Date(state.currentMonth.getFullYear(), state.currentMonth.getMonth()+1, 1);
  await loadBookingsForCurrentView();
  renderNavLabel(); renderCalendarGrid();
});

document.getElementById('today-btn').addEventListener('click', async () => {
  const today = new Date(); today.setHours(0,0,0,0);
  state.selectedDay   = today;
  state.weekStart     = getMonday(today);
  state.currentMonth  = new Date(today.getFullYear(), today.getMonth(), 1);
  await loadBookingsForCurrentView();
  renderNavLabel(); renderCalendarGrid();
});

['booking-modal','detail-modal','delivery-modal','edit-car-modal'].forEach(id => {
  document.getElementById(id)?.addEventListener('click', function(e) {
    if (e.target === this) this.classList.add('hidden');
  });
});

// =============================================
// PULL-TO-REFRESH (custom — body is overflow:hidden so native PTR can't fire)
// =============================================
function initPullToRefresh(scrollEl, onRefresh) {
  // Insert indicator above the scroll content
  const indicator = document.createElement('div');
  indicator.className = 'ptr-indicator';
  indicator.innerHTML = '<div class="ptr-spinner"></div><span>Opdaterer…</span>';
  scrollEl.parentNode.insertBefore(indicator, scrollEl);

  let startY = 0, pulling = false, refreshing = false;

  scrollEl.addEventListener('touchstart', e => {
    if (scrollEl.scrollTop === 0 && !refreshing) {
      startY  = e.touches[0].clientY;
      pulling = true;
    }
  }, { passive: true });

  scrollEl.addEventListener('touchmove', e => {
    if (!pulling) return;
    const dy = e.touches[0].clientY - startY;
    indicator.classList.toggle('visible', dy > 55);
  }, { passive: true });

  scrollEl.addEventListener('touchend', async e => {
    if (!pulling) return;
    pulling = false;
    const dy = e.changedTouches[0].clientY - startY;
    if (dy > 55 && !refreshing) {
      refreshing = true;
      try { await onRefresh(); }
      finally {
        refreshing = false;
        indicator.classList.remove('visible');
      }
    } else {
      indicator.classList.remove('visible');
    }
  }, { passive: true });
}

// =============================================
// CHARGING SYSTEM (Simulator + Integration Ready)
// =============================================

const chargingState = {
  chargers: [],
  activeSessions: new Map(), // session.id -> {session, simulationTimer}
  sessionHistory: [],
};

async function loadChargers() {
  const { data, error } = await db.from('chargers').select('*').eq('is_active', true);
  if (error) { console.error('loadChargers error:', error); return; }
  chargingState.chargers = data || [];
}

async function loadChargingHistory() {
  const { data, error } = await db
    .from('charging_sessions')
    .select('*, chargers(name), cars(name, color)')
    .order('start_time', { ascending: false })
    .limit(50);
  if (error) { console.error('loadChargingHistory error:', error); return; }

  chargingState.sessionHistory = data || [];

  // If empty, generate demo data for testing
  if (chargingState.sessionHistory.length === 0) {
    await generateDemoChargingSessions();
  }
}

async function generateDemoChargingSessions() {
  const evCars = state.cars.filter(c => c.name !== 'Berlingo');
  if (!evCars.length || !chargingState.chargers.length) return;
  const demoSessions = [];
  const now = new Date();

  for (let i = 0; i < 10; i++) {
    const car = evCars[Math.floor(Math.random() * evCars.length)];
    const charger = chargingState.chargers[Math.floor(Math.random() * chargingState.chargers.length)];
    const startTime = new Date(now);
    startTime.setHours(startTime.getHours() - Math.floor(Math.random() * 72)); // Last 3 days
    startTime.setMinutes(Math.floor(Math.random() * 60));

    const endTime = new Date(startTime);
    endTime.setMinutes(endTime.getMinutes() + 45 + Math.floor(Math.random() * 30));

    demoSessions.push({
      car_id: car.id,
      charger_id: charger.id,
      user_name: window.membersCache?.[i % (window.membersCache?.length || 1)]?.navn || `Bruger ${i+1}`,
      start_time: startTime.toISOString(),
      end_time: endTime.toISOString(),
      energy_consumed_kwh: 15 + Math.random() * 20,
      status: 'completed'
    });
  }

  const { data, error } = await db
    .from('charging_sessions')
    .insert(demoSessions)
    .select('*, chargers(name), cars(name, color)');

  if (error) {
    console.error('Demo data error:', error);
    return;
  }

  chargingState.sessionHistory = data || [];
}

function renderChargingTab() {
  // Get EV statistics (all cars except Berlingo)
  const evCars = state.cars.filter(c => c.name !== 'Berlingo');

  // Calculate stats for each EV
  const carStats = evCars.map(car => {
    const sessions = chargingState.sessionHistory.filter(s => s.car_id === car.id);
    const todaySessions = sessions.filter(s => {
      const date = new Date(s.start_time);
      const today = new Date();
      return date.toDateString() === today.toDateString();
    });
    const totalKwh = sessions.reduce((sum, s) => sum + (s.energy_consumed_kwh || 0), 0);
    const todayKwh = todaySessions.reduce((sum, s) => sum + (s.energy_consumed_kwh || 0), 0);
    const lastCharge = sessions.length > 0 ? new Date(sessions[0].start_time) : null;

    return {
      car,
      totalSessions: sessions.length,
      todaySessions: todaySessions.length,
      totalKwh: totalKwh,
      todayKwh: todayKwh,
      lastCharge
    };
  });

  // Render EV statistics
  const chargersList = document.getElementById('chargers-list');
  chargersList.innerHTML = `
    <div style="margin-bottom: 20px;">
      <h3 style="margin: 0 0 12px 0; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; color: #666;">El-biler statistik</h3>
      ${carStats.map(stats => {
        const lastChargeText = stats.lastCharge
          ? `Sidst ladet: ${stats.lastCharge.toLocaleTimeString('da-DK', {hour: '2-digit', minute: '2-digit'})}`
          : 'Aldrig ladet';
        return `
          <div style="padding: 12px; background: linear-gradient(135deg, ${stats.car.color}22 0%, ${stats.car.color}11 100%); border-radius: 8px; border-left: 4px solid ${stats.car.color}; margin-bottom: 10px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
              <div style="flex: 1;">
                <strong>${stats.car.name}</strong><br>
                <small style="color: #666;">
                  I dag: <strong>${stats.todayKwh.toFixed(1)} kWh</strong> (${stats.todaySessions} lader)<br>
                  Total: <strong>${stats.totalKwh.toFixed(1)} kWh</strong> (${stats.totalSessions} lader)<br>
                  <em>${lastChargeText}</em>
                </small>
              </div>
              <div style="text-align: right; min-width: 80px;">
                <div style="font-size: 24px; color: ${stats.car.color}; font-weight: bold;">${(Math.random() * 40 + 20).toFixed(0)}%</div>
                <small style="color: #666;">Batteri</small>
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  // Render available chargers
  const availableChargers = chargingState.chargers
    .filter(c => !Array.from(chargingState.activeSessions.values()).some(s => s.session.charger_id === c.id));

  const sessionsList = document.getElementById('charging-sessions');
  sessionsList.innerHTML = `
    <div>
      <h3 style="margin: 0 0 12px 0; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; color: #666;">Tilgængelige ladere</h3>
      ${availableChargers.map(c => `
        <div style="padding: 12px; background: #f5f5f5; border-radius: 8px; border-left: 4px solid #4CAF50; margin-bottom: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div style="flex: 1;">
              <strong>${c.name}</strong><br>
              <small style="color: #666;">${c.location || ''} • Max ${c.max_power_kw} kW</small>
            </div>
            <button class="btn-sm" onclick="startChargingSimulation('${c.id}')">Start</button>
          </div>
        </div>
      `).join('')}

      <h3 style="margin: 20px 0 12px 0; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; color: #666;">Aktive lader-sessioner</h3>
      ${Array.from(chargingState.activeSessions.values()).length === 0
        ? '<small style="color: #999;">Ingen aktive sessioner</small>'
        : Array.from(chargingState.activeSessions.values())
          .map(({ session, progress }) => {
            const duration = Math.floor((Date.now() - new Date(session.start_time)) / 1000 / 60);
            return `
              <div style="padding: 12px; background: #e3f2fd; border-radius: 8px; border-left: 4px solid #2196F3; margin-bottom: 10px;">
                <div style="margin-bottom: 8px;">
                  <strong>${session.cars?.name || 'N/A'}</strong> på ${session.chargers?.name}<br>
                  <small style="color: #666;">Bruger: ${session.user_name}</small>
                </div>
                <div style="margin-bottom: 8px;">
                  <div style="background: #fff; height: 24px; border-radius: 4px; overflow: hidden; border: 1px solid #ccc;">
                    <div style="width: ${progress}%; height: 100%; background: linear-gradient(90deg, #2196F3, #1976D2); transition: width 0.3s;"></div>
                  </div>
                  <small style="color: #666;">Lades: ${progress.toFixed(0)}% • ${(progress * 0.22).toFixed(1)} kWh • ${duration} min</small>
                </div>
                <button class="btn-sm" style="width: 100%; background: #d32f2f;" onclick="stopChargingSimulation('${session.id}')">Stop</button>
              </div>
            `;
          }).join('')
      }
    </div>
  `;

  // Render history
  const historyTable = document.getElementById('charging-history');
  historyTable.innerHTML = chargingState.sessionHistory
    .slice(0, 10)
    .map(s => {
      const duration = s.end_time ? Math.floor((new Date(s.end_time) - new Date(s.start_time)) / 1000 / 60) : 0;
      const endtime = s.end_time ? new Date(s.end_time).toLocaleTimeString('da-DK', {hour: '2-digit', minute: '2-digit'}) : '-';
      return `
        <tr>
          <td>${s.cars?.name || '-'}</td>
          <td>${s.chargers?.name || '-'}</td>
          <td>${s.user_name}</td>
          <td>${new Date(s.start_time).toLocaleTimeString('da-DK', {hour: '2-digit', minute: '2-digit'})}</td>
          <td>${duration} min</td>
          <td>${s.energy_consumed_kwh.toFixed(1)}</td>
          <td><span style="padding: 2px 6px; background: ${s.status === 'completed' ? '#4CAF50' : s.status === 'active' ? '#2196F3' : '#f44336'}; color: white; border-radius: 3px; font-size: 10px;">${s.status}</span></td>
        </tr>
      `;
    }).join('');
}

async function startChargingSimulation(chargerId) {
  const charger = chargingState.chargers.find(c => c.id === chargerId);
  if (!charger) return;

  // Find selected car
  const carId = state.enabledCars.values().next().value;
  const car = state.cars.find(c => c.id === carId);
  if (!car) {
    toast('Vælg venligst en bil først', 'error', 3000);
    return;
  }

  // Simple simulation: use first member or placeholder
  const userName = window.membersCache?.[0]?.navn || 'Simulator';

  // Create session in DB
  const { data: session, error } = await db
    .from('charging_sessions')
    .insert({
      car_id: carId,
      charger_id: chargerId,
      user_name: userName,
      start_time: new Date().toISOString(),
      status: 'active'
    })
    .select()
    .single();

  if (error) {
    console.error('Create session error:', error);
    toast('Fejl ved opstart af simulator', 'error', 3000);
    return;
  }

  // Start simulation: simulate 22 kWh charge over 60 minutes (in real app: actual telemetry data)
  let progress = 0;
  const timer = setInterval(async () => {
    progress = Math.min(100, progress + 1.67); // 60 steps = 1% per step ≈ 1 min per step

    if (progress >= 100) {
      clearInterval(timer);
      // Mark as completed
      await db.from('charging_sessions')
        .update({
          end_time: new Date().toISOString(),
          energy_consumed_kwh: 22,
          status: 'completed'
        })
        .eq('id', session.id);

      chargingState.activeSessions.delete(session.id);
      await loadChargingHistory();
      renderChargingTab();
      toast('Opladning færdig! ✓', 'success', 3000);
    }
  }, 1000); // Update every second

  chargingState.activeSessions.set(session.id, {
    session: { ...session, chargers: charger, cars: car },
    progress: progress,
    timer: timer
  });

  renderChargingTab();
  toast('Simulator startet — opladning simuleres i 60 sek', 'success', 3000);
}

async function stopChargingSimulation(sessionId) {
  const active = chargingState.activeSessions.get(sessionId);
  if (!active) return;

  clearInterval(active.timer);
  chargingState.activeSessions.delete(sessionId);

  // Stop in DB
  await db.from('charging_sessions')
    .update({
      end_time: new Date().toISOString(),
      energy_consumed_kwh: (active.progress / 100) * 22,
      status: 'completed'
    })
    .eq('id', sessionId);

  await loadChargingHistory();
  renderChargingTab();
  toast('Opladning stoppet', 'info', 2000);
}

// =============================================
// INIT
// =============================================
async function init() {
  try {
    initPinLock();
    initPinWizard();
    initDisplayControls();

    await loadSettings();
    applyWatermark();
    await loadCars();
    await Promise.all([loadBookingsForCurrentView(), loadMembers()]);
    renderCalendar();
    renderHelpCars();
    renderUserBadge();

    await checkPinOnLoad();

    initPullToRefresh(document.querySelector('.cal-scroll'), async () => {
      await loadBookingsForCurrentView();
      renderCalendarGrid();
      toast('Kalenderen er opdateret', 'success', 2000);
    });
  } catch (err) {
    console.error('Init error:', err);
    toast('Kunne ikke forbinde til databasen.', 'error', 8000);
  }
}

document.addEventListener('DOMContentLoaded', init);
