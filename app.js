import { createSoundEngine, formatClock } from './audio-engine.js';

const VIEWS = ['home', 'breathing', 'sounds', 'journal', 'learn', 'about', 'more', 'grounding', 'timer'];
// Sub-views that live under a parent tab (desktop: Learn; mobile: More)
const DESKTOP_PARENT = { grounding: 'learn', timer: 'learn' };
const MOBILE_MORE_VIEWS = ['more', 'learn', 'about', 'grounding', 'timer'];
const JOURNAL_KEY = 'zengok_western_journal_v1';
const JOURNAL_DRAFT_KEY = 'zengok_western_journal_draft_v1';
const PRIVATE_LIGHTS_KEY = 'zengok_western_private_lights_v1';
const QUIET_LOG_KEY = 'zengok_quiet_log_v1';
const BREATH_CUES_KEY = 'zengok_breath_cues_v1';
const PWA_DISMISSED_KEY = 'zengok_pwa_dismissed_v1';
let deferredInstallPrompt = null;

const TRACK_LABELS = {
  bowl: 'Warm Bowl Drone',
  horizon: 'Still Horizon',
  breeze: 'Lakeside Breeze',
  rain: 'Soft Rain',
  water: 'Mountain Stream',
  night: 'Evening Calm',
  brown: 'Brown Noise',
  pink: 'Pink Noise',
  delta: 'Deep Rest',
  theta: 'Quiet Drift',
  '432': 'Warm 432 Hz',
  '174': 'Grounded 174 Hz',
};

const soundEngine = createSoundEngine();
// Second engine instance = simple two-layer ambient mixer
const layerEngine = createSoundEngine();
let soundEnabled = false;
let selectedSoundMode = 'room';
let selectedSoundTrack = 'breeze';
let selectedSoundMinutes = 15;
let selectedLayerTrack = '';
let layerVolume = 0.45;

const $ = id => document.getElementById(id);

/* ==========================================================================
   1. Synchronized Desktop & Mobile View Routing
   ========================================================================== */
let currentView = 'home';

