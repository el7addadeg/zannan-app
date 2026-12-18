/* ==========================================================================
   الزّنّان - مساعد VOX Media | Main Application (app.js)
   - Real-time Firebase Firestore sync + seamless localStorage fallback
   - Voice dictation (ar-EG) with Egyptian Arabic keyword parsing
   - 3-Stage Escalating Nagging Notification Engine + Web Audio Synth
   - Focus Mode ("أنا في مونتاج - ساعة"), Smart Payment Automation, WhatsApp
   ========================================================================== */

// --------------------------------------------------------------------------
// 1. FIREBASE CONFIGURATION (Replace placeholders to enable real-time cloud sync)
//    If left as placeholders, the app seamlessly uses localStorage out of the box.
// --------------------------------------------------------------------------
const FIREBASE_CONFIG = {
  apiKey: 'YOUR_FIREBASE_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.appspot.com',
  messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
  appId: 'YOUR_FIREBASE_APP_ID'
};

const FIRESTORE_COLLECTION = 'vox_zannan_tasks';
const STORAGE_KEYS = {
  TASKS: 'zannan_vox_tasks_v1',
  FOCUS_UNTIL: 'zannan_vox_focus_until_v1',
  NAG_LOG: 'zannan_vox_nag_log_v1',
  MORNING_DISMISSED: 'zannan_vox_morning_dismissed_v1',
  MORNING_NOTIFIED: 'zannan_vox_morning_notified_v1'
};

// --------------------------------------------------------------------------
// 2. APPLICATION STATE
// --------------------------------------------------------------------------
const state = {
  tasks: [],
  activeTab: 'today', // 'today' | 'overdue' | 'money'
  focusUntil: Number(localStorage.getItem(STORAGE_KEYS.FOCUS_UNTIL) || 0),
  syncMode: 'local', // 'local' | 'firebase'
  db: null,
  unsubscribeFirestore: null,
  swRegistration: null,
  deferredInstallPrompt: null,
  activeBannerTaskId: null,
  audioCtx: null,
  recognition: null,
  isListening: false,
  voiceTranscript: ''
};

// --------------------------------------------------------------------------
// 3. REALISTIC VOX MEDIA MOCK SAMPLE TASKS (Relative to current time!)
// --------------------------------------------------------------------------
function createSampleTasks() {
  const now = Date.now();
  const min = 60 * 1000;
  const hour = 60 * min;

  return [
    {
      id: 'vox-sample-1',
      title: 'تسليم ريل الفطير الحادق + تعديل الألوان النهائي',
      type: 'تسليم',
      clientName: 'مطعم روستيكا (Rustica)',
      clientPhone: '01012345678',
      dueAt: now - 35 * min, // 35 mins overdue -> triggers Stage 3 Nagging Red Card immediately!
      priority: 'urgent',
      total: 4500,
      paid: 2000,
      link: 'https://drive.google.com/drive/folders/rustica-reels-campaign',
      status: 'active',
      financialTransferred: false,
      createdAt: now - 5 * hour
    },
    {
      id: 'vox-sample-2',
      title: 'مونتاج إعلان المشروبات الصيفية (16:9 يوتيوب)',
      type: 'مونتاج',
      clientName: 'كوفي لاب القاهرة',
      clientPhone: '01198765432',
      dueAt: now + 45 * min, // Due in 45 mins -> Stage 1 (within 1 hour)
      priority: 'urgent',
      total: 6000,
      paid: 3000,
      link: 'https://drive.google.com/drive/folders/coffeelab-summer-cut',
      status: 'active',
      financialTransferred: false,
      createdAt: now - 4 * hour
    },
    {
      id: 'vox-sample-3',
      title: 'تعديل كابشنز 3 ريلز توعوية وإضافة لوجو العيادة',
      type: 'تعديل',
      clientName: 'عيادة د. كريم للأسنان',
      clientPhone: '01234567890',
      dueAt: now + 3 * hour, // Due later today (Normal priority - muted by Focus Mode)
      priority: 'normal',
      total: 3500,
      paid: 3500,
      link: 'https://drive.google.com/drive/folders/dr-kareem-reels',
      status: 'active',
      financialTransferred: false,
      createdAt: now - 3 * hour
    },
    {
      id: 'vox-sample-4',
      title: 'مونتاج فيديو كواليس السيشن الجديد (BTS)',
      type: 'مونتاج',
      clientName: 'براند نسمة للملابس',
      clientPhone: '01555443322',
      dueAt: now - 3 * hour, // Overdue normal task
      priority: 'normal',
      total: 5000,
      paid: 1500,
      link: 'https://frame.io/presentations/nasma-bts',
      status: 'active',
      financialTransferred: false,
      createdAt: now - 10 * hour
    },
    {
      id: 'vox-sample-5',
      title: 'تحصيل باقي حساب: فيديو جولة كمبوند التجمع',
      type: 'تحصيل فلوس',
      clientName: 'ستوديو أركان العقاري',
      clientPhone: '01099887766',
      dueAt: now + 2 * hour,
      priority: 'urgent',
      total: 12000,
      paid: 6000,
      link: 'https://drive.google.com/drive/folders/arkan-final-master',
      status: 'active',
      financialTransferred: false,
      createdAt: now - 24 * hour
    },
    {
      id: 'vox-sample-6',
      title: 'تحصيل باقي حساب: باقة 8 فيديوهات شورتس',
      type: 'تحصيل فلوس',
      clientName: 'أكاديمية بيزنس بلس',
      clientPhone: '01122334455',
      dueAt: now - 22 * hour,
      priority: 'normal',
      total: 8000,
      paid: 5000,
      link: '',
      status: 'active',
      financialTransferred: false,
      createdAt: now - 48 * hour
    }
  ];
}

// --------------------------------------------------------------------------
// 4. UTILITIES & HELPERS
// --------------------------------------------------------------------------
function generateId() {
  return 'tsk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeExternalUrl(url) {
  if (!url) return '';
  const trimmed = String(url).trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch (_) {
    // try adding https:// if user typed drive.google.com/...
    if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) {
      try {
        const parsed = new URL('https://' + trimmed);
        return parsed.href;
      } catch (__) {
        return '';
      }
    }
  }
  return '';
}

function formatMoney(amount) {
  return Math.max(0, Math.round(Number(amount) || 0)).toLocaleString('en-US');
}

function getRemaining(task) {
  const total = Math.max(0, Number(task.total) || 0);
  const paid = Math.max(0, Number(task.paid) || 0);
  return Math.max(0, total - paid);
}

function getTodayDateKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isSameCalendarDay(tsA, tsB) {
  const a = new Date(tsA);
  const b = new Date(tsB);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function toDatetimeLocalValue(timestamp) {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}`;
}

function formatDueDateTime(timestamp) {
  const d = new Date(timestamp);
  const now = new Date();
  const timeStr = d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });

  if (isSameCalendarDay(timestamp, now.getTime())) {
    return `النهارده ${timeStr}`;
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (isSameCalendarDay(timestamp, tomorrow.getTime())) {
    return `بكرة ${timeStr}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameCalendarDay(timestamp, yesterday.getTime())) {
    return `إمبارح ${timeStr}`;
  }
  const dateStr = d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  return `${dateStr} • ${timeStr}`;
}

function formatRelativeCountdown(dueAt) {
  const diffMin = Math.round((dueAt - Date.now()) / 60000);
  if (diffMin === 0) return { text: 'الميعاد دلوقتي!', overdue: true, stage: 2 };

  if (diffMin < 0) {
    const abs = Math.abs(diffMin);
    let label = '';
    if (abs < 60) label = `متأخر ${abs} دقيقة`;
    else if (abs < 24 * 60) {
      const hrs = Math.floor(abs / 60);
      const rem = abs % 60;
      label = rem > 0 ? `متأخر ${hrs} س و ${rem} د` : `متأخر ${hrs} ساعة`;
    } else {
      const days = Math.floor(abs / (24 * 60));
      label = `متأخر ${days} يوم`;
    }
    return { text: label, overdue: true, stage: 3 };
  }

  if (diffMin <= 60) {
    return { text: `باقي ${diffMin} دقيقة`, overdue: false, stage: 1 };
  }
  if (diffMin < 24 * 60) {
    const hrs = Math.floor(diffMin / 60);
    const rem = diffMin % 60;
    return {
      text: rem > 0 ? `بعد ${hrs} س و ${rem} د` : `بعد ${hrs} ساعة`,
      overdue: false,
      stage: 0
    };
  }
  const days = Math.ceil(diffMin / (24 * 60));
  return { text: `بعد ${days} أيام`, overdue: false, stage: 0 };
}

function normalizeWhatsAppPhone(rawPhone) {
  if (!rawPhone) return '';
  let digits = String(rawPhone).replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Egyptian mobile numbers (010, 011, 012, 015) -> 201xxxxxxxxx
  if (digits.length === 11 && digits.startsWith('01')) {
    digits = '2' + digits;
  }
  return digits;
}

function buildWhatsAppUrl(task, mode = 'delivery') {
  const phone = normalizeWhatsAppPhone(task.clientPhone);
  if (!phone) return '';

  const remaining = getRemaining(task);
  const cleanTitle = task.title.replace(/^تحصيل باقي حساب:\s*/i, '').trim();
  let message = '';

  if (mode === 'payment' || task.type === 'تحصيل فلوس') {
    message = `مساء الخير يا فندم، تذكير لطيف بخصوص باقي دفعة "${cleanTitle}" بقيمة ${formatMoney(remaining)} جنيه. شكرًا لذوق حضرتك!`;
  } else if (task.type === 'تسليم') {
    const linkSuffix = task.link ? `\nرابط الملفات: ${task.link}` : '';
    message = `مساء الخير يا فندم، بخصوص "${task.title}"، الملفات جاهزة للتسليم دلوقتي.${linkSuffix}`;
  } else {
    message = `مساء الخير يا فندم، بخصوص "${task.title}"، حبيت أبلغ حضرتك إننا شغالين عليه وهبعتلك التحديث قريب جدًا.`;
  }

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function isFocusModeActive() {
  return state.focusUntil > Date.now();
}

function convertArabicDigits(text) {
  const arabicNums = '٠١٢٣٤٥٦٧٨٩';
  return String(text || '').replace(/[٠-٩]/g, (d) => String(arabicNums.indexOf(d)));
}

// --------------------------------------------------------------------------
// 5. DATA LAYER (FIREBASE FIRESTORE + LOCALSTORAGE FALLBACK)
// --------------------------------------------------------------------------
function isFirebaseConfigured() {
  return (
    FIREBASE_CONFIG &&
    typeof FIREBASE_CONFIG.apiKey === 'string' &&
    FIREBASE_CONFIG.apiKey.trim().length > 10 &&
    !FIREBASE_CONFIG.apiKey.startsWith('YOUR_') &&
    typeof FIREBASE_CONFIG.projectId === 'string' &&
    FIREBASE_CONFIG.projectId.trim().length > 2 &&
    !FIREBASE_CONFIG.projectId.startsWith('YOUR_')
  );
}

function loadLocalTasks() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.TASKS);
    if (!raw) {
      const samples = createSampleTasks();
      saveLocalTasks(samples);
      return samples;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : createSampleTasks();
  } catch (_) {
    return createSampleTasks();
  }
}

function saveLocalTasks(tasks) {
  try {
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
  } catch (err) {
    console.warn('localStorage save failed:', err);
  }
}

function initDataLayer() {
  // Always load local snapshot first for instant paint
  state.tasks = loadLocalTasks();
  renderAll();

  if (isFirebaseConfigured() && typeof window.firebase !== 'undefined') {
    try {
      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(FIREBASE_CONFIG);
      }
      state.db = window.firebase.firestore();
      state.syncMode = 'firebase';
      updateSyncStatusUI();

      // Subscribe to real-time Firestore collection
      state.unsubscribeFirestore = state.db
        .collection(FIRESTORE_COLLECTION)
        .onSnapshot(
          (snapshot) => {
            const remoteTasks = [];
            snapshot.forEach((doc) => {
              remoteTasks.push({ id: doc.id, ...doc.data() });
            });
            state.tasks = remoteTasks;
            saveLocalTasks(remoteTasks);
            renderAll();
          },
          (err) => {
            console.warn('Firestore snapshot error, falling back to localStorage:', err);
            state.syncMode = 'local';
            updateSyncStatusUI();
          }
        );
    } catch (err) {
      console.warn('Firebase init error, using localStorage:', err);
      state.syncMode = 'local';
      updateSyncStatusUI();
    }
  } else {
    state.syncMode = 'local';
    updateSyncStatusUI();
  }
}

async function persistUpsertTask(task) {
  const idx = state.tasks.findIndex((t) => t.id === task.id);
  if (idx >= 0) {
    state.tasks[idx] = task;
  } else {
    state.tasks.unshift(task);
  }
  saveLocalTasks(state.tasks);
  renderAll();

  if (state.syncMode === 'firebase' && state.db) {
    try {
      await state.db.collection(FIRESTORE_COLLECTION).doc(task.id).set(task, { merge: true });
    } catch (err) {
      console.warn('Firestore upsert failed (saved locally):', err);
      showToast('تم الحفظ محلياً (تعذر الاتصال بـ Firebase)', 'warn');
    }
  }
}

async function persistDeleteTask(taskId) {
  state.tasks = state.tasks.filter((t) => t.id !== taskId);
  saveLocalTasks(state.tasks);
  renderAll();

  if (state.syncMode === 'firebase' && state.db) {
    try {
      await state.db.collection(FIRESTORE_COLLECTION).doc(taskId).delete();
    } catch (err) {
      console.warn('Firestore delete failed:', err);
    }
  }
}

// --------------------------------------------------------------------------
// 6. SOUND SYNTHESIZER (WEB AUDIO API — ZERO EXTERNAL AUDIO DEPENDENCIES)
// --------------------------------------------------------------------------
function ensureAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!state.audioCtx) {
    state.audioCtx = new AudioCtx();
  }
  if (state.audioCtx.state === 'suspended') {
    state.audioCtx.resume().catch(() => {});
  }
  return state.audioCtx;
}

function playTone(ctx, freq, startOffset, duration, type = 'sine', volume = 0.22) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);

  gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + startOffset + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.03);
}

function playAlertSound(stage = 2) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  try {
    if (stage === 1) {
      // Gentle two-note reminder
      playTone(ctx, 523.25, 0, 0.22, 'sine', 0.16);
      playTone(ctx, 659.25, 0.2, 0.3, 'sine', 0.18);
    } else if (stage === 2) {
      // Crisp attention chime at due time
      playTone(ctx, 783.99, 0, 0.16, 'triangle', 0.25);
      playTone(ctx, 987.77, 0.18, 0.16, 'triangle', 0.26);
      playTone(ctx, 1174.66, 0.36, 0.32, 'triangle', 0.28);
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    } else {
      // Stage 3: Urgent nagging alarm!
      const pulses = [0, 0.22, 0.44, 0.72, 0.94];
      pulses.forEach((offset, i) => {
        playTone(ctx, i % 2 === 0 ? 880 : 1046.5, offset, 0.18, 'sawtooth', 0.22);
      });
      if (navigator.vibrate) navigator.vibrate([300, 140, 300, 140, 450]);
    }
  } catch (err) {
    console.warn('Audio playback skipped:', err);
  }
}

// --------------------------------------------------------------------------
// 7. WEB NOTIFICATIONS & SERVICE WORKER BRIDGE
// --------------------------------------------------------------------------
async function requestNotificationPermission() {
  if (!('Notification' in window)) {
    showToast('المتصفح لا يدعم الإشعارات، سيتم استخدام التنبيهات والصوت داخل التطبيق.', 'warn');
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    const result = await Notification.requestPermission();
    updateSettingsStatusBadges();
    return result;
  } catch (_) {
    return Notification.permission;
  }
}

async function sendSystemNotification(title, body, options = {}) {
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  const payloadOptions = {
    body,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    dir: 'rtl',
    lang: 'ar-EG',
    tag: options.tag || 'zannan-alert',
    renotify: true,
    requireInteraction: Boolean(options.requireInteraction),
    vibrate: options.vibrate || [200, 100, 200],
    data: { taskId: options.taskId || null },
    actions: options.actions || []
  };

  // Prefer Service Worker showNotification so action buttons ("خلصت" / "أجّله نص ساعة") work
  if (state.swRegistration && state.swRegistration.active) {
    try {
      state.swRegistration.active.postMessage({
        type: 'SHOW_NOTIFICATION',
        payload: { title, options: payloadOptions }
      });
      return true;
    } catch (_) {
      // Fallback below
    }
  }

  try {
    const notif = new Notification(title, {
      body: payloadOptions.body,
      icon: payloadOptions.icon,
      dir: 'rtl',
      lang: 'ar-EG',
      tag: payloadOptions.tag,
      requireInteraction: payloadOptions.requireInteraction
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    return true;
  } catch (_) {
    return false;
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // Service Workers require http(s) or localhost (not file://)
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    return;
  }

  navigator.serviceWorker
    .register('./sw.js')
    .then((reg) => {
      state.swRegistration = reg;
    })
    .catch((err) => {
      console.warn('SW registration skipped:', err);
    });

  // Listen to action button clicks coming back from sw.js
  navigator.serviceWorker.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || msg.type !== 'NOTIFICATION_ACTION') return;
    if (!msg.taskId) return;

    if (msg.action === 'done') {
      completeTask(msg.taskId);
    } else if (msg.action === 'snooze') {
      snoozeTask(msg.taskId, 30);
    } else {
      highlightTaskCard(msg.taskId);
    }
  });
}

// --------------------------------------------------------------------------
// 8. ESCALATING "NAGGING" ENGINE (نظام الزّنّ) + MORNING SUMMARY
// --------------------------------------------------------------------------
function loadNagLog() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.NAG_LOG) || '{}');
  } catch (_) {
    return {};
  }
}

function saveNagLog(log) {
  try {
    localStorage.setItem(STORAGE_KEYS.NAG_LOG, JSON.stringify(log));
  } catch (_) {}
}

function showInAppAlertBanner(task, stage) {
  const banner = document.getElementById('activeAlertBanner');
  const titleEl = document.getElementById('activeAlertTitle');
  const bodyEl = document.getElementById('activeAlertBody');
  if (!banner || !titleEl || !bodyEl) return;

  state.activeBannerTaskId = task.id;
  const rel = formatRelativeCountdown(task.dueAt);

  if (stage === 3) {
    titleEl.textContent = `🚨 وضع الزّنّ شغّال! (${rel.text})`;
  } else {
    titleEl.textContent = `🔥 جه ميعاد التسليم دلوقتي!`;
  }

  const clientPart = task.clientName ? ` — العميل: ${task.clientName}` : '';
  bodyEl.textContent = `${task.title}${clientPart}`;
  banner.classList.remove('hidden');
}

function hideInAppAlertBanner() {
  const banner = document.getElementById('activeAlertBanner');
  if (banner) banner.classList.add('hidden');
  state.activeBannerTaskId = null;
}