function showView(viewName, focusId = '', opts = {}) {
  const next = VIEWS.includes(viewName) ? viewName : 'home';
  const prev = currentView;

  // Pause active breathing gently when navigating away so cues do not fire unexpectedly in another view
  if (prev === 'breathing' && next !== 'breathing' && breath.running) {
    stopBreathTimer();
    breath.running = false;
    breath.paused = true;
    renderBreathUI();
  }
  if (prev === 'timer' && next !== 'timer' && sit.running) {
    pauseSitTimer();
  }

  const drawer = $('mobile-drawer');
  const menuBtn = $('menu-toggle');
  if (drawer && !drawer.hidden) {
    drawer.hidden = true;
    menuBtn?.setAttribute('aria-expanded', 'false');
  }

  currentView = next;
  document.body.dataset.view = next;

  for (const name of VIEWS) {
    const el = $('view-' + name);
    if (el) el.hidden = name !== next;
  }

  const desktopTarget = DESKTOP_PARENT[next] || next;
  document.querySelectorAll('[data-nav]').forEach(el => {
    const target = el.getAttribute('data-nav');
    const isDesktopTab = el.classList.contains('nav-item');
    const isMobileTab = el.classList.contains('mob-tab');
    if (!isDesktopTab && !isMobileTab) return;
    const active = isMobileTab
      ? (target === 'more' ? MOBILE_MORE_VIEWS.includes(next) : target === next)
      : target === desktopTarget;
    el.classList.toggle('is-active', active);
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });

  if (next === 'breathing') {
    if (opts.autostart) {
      selectBreathPattern('gentle');
      selectBreathDuration(2);
      resetBreathing(2);
      toggleBreathing();
    } else if (breath.phase === 'done') {
      resetBreathing();
    }
  } else if (next === 'journal') {
    renderJournal();
    renderPrivateLights();
  } else if (next === 'grounding') {
    if (prev !== 'grounding') setGroundStep(0);
  } else if (next === 'timer') {
    if (sit.done) resetSitTimer();
    renderSitUI();
  }

  if (history.replaceState) {
    const hash = next === 'home' ? '#home' : '#' + next;
    if (window.location.hash !== hash) {
      history.replaceState(null, '', hash);
    }
  }

  if (focusId) {
    const targetEl = $(focusId);
    if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } else {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

/* ==========================================================================
   2. Sound Control ("Sound Off" / "Sound On") — Synced Across Views
   ========================================================================== */
function syncSoundUI(snap = soundEngine.getSnapshot()) {
  const mainPlaying = Boolean(snap.playing);
  const layerPlaying = Boolean(layerEngine.getSnapshot().playing);
  const playing = mainPlaying || layerPlaying;
  soundEnabled = playing;

  const toggleBtn = $('sound-toggle');
  const toggleLbl = $('sound-toggle-label');
  const statusBadge = $('sounds-status-badge');
  const label = playing ? 'Sound On' : 'Sound Off';

  if (toggleBtn) toggleBtn.setAttribute('aria-pressed', String(playing));
  if (toggleLbl) toggleLbl.textContent = label;
  if (statusBadge) statusBadge.textContent = label;

  const trackTitle = TRACK_LABELS[snap.track] || TRACK_LABELS[selectedSoundTrack] || 'Lakeside Breeze';
  const layerTitle = layerPlaying && selectedLayerTrack ? ` + ${TRACK_LABELS[selectedLayerTrack]}` : '';
  const trackEl = $('player-track-name');
  if (trackEl) {
    trackEl.textContent = mainPlaying ? `Playing · ${trackTitle}${layerTitle}` : `Ready · ${TRACK_LABELS[selectedSoundTrack]}`;
  }

  const clockEl = $('player-clock');
  if (clockEl) {
    const durText = snap.durationSec > 0 ? formatClock(snap.durationSec) : 'Continuous';
    clockEl.textContent = `${formatClock(snap.elapsedSec)} / ${durText}`;
  }

  const fillEl = $('player-progress-fill');
  if (fillEl) fillEl.style.width = `${Math.min(100, Math.max(0, snap.percent || 0))}%`;

  const playBtn = $('player-play-toggle');
  if (playBtn) {
    playBtn.textContent = mainPlaying ? 'Stop sound' : `Play ${TRACK_LABELS[selectedSoundTrack]}`;
  }

  const sleepNote = $('sleep-timer-note');
  if (sleepNote) {
    sleepNote.textContent = snap.fading
      ? 'Fading out softly over the final 60 seconds...'
      : selectedSoundMinutes === 0
        ? 'Continuous playback — no automatic timer.'
        : 'Sleep timer fades out softly over the last 60 seconds.';
  }

  document.querySelectorAll('.sound-tile').forEach(tile => {
    const matches = tile.dataset.soundMode === snap.mode && tile.dataset.soundTrack === snap.track;
    tile.classList.toggle('is-playing', mainPlaying && matches);
  });
}

// Keep the optional mix layer in step with the main sound
function syncLayer() {
  const main = soundEngine.getSnapshot();
  const layer = layerEngine.getSnapshot();
  const wantLayer = main.playing && selectedLayerTrack && selectedLayerTrack !== main.track;
  if (!wantLayer) {
    if (layer.playing) layerEngine.stop();
    return;
  }
  if (!layer.playing || layer.track !== selectedLayerTrack) {
    layerEngine.setVolume(layerVolume);
    layerEngine.start('room', selectedLayerTrack, 0, true);
  }
}

function startMainSound(mode, track, minutes, resetElapsed = true) {
  soundEngine.start(mode, track, minutes, resetElapsed);
  syncLayer();
}

function stopAllSound() {
  soundEngine.stop();
  layerEngine.stop();
}

function toggleGlobalSound() {
  if (soundEngine.getSnapshot().playing || layerEngine.getSnapshot().playing) {
    stopAllSound();
  } else {
    startMainSound(selectedSoundMode, selectedSoundTrack, selectedSoundMinutes, true);
  }
  syncSoundUI();
}

/* ==========================================================================
   3. Guided Breathing — Gentle 4·6 (default, no holds), Resonance 5·5,
      Physiological sigh, and Box 4·4·4·4 (holds always optional)
   ========================================================================== */
const BREATH_PATTERNS = {
  gentle: {
    lead: 'Follow a gentle inhale and a slightly longer exhale. Pause or stop whenever you like.',
    phases: [['inhale', 4], ['exhale', 6]],
  },
  calm478: {
    lead: 'Inhale 4 seconds, hold softly for 7, exhale slowly for 8. Skip holds anytime.',
    phases: [['inhale', 4], ['hold', 7], ['exhale', 8]],
  },
  resonance: {
    lead: 'Even 5-second breaths in and out, about six breaths a minute. No holds.',
    phases: [['inhale', 5], ['exhale', 5]],
  },
  sigh: {
    lead: 'Two inhales through the nose—one full, one short top-up—then a long, slow exhale. No holds.',
    phases: [['inhale', 2], ['topup', 1], ['exhale', 6]],
  },
  box: {
    lead: 'Inhale, hold, exhale, hold—4 seconds each. Holds are optional; skip any that feel uncomfortable.',
    phases: [['inhale', 4], ['hold', 4], ['exhale', 4], ['rest', 4]],
  },
};

let screenWakeLock = null;
async function requestWakeLock() {
  if (!('wakeLock' in navigator) || document.hidden) return;
  try {
    if (screenWakeLock) return;
    screenWakeLock = await navigator.wakeLock.request('screen');
    screenWakeLock.addEventListener?.('release', () => { screenWakeLock = null; });
  } catch {
    // Ignore silently on unsupported devices or low-battery policies
  }
}
function releaseWakeLock() {
  if (!screenWakeLock) return;
  try { screenWakeLock.release(); } catch {}
  screenWakeLock = null;
}

const PHASE_LABELS = {
  inhale: 'Breathe in',
  topup: 'Top up',
  hold: 'Hold softly',
  exhale: 'Breathe out',
  rest: 'Rest',
};

const PHASE_CUES = {
  inhale: 'Inhale gently through your nose.',
  topup: 'One more short sip of air through the nose.',
  hold: 'Hold softly—or simply skip this hold.',
  exhale: 'Exhale slowly, letting your shoulders soften.',
  rest: 'Rest for a moment, or breathe normally.',
};

const PHASE_SOUND = { inhale: 'inhale', topup: 'hold', hold: 'hold', exhale: 'exhale', rest: 'hold' };
const DURATION_WORDS = { 1: 'One minute', 2: 'Two minutes', 3: 'Three minutes', 5: 'Five minutes' };

const breath = {
  pattern: 'gentle',
  skipHolds: false,
  audioCues: false,
  durationSec: 120,
  remainingSec: 120,
  running: false,
  paused: false,
  elapsedInCycle: 0,
  phase: 'ready', // 'ready' | 'inhale' | 'topup' | 'hold' | 'exhale' | 'rest' | 'done'
  timerId: null,
};

function todayLocalKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function loadQuietLog() {
  try {
    const raw = JSON.parse(localStorage.getItem(QUIET_LOG_KEY) || '{}');
    const days = Array.isArray(raw.days) ? raw.days.filter(x => typeof x === 'string') : [];
    const minutes = Number.isFinite(raw.minutes) && raw.minutes > 0 ? Math.round(raw.minutes) : 0;
    const byDate = raw.byDate && typeof raw.byDate === 'object' ? { ...raw.byDate } : {};
    for (const d of days) {
      if (!byDate[d]) byDate[d] = { minutes: 0, state: '' };
    }
    const allDays = Array.from(new Set([...days, ...Object.keys(byDate)])).sort();
    return { days: allDays, minutes, byDate };
  } catch {
    return { days: [], minutes: 0, byDate: {} };
  }
}

function saveQuietLog(log) {
  try { localStorage.setItem(QUIET_LOG_KEY, JSON.stringify(log)); } catch {}
}

function recordQuietPractice(addMinutes = 0) {
  const log = loadQuietLog();
  const today = todayLocalKey();
  if (!log.days.includes(today)) log.days.push(today);
  if (!log.byDate[today]) log.byDate[today] = { minutes: 0, state: '' };
  if (addMinutes > 0) {
    const add = Math.round(addMinutes);
    log.minutes += add;
    log.byDate[today].minutes = (log.byDate[today].minutes || 0) + add;
  }
  saveQuietLog(log);
  renderContinuityLines();
}

function recordQuietState(stateLabel) {
  const allowed = ['Settled', 'Lighter', 'Still busy'];
  if (!allowed.includes(stateLabel)) return;
  const log = loadQuietLog();
  const today = todayLocalKey();
  if (!log.days.includes(today)) log.days.push(today);
  if (!log.byDate[today]) log.byDate[today] = { minutes: 0, state: '' };
  log.byDate[today].state = stateLabel;
  saveQuietLog(log);
  document.querySelectorAll('.state-chip').forEach(btn => {
    const on = btn.getAttribute('data-state-choice') === stateLabel;
    btn.classList.toggle('is-selected', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  const savedEl = $('end-state-saved');
  if (savedEl) savedEl.textContent = `Noted for today: ${stateLabel}.`;
  renderContinuityLines();
}

function formatShortDay(dateObj) {
  return dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function renderQuietCalendar(selectedKey = '') {
  const grid = $('quiet-calendar-grid');
  const detailEl = $('quiet-calendar-detail');
  if (!grid) return;

  const log = loadQuietLog();
  const today = new Date();
  const todayKey = todayLocalKey(today);
  const cells = [];

  for (let offset = 27; offset >= 0; offset--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = todayLocalKey(d);
    const rec = log.byDate[key] || null;
    cells.push({ date: d, key, rec });
  }

  const activeKey = selectedKey || (log.byDate[todayKey] ? todayKey : '');
  grid.innerHTML = '';

  for (const cell of cells) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cal-cell';
    btn.setAttribute('role', 'listitem');
    btn.dataset.calDate = cell.key;
    btn.textContent = String(cell.date.getDate());

    const labelParts = [formatShortDay(cell.date)];
    if (cell.key === todayKey) btn.classList.add('is-today');
    if (cell.rec) {
      btn.classList.add('is-practiced');
      if (cell.rec.state === 'Settled') btn.classList.add('is-state-settled');
      else if (cell.rec.state === 'Lighter') btn.classList.add('is-state-lighter');
      else if (cell.rec.state === 'Still busy') btn.classList.add('is-state-busy');
      if (cell.rec.minutes > 0) labelParts.push(`${cell.rec.minutes} min`);
      if (cell.rec.state) labelParts.push(cell.rec.state);
      else if (!cell.rec.minutes) labelParts.push('Visited');
    } else {
      labelParts.push('Rest day');
    }
    if (cell.key === activeKey) btn.classList.add('is-selected');
    btn.setAttribute('aria-label', labelParts.join(' · '));
    btn.title = labelParts.join(' · ');

    btn.addEventListener('click', () => renderQuietCalendar(cell.key));
    grid.appendChild(btn);
  }

  if (detailEl) {
    const target = cells.find(c => c.key === activeKey);
    if (!target) {
      detailEl.textContent = log.days.length
        ? 'Select a marked day to see your note of state.'
        : 'Your last 28 days appear here as you breathe or reflect.';
    } else if (target.rec) {
      const parts = [formatShortDay(target.date)];
      if (target.rec.minutes > 0) parts.push(`${target.rec.minutes} min`);
      if (target.rec.state) parts.push(target.rec.state);
      else if (!target.rec.minutes) parts.push('Quiet check-in');
      detailEl.textContent = parts.join(' · ');
    } else {
      detailEl.textContent = `${formatShortDay(target.date)} · Rest day`;
    }
  }
}

function renderContinuityLines() {
  const log = loadQuietLog();
  const text = log.days.length === 0
    ? ''
    : log.minutes > 0
      ? `${log.days.length} quiet ${log.days.length === 1 ? 'day' : 'days'} · ${log.minutes} ${log.minutes === 1 ? 'minute' : 'minutes'} practiced on this device`
      : `${log.days.length} quiet ${log.days.length === 1 ? 'day' : 'days'} on this device`;

  for (const id of ['end-continuity-line', 'journal-continuity-line']) {
    const el = $(id);
    if (!el) continue;
    el.textContent = text;
    el.hidden = !text;
  }
  renderQuietCalendar();
}

function isStandalonePwa() {
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator?.standalone === true
  );
}

function renderPwaEndPrompt() {
  const box = $('pwa-end-prompt');
  if (!box) return;
  let dismissed = false;
  try { dismissed = localStorage.getItem(PWA_DISMISSED_KEY) === '1'; } catch {}
  box.hidden = dismissed || isStandalonePwa();
}

function activePhases() {
  const def = BREATH_PATTERNS[breath.pattern] || BREATH_PATTERNS.gentle;
  if ((breath.pattern === 'box' || breath.pattern === 'calm478') && breath.skipHolds) {
    return def.phases.filter(([name]) => name !== 'hold' && name !== 'rest');
  }
  return def.phases;
}

function cycleLength() {
  return activePhases().reduce((sum, [, secs]) => sum + secs, 0);
}

function phaseAt(secInCycle) {
  let acc = 0;
  for (const [name, secs] of activePhases()) {
    acc += secs;
    if (secInCycle < acc) return { name, secs };
  }
  const first = activePhases()[0];
  return { name: first[0], secs: first[1] };
}

function selectBreathDuration(mins) {
  document.querySelectorAll('[data-breath-min]').forEach(btn => {
    btn.classList.toggle('is-selected', Number(btn.getAttribute('data-breath-min')) === mins);
  });
}

function selectBreathPattern(key) {
  const next = BREATH_PATTERNS[key] ? key : 'gentle';
  breath.pattern = next;
  document.querySelectorAll('[data-breath-pattern]').forEach(btn => {
    const on = btn.getAttribute('data-breath-pattern') === next;
    btn.classList.toggle('is-selected', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  const lead = $('breath-lead');
  if (lead) lead.textContent = BREATH_PATTERNS[next].lead;
  const skipWrap = $('skip-holds-wrap');
  if (skipWrap) skipWrap.hidden = next !== 'box' && next !== 'calm478';
}

function renderBreathUI() {
  const stage = document.querySelector('.breath-stage');
  const phaseEl = $('breath-phase');
  const timerEl = $('breath-timer');
  const cueEl = $('breath-cue');
  const primaryBtn = $('breath-primary');
  const headingEl = $('breathing-heading');
  const mins = Math.round(breath.durationSec / 60);

  if (timerEl) timerEl.textContent = formatClock(breath.remainingSec);
  if (headingEl && !document.body.dataset.initialTool) {
    headingEl.textContent = `${DURATION_WORDS[mins] || `${mins} minutes`} to breathe`;
  }

  const activePanel = $('breath-active-panel');
  const endCard = $('breath-end-card');
  const finishBtn = $('breath-finish');
  const isDone = breath.phase === 'done';

  if (activePanel) activePanel.hidden = isDone;
  if (endCard) endCard.hidden = !isDone;
  if (finishBtn) finishBtn.hidden = !(breath.running || breath.paused);

  if (stage) {
    const current = breath.running ? breath.phase : '';
    stage.classList.toggle('is-inhale', current === 'inhale');
    stage.classList.toggle('is-topup', current === 'topup');
    stage.classList.toggle('is-hold', current === 'hold');
    stage.classList.toggle('is-exhale', current === 'exhale');
    stage.classList.toggle('is-rest', current === 'rest');
  }

  if (phaseEl) {
    phaseEl.textContent =
      PHASE_LABELS[breath.phase] ? PHASE_LABELS[breath.phase] :
      breath.phase === 'done' ? 'Complete' :
      breath.paused ? 'Paused' : 'Ready';
  }

  if (cueEl) {
    if (PHASE_CUES[breath.phase]) {
      cueEl.textContent = breath.pattern === 'sigh' && breath.phase === 'exhale'
        ? 'Long, slow exhale through your mouth.'
        : PHASE_CUES[breath.phase];
    } else if (breath.phase === 'done') cueEl.textContent = 'You showed up today.';
    else if (breath.paused) cueEl.textContent = 'Paused. Resume whenever you like.';
    else cueEl.textContent = 'Press start when you feel settled.';
  }

  if (primaryBtn) {
    if (breath.running) primaryBtn.textContent = 'Pause';
    else if (breath.paused) primaryBtn.textContent = 'Resume';
    else primaryBtn.textContent = `Start ${mins}-minute breathing`;
  }
}

function applyPhaseTiming(secs) {
  const stage = document.querySelector('.breath-stage');
  if (stage) stage.style.setProperty('--phase-dur', `${secs}s`);
}

function stopBreathTimer() {
  if (breath.timerId) {
    clearInterval(breath.timerId);
    breath.timerId = null;
  }
  if (!sit.running) releaseWakeLock();
}

function completeBreathing() {
  stopBreathTimer();
  const practicedMins = Math.max(1, Math.round((breath.durationSec - breath.remainingSec) / 60) || Math.round(breath.durationSec / 60));
  breath.running = false;
  breath.paused = false;
  breath.phase = 'done';
  if (soundEnabled || breath.audioCues) soundEngine.playBreathCue('complete');
  recordQuietPractice(practicedMins);
  renderPwaEndPrompt();
  renderBreathUI();
}

function resetBreathing(minutes = Math.round(breath.durationSec / 60)) {
  stopBreathTimer();
  breath.durationSec = minutes * 60;
  breath.remainingSec = breath.durationSec;
  breath.running = false;
  breath.paused = false;
  breath.elapsedInCycle = 0;
  breath.phase = 'ready';
  renderBreathUI();
}

function enterPhase(info) {
  breath.phase = info.name;
  applyPhaseTiming(info.secs);
  if (soundEnabled || breath.audioCues) {
    // Keep holds silent in eyes-closed audio mode so inhale/exhale cues stay calm and clear
    if (info.name === 'inhale' || info.name === 'exhale') {
      soundEngine.playBreathCue(PHASE_SOUND[info.name]);
    } else if (soundEnabled) {
      soundEngine.playBreathCue(PHASE_SOUND[info.name] || 'hold');
    }
  }
}

function stepBreathing() {
  if (!breath.running) return;
  breath.remainingSec = Math.max(0, breath.remainingSec - 1);
  if (breath.remainingSec <= 0) {
    completeBreathing();
    return;
  }
  breath.elapsedInCycle = (breath.elapsedInCycle + 1) % cycleLength();
  const info = phaseAt(breath.elapsedInCycle);
  if (info.name !== breath.phase || breath.elapsedInCycle === 0) {
    enterPhase(info);
  }
  renderBreathUI();
}

function toggleBreathing() {
  if (breath.running) {
    stopBreathTimer();
    breath.running = false;
    breath.paused = true;
    renderBreathUI();
    return;
  }
  if (breath.phase === 'done' || breath.remainingSec <= 0) {
    breath.remainingSec = breath.durationSec;
    breath.elapsedInCycle = 0;
  }
  breath.running = true;
  breath.paused = false;
  requestWakeLock();
  enterPhase(phaseAt(breath.elapsedInCycle % cycleLength()));
  renderBreathUI();
  if (breath.timerId) clearInterval(breath.timerId);
  breath.timerId = setInterval(stepBreathing, 1000);
}

/* ==========================================================================
   4. Browser-Only Journal & Private Lights (localStorage, no account, no cloud)
   ========================================================================== */
function loadJournal() {
  try {
    const parsed = JSON.parse(localStorage.getItem(JOURNAL_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveJournal(entries) {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries.slice(0, 100)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function loadDraft() {
  try {
    return localStorage.getItem(JOURNAL_DRAFT_KEY) || '';
  } catch {
    return '';
  }
}

function saveDraft(text) {
  try {
    if (text) localStorage.setItem(JOURNAL_DRAFT_KEY, text);
    else localStorage.removeItem(JOURNAL_DRAFT_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}

function loadPrivateLights() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PRIVATE_LIGHTS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePrivateLights(lights) {
  try {
    localStorage.setItem(PRIVATE_LIGHTS_KEY, JSON.stringify(lights.slice(0, 50)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function formatEntryDate(ts) {
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function renderJournal() {
  const listEl = $('journal-list');
  const exportBtn = $('journal-export');
  if (!listEl) return;
  const entries = loadJournal();
  if (exportBtn) exportBtn.disabled = entries.length === 0;
  listEl.replaceChildren();

  if (!entries.length) {
    const empty = document.createElement('p');
    empty.className = 'journal-empty';
    empty.textContent = 'Your saved reflections will appear here on this device.';
    listEl.appendChild(empty);
    return;
  }

  for (const entry of entries) {
    const card = document.createElement('article');
    card.className = 'journal-entry';

    const head = document.createElement('div');
    head.className = 'journal-entry-head';

    const dateSpan = document.createElement('span');
    dateSpan.textContent = formatEntryDate(entry.createdAt);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'text-btn';
    delBtn.textContent = 'Remove';
    delBtn.addEventListener('click', () => {
      const next = loadJournal().filter(item => item.id !== entry.id);
      saveJournal(next);
      renderJournal();
    });

    head.append(dateSpan, delBtn);

    const text = document.createElement('p');
    text.className = 'journal-entry-text';
    text.textContent = entry.text;

    card.append(head, text);
    listEl.appendChild(card);
  }
}

function renderPrivateLights() {
  const wrapEl = $('private-lights-wrap');
  const listEl = $('private-lights-list');
  if (!wrapEl || !listEl) return;
  const lights = loadPrivateLights();
  wrapEl.hidden = lights.length === 0;
  listEl.replaceChildren();

  for (const light of lights) {
    const card = document.createElement('article');
    card.className = 'journal-entry';

    const head = document.createElement('div');
    head.className = 'journal-entry-head';

    const dateSpan = document.createElement('span');
    dateSpan.textContent = formatEntryDate(light.createdAt);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'text-btn';
    delBtn.textContent = 'Remove';
    delBtn.addEventListener('click', () => {
      const next = loadPrivateLights().filter(item => item.id !== light.id);
      savePrivateLights(next);
      renderPrivateLights();
    });

    head.append(dateSpan, delBtn);

    const text = document.createElement('p');
    text.className = 'journal-entry-text';
    text.textContent = light.message;

    card.append(head, text);
    listEl.appendChild(card);
  }
}

/* ==========================================================================
   5. (B) Float a light Modal (Private Browser Save + Real 1-to-1 Link API)
   ========================================================================== */
const FLOAT_PRESETS = {
  'Calm': { theme: 'peace', text: 'Calm — a quiet breath for today.' },
  'Let go': { theme: 'release', text: 'Let go — setting down what I do not need to carry.' },
  'Thank you': { theme: 'kindness', text: 'Thank you — holding quiet gratitude today.' },
  'For someone I miss': { theme: 'journey', text: 'For someone I miss — wishing you peace wherever you are.' },
};

let selectedFloatChip = 'Calm';
let lastModalTrigger = null;

function selectFloatChip(chipLabel) {
  selectedFloatChip = chipLabel;
  document.querySelectorAll('[data-float-chip]').forEach(btn => {
    btn.classList.toggle('is-selected', btn.getAttribute('data-float-chip') === chipLabel);
  });
  const customWrap = $('float-custom-wrap');
  const customInput = $('float-custom-input');
  const isCustom = chipLabel === 'Write your own';
  if (customWrap) customWrap.hidden = !isCustom;
  if (isCustom && customInput) customInput.focus();
  if ($('float-status')) $('float-status').textContent = '';
}

function resetFloatModal() {
  if ($('float-compose-stage')) $('float-compose-stage').hidden = false;
  if ($('float-private-done')) $('float-private-done').hidden = true;
  if ($('float-sent-done')) $('float-sent-done').hidden = true;
  if ($('float-status')) $('float-status').textContent = '';
  if ($('float-copy-status')) $('float-copy-status').textContent = '';
  if ($('float-custom-input')) $('float-custom-input').value = '';
  selectFloatChip('Calm');
}

function openFloatModal(triggerEl = null) {
  lastModalTrigger = triggerEl || document.activeElement;
  resetFloatModal();
  const backdrop = $('float-modal-backdrop');
  if (backdrop) backdrop.hidden = false;
  document.body.style.overflow = 'hidden';
  $('float-modal-close')?.focus();
}

function closeFloatModal() {
  const backdrop = $('float-modal-backdrop');
  if (backdrop) backdrop.hidden = true;
  document.body.style.overflow = '';
  if (lastModalTrigger && typeof lastModalTrigger.focus === 'function' && lastModalTrigger.isConnected) {
    lastModalTrigger.focus();
  }
  lastModalTrigger = null;
}

function resolveFloatPayload() {
  if (selectedFloatChip === 'Write your own') {
    const custom = ($('float-custom-input')?.value || '').trim();
    if (!custom) return { error: 'Write a few words before floating your light.' };
    return { theme: 'peace', message: custom };
  }
  const preset = FLOAT_PRESETS[selectedFloatChip] || FLOAT_PRESETS['Calm'];
  return { theme: preset.theme, message: preset.text };
}

function handleKeepPrivate() {
  const resolved = resolveFloatPayload();
  const statusEl = $('float-status');
  if (resolved.error) {
    if (statusEl) statusEl.textContent = resolved.error;
    $('float-custom-input')?.focus();
    return;
  }
  const next = loadPrivateLights();
  next.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, message: resolved.message, createdAt: Date.now() });
  savePrivateLights(next);
  renderPrivateLights();

  if ($('float-private-text')) $('float-private-text').textContent = resolved.message;
  if ($('float-compose-stage')) $('float-compose-stage').hidden = true;
  if ($('float-private-done')) $('float-private-done').hidden = false;
}

async function handleSendThisLight() {
  const resolved = resolveFloatPayload();
  const statusEl = $('float-status');
  const sendBtn = $('float-send-light');
  if (resolved.error) {
    if (statusEl) statusEl.textContent = resolved.error;
    $('float-custom-input')?.focus();
    return;
  }
  if (sendBtn) sendBtn.disabled = true;
  if (statusEl) statusEl.textContent = 'Preparing private link...';
  try {
    const res = await fetch('/api/lotus-lamp/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme: resolved.theme,
        message: resolved.message,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.shareUrl) {
      if (statusEl) statusEl.textContent = 'Could not create link right now. Please try again.';
      return;
    }
    const fullUrl = new URL(data.shareUrl, window.location.origin).toString();
    if ($('float-share-url')) $('float-share-url').value = fullUrl;
    if ($('float-open-recipient')) $('float-open-recipient').href = data.shareUrl;
    if ($('float-compose-stage')) $('float-compose-stage').hidden = true;
    if ($('float-sent-done')) $('float-sent-done').hidden = false;
  } catch {
    if (statusEl) statusEl.textContent = 'Unable to connect right now. Please try again.';
  } finally {
    if (sendBtn) sendBtn.disabled = false;
  }
}

/* ==========================================================================
   5b. 5-4-3-2-1 Sensory Grounding
   ========================================================================== */
const GROUND_STEPS = [
  { n: '5', prompt: 'Notice five things you can see.', hint: 'Look around slowly. Name each one quietly in your mind.' },
  { n: '4', prompt: 'Notice four things you can feel.', hint: 'Your feet on the floor, the chair beneath you, fabric, air on your skin.' },
  { n: '3', prompt: 'Notice three things you can hear.', hint: 'Near sounds, far sounds, and the quiet underneath them.' },
  { n: '2', prompt: 'Notice two things you can smell.', hint: 'If nothing comes, recall two scents you like.' },
  { n: '1', prompt: 'Notice one thing you can taste.', hint: 'Or take one slow sip of water.' },
  { n: '', prompt: 'You are here.', hint: 'Take one easy breath before you move on.' },
];
let groundStep = 0;

function setGroundStep(index) {
  groundStep = Math.max(0, Math.min(GROUND_STEPS.length - 1, index));
  const step = GROUND_STEPS[groundStep];
  const isDone = groundStep === GROUND_STEPS.length - 1;
  const numEl = $('ground-number');
  if (numEl) {
    numEl.textContent = step.n;
    numEl.hidden = isDone;
  }
  if ($('ground-prompt')) $('ground-prompt').textContent = step.prompt;
  if ($('ground-hint')) $('ground-hint').textContent = step.hint;
  if ($('ground-stage')) $('ground-stage').classList.toggle('is-done', isDone);
  if ($('ground-actions')) $('ground-actions').hidden = isDone;
  if ($('ground-done-actions')) $('ground-done-actions').hidden = !isDone;
  const backBtn = $('ground-back');
  if (backBtn) backBtn.disabled = groundStep === 0;
  const nextBtn = $('ground-next');
  if (nextBtn) nextBtn.textContent = groundStep === GROUND_STEPS.length - 2 ? 'Finish' : 'Next →';

  const dots = $('ground-dots');
  if (dots) {
    dots.replaceChildren();
    for (let i = 0; i < GROUND_STEPS.length - 1; i++) {
      const dot = document.createElement('span');
      dot.className = 'step-dot' + (i < groundStep ? ' is-past' : i === groundStep ? ' is-current' : '');
      dots.appendChild(dot);
    }
  }
}

/* ==========================================================================
   5c. Silent Meditation Timer (soft synthesized bowl at start / halfway / end)
   ========================================================================== */
let bellCtx = null;

function playBowl(strength = 1) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!bellCtx) bellCtx = new Ctx();
    if (bellCtx.state === 'suspended') void bellCtx.resume();
    const now = bellCtx.currentTime;
    const out = bellCtx.createGain();
    out.gain.value = 0.32 * strength;
    out.connect(bellCtx.destination);
    // Singing-bowl-like inharmonic partials with slow decay and gentle beating
    const partials = [
      [196, 1.0, 9.5], [197.2, 0.55, 9.0], [528, 0.36, 6.5],
      [1043, 0.16, 4.2], [1720, 0.07, 2.8],
    ];
    for (const [freq, amp, decay] of partials) {
      const osc = bellCtx.createOscillator();
      const g = bellCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp * 0.5, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + decay + 0.1);
    }
  } catch {
    // Audio unavailable — timer still works silently
  }
}

const sit = {
  minutes: 10,
  totalMs: 10 * 60 * 1000,
  remainingMs: 10 * 60 * 1000,
  endAt: 0,
  running: false,
  paused: false,
  done: false,
  halfwayRung: false,
  timerId: null,
};

function selectSitMinutes(mins) {
  sit.minutes = mins;
  document.querySelectorAll('[data-timer-min]').forEach(btn => {
    btn.classList.toggle('is-selected', Number(btn.getAttribute('data-timer-min')) === mins);
  });
  resetSitTimer();
}

function renderSitUI() {
  const clockEl = $('timer-clock');
  const stateEl = $('timer-state');
  const primary = $('timer-primary');
  const ring = $('timer-ring-fill');
  const doneRow = $('timer-done-actions');
  if (clockEl) clockEl.textContent = formatClock(Math.ceil(sit.remainingMs / 1000));
  if (stateEl) {
    stateEl.textContent = sit.done ? 'Complete' : sit.running ? 'Sitting' : sit.paused ? 'Paused' : 'Ready';
  }
  if (primary) {
    primary.hidden = sit.done;
    primary.textContent = sit.running ? 'Pause' : sit.paused ? 'Resume' : 'Begin sitting';
  }
  if (ring) {
    const circumference = 2 * Math.PI * 88;
    const progress = sit.totalMs > 0 ? 1 - sit.remainingMs / sit.totalMs : 0;
    ring.style.strokeDasharray = `${circumference}`;
    ring.style.strokeDashoffset = `${circumference * (1 - progress)}`;
  }
  if (doneRow) doneRow.hidden = !sit.done;
}

function tickSit() {
  if (!sit.running) return;
  sit.remainingMs = Math.max(0, sit.endAt - Date.now());
  const halfwayOn = $('timer-halfway') ? $('timer-halfway').checked : true;
  if (halfwayOn && !sit.halfwayRung && sit.remainingMs <= sit.totalMs / 2) {
    sit.halfwayRung = true;
    playBowl(0.7);
  }
  if (sit.remainingMs <= 0) {
    clearInterval(sit.timerId);
    sit.timerId = null;
    sit.running = false;
    sit.paused = false;
    sit.done = true;
    playBowl(1);
    setTimeout(() => playBowl(0.85), 2600);
    recordQuietPractice(sit.minutes);
    if (!breath.running) releaseWakeLock();
  }
  renderSitUI();
}

function startSitTimer() {
  const fresh = !sit.paused;
  if (fresh) {
    sit.totalMs = sit.minutes * 60 * 1000;
    sit.remainingMs = sit.totalMs;
    sit.halfwayRung = false;
    sit.done = false;
    playBowl(1);
  }
  sit.endAt = Date.now() + sit.remainingMs;
  sit.running = true;
  sit.paused = false;
  requestWakeLock();
  clearInterval(sit.timerId);
  sit.timerId = setInterval(tickSit, 250);
  renderSitUI();
}

function pauseSitTimer() {
  if (!sit.running) return;
  sit.remainingMs = Math.max(0, sit.endAt - Date.now());
  clearInterval(sit.timerId);
  sit.timerId = null;
  sit.running = false;
  sit.paused = true;
  if (!breath.running) releaseWakeLock();
  renderSitUI();
}

function resetSitTimer() {
  clearInterval(sit.timerId);
  if (!breath.running) releaseWakeLock();
  sit.timerId = null;
  sit.running = false;
  sit.paused = false;
  sit.done = false;
  sit.halfwayRung = false;
  sit.totalMs = sit.minutes * 60 * 1000;
  sit.remainingMs = sit.totalMs;
  renderSitUI();
}

/* ==========================================================================
   5d. Today's Quiet Question (same question for everyone on a given day)
   ========================================================================== */
const QUIET_QUESTIONS = [
  'What is one small thing that went right today?',
  'What can you let be exactly as it is, just for now?',
  'Where in your body do you feel most at ease right now?',
  'What are you carrying today that is not yours to carry?',
  'What would feel like enough today?',
  'Who made your day a little lighter recently?',
  'What sound can you hear right now that you usually ignore?',
  'What is one thing you are looking forward to, however small?',
  'What did you notice today for the first time?',
  'If today had a color, what would it be—and why?',
  'What do you need a little more of this week?',
  'What is something you did today just because you enjoy it?',
  'What would you say to a friend who felt the way you feel now?',
  'Which moment today would you like to remember?',
  'What can wait until tomorrow?',
  'What is quietly growing in your life right now?',
  'When did you last feel completely present?',
  'What is one kind thing you can do for yourself tonight?',
  'What are you grateful for that you rarely mention?',
  'What does rest look like for you this week?',
  'What simple pleasure could you return to more often?',
  'What is asking for your attention, gently?',
  'What did you learn about yourself recently?',
  'What would make the next hour a little easier?',
  'What are you ready to set down?',
  'What feels steady in your life right now?',
  'Where did you find a little beauty today?',
  'What is one thing you can forgive yourself for?',
  'What does your breath feel like right now?',
  'What would you like to do more slowly?',
];

function todaysQuietQuestion(date = new Date()) {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const dayOfYear = Math.floor((today - start) / 86400000);
  return QUIET_QUESTIONS[(dayOfYear + date.getFullYear()) % QUIET_QUESTIONS.length];
}

function addToJournalDraft(text) {
  const input = $('journal-input');
  const current = (input ? input.value : loadDraft()).trim();
  const next = current ? `${current}\n${text}` : text;
  if (input) input.value = next;
  saveDraft(next);
}

/* ==========================================================================
   6. Initialization & Event Wiring
   ========================================================================== */
function init() {
  soundEngine.subscribe(snap => {
    if (!snap.playing && layerEngine.getSnapshot().playing) {
      layerEngine.stop();
    } else if (snap.playing && snap.fading && layerEngine.getSnapshot().playing) {
      layerEngine.setVolume(layerVolume * (snap.fadeFactor ?? 1));
    }
    syncSoundUI(snap);
  });
  layerEngine.subscribe(() => syncSoundUI());

  // Navigation triggers (desktop nav, mobile tab bar, hero CTA, card links, footer links)
  document.addEventListener('click', e => {
    const floatTrigger = e.target.closest('[data-open-float]');
    if (floatTrigger) {
      e.preventDefault();
      openFloatModal(floatTrigger);
      return;
    }
    const trigger = e.target.closest('[data-nav]');
    if (!trigger) return;
    e.preventDefault();
    const target = trigger.getAttribute('data-nav');
    const focusId = trigger.getAttribute('data-focus') || '';
    const autostart = trigger.getAttribute('data-autostart') === '1';
    showView(target, focusId, { autostart });
  });

  // Global sound button
  $('sound-toggle')?.addEventListener('click', toggleGlobalSound);

  // Breathing controls + (A) End Card controls
  $('breath-primary')?.addEventListener('click', toggleBreathing);
  $('breath-reset')?.addEventListener('click', () => resetBreathing());
  $('breath-finish')?.addEventListener('click', completeBreathing);
  $('end-practice-again')?.addEventListener('click', () => {
    resetBreathing();
    toggleBreathing();
  });
  $('end-float-light')?.addEventListener('click', e => openFloatModal(e.currentTarget));
  $('end-try-another')?.addEventListener('click', () => showView('learn'));

  document.querySelectorAll('[data-breath-min]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mins = Number(btn.getAttribute('data-breath-min')) || 2;
      selectBreathDuration(mins);
      resetBreathing(mins);
    });
  });

  // Sounds controls
  document.querySelectorAll('.sound-tile').forEach(tile => {
    tile.addEventListener('click', () => {
      const mode = tile.dataset.soundMode || 'room';
      const track = tile.dataset.soundTrack || 'breeze';
      const snap = soundEngine.getSnapshot();
      selectedSoundMode = mode;
      selectedSoundTrack = track;
      if (snap.playing && snap.mode === mode && snap.track === track) {
        stopAllSound();
      } else {
        startMainSound(mode, track, selectedSoundMinutes, true);
      }
      syncSoundUI();
    });
  });

  $('player-play-toggle')?.addEventListener('click', toggleGlobalSound);
  $('player-volume')?.addEventListener('input', e => {
    const val = Math.max(5, Math.min(100, Number(e.target.value) || 72));
    soundEngine.setVolume(val / 100);
  });
  $('player-duration')?.addEventListener('change', e => {
    selectedSoundMinutes = Number(e.target.value) || 0;
    if (soundEngine.getSnapshot().playing) {
      soundEngine.start(selectedSoundMode, selectedSoundTrack, selectedSoundMinutes, false);
    }
    syncSoundUI();
  });

  // Journal controls + auto-saved draft + calm Clear browser data flow
  const journalInput = $('journal-input');
  if (journalInput) {
    const savedDraft = loadDraft();
    if (savedDraft) journalInput.value = savedDraft;
    journalInput.addEventListener('input', () => {
      saveDraft(journalInput.value);
      if ($('journal-status')) $('journal-status').textContent = '';
    });
  }

  document.querySelectorAll('[data-prompt]').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = $('journal-input');
      if (!input) return;
      const prefix = btn.getAttribute('data-prompt') || '';
      if (!input.value.trim()) input.value = prefix;
      else input.value = `${input.value.trim()}\n${prefix}`;
      saveDraft(input.value);
      input.focus();
    });
  });

  $('journal-save')?.addEventListener('click', () => {
    const input = $('journal-input');
    const statusEl = $('journal-status');
    const text = (input?.value || '').trim();
    if (!text) {
      if (statusEl) statusEl.textContent = 'Write a few words before saving.';
      input?.focus();
      return;
    }
    const entries = loadJournal();
    entries.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, text, createdAt: Date.now() });
    saveJournal(entries);
    saveDraft('');
    if (input) input.value = '';
    if (statusEl) statusEl.textContent = 'Saved in your browser.';
    recordQuietPractice(0);
    renderJournal();
  });

  $('journal-export')?.addEventListener('click', () => {
    const entries = loadJournal();
    const log = loadQuietLog();
    if (!entries.length && !log.days.length) return;
    const sections = [];
    if (entries.length) {
      sections.push(
        entries
          .map(e => `[${new Date(e.createdAt).toISOString()}]\n${e.text}\n`)
          .join('\n---\n\n')
      );
    }
    if (log.days.length) {
      const lines = log.days
        .slice(-28)
        .reverse()
        .map(d => {
          const rec = log.byDate[d] || {};
          const parts = [d];
          if (rec.minutes > 0) parts.push(`${rec.minutes} min`);
          if (rec.state) parts.push(rec.state);
          return parts.join(' · ');
        });
      sections.push(`Quiet practice log (${log.days.length} days · ${log.minutes} minutes):\n${lines.join('\n')}\n`);
    }
    const blob = new Blob([sections.join('\n===\n\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ZenGok-Journal.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });

  document.querySelectorAll('.state-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const choice = btn.getAttribute('data-state-choice') || '';
      if (choice) recordQuietState(choice);
    });
  });

  $('journal-clear-trigger')?.addEventListener('click', () => {
    const confirmBox = $('clear-data-confirm');
    if (confirmBox) confirmBox.hidden = false;
  });

  $('journal-clear-cancel')?.addEventListener('click', () => {
    const confirmBox = $('clear-data-confirm');
    if (confirmBox) confirmBox.hidden = true;
  });

  $('journal-clear-confirm')?.addEventListener('click', () => {
    try {
      localStorage.removeItem(JOURNAL_KEY);
      localStorage.removeItem(JOURNAL_DRAFT_KEY);
      localStorage.removeItem(PRIVATE_LIGHTS_KEY);
      localStorage.removeItem(QUIET_LOG_KEY);
    } catch {
      // Ignore storage errors gracefully
    }
    if ($('journal-input')) $('journal-input').value = '';
    if ($('clear-data-confirm')) $('clear-data-confirm').hidden = true;
    if ($('journal-status')) $('journal-status').textContent = 'Browser data cleared.';
    renderJournal();
    renderPrivateLights();
    renderContinuityLines();
  });

  // (B) Float a light Modal controls
  document.querySelectorAll('[data-float-chip]').forEach(btn => {
    btn.addEventListener('click', () => selectFloatChip(btn.getAttribute('data-float-chip') || 'Calm'));
  });
  $('float-keep-private')?.addEventListener('click', handleKeepPrivate);
  $('float-send-light')?.addEventListener('click', handleSendThisLight);
  $('float-modal-close')?.addEventListener('click', closeFloatModal);
  $('float-done-close')?.addEventListener('click', closeFloatModal);
  $('float-sent-close')?.addEventListener('click', closeFloatModal);
  $('float-another-private')?.addEventListener('click', resetFloatModal);
  $('float-modal-backdrop')?.addEventListener('click', e => {
    if (e.target === $('float-modal-backdrop')) closeFloatModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('float-modal-backdrop') && !$('float-modal-backdrop').hidden) {
      closeFloatModal();
    }
  });
  $('float-copy-url')?.addEventListener('click', async () => {
    const url = $('float-share-url')?.value;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      if ($('float-copy-status')) $('float-copy-status').textContent = 'Private link copied.';
    } catch {
      $('float-share-url')?.select();
    }
  });

  // Breathing patterns (default Gentle 4·6; Box holds optional)
  document.querySelectorAll('[data-breath-pattern]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectBreathPattern(btn.getAttribute('data-breath-pattern') || 'gentle');
      resetBreathing();
    });
  });
  $('breath-skip-holds')?.addEventListener('change', e => {
    breath.skipHolds = Boolean(e.target.checked);
    resetBreathing();
  });

  // Eyes-closed breathing audio cues toggle (persisted locally, default off)
  const audioCuesInput = $('breath-audio-cues');
  if (audioCuesInput) {
    try {
      breath.audioCues = localStorage.getItem(BREATH_CUES_KEY) === '1';
      audioCuesInput.checked = breath.audioCues;
    } catch {}
    audioCuesInput.addEventListener('change', e => {
      breath.audioCues = Boolean(e.target.checked);
      try { localStorage.setItem(BREATH_CUES_KEY, breath.audioCues ? '1' : '0'); } catch {}
    });
  }

  // Spacebar toggles Start/Pause on Breathing view when not typing
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || currentView !== 'breathing' || breath.phase === 'done') return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
    if ($('float-modal-backdrop') && !$('float-modal-backdrop').hidden) return;
    e.preventDefault();
    toggleBreathing();
  });

  // PWA offline Service Worker + one-time gentle install prompt on Breathing End Card
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });
  $('pwa-install-btn')?.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        if (choice?.outcome === 'accepted') {
          try { localStorage.setItem(PWA_DISMISSED_KEY, '1'); } catch {}
          if ($('pwa-end-prompt')) $('pwa-end-prompt').hidden = true;
        }
      } catch {}
      return;
    }
    const hint = $('pwa-ios-hint');
    if (hint) hint.hidden = false;
  });
  $('pwa-dismiss-btn')?.addEventListener('click', () => {
    try { localStorage.setItem(PWA_DISMISSED_KEY, '1'); } catch {}
    if ($('pwa-end-prompt')) $('pwa-end-prompt').hidden = true;
  });

  renderContinuityLines();

  // Two-layer mixer
  $('mix-layer')?.addEventListener('change', e => {
    selectedLayerTrack = e.target.value || '';
    const note = $('mix-note');
    if (note) {
      note.textContent = !selectedLayerTrack
        ? 'Layer two sounds, e.g. rain over brown noise.'
        : soundEngine.getSnapshot().playing
          ? `Mixing in ${TRACK_LABELS[selectedLayerTrack]}.`
          : `${TRACK_LABELS[selectedLayerTrack]} will join when you press play.`;
    }
    syncLayer();
    syncSoundUI();
  });
  $('mix-volume')?.addEventListener('input', e => {
    layerVolume = Math.max(0.05, Math.min(1, (Number(e.target.value) || 45) / 100));
    layerEngine.setVolume(layerVolume);
  });

  // 5-4-3-2-1 grounding
  $('ground-next')?.addEventListener('click', () => setGroundStep(groundStep + 1));
  $('ground-back')?.addEventListener('click', () => setGroundStep(groundStep - 1));
  $('ground-restart')?.addEventListener('click', () => setGroundStep(0));
  $('ground-journal')?.addEventListener('click', () => {
    addToJournalDraft('After grounding, I noticed: ');
    showView('journal');
    $('journal-input')?.focus();
  });

  // Silent meditation timer
  document.querySelectorAll('[data-timer-min]').forEach(btn => {
    btn.addEventListener('click', () => selectSitMinutes(Number(btn.getAttribute('data-timer-min')) || 10));
  });
  $('timer-primary')?.addEventListener('click', () => {
    if (sit.running) pauseSitTimer();
    else startSitTimer();
  });
  $('timer-reset')?.addEventListener('click', resetSitTimer);
  $('timer-journal')?.addEventListener('click', () => {
    addToJournalDraft(`After ${sit.minutes} quiet minutes: `);
    showView('journal');
    $('journal-input')?.focus();
  });

  // Today's quiet question
  const question = todaysQuietQuestion();
  if ($('quiet-question-text')) $('quiet-question-text').textContent = question;
  $('quiet-question-use')?.addEventListener('click', () => {
    addToJournalDraft(`${question}\n`);
    $('journal-input')?.focus();
  });

  // Support dedicated SEO landing pages (Tier 1-3) and hash deep links
  const params = new URLSearchParams(window.location.search);
  const openParam = params.get('open');
  const hashView = (window.location.hash || '').replace('#', '').toLowerCase();
  const initialTool = document.body.dataset.initialTool || '';
  const initialPattern = document.body.dataset.initialPattern || '';
  const initialTrack = document.body.dataset.initialTrack || '';
  const initialMode = document.body.dataset.initialMode || '';
  const initialView = document.body.dataset.view || 'home';
  const seoGuideEl = $('seo-guide-section');

  if (openParam === 'lamp' || openParam === 'float') {
    showView('home');
    openFloatModal();
  } else if (VIEWS.includes(hashView)) {
    if (seoGuideEl) seoGuideEl.hidden = true;
    showView(hashView);
  } else if (initialTool) {
    if (initialPattern) selectBreathPattern(initialPattern);
    if (initialTrack) {
      selectedSoundMode = initialMode || 'room';
      selectedSoundTrack = initialTrack;
    }
    const targetView = VIEWS.includes(initialView) ? initialView : 'home';
    // Keep clean canonical SEO URL and server-rendered practice H1 on initial load
    const preservedH1 = targetView === 'breathing' ? $('breathing-heading')?.textContent : '';
    showView(targetView);
    if (preservedH1 && $('breathing-heading')) $('breathing-heading').textContent = preservedH1;
    if (history.replaceState && window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (initialTool === 'float-a-light') {
      openFloatModal();
    }
  } else {
    showView('home');
  }

  // Hide static SEO guide if user navigates away from the landing page's own tool
  document.addEventListener('click', e => {
    if (!seoGuideEl) return;
    const navTrigger = e.target.closest('[data-nav]');
    if (navTrigger && navTrigger.getAttribute('data-nav') !== initialView) {
      seoGuideEl.hidden = true;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (breath.running || sit.running)) {
      requestWakeLock();
    }
  });

  // Hero 4-7-8 breathing ring — single-clock 19s rAF driver (0ms drift between scale, arc, and text)
  const heroStageEl = $('hero-ring-stage');
  const heroSvgEl = heroStageEl?.querySelector('.ring-svg');
  const heroArcEl = heroStageEl?.querySelector('.ring-progress-arc');
  const heroPhaseEl = $('hero-ring-phase');
  const heroClockEl = $('hero-ring-clock');
  if (
    heroStageEl && heroSvgEl && heroArcEl && heroPhaseEl && heroClockEl &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    heroStageEl.classList.add('is-js-driven');
    const CYCLE_SEC = 19;
    const INHALE_SEC = 4;
    const HOLD_END_SEC = 11; // 4s inhale + 7s hold
    const MIN_SCALE = 0.94;
    const MAX_SCALE = 1.04;
    const easeInOutCubic = p => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

    let lastFrameMs = performance.now();
    let cycleSec = 0;
    let totalSec = 0;
    let lastWholeSec = -1;
    let lastPhase = '';

    const tickHeroRing = nowMs => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      if (currentView === 'home' && !document.hidden) {
        cycleSec = (cycleSec + dt) % CYCLE_SEC;
        totalSec += dt;

        let scale = MIN_SCALE;
        let phase = 'Breathe in';
        if (cycleSec < INHALE_SEC) {
          const p = cycleSec / INHALE_SEC;
          scale = MIN_SCALE + (MAX_SCALE - MIN_SCALE) * easeInOutCubic(p);
          phase = 'Breathe in';
        } else if (cycleSec < HOLD_END_SEC) {
          scale = MAX_SCALE;
          phase = 'Hold';
        } else {
          const p = (cycleSec - HOLD_END_SEC) / (CYCLE_SEC - HOLD_END_SEC);
          scale = MAX_SCALE - (MAX_SCALE - MIN_SCALE) * easeInOutCubic(p);
          phase = 'Breathe out';
        }

        const arcDeg = -90 + (cycleSec / CYCLE_SEC) * 360;
        heroSvgEl.style.transform = `scale(${scale.toFixed(4)})`;
        heroArcEl.style.transform = `rotate(${arcDeg.toFixed(2)}deg)`;

        if (phase !== lastPhase) {
          lastPhase = phase;
          heroPhaseEl.textContent = phase;
        }

        const wholeSec = Math.floor(totalSec);
        if (wholeSec !== lastWholeSec) {
          lastWholeSec = wholeSec;
          // Starts at 0:47 matching reference state, gently ticks down across 2-minute loops
          const remaining = ((47 - wholeSec) % 120 + 120) % 120;
          const mins = Math.floor(remaining / 60);
          const secs = String(remaining % 60).padStart(2, '0');
          heroClockEl.textContent = `${mins}:${secs}`;
        }
      }
      requestAnimationFrame(tickHeroRing);
    };
    requestAnimationFrame(tickHeroRing);
  }

  // Mobile hamburger menu toggle
  const menuBtn = $('menu-toggle');
  const drawer = $('mobile-drawer');
  menuBtn?.addEventListener('click', () => {
    if (!drawer) return;
    const opening = drawer.hidden;
    drawer.hidden = !opening;
    menuBtn.setAttribute('aria-expanded', String(opening));
  });

  // Cookie / privacy notice bar
  const COOKIE_ACK_KEY = 'zengok_cookie_ack_v1';
  const cookieBar = $('cookie-bar');
  try {
    if (cookieBar && localStorage.getItem(COOKIE_ACK_KEY) === '1') cookieBar.hidden = true;
  } catch {}
  $('cookie-got-it')?.addEventListener('click', () => {
    if (cookieBar) cookieBar.hidden = true;
    try { localStorage.setItem(COOKIE_ACK_KEY, '1'); } catch {}
  });

  renderBreathUI();
  renderSitUI();
  if (currentView !== 'grounding') setGroundStep(0);
  renderJournal();
  renderPrivateLights();
  syncSoundUI();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