function checkNaggingEngine(isManualRun = false) {
  const now = Date.now();
  const focusActive = isFocusModeActive();
  const nagLog = loadNagLog();
  let logDirty = false;
  let needsVisualRefresh = false;

  const activeTasks = state.tasks.filter((t) => t.status !== 'completed');

  for (const task of activeTasks) {
    if (!task.dueAt) continue;

    // Focus Mode ("أنا في مونتاج - ساعة"): pauses normal tasks, allows urgent through!
    if (focusActive && task.priority !== 'urgent') {
      continue;
    }

    const diffMs = task.dueAt - now;
    const minsLeft = diffMs / 60000;
    const key = `${task.id}_${task.dueAt}`;
    const entry = nagLog[key] || { stage1At: 0, stage2At: 0, lastNagAt: 0 };

    // STAGE 1: 1 hour before due (0 < minsLeft <= 60)
    if (minsLeft > 0 && minsLeft <= 60 && !entry.stage1At) {
      entry.stage1At = now;
      nagLog[key] = entry;
      logDirty = true;

      const body = `وراك تسليم بعد ${Math.max(1, Math.round(minsLeft))} دقيقة: ${task.title}${task.clientName ? ' (' + task.clientName + ')' : ''}`;
      playAlertSound(1);
      sendSystemNotification('⏰ وراك تسليم بعد ساعة — الزّنّان', body, {
        tag: `stage1-${task.id}`,
        taskId: task.id
      });
      showToast(body, 'info');
      continue;
    }

    // STAGE 2: At due time (-15 < minsLeft <= 0)
    if (minsLeft <= 0 && minsLeft > -15 && !entry.stage2At) {
      entry.stage2At = now;
      entry.lastNagAt = now;
      nagLog[key] = entry;
      logDirty = true;
      needsVisualRefresh = true;

      const body = `${task.title}${task.clientName ? ' — ' + task.clientName : ''}`;
      playAlertSound(2);
      sendSystemNotification('🔥 جه الميعاد! هتخلص ولا تأجل؟', body, {
        tag: `stage2-${task.id}`,
        taskId: task.id,
        requireInteraction: true,
        actions: [
          { action: 'done', title: '✅ خلصت' },
          { action: 'snooze', title: '⏰ أجّله نص ساعة' }
        ]
      });
      showInAppAlertBanner(task, 2);
      continue;
    }

    // STAGE 3: Nagging Mode — past due time, re-notify every 15 minutes until done or snoozed
    if (minsLeft <= 0) {
      const fifteenMinsMs = 15 * 60 * 1000;
      const shouldNagNow =
        (!entry.lastNagAt && minsLeft <= -15) ||
        (entry.lastNagAt && now - entry.lastNagAt >= fifteenMinsMs);

      if (shouldNagNow || (isManualRun && minsLeft <= -1)) {
        entry.lastNagAt = now;
        nagLog[key] = entry;
        logDirty = true;
        needsVisualRefresh = true;

        const rel = formatRelativeCountdown(task.dueAt);
        const body = `لسه مخلصتش "${task.title}" (${rel.text})! خلصها أو أجّلها نص ساعة.`;
        playAlertSound(3);
        sendSystemNotification('🚨 الزّنّان مش هيسيبك! مهمة متأخرة', body, {
          tag: `stage3-${task.id}`,
          taskId: task.id,
          requireInteraction: true,
          vibrate: [300, 150, 300, 150, 500],
          actions: [
            { action: 'done', title: '✅ خلصت' },
            { action: 'snooze', title: '⏰ أجّله نص ساعة' }
          ]
        });
        showInAppAlertBanner(task, 3);
      }
    }
  }

  if (logDirty) {
    saveNagLog(nagLog);
  }

  // Morning 10:00 AM Summary Notification Trigger
  checkMorningSummaryTrigger();

  // Always refresh live countdowns on screen
  renderAll();
  if (needsVisualRefresh) {
    updateHeaderNagIndicator();
  }
}

function checkMorningSummaryTrigger() {
  const todayKey = getTodayDateKey();
  const dismissedKey = localStorage.getItem(STORAGE_KEYS.MORNING_DISMISSED);
  const banner = document.getElementById('morningBanner');
  const summaryEl = document.getElementById('morningSummaryText');

  const stats = computeSummaryStats();
  const summaryLine =
    `عندك النهارده ${stats.todayCount} مهام (منهم ${stats.urgentTodayCount} مستعجل)` +
    (stats.overdueCount > 0 ? `، وفيه ${stats.overdueCount} مهام متأخرة محتاجة زقّة` : '، ومفيش أي تأخير — عاش!') +
    `، وليك بره ${formatMoney(stats.totalPendingMoney)} جنيه.`;

  if (summaryEl) {
    summaryEl.textContent = summaryLine;
  }

  if (banner) {
    if (dismissedKey === todayKey) {
      banner.classList.add('hidden');
    } else {
      banner.classList.remove('hidden');
    }
  }

  // Trigger daily OS notification at/after 10:00 AM once per day
  const nowHour = new Date().getHours();
  const notifiedKey = localStorage.getItem(STORAGE_KEYS.MORNING_NOTIFIED);
  if (nowHour >= 10 && notifiedKey !== todayKey) {
    localStorage.setItem(STORAGE_KEYS.MORNING_NOTIFIED, todayKey);
    sendSystemNotification('☀️ ملخص النهارده — الزّنّان (VOX Media)', summaryLine, {
      tag: `morning-${todayKey}`
    });
  }
}

// --------------------------------------------------------------------------
// 9. CORE TASK ACTIONS (COMPLETE + SMART AUTOMATION, SNOOZE, PAYMENT, DELETE)
// --------------------------------------------------------------------------
async function completeTask(taskId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const remaining = getRemaining(task);

  // If currently displayed in alert banner, clear it
  if (state.activeBannerTaskId === taskId) {
    hideInAppAlertBanner();
  }

  // Case 1: Payment collection task -> fully collected!
  if (task.type === 'تحصيل فلوس') {
    const updated = {
      ...task,
      paid: Math.max(Number(task.total) || 0, Number(task.paid) || 0),
      status: 'completed',
      completedAt: Date.now()
    };
    await persistUpsertTask(updated);
    showToast(`مبروك! تم تحصيل ${formatMoney(remaining)} جنيه وتقفيل الحساب 🎉`, 'success');
    return;
  }

  // Case 2: Smart Automation — deliverable finished while unpaid balance remains!
  if (remaining > 0) {
    const completedDeliverable = {
      ...task,
      status: 'completed',
      completedAt: Date.now(),
      financialTransferred: true // prevents double counting in "ليك بره"
    };

    // Schedule follow-up collection task for tomorrow 12:00 PM
    const followUpDue = new Date();
    followUpDue.setDate(followUpDue.getDate() + 1);
    followUpDue.setHours(12, 0, 0, 0);

    const cleanTitle = task.title.replace(/^تحصيل باقي حساب:\s*/i, '').trim();
    const collectionTask = {
      id: generateId(),
      title: `تحصيل باقي حساب: ${cleanTitle}`,
      type: 'تحصيل فلوس',
      clientName: task.clientName || '',
      clientPhone: task.clientPhone || '',
      dueAt: followUpDue.getTime(),
      priority: 'normal',
      total: Number(task.total) || 0,
      paid: Number(task.paid) || 0,
      link: task.link || '',
      status: 'active',
      financialTransferred: false,
      sourceTaskId: task.id,
      createdAt: Date.now()
    };

    await persistUpsertTask(completedDeliverable);
    await persistUpsertTask(collectionTask);

    showToast(
      `عاش! المهمة خلصت واتفتح تلقائياً تذكير تحصيل بـ ${formatMoney(remaining)} جنيه في تاب "💰 فلوس وتحصيل"`,
      'gold'
    );
    return;
  }

  // Case 3: Normal deliverable with 0 remaining
  const completedTask = {
    ...task,
    status: 'completed',
    completedAt: Date.now()
  };
  await persistUpsertTask(completedTask);
  showToast('عاش يا بطل! المهمة خلصت بنجاح ✅', 'success');
}

async function snoozeTask(taskId, minutes = 30) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const baseTime = Math.max(Date.now(), task.dueAt || Date.now());
  const newDueAt = baseTime + minutes * 60 * 1000;

  if (state.activeBannerTaskId === taskId) {
    hideInAppAlertBanner();
  }

  const updated = {
    ...task,
    dueAt: newDueAt,
    snoozedCount: (task.snoozedCount || 0) + 1
  };
  await persistUpsertTask(updated);
  showToast(`تمام، اتأجلت ${minutes} دقيقة (الميعاد الجديد: ${formatDueDateTime(newDueAt)}) ⏰`, 'info');
}

async function reopenTask(taskId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const updated = {
    ...task,
    status: 'active',
    completedAt: null
  };
  await persistUpsertTask(updated);
  showToast('تم إرجاع المهمة للقائمة النشطة ↺', 'info');
}

async function deleteTask(taskId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;
  if (!confirm(`متأكد عايز تمسح مهمة "${task.title}"؟`)) return;

  if (state.activeBannerTaskId === taskId) {
    hideInAppAlertBanner();
  }
  await persistDeleteTask(taskId);
  showToast('تم حذف المهمة 🗑️', 'info');
}

// --------------------------------------------------------------------------
// 10. VOICE DICTATION (WEB SPEECH API ar-EG + EGYPTIAN ARABIC PARSER)
// --------------------------------------------------------------------------
function parseEgyptianVoiceTask(rawTranscript) {
  const text = convertArabicDigits(rawTranscript).trim();
  const result = {
    title: text,
    type: 'مونتاج',
    priority: 'normal',
    clientName: '',
    dueAt: Date.now() + 60 * 60 * 1000, // default 1 hour from now
    total: 0,
    paid: 0
  };

  // 1) Detect Task Type
  if (/تحصيل|فلوس|حساب|باقي|دفعة|دفعه|استلام فلوس|مبلغ/.test(text)) {
    result.type = 'تحصيل فلوس';
  } else if (/تسليم|سلم|سلّم|ابعت|أبعت|بعت|رفع/.test(text)) {
    result.type = 'تسليم';
  } else if (/تعديل|تعديلات|ريفيجن|عدل|عدّل|تصحيح/.test(text)) {
    result.type = 'تعديل';
  } else if (/مونتاج|فيديو|ريل|ريلز|شورتس|إعلان|اعلان|ممنتج|قص/.test(text)) {
    result.type = 'مونتاج';
  }

  // 2) Detect Priority
  if (/مستعجل|ضروري|حالا|حالاً|عاجل|طوارئ|بسرعة|بسرعه|فورا|فوراً/.test(text)) {
    result.priority = 'urgent';
  }

  // 3) Detect Due Date / Time
  const now = new Date();
  let dueDate = new Date(now.getTime() + 60 * 60 * 1000);

  if (/بعد\s+(نص|نصف)\s+ساع/.test(text)) {
    dueDate = new Date(now.getTime() + 30 * 60 * 1000);
  } else if (/بعد\s+ساعتين/.test(text)) {
    dueDate = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  } else if (/بعد\s+ساع[ةه]/.test(text)) {
    dueDate = new Date(now.getTime() + 60 * 60 * 1000);
  } else {
    const afterHoursMatch = text.match(/بعد\s+(\d+)\s+ساع/);
    const afterMinsMatch = text.match(/بعد\s+(\d+)\s+دقي/);
    if (afterHoursMatch) {
      dueDate = new Date(now.getTime() + Number(afterHoursMatch[1]) * 60 * 60 * 1000);
    } else if (afterMinsMatch) {
      dueDate = new Date(now.getTime() + Number(afterMinsMatch[1]) * 60 * 1000);
    }
  }

  if (/بكرة|بكره|غدا|غداً/.test(text)) {
    dueDate = new Date(now);
    dueDate.setDate(dueDate.getDate() + 1);
    dueDate.setHours(14, 0, 0, 0);
  }

  const explicitHour = text.match(/الساع[ةه]\s+(\d{1,2})(?::(\d{2}))?/);
  if (explicitHour) {
    let hr = Number(explicitHour[1]);
    const mins = explicitHour[2] ? Number(explicitHour[2]) : 0;
    const isPm = /مساء|بالليل|بليل|العصر|المغرب|م\b/.test(text);
    const isAm = /صباح|الصبح|الفجر|ص\b/.test(text);
    if (isPm && hr < 12) hr += 12;
    else if (!isAm && hr >= 1 && hr <= 11 && now.getHours() >= 12) hr += 12;
    dueDate.setHours(hr, mins, 0, 0);
  }

  result.dueAt = dueDate.getTime();

  // 4) Detect Money (Paid & Total)
  const paidMatch = text.match(/(?:دفع|مدفوع|عربون|استلمت)\s+(\d+)/);
  if (paidMatch) {
    result.paid = Number(paidMatch[1]);
  }

  const totalPatterns = [
    /(?:إجمالي|اجمالي|توتال|بمبلغ|بـ|ب)\s*(\d{2,7})/,
    /(\d{2,7})\s*(?:جنيه|ج\.م|الف|ألف)/
  ];
  for (const pat of totalPatterns) {
    const m = text.match(pat);
    if (m) {
      let val = Number(m[1]);
      if (/الف|ألف/.test(m[0]) && val < 1000) val *= 1000;
      if (val !== result.paid || result.paid === 0) {
        result.total = val;
        break;
      }
    }
  }

  // 5) Detect Client Name Hint
  const clientMatch = text.match(/(?:لعميل|عميل|لمطعم|لشركة|لعيادة|لبراند|بتاع)\s+([\u0600-\u06FFa-zA-Z0-9]+(?:\s+[\u0600-\u06FFa-zA-Z0-9]+)?)/);
  if (clientMatch) {
    const candidate = clientMatch[1]
      .replace(/(مستعجل|ضروري|النهارده|بكرة|بكره|بعد|الساعة|بمبلغ|دفع).*$/g, '')
      .trim();
    if (candidate.length >= 2) {
      result.clientName = candidate;
    }
  }

  return result;
}

function startVoiceDictation() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    showToast('متصفحك لا يدعم الإملاء الصوتي (جرّب Chrome أو Edge أو Safari). فتحنا لك الفورم السريع!', 'warn');
    openTaskModal();
    return;
  }

  ensureAudioContext();

  const overlay = document.getElementById('voiceOverlay');
  const liveBox = document.getElementById('voiceLiveTranscript');
  state.voiceTranscript = '';
  liveBox.textContent = 'جاري الاستماع... اتكلم عادي بالمصري';
  overlay.classList.remove('hidden');

  const recognition = new SpeechRecognition();
  recognition.lang = 'ar-EG';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  state.recognition = recognition;
  state.isListening = true;

  recognition.onresult = (event) => {
    let combined = '';
    for (let i = 0; i < event.results.length; i++) {
      combined += event.results[i][0].transcript + ' ';
    }
    state.voiceTranscript = combined.trim();
    liveBox.textContent = state.voiceTranscript || 'جاري الاستماع...';
  };

  recognition.onerror = (event) => {
    state.isListening = false;
    overlay.classList.add('hidden');
    if (event.error === 'not-allowed') {
      showToast('من فضلك اسمح للمتصفح باستخدام المايكروفون 🎤', 'error');
    } else if (event.error !== 'aborted') {
      showToast('مقدرتش أسمع كويس، جرّب تاني أو اكتب المهمة مباشرة.', 'warn');
    }
  };

  recognition.onend = () => {
    if (!state.isListening) return;
    state.isListening = false;
    overlay.classList.add('hidden');
    if (state.voiceTranscript) {
      applyVoiceTranscriptToModal(state.voiceTranscript);
    }
  };

  try {
    recognition.start();
  } catch (err) {
    overlay.classList.add('hidden');
    state.isListening = false;
    showToast('تعذر تشغيل المايكروفون حالياً.', 'warn');
  }
}

function stopVoiceDictation(apply = true) {
  const overlay = document.getElementById('voiceOverlay');
  const captured = state.voiceTranscript;
  state.isListening = false;
  if (state.recognition) {
    try {
      state.recognition.stop();
    } catch (_) {}
  }
  overlay.classList.add('hidden');
  if (apply && captured) {
    applyVoiceTranscriptToModal(captured);
  }
}

function applyVoiceTranscriptToModal(transcript) {
  const parsed = parseEgyptianVoiceTask(transcript);
  openTaskModal(null, parsed);
  showToast('سمعتك وفهمت التفاصيل! راجعها واضغط «حفظ المهمة» 🎙️', 'success');
}

// --------------------------------------------------------------------------
// 11. FILTERING & SUMMARY COMPUTATION
// --------------------------------------------------------------------------
function computeCategories() {
  const now = Date.now();
  const active = state.tasks.filter((t) => t.status !== 'completed');
  const completed = state.tasks
    .filter((t) => t.status === 'completed')
    .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));

  // Tab 1: 🔥 مستعجل (النهارده) — incomplete tasks due today (or urgent & not overdue)
  const todayTasks = active
    .filter((t) => isSameCalendarDay(t.dueAt, now))
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority === 'urgent' ? -1 : 1;
      return a.dueAt - b.dueAt;
    });

  // Tab 2: ⏳ متأخر — incomplete tasks past due time
  const overdueTasks = active
    .filter((t) => t.dueAt < now)
    .sort((a, b) => a.dueAt - b.dueAt);

  // Tab 3: 💰 فلوس وتحصيل — any task (active or completed deliverable not transferred) with unpaid remaining > 0
  const moneyTasks = state.tasks
    .filter((t) => !t.financialTransferred && getRemaining(t) > 0)
    .sort((a, b) => {
      // Collection tasks & overdue first, then largest remaining amount
      if (a.type === 'تحصيل فلوس' && b.type !== 'تحصيل فلوس') return -1;
      if (b.type === 'تحصيل فلوس' && a.type !== 'تحصيل فلوس') return 1;
      return getRemaining(b) - getRemaining(a);
    });

  // Upcoming tasks (after today, not overdue) so future tasks are always reachable
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const upcomingTasks = active
    .filter((t) => t.dueAt > endOfToday.getTime())
    .sort((a, b) => a.dueAt - b.dueAt);

  return { todayTasks, overdueTasks, moneyTasks, upcomingTasks, completed };
}

function computeSummaryStats() {
  const { todayTasks, overdueTasks, moneyTasks } = computeCategories();
  const totalPendingMoney = moneyTasks.reduce((sum, t) => sum + getRemaining(t), 0);
  const urgentTodayCount = todayTasks.filter((t) => t.priority === 'urgent').length;

  return {
    totalPendingMoney,
    todayCount: todayTasks.length,
    urgentTodayCount,
    overdueCount: overdueTasks.length,
    moneyCount: moneyTasks.length
  };
}

// --------------------------------------------------------------------------
// 12. RENDERING UI
// --------------------------------------------------------------------------
function updateSyncStatusUI() {
  const dot = document.getElementById('syncStatusDot');
  const text = document.getElementById('syncStatusText');
  const settingsBadge = document.getElementById('settingsSyncBadge');

  if (state.syncMode === 'firebase') {
    if (dot) dot.className = 'inline-block w-2 h-2 rounded-full bg-emerald-400';
    if (text) text.textContent = 'متصل بـ Firebase مباشر';
    if (settingsBadge) {
      settingsBadge.textContent = 'متصل بـ Firebase Firestore';
      settingsBadge.className = 'font-extrabold text-emerald-400';
    }
  } else {
    if (dot) dot.className = 'inline-block w-2 h-2 rounded-full bg-vox-gold';
    if (text) text.textContent = 'تخزين محلي فوري (جاهز للعمل)';
    if (settingsBadge) {
      settingsBadge.textContent = 'تخزين محلي (localStorage)';
      settingsBadge.className = 'font-extrabold text-vox-gold';
    }
  }
}

function updateSettingsStatusBadges() {
  const badge = document.getElementById('settingsNotifBadge');
  if (!badge) return;
  if (!('Notification' in window)) {
    badge.textContent = 'غير مدعوم في المتصفح';
    badge.className = 'font-extrabold text-vox-muted';
    return;
  }
  const perm = Notification.permission;
  if (perm === 'granted') {
    badge.textContent = 'مفعّل ✅';
    badge.className = 'font-extrabold text-emerald-400';
  } else if (perm === 'denied') {
    badge.textContent = 'محظور من المتصفح ❌';
    badge.className = 'font-extrabold text-red-400';
  } else {
    badge.textContent = 'لسه متطلبش (اضغط جرّب الصوت)';
    badge.className = 'font-extrabold text-vox-gold';
  }
}

function updateFocusModeUI() {
  const btn = document.getElementById('focusModeBtn');
  const icon = document.getElementById('focusModeIcon');
  const label = document.getElementById('focusModeLabel');
  const sub = document.getElementById('focusModeSub');
  if (!btn) return;

  if (isFocusModeActive()) {
    const remainingSec = Math.max(0, Math.ceil((state.focusUntil - Date.now()) / 1000));
    const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
    const secs = String(remainingSec % 60).padStart(2, '0');

    btn.className =
      'w-full h-full min-h-[86px] rounded-2xl bg-vox-orange/20 border-2 border-vox-orange p-3.5 flex flex-col justify-center items-center text-center transition active:scale-[0.98] shadow-lg shadow-vox-orange/20';
    icon.textContent = '🎧';
    label.innerHTML = `في مونتاج — <span class="tabular-nums text-vox-gold">${mins}:${secs}</span>`;
    sub.textContent = 'الزّنّ العادي متوقف • المستعجل بس يعدّي (اضغط للإلغاء)';
  } else {
    if (state.focusUntil > 0) {
      state.focusUntil = 0;
      localStorage.removeItem(STORAGE_KEYS.FOCUS_UNTIL);
    }
    btn.className =
      'w-full h-full min-h-[86px] rounded-2xl bg-vox-card border-2 border-vox-border hover:border-vox-orange p-3.5 flex flex-col justify-center items-center text-center transition active:scale-[0.98]';
    icon.textContent = '🎬';
    label.textContent = 'أنا في مونتاج (ساعة)';
    sub.textContent = 'يوقف الزّنّ العادي 60 دقيقة ويعدّي المستعجل بس';
  }
}

function updateHeaderNagIndicator() {
  const now = Date.now();
  const hasNagging = state.tasks.some((t) => t.status !== 'completed' && t.dueAt < now);
  const ping = document.getElementById('headerNagDot');
  const dot = document.getElementById('headerNagDotStatic');
  if (ping) ping.classList.toggle('hidden', !hasNagging);
  if (dot) dot.classList.toggle('hidden', !hasNagging);
}

function getTypeStyle(type) {
  switch (type) {
    case 'مونتاج':
      return { icon: '🎬', badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30' };
    case 'تعديل':
      return { icon: '✏️', badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30' };
    case 'تسليم':
      return { icon: '🚀', badge: 'bg-vox-orange/20 text-orange-300 border-vox-orange/40' };
    case 'تحصيل فلوس':
      return { icon: '💰', badge: 'bg-vox-gold/20 text-vox-gold border-vox-gold/40' };
    default:
      return { icon: '📌', badge: 'bg-vox-card text-vox-muted border-vox-border' };
  }
}

function renderTaskCard(task, contextTab) {
  const now = Date.now();
  const isCompleted = task.status === 'completed';
  const isOverdue = !isCompleted && task.dueAt < now;
  const isNagging = isOverdue; // Stage 3 visual highlight whenever ignored past due time!
  const remaining = getRemaining(task);
  const total = Math.max(0, Number(task.total) || 0);
  const paid = Math.max(0, Number(task.paid) || 0);
  const paidPct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  const typeStyle = getTypeStyle(task.type);
  const countdown = formatRelativeCountdown(task.dueAt);
  const safeLink = safeExternalUrl(task.link);

  // WhatsApp context: payment reminder in money tab or collection task, else delivery update
  const waMode = contextTab === 'money' || task.type === 'تحصيل فلوس' ? 'payment' : 'delivery';
  const waUrl = buildWhatsAppUrl(task, waMode);
  const waLabel = waMode === 'payment' ? 'واتساب تحصيل' : 'واتساب';

  const mutedByFocus = isFocusModeActive() && task.priority !== 'urgent' && !isCompleted;

  const cardClasses = isNagging
    ? 'nagging-card rounded-2xl p-4 transition'
    : isCompleted
      ? 'rounded-2xl bg-vox-card/60 border border-vox-border/70 p-3.5 opacity-80'
      : 'rounded-2xl bg-vox-card border border-vox-border hover:border-vox-orange/50 p-4 shadow-md transition';

  return `
    <article data-task-id="${escapeHtml(task.id)}" class="${cardClasses}">
      <!-- Top Badges Row -->
      <div class="flex items-start justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-extrabold ${typeStyle.badge}">
            <span>${typeStyle.icon}</span>
            <span>${escapeHtml(task.type || 'مهمة')}</span>
          </span>

          ${task.priority === 'urgent' && !isCompleted ? `
            <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-vox-orange text-vox-bg text-xs font-black">
              🔥 مستعجل
            </span>
          ` : ''}

          ${isNagging ? `
            <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500 text-white text-xs font-black animate-pulse">
              🚨 وضع الزّنّ شغّال
            </span>
          ` : ''}

          ${mutedByFocus ? `
            <span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-vox-bg/80 border border-vox-border text-[11px] font-bold text-vox-muted">
              🔇 مؤجل لوضع المونتاج
            </span>
          ` : ''}
        </div>

        <!-- Edit / Delete Controls -->
        <div class="flex items-center gap-1 shrink-0">
          ${!isCompleted ? `
            <button type="button" data-action="edit" data-id="${escapeHtml(task.id)}"
              class="w-9 h-9 rounded-xl bg-vox-bg/60 hover:bg-vox-bg border border-vox-border/70 flex items-center justify-center text-sm text-vox-muted hover:text-vox-cream transition"
              title="تعديل المهمة" aria-label="تعديل">✏️</button>
          ` : `
            <button type="button" data-action="reopen" data-id="${escapeHtml(task.id)}"
              class="px-2.5 h-9 rounded-xl bg-vox-bg/60 hover:bg-vox-bg border border-vox-border/70 text-xs font-bold text-vox-muted hover:text-vox-cream transition"
              title="إرجاع للمهام النشطة">↺ رجّعها</button>
          `}
          <button type="button" data-action="delete" data-id="${escapeHtml(task.id)}"
            class="w-9 h-9 rounded-xl bg-vox-bg/60 hover:bg-red-950 border border-vox-border/70 hover:border-red-500/60 flex items-center justify-center text-sm text-vox-muted hover:text-red-300 transition"
            title="حذف المهمة" aria-label="حذف">🗑️</button>
        </div>
      </div>

      <!-- Title & Client -->
      <div class="mt-2.5">
        <h3 class="text-base sm:text-lg font-black leading-snug ${isCompleted ? 'line-through text-vox-muted' : 'text-vox-cream'}">
          ${escapeHtml(task.title)}
        </h3>
        <div class="mt-1.5 flex items-center flex-wrap gap-x-4 gap-y-1 text-xs sm:text-sm text-vox-muted">
          ${task.clientName ? `
            <span class="inline-flex items-center gap-1 font-bold text-vox-cream/90">
              <span>👤</span>
              <span>${escapeHtml(task.clientName)}</span>
            </span>
          ` : ''}
          <span class="inline-flex items-center gap-1 font-bold tabular-nums ${isOverdue ? 'text-red-200' : countdown.stage === 1 ? 'text-vox-gold' : 'text-vox-muted'}">
            <span>🕒</span>
            <span>${escapeHtml(formatDueDateTime(task.dueAt))}</span>
            ${!isCompleted ? `<span class="opacity-80">(${escapeHtml(countdown.text)})</span>` : ''}
          </span>
        </div>
      </div>

      <!-- Financials Block (Shown when total > 0) -->
      ${total > 0 ? `
        <div class="mt-3 rounded-xl bg-vox-bg/75 border ${remaining > 0 ? 'border-vox-gold/35' : 'border-emerald-500/30'} p-3">
          <div class="flex items-center justify-between flex-wrap gap-2 text-xs sm:text-sm tabular-nums">
            <div class="flex items-center gap-3 flex-wrap">
              <span class="text-vox-muted">الإجمالي: <strong class="text-vox-cream">${formatMoney(total)}</strong></span>
              <span class="text-vox-muted">المدفوع: <strong class="text-emerald-400">${formatMoney(paid)}</strong></span>
            </div>
            ${remaining > 0 ? `
              <span class="px-2.5 py-0.5 rounded-lg bg-vox-gold text-vox-bg font-black text-xs sm:text-sm">
                متبقي: ${formatMoney(remaining)} جنيه
              </span>
            ` : `
              <span class="px-2.5 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-extrabold text-xs">
                خالص بالكامل ✅
              </span>
            `}
          </div>
          <div class="mt-2 h-1.5 w-full rounded-full bg-vox-surface overflow-hidden">
            <div class="h-full rounded-full ${remaining > 0 ? 'bg-vox-gold' : 'bg-emerald-400'} transition-all" style="width: ${paidPct}%"></div>
          </div>
        </div>
      ` : ''}

      <!-- Primary Touch-Friendly Action Row -->
      ${!isCompleted ? `
        <div class="mt-3.5 flex items-center flex-wrap gap-2">
          <!-- DONE Button -->
          <button type="button" data-action="done" data-id="${escapeHtml(task.id)}"
            class="flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-vox-bg font-black text-sm flex items-center justify-center gap-1.5 active:scale-95 transition shadow-md">
            <span>✅</span>
            <span>${task.type === 'تحصيل فلوس' ? 'تم التحصيل بالكامل' : 'خلصت'}</span>
          </button>

          <!-- SNOOZE 30 MINS Button -->
          <button type="button" data-action="snooze" data-id="${escapeHtml(task.id)}"
            class="flex-1 sm:flex-none min-h-[44px] px-3.5 py-2 rounded-xl ${isNagging ? 'bg-vox-gold text-vox-bg font-black' : 'bg-vox-surface hover:bg-vox-border border border-vox-border text-vox-cream font-bold'} text-sm flex items-center justify-center gap-1.5 active:scale-95 transition">
            <span>⏰</span>
            <span>أجّله نص ساعة</span>
          </button>

          <!-- Quick Partial Payment Button (if remaining > 0) -->
          ${remaining > 0 ? `
            <button type="button" data-action="pay" data-id="${escapeHtml(task.id)}"
              class="min-h-[44px] px-3.5 py-2 rounded-xl bg-vox-gold/15 hover:bg-vox-gold/25 border border-vox-gold/45 text-vox-gold font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1 active:scale-95 transition">
              <span>💵</span>
              <span>سجّل دفعة</span>
            </button>
          ` : ''}

          <!-- One-Tap WhatsApp Button -->
          ${waUrl ? `
            <a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer"
              class="min-h-[44px] px-3.5 py-2 rounded-xl bg-vox-whatsapp hover:brightness-110 text-vox-bg font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 active:scale-95 transition shadow-md">
              <svg class="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20.52 3.48A11.86 11.86 0 0 0 12.05 0C5.5 0 .16 5.33.16 11.9c0 2.1.55 4.15 1.6 5.95L0 24l6.33-1.66a11.87 11.87 0 0 0 5.71 1.46h.01c6.55 0 11.9-5.34 11.9-11.9 0-3.18-1.24-6.17-3.43-8.42zM12.05 21.8h-.01a9.86 9.86 0 0 1-5.03-1.38l-.36-.21-3.76.99 1-3.66-.24-.38a9.84 9.84 0 0 1-1.51-5.26c0-5.45 4.44-9.89 9.91-9.89 2.65 0 5.13 1.03 7 2.9a9.83 9.83 0 0 1 2.9 7c0 5.45-4.44 9.89-9.9 9.89zm5.42-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.08-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35z"/>
              </svg>
              <span>${waLabel}</span>
            </a>
          ` : ''}

          <!-- Quick Drive / Project Folder Link -->
          ${safeLink ? `
            <a href="${escapeHtml(safeLink)}" target="_blank" rel="noopener noreferrer"
              class="min-h-[44px] px-3.5 py-2 rounded-xl bg-vox-bg/80 hover:bg-vox-bg border border-vox-border hover:border-vox-orange text-vox-cream font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition">
              <span>📁</span>
              <span>فتح الملفات</span>
            </a>
          ` : ''}
        </div>
      ` : ''}
    </article>
  `;
}

function renderEmptyState(tab) {
  const copy = {
    today: {
      icon: '🎉',
      title: 'مفيش مهام تانية النهارده!',
      sub: 'يا إما إنت أسطورة وخلصت كله، يا إما لسه ماضفتش مهام النهارده بالمايك 🎤'
    },
    overdue: {
      icon: '🔥',
      title: 'مفيش ولا مهمة متأخرة!',
      sub: 'الزّنّان مبسوط منك النهارده.. استمر على النظام ده!'
    },
    money: {
      icon: '💎',
      title: 'مفيش فلوس متأخرة بره!',
      sub: 'كل الحسابات مقفولة أو لسه مفيش مبالغ متبقية على العملاء.'
    }
  }[tab];

  return `
    <div class="rounded-2xl bg-vox-surface/80 border border-dashed border-vox-border p-8 text-center">
      <div class="text-4xl mb-2">${copy.icon}</div>
      <h3 class="text-base sm:text-lg font-black text-vox-cream">${copy.title}</h3>
      <p class="text-xs sm:text-sm text-vox-muted mt-1 max-w-md mx-auto">${copy.sub}</p>
    </div>
  `;
}

function renderAll() {
  const { todayTasks, overdueTasks, moneyTasks, upcomingTasks, completed } = computeCategories();
  const stats = computeSummaryStats();

  // Top Summary Bar
  document.getElementById('totalPendingMoney').textContent = formatMoney(stats.totalPendingMoney);
  document.getElementById('todayCount').textContent = stats.todayCount;
  document.getElementById('overdueCount').textContent = stats.overdueCount;

  // Tab Badges
  document.getElementById('badge-today').textContent = todayTasks.length;
  document.getElementById('badge-overdue').textContent = overdueTasks.length;
  document.getElementById('badge-money').textContent = moneyTasks.length;

  // Active Tab Styling
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const tab = btn.dataset.tab;
    const isActive = tab === state.activeTab;
    btn.classList.remove(
      'bg-vox-orange',
      'bg-red-600',
      'bg-vox-gold',
      'text-vox-bg',
      'text-white',
      'text-vox-muted',
      'hover:bg-vox-card',
      'shadow-lg'
    );
    if (isActive) {
      if (tab === 'today') btn.classList.add('bg-vox-orange', 'text-vox-bg', 'shadow-lg');
      else if (tab === 'overdue') btn.classList.add('bg-red-600', 'text-white', 'shadow-lg');
      else btn.classList.add('bg-vox-gold', 'text-vox-bg', 'shadow-lg');
    } else {
      btn.classList.add('text-vox-muted', 'hover:bg-vox-card');
    }
  });

  // Main Tasks Container
  const container = document.getElementById('tasksContainer');
  const activeList =
    state.activeTab === 'today'
      ? todayTasks
      : state.activeTab === 'overdue'
        ? overdueTasks
        : moneyTasks;

  if (activeList.length === 0) {
    container.innerHTML = renderEmptyState(state.activeTab);
  } else {
    container.innerHTML = activeList.map((task) => renderTaskCard(task, state.activeTab)).join('');
  }

  // Upcoming Section (show under Today tab when there are future tasks)
  const upcomingSection = document.getElementById('upcomingSection');
  const upcomingContainer = document.getElementById('upcomingContainer');
  document.getElementById('upcomingCount').textContent = upcomingTasks.length;
  if (state.activeTab === 'today' && upcomingTasks.length > 0) {
    upcomingSection.classList.remove('hidden');
    upcomingContainer.innerHTML = upcomingTasks.map((t) => renderTaskCard(t, 'today')).join('');
  } else {
    upcomingSection.classList.add('hidden');
  }

  // Completed Section
  const completedSection = document.getElementById('completedSection');
  const completedContainer = document.getElementById('completedContainer');
  document.getElementById('completedCount').textContent = completed.length;
  if (completed.length > 0) {
    completedSection.classList.remove('hidden');
    completedContainer.innerHTML = completed.slice(0, 15).map((t) => renderTaskCard(t, 'completed')).join('');
  } else {
    completedSection.classList.add('hidden');
  }

  updateFocusModeUI();
  updateHeaderNagIndicator();
  updateSettingsStatusBadges();
}

function highlightTaskCard(taskId) {
  const card = document.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('ring-4', 'ring-vox-orange');
    setTimeout(() => card.classList.remove('ring-4', 'ring-vox-orange'), 2200);
  }
}

// --------------------------------------------------------------------------
// 13. MODALS & FORMS (ADD / EDIT TASK + QUICK PAYMENT + SETTINGS)
// --------------------------------------------------------------------------
function setModalTypeSelection(typeVal) {
  document.getElementById('taskTypeInput').value = typeVal;
  document.querySelectorAll('.type-opt-btn').forEach((btn) => {
    const active = btn.dataset.typeOption === typeVal;
    btn.className = active
      ? 'type-opt-btn min-h-[44px] rounded-xl border-2 border-vox-orange bg-vox-orange/20 text-vox-cream text-sm font-black transition'
      : 'type-opt-btn min-h-[44px] rounded-xl border border-vox-border bg-vox-bg text-vox-muted hover:text-vox-cream text-sm font-bold transition';
  });
}

function setModalPrioritySelection(prioVal) {
  document.getElementById('taskPriorityInput').value = prioVal;
  const normalBtn = document.getElementById('prioNormalBtn');
  const urgentBtn = document.getElementById('prioUrgentBtn');

  if (prioVal === 'urgent') {
    urgentBtn.className = 'min-h-[46px] rounded-xl border-2 border-vox-orange bg-vox-orange text-vox-bg font-black text-sm transition';
    normalBtn.className = 'min-h-[46px] rounded-xl border border-vox-border bg-vox-bg text-vox-muted font-bold text-sm transition';
  } else {
    normalBtn.className = 'min-h-[46px] rounded-xl border-2 border-vox-cream/70 bg-vox-card text-vox-cream font-black text-sm transition';
    urgentBtn.className = 'min-h-[46px] rounded-xl border border-vox-border bg-vox-bg text-vox-muted font-bold text-sm transition';
  }
}

function updateFormRemainingPreview() {
  const total = Math.max(0, Number(document.getElementById('taskTotalInput').value) || 0);
  const paid = Math.max(0, Number(document.getElementById('taskPaidInput').value) || 0);
  const rem = Math.max(0, total - paid);
  document.getElementById('formRemainingPreview').textContent = `المتبقي: ${formatMoney(rem)} جنيه`;
}

function openTaskModal(editTask = null, prefill = null) {
  const modal = document.getElementById('taskModal');
  const titleHeading = document.getElementById('modalTitle');
  const form = document.getElementById('taskForm');
  form.reset();

  if (editTask) {
    titleHeading.textContent = 'تعديل المهمة ✏️';
    document.getElementById('taskIdInput').value = editTask.id;
    document.getElementById('taskTitleInput').value = editTask.title || '';
    document.getElementById('taskClientInput').value = editTask.clientName || '';
    document.getElementById('taskPhoneInput').value = editTask.clientPhone || '';
    document.getElementById('taskDueInput').value = toDatetimeLocalValue(editTask.dueAt || Date.now());
    document.getElementById('taskTotalInput').value = editTask.total || '';
    document.getElementById('taskPaidInput').value = editTask.paid || '';
    document.getElementById('taskLinkInput').value = editTask.link || '';
    setModalTypeSelection(editTask.type || 'مونتاج');
    setModalPrioritySelection(editTask.priority || 'normal');
  } else {
    titleHeading.textContent = 'إضافة مهمة جديدة ⚡';
    document.getElementById('taskIdInput').value = '';
    const data = prefill || {};
    const defaultDue = data.dueAt || Date.now() + 60 * 60 * 1000;
    document.getElementById('taskTitleInput').value = data.title || '';
    document.getElementById('taskClientInput').value = data.clientName || '';
    document.getElementById('taskPhoneInput').value = data.clientPhone || '';
    document.getElementById('taskDueInput').value = toDatetimeLocalValue(defaultDue);
    document.getElementById('taskTotalInput').value = data.total ? data.total : '';
    document.getElementById('taskPaidInput').value = data.paid ? data.paid : '';
    document.getElementById('taskLinkInput').value = data.link || '';
    setModalTypeSelection(data.type || 'مونتاج');
    setModalPrioritySelection(data.priority || 'normal');
  }

  updateFormRemainingPreview();
  modal.classList.remove('hidden');
  setTimeout(() => document.getElementById('taskTitleInput').focus(), 60);
}

function closeTaskModal() {
  document.getElementById('taskModal').classList.add('hidden');
}

function openPaymentModal(taskId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;

  const remaining = getRemaining(task);
  document.getElementById('paymentTaskId').value = task.id;
  document.getElementById('paymentTaskTitle').textContent = task.title;
  document.getElementById('payModalTotal').textContent = `${formatMoney(task.total)} جنيه`;
  document.getElementById('payModalPaid').textContent = `${formatMoney(task.paid)} جنيه`;
  document.getElementById('payModalRemaining').textContent = `${formatMoney(remaining)} جنيه`;

  const amountInput = document.getElementById('paymentAddAmount');
  amountInput.value = remaining;
  amountInput.max = remaining;

  document.getElementById('paymentModal').classList.remove('hidden');
  setTimeout(() => amountInput.focus(), 60);
}

function closePaymentModal() {
  document.getElementById('paymentModal').classList.add('hidden');
}

// --------------------------------------------------------------------------
// 14. TOAST NOTIFICATIONS
// --------------------------------------------------------------------------
function showToast(message, variant = 'info') {
  const stack = document.getElementById('toastContainer');
  if (!stack) return;

  const styles = {
    info: 'bg-vox-card border-vox-border text-vox-cream',
    success: 'bg-emerald-950/95 border-emerald-500 text-emerald-100',
    gold: 'bg-amber-950/95 border-vox-gold text-amber-100',
    warn: 'bg-orange-950/95 border-vox-orange text-orange-100',
    error: 'bg-red-950/95 border-red-500 text-red-100'
  }[variant] || 'bg-vox-card border-vox-border text-vox-cream';

  const el = document.createElement('div');
  el.className = `pointer-events-auto rounded-2xl border px-4 py-3 text-xs sm:text-sm font-bold shadow-2xl transition-all duration-300 ${styles}`;
  el.textContent = message;
  stack.appendChild(el);

  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-8px)';
    setTimeout(() => el.remove(), 300);
  }, 4500);
}

// --------------------------------------------------------------------------
// 15. EVENT BINDINGS & INITIALIZATION
// --------------------------------------------------------------------------
function bindEvents() {
  // Unlock Web Audio silently on first user interaction
  document.addEventListener('pointerdown', () => ensureAudioContext(), { once: true });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      renderAll();
    });
  });

  // Top summary quick jump shortcuts
  document.getElementById('moneySummaryCard').addEventListener('click', () => {
    state.activeTab = 'money';
    renderAll();
  });
  document.getElementById('counterTodayBtn').addEventListener('click', () => {
    state.activeTab = 'today';
    renderAll();
  });
  document.getElementById('counterOverdueBtn').addEventListener('click', () => {
    state.activeTab = 'overdue';
    renderAll();
  });

  // Focus Mode Toggle ("أنا في مونتاج (ساعة)")
  document.getElementById('focusModeBtn').addEventListener('click', () => {
    if (isFocusModeActive()) {
      state.focusUntil = 0;
      localStorage.removeItem(STORAGE_KEYS.FOCUS_UNTIL);
      showToast('تم إيقاف وضع المونتاج — الزّنّان رجع شغال بكامل طاقته! 🔔', 'info');
    } else {
      state.focusUntil = Date.now() + 60 * 60 * 1000;
      localStorage.setItem(STORAGE_KEYS.FOCUS_UNTIL, String(state.focusUntil));
      showToast('تم تفعيل «أنا في مونتاج» لمدة ساعة 🎧 — المستعجل فقط هو اللي هيزن عليك.', 'gold');
    }
    updateFocusModeUI();
    renderAll();
  });

  // Test Notification & Sound Button
  document.getElementById('testNotifBtn').addEventListener('click', async () => {
    ensureAudioContext();
    playAlertSound(2);
    const perm = await requestNotificationPermission();
    if (perm === 'granted') {
      await sendSystemNotification(
        '🔔 تجربة الزّنّان — VOX Media',
        'الصوت والإشعارات شغالين 100%! مش هسيبك تنسى تسليم أو فلوس تاني 😎',
        { tag: 'zannan-test', requireInteraction: false }
      );
      showToast('تم تفعيل الإشعارات والصوت بنجاح! 🔔', 'success');
    } else if (perm === 'denied') {
      showToast('الإشعارات محظورة من المتصفح، لكن الصوت والتنبيهات داخل التطبيق شغالين!', 'warn');
    } else {
      showToast('الصوت شغال! اسمح بالإشعارات عشان الزّنّ يوصلك حتى والتطبيق في الخلفية.', 'info');
    }
  });

  // Dismiss Morning Summary Banner
  document.getElementById('dismissMorningBtn').addEventListener('click', () => {
    localStorage.setItem(STORAGE_KEYS.MORNING_DISMISSED, getTodayDateKey());
    document.getElementById('morningBanner').classList.add('hidden');
  });

  // Active Alert Banner buttons
  document.getElementById('alertDoneBtn').addEventListener('click', () => {
    if (state.activeBannerTaskId) completeTask(state.activeBannerTaskId);
  });
  document.getElementById('alertSnoozeBtn').addEventListener('click', () => {
    if (state.activeBannerTaskId) snoozeTask(state.activeBannerTaskId, 30);
  });
  document.getElementById('alertDismissBtn').addEventListener('click', hideInAppAlertBanner);

  // One-Tap Quick Templates
  document.querySelectorAll('.quick-template-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const templateType = btn.dataset.template;
      const prefixes = {
        'مونتاج': 'مونتاج ',
        'تعديل': 'تعديل ',
        'تسليم': 'تسليم ',
        'تحصيل فلوس': 'تحصيل باقي حساب: '
      };
      openTaskModal(null, {
        type: templateType,
        title: prefixes[templateType] || ''
      });
    });
  });

  // Voice Buttons
  document.getElementById('fabMicBtn').addEventListener('click', startVoiceDictation);
  document.getElementById('inlineVoiceBtn').addEventListener('click', startVoiceDictation);
  document.getElementById('modalVoiceFillBtn').addEventListener('click', () => {
    closeTaskModal();
    startVoiceDictation();
  });
  document.getElementById('voiceStopBtn').addEventListener('click', () => stopVoiceDictation(true));
  document.getElementById('voiceCancelBtn').addEventListener('click', () => stopVoiceDictation(false));

  // Add Task FAB & Modal Controls
  document.getElementById('fabAddBtn').addEventListener('click', () => openTaskModal());
  document.getElementById('closeTaskModalBtn').addEventListener('click', closeTaskModal);
  document.getElementById('cancelTaskModalBtn').addEventListener('click', closeTaskModal);
  document.getElementById('taskModal').addEventListener('click', (e) => {
    if (e.target.id === 'taskModal') closeTaskModal();
  });

  // Modal Type & Priority Selectors
  document.querySelectorAll('.type-opt-btn').forEach((btn) => {
    btn.addEventListener('click', () => setModalTypeSelection(btn.dataset.typeOption));
  });
  document.getElementById('prioNormalBtn').addEventListener('click', () => setModalPrioritySelection('normal'));
  document.getElementById('prioUrgentBtn').addEventListener('click', () => setModalPrioritySelection('urgent'));

  // Quick Time Chips inside Modal
  document.querySelectorAll('.quick-time-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.quickTime;
      const target = new Date();
      if (mode === '30m') target.setMinutes(target.getMinutes() + 30);
      else if (mode === '1h') target.setHours(target.getHours() + 1);
      else if (mode === 'tonight') target.setHours(20, 0, 0, 0);
      else if (mode === 'tomorrow') {
        target.setDate(target.getDate() + 1);
        target.setHours(14, 0, 0, 0);
      }
      document.getElementById('taskDueInput').value = toDatetimeLocalValue(target.getTime());
    });
  });

  // Live Remaining Calculation in Form
  document.getElementById('taskTotalInput').addEventListener('input', updateFormRemainingPreview);
  document.getElementById('taskPaidInput').addEventListener('input', updateFormRemainingPreview);

  // Task Form Submit
  document.getElementById('taskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('taskIdInput').value;
    const title = document.getElementById('taskTitleInput').value.trim();
    const type = document.getElementById('taskTypeInput').value;
    const clientName = document.getElementById('taskClientInput').value.trim();
    const clientPhone = document.getElementById('taskPhoneInput').value.trim();
    const dueVal = document.getElementById('taskDueInput').value;
    const priority = document.getElementById('taskPriorityInput').value;
    const total = Math.max(0, Number(document.getElementById('taskTotalInput').value) || 0);
    const paid = Math.max(0, Number(document.getElementById('taskPaidInput').value) || 0);
    const link = document.getElementById('taskLinkInput').value.trim();

    if (!title) {
      showToast('من فضلك اكتب عنوان المهمة.', 'warn');
      return;
    }

    const dueAt = dueVal ? new Date(dueVal).getTime() : Date.now() + 60 * 60 * 1000;
    const existing = id ? state.tasks.find((t) => t.id === id) : null;

    const taskObj = {
      id: existing ? existing.id : generateId(),
      title,
      type,
      clientName,
      clientPhone,
      dueAt,
      priority,
      total,
      paid: Math.min(paid, total > 0 ? total : paid),
      link,
      status: existing ? existing.status : 'active',
      financialTransferred: existing ? Boolean(existing.financialTransferred) : false,
      createdAt: existing ? existing.createdAt : Date.now()
    };

    await persistUpsertTask(taskObj);
    closeTaskModal();
    showToast(existing ? 'تم تعديل المهمة ✅' : 'تمت إضافة المهمة للزّنّان ⚡', 'success');
    checkMorningSummaryTrigger();
  });

  // Delegated Task Card Actions (Done, Snooze, Pay, Edit, Delete, Reopen)
  const handleCardClick = (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    if (!id) return;

    if (action === 'done') completeTask(id);
    else if (action === 'snooze') snoozeTask(id, 30);
    else if (action === 'pay') openPaymentModal(id);
    else if (action === 'edit') {
      const task = state.tasks.find((t) => t.id === id);
      if (task) openTaskModal(task);
    } else if (action === 'delete') deleteTask(id);
    else if (action === 'reopen') reopenTask(id);
  };

  document.getElementById('tasksContainer').addEventListener('click', handleCardClick);
  document.getElementById('upcomingContainer').addEventListener('click', handleCardClick);
  document.getElementById('completedContainer').addEventListener('click', handleCardClick);

  // Payment Modal Handlers
  document.getElementById('closePaymentModalBtn').addEventListener('click', closePaymentModal);
  document.getElementById('paymentModal').addEventListener('click', (e) => {
    if (e.target.id === 'paymentModal') closePaymentModal();
  });
  document.getElementById('payFullQuickBtn').addEventListener('click', () => {
    const taskId = document.getElementById('paymentTaskId').value;
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    document.getElementById('paymentAddAmount').value = getRemaining(task);
    document.getElementById('paymentForm').requestSubmit();
  });
  document.getElementById('paymentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const taskId = document.getElementById('paymentTaskId').value;
    const addAmount = Math.max(0, Number(document.getElementById('paymentAddAmount').value) || 0);
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task || addAmount <= 0) return;

    const newPaid = Math.min(Number(task.total) || 0, (Number(task.paid) || 0) + addAmount);
    const newRemaining = Math.max(0, (Number(task.total) || 0) - newPaid);

    const updated = {
      ...task,
      paid: newPaid,
      status: task.type === 'تحصيل فلوس' && newRemaining === 0 ? 'completed' : task.status,
      completedAt: task.type === 'تحصيل فلوس' && newRemaining === 0 ? Date.now() : task.completedAt || null
    };
    await persistUpsertTask(updated);
    closePaymentModal();

    if (newRemaining === 0) {
      showToast(`عاش! تم تحصيل الباقي بالكامل وتقفيل الحساب 🎉`, 'success');
    } else {
      showToast(`تم تسجيل ${formatMoney(addAmount)} جنيه — المتبقي الآن ${formatMoney(newRemaining)} جنيه 💰`, 'gold');
    }
  });

  // Settings Modal Handlers
  const settingsModal = document.getElementById('settingsModal');
  document.getElementById('settingsBtn').addEventListener('click', () => {
    updateSettingsStatusBadges();
    settingsModal.classList.remove('hidden');
  });
  document.getElementById('closeSettingsModalBtn').addEventListener('click', () => {
    settingsModal.classList.add('hidden');
  });
  settingsModal.addEventListener('click', (e) => {
    if (e.target.id === 'settingsModal') settingsModal.classList.add('hidden');
  });

  document.getElementById('triggerStage3TestBtn').addEventListener('click', () => {
    settingsModal.classList.add('hidden');
    const overdue = state.tasks.find((t) => t.status !== 'completed' && t.dueAt < Date.now()) || state.tasks[0];
    if (!overdue) {
      showToast('مفيش مهام حالياً لتجربة الزّنّ.', 'warn');
      return;
    }
    ensureAudioContext();
    playAlertSound(3);
    showInAppAlertBanner(overdue, 3);
    sendSystemNotification(
      '🚨 تجربة وضع الزّنّ (Stage 3) — الزّنّان',
      `لسه مخلصتش "${overdue.title}"! خلصها أو أجّلها نص ساعة.`,
      {
        tag: 'zannan-stage3-demo',
        taskId: overdue.id,
        requireInteraction: true,
        actions: [
          { action: 'done', title: '✅ خلصت' },
          { action: 'snooze', title: '⏰ أجّله نص ساعة' }
        ]
      }
    );
  });

  document.getElementById('showMorningAgainBtn').addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEYS.MORNING_DISMISSED);
    checkMorningSummaryTrigger();
    settingsModal.classList.add('hidden');
  });

  document.getElementById('resetDemoDataBtn').addEventListener('click', () => {
    if (!confirm('إعادة تحميل المهام التجريبية الخاصة بـ VOX Media؟')) return;
    localStorage.removeItem(STORAGE_KEYS.NAG_LOG);
    localStorage.removeItem(STORAGE_KEYS.MORNING_DISMISSED);
    state.tasks = createSampleTasks();
    saveLocalTasks(state.tasks);
    hideInAppAlertBanner();
    settingsModal.classList.add('hidden');
    renderAll();
    checkMorningSummaryTrigger();
    showToast('تم تحميل المهام التجريبية بنجاح ↺', 'success');
  });

  // PWA Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    const installBtn = document.getElementById('installPwaBtn');
    if (installBtn) {
      installBtn.classList.remove('hidden');
      installBtn.classList.add('flex');
    }
  });

  document.getElementById('installPwaBtn').addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const { outcome } = await state.deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('تم تثبيت الزّنّان على جهازك! 🎉', 'success');
    }
    state.deferredInstallPrompt = null;
    document.getElementById('installPwaBtn').classList.add('hidden');
  });
}

function handleLaunchQueryParams() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab === 'today' || tab === 'overdue' || tab === 'money') {
    state.activeTab = tab;
    renderAll();
  }
  const focusTask = params.get('focusTask');
  const notifAction = params.get('notifAction');
  if (focusTask) {
    if (notifAction === 'done') completeTask(focusTask);
    else if (notifAction === 'snooze') snoozeTask(focusTask, 30);
    else setTimeout(() => highlightTaskCard(focusTask), 350);
  }
  if (params.get('action') === 'voice') {
    setTimeout(() => startVoiceDictation(), 400);
  }
}

// --------------------------------------------------------------------------
// 16. BOOTSTRAP
// --------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  registerServiceWorker();
  initDataLayer();
  checkMorningSummaryTrigger();
  handleLaunchQueryParams();

  // Live 1-second timer for Focus Mode countdown
  setInterval(() => {
    if (state.focusUntil > 0) {
      updateFocusModeUI();
    }
  }, 1000);

  // Check nagging engine & refresh live countdowns every 30 seconds
  setTimeout(() => checkNaggingEngine(false), 2500);
  setInterval(() => checkNaggingEngine(false), 30 * 1000);
});
