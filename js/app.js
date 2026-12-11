/* ==========================================================================
   سَكِينَة (Sakeenah) — Interactive Application Logic
   Pure Vanilla JS | Offline-first | LocalStorage Persistence
   ========================================================================== */

(function () {
  'use strict';

  const DATA = window.SAKEENAH_DATA;
  const STORAGE_KEY = 'sakeenah_luxury_state_v2';

  const DEFAULT_STATE = {
    onboarded: false,
    settings: {
      theme: 'system', // system | light | dark
      fontScale: 1,
      highContrast: false,
      reducedMotion: false,
      vibrate: true,
      silent: false,
      reminders: {
        morning: { enabled: true, time: '06:00' },
        evening: { enabled: true, time: '17:00' },
        sleep: { enabled: true, time: '22:00' },
        prayer: { enabled: false, time: '13:00' }
      }
    },
    wirdHistory: {}, // { 'YYYY-MM-DD': ['morning', 'evening'] }
    lastOpened: null, // { type: 'chapter', id: 'morning', title: 'أذكار الصباح' }
    favorites: [], // [{ key, type, title, text, source }]
    collections: [
      { id: 'col_morning', name: 'أدعيتي في الصباح', items: [] }
    ],
    recent: [], // [{ key, type, title, snippet, refId }]
    tasbih: {
      dhikrId: 't1',
      mode: 'recommended', // recommended | custom | free
      customTarget: 100,
      count: 0,
      todayDate: '',
      todayTotal: 0
    }
  };

  let state = loadState();
  let currentTab = 'home';
  let navStack = [];
  let onboardingIndex = 0;

  // Reader transient state
  let readerState = {
    chapterId: 'morning',
    itemIndex: 0,
    remaining: 1,
    quietMode: false
  };

  // Library sub-tab
  let librarySubTab = 'favorites';

  /* ================= HELPERS ================= */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_STATE),
        ...parsed,
        settings: { ...structuredClone(DEFAULT_STATE.settings), ...(parsed.settings || {}) },
        tasbih: { ...structuredClone(DEFAULT_STATE.tasbih), ...(parsed.tasbih || {}) }
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch { /* ignore quota errors */ }
  }

  function todayKey(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  }

  function toArabicDigits(num) {
    return String(num).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
  }

  function normalizeArabic(str) {
    return (str || '')
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .trim()
      .toLowerCase();
  }

  function haptic(ms = 18) {
    if (state.settings.vibrate && !state.settings.silent && navigator.vibrate) {
      navigator.vibrate(ms);
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function applySettings() {
    const html = document.documentElement;
    const prefDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = state.settings.theme === 'system' ? (prefDark ? 'dark' : 'light') : state.settings.theme;
    html.setAttribute('data-theme', theme);
    html.setAttribute('data-contrast', state.settings.highContrast ? 'high' : 'normal');
    html.setAttribute('data-reduced-motion', state.settings.reducedMotion ? 'true' : 'false');
    html.style.setProperty('--font-scale', String(state.settings.fontScale || 1));
  }

  function getTodayWird() {
    const k = todayKey();
    if (!Array.isArray(state.wirdHistory[k])) state.wirdHistory[k] = [];
    return state.wirdHistory[k];
  }

  function markWirdDone(chapterId) {
    if (!['morning', 'evening', 'sleep', 'prayer'].includes(chapterId)) return;
    const list = getTodayWird();
    if (!list.includes(chapterId)) {
      list.push(chapterId);
      saveState();
    }
  }

  function pushRecent(entry) {
    state.recent = [entry, ...state.recent.filter((r) => r.key !== entry.key)].slice(0, 15);
    saveState();
  }

  function isFavorite(key) {
    return state.favorites.some((f) => f.key === key);
  }

  function toggleFavorite(item) {
    if (isFavorite(item.key)) {
      state.favorites = state.favorites.filter((f) => f.key !== item.key);
      showToast('تمت الإزالة من المفضلة');
    } else {
      state.favorites.unshift(item);
      showToast('تم الحفظ في المفضلة ♡');
    }
    saveState();
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast('تم نسخ النص بنجاح'));
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('تم نسخ النص بنجاح');
    }
  }

  function shareText(title, text) {
    if (navigator.share) {
      navigator.share({ title, text }).catch(() => {});
    } else {
      copyText(`${title}\n\n${text}\n— عبر تطبيق سَكِينَة`);
    }
  }

  /* ================= LUXURY SHAREABLE CARD PNG GENERATOR ================= */
  function generateDhikrCardPNG(title, text, source) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');

    // Midnight to Emerald background
    const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
    grad.addColorStop(0, '#0A1628');
    grad.addColorStop(1, '#0B3B36');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1350);

    // Gold border frame
    ctx.strokeStyle = '#C59B49';
    ctx.lineWidth = 4;
    ctx.strokeRect(56, 56, 968, 1238);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(72, 72, 936, 1206);

    // Brand header
    ctx.fillStyle = '#E6C983';
    ctx.textAlign = 'center';
    ctx.font = 'bold 52px Amiri, serif';
    ctx.fillText('سَكِينَة', 540, 175);

    ctx.fillStyle = 'rgba(230, 201, 131, 0.8)';
    ctx.font = '28px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(title, 540, 232);

    // Wrap Arabic text
    ctx.fillStyle = '#FFFDF9';
    ctx.font = '46px Amiri, serif';
    const words = text.split(' ');
    const lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > 820) {
        lines.push(line);
        line = w;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);

    const startY = Math.max(380, 675 - (lines.length * 76) / 2);
    lines.forEach((l, i) => {
      ctx.fillText(l, 540, startY + i * 78);
    });

    // Source footer
    ctx.fillStyle = '#C59B49';
    ctx.font = '28px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(source || 'تطبيق سَكِينَة — رفيق قلبك في كل حين', 540, 1205);

    const link = document.createElement('a');
    link.download = 'sakeenah-card.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('تم تحميل البطاقة المصممة كصورة ✦');
  }

  /* ================= MODAL HELPERS ================= */
  function openModal(html) {
    const backdrop = document.getElementById('modal-backdrop');
    const sheet = document.getElementById('modal-sheet');
    sheet.innerHTML = html;
    backdrop.classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
  }

  function openAddToCollectionModal(item) {
    const rows = state.collections.map((col) => `
      <button class="luxury-card list-row-card clickable full-width" data-add-col="${col.id}" style="width:100%;text-align:right;">
        <div>
          <div style="font-weight:700">${col.name}</div>
          <div style="font-size:0.78rem;color:var(--muted)">${toArabicDigits(col.items.length)} عناصر</div>
        </div>
        <span class="badge-gold">+</span>
      </button>
    `).join('');

    openModal(`
      <h3 style="margin:0 0 14px;color:var(--emerald);font-family:var(--font-serif);font-size:1.45rem;">إضافة إلى مجموعة</h3>
      <div class="list-stack" style="margin-bottom:14px;">${rows}</div>
      <button class="btn-secondary-luxury" style="width:100%" id="modal-close-btn">إغلاق</button>
    `);

    document.getElementById('modal-close-btn').onclick = closeModal;
    document.querySelectorAll('[data-add-col]').forEach((btn) => {
      btn.onclick = () => {
        const col = state.collections.find((c) => c.id === btn.dataset.addCol);
        if (col && !col.items.some((x) => x.key === item.key)) {
          col.items.unshift(item);
          saveState();
          showToast(`أُضيف إلى «${col.name}»`);
        } else {
          showToast('موجود بالفعل في هذه المجموعة');
        }
        closeModal();
      };
    });
  }

  /* ================= NAVIGATION ================= */
  function setBottomNavVisible(visible) {
    document.getElementById('bottom-nav').classList.toggle('hidden', !visible);
  }

  function updateBottomNavActive(tab) {
    document.querySelectorAll('#bottom-nav .nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
  }

  function switchTab(tab) {
    currentTab = tab;
    navStack = [];
    updateBottomNavActive(tab);
    setBottomNavVisible(true);
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (tab === 'home') renderHome();
    else if (tab === 'adhkar') renderAdhkarList();
    else if (tab === 'tumaninah') renderTumaninah();
    else if (tab === 'tasbih') renderTasbih();
    else if (tab === 'library') renderLibrary();
  }

  function pushView(fn) {
    navStack.push(fn);
    setBottomNavVisible(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
    fn();
  }

  function goBack() {
    navStack.pop();
    if (navStack.length > 0) {
      navStack[navStack.length - 1]();
    } else {
      switchTab(currentTab);
    }
  }

  /* ================= 1. HOME TAB ================= */
  function renderHome() {
    const now = new Date();
    const hour = now.getHours();
    const greeting = hour < 12 ? 'صباح الخير والطمأنينة' : (hour < 18 ? 'طاب يومك بالسكينة' : 'مساء الخير والطمأنينة');

    let gregDate = '';
    let hijriDate = '';
    try {
      gregDate = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
      hijriDate = new Intl.DateTimeFormat('ar-SA-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(now);
    } catch {
      gregDate = now.toLocaleDateString('ar');
    }

    const doneCount = getTodayWird().length;
    const circ = 2 * Math.PI * 26;
    const offset = circ * (1 - doneCount / 4);

    // Deterministic daily selections
    const daySeed = now.getDate() + now.getMonth() * 31;
    const dailyDua = DATA.quranDuas[daySeed % DATA.quranDuas.length];
    const dailyDhikr = DATA.adhkarChapters[6].items[0]; // دعاء السجود

    const continueCard = state.lastOpened ? `
      <div class="section-header"><h2 class="section-title">✦ تابع ما بدأت</h2></div>
      <div class="luxury-card list-row-card clickable" id="home-continue-card">
        <div>
          <div style="font-weight:700">${state.lastOpened.title}</div>
          <div style="font-size:0.8rem;color:var(--muted)">اضغط لإكمال القراءة من حيث توقفت</div>
        </div>
        <span class="badge-gold">←</span>
      </div>
    ` : '';

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <header class="hero-header">
        <div class="hero-top-row">
          <div class="hero-brand-chip">
            <span class="hero-brand-name">سَكِينَة</span>
            <span class="hero-crescent">☽</span>
          </div>
          <div class="hero-actions">
            <button class="icon-btn-dark" id="home-search-btn" aria-label="بحث">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            </button>
            <button class="icon-btn-dark" id="home-settings-btn" aria-label="الإعدادات">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/></svg>
            </button>
          </div>
        </div>
        <h1 class="hero-greeting">${greeting}</h1>
        <p class="hero-dates"><span>${gregDate}</span>${hijriDate ? `<span>•</span><span>${hijriDate}</span>` : ''}</p>
      </header>

      <div class="page-body">
        ${continueCard}

        <!-- Wird Card -->
        <div class="luxury-card ornate wird-card clickable" id="home-wird-card" style="margin-top:${state.lastOpened ? '14px' : '0'}">
          <div>
            <div style="font-weight:700;font-size:1.05rem;color:var(--emerald);margin-bottom:4px;">وردك اليوم</div>
            <div style="font-size:0.83rem;color:var(--ink-secondary);">خطوة هادئة كل مرة، وما تيسّر منها فهو خير.</div>
          </div>
          <div class="wird-ring-wrap">
            <svg viewBox="0 0 64 64">
              <circle cx="32" cy="32" r="26" fill="none" stroke="var(--sand)" stroke-width="5"/>
              <circle cx="32" cy="32" r="26" fill="none" stroke="var(--gold)" stroke-width="5" stroke-linecap="round"
                stroke-dasharray="${circ}" stroke-dashoffset="${offset}"/>
            </svg>
            <div class="wird-ring-text">${toArabicDigits(doneCount)} من ٤</div>
          </div>
        </div>

        <!-- 2x2 Daily Adhkar -->
        <div class="section-header"><h2 class="section-title">◈ الأذكار اليومية</h2></div>
        <div class="grid-2x2">
          ${DATA.dailyChapters.map((c) => {
            const done = getTodayWird().includes(c.id);
            return `
              <div class="luxury-card quick-dhikr-card clickable" data-open-chapter="${c.id}">
                <div>
                  <div class="quick-dhikr-title">${c.title}</div>
                  <div class="quick-dhikr-sub">${done ? '✓ مُنجَز اليوم' : 'ابدأ الآن'}</div>
                </div>
                <div class="quick-dhikr-icon">${c.icon}</div>
              </div>
            `;
          }).join('')}
        </div>

        <!-- Dhikr of the Day -->
        <div class="section-header"><h2 class="section-title">✦ ذكر اليوم</h2></div>
        <div class="luxury-card ornate">
          <div class="arabic-script" style="text-align:center;">${dailyDhikr.text}</div>
          <div class="source-caption" style="text-align:center;">${dailyDhikr.source}</div>
        </div>

        <!-- Quran Dua of the Day -->
        <div class="section-header"><h2 class="section-title">۞ دعاء اليوم من القرآن</h2></div>
        <div class="luxury-card ornate clickable" id="home-daily-dua">
          <div class="quran-script" style="text-align:center;">${dailyDua.ayah}</div>
          <div class="source-caption" style="text-align:center;">${dailyDua.ref}</div>
        </div>

        <!-- Shortcuts -->
        <div class="section-header"><h2 class="section-title">❖ اختصارات</h2></div>
        <div class="shortcuts-row">
          <div class="luxury-card shortcut-card clickable" id="short-tasbih">
            <div class="shortcut-icon">◎</div>
            <div style="font-weight:700;font-size:0.86rem;">المسبحة</div>
          </div>
          <div class="luxury-card shortcut-card clickable" id="short-fav">
            <div class="shortcut-icon">♡</div>
            <div style="font-weight:700;font-size:0.86rem;">المفضلة</div>
          </div>
          <div class="luxury-card shortcut-card clickable" id="short-mushaf">
            <div class="shortcut-icon">۞</div>
            <div style="font-weight:700;font-size:0.86rem;">المصحف</div>
          </div>
        </div>

        <!-- What occupies your heart -->
        <div class="section-header">
          <h2 class="section-title">♥ ماذا يشغل قلبك؟</h2>
          <button class="section-link" id="home-all-topics" type="button">كل المواضيع ←</button>
        </div>
        <div class="pills-wrap">
          ${DATA.tumaninahTopics.slice(0, 8).map((t) => `
            <button class="topic-pill" data-open-topic="${t.id}" type="button">${t.title}</button>
          `).join('')}
        </div>
      </div>
    `;

    // Wire events
    document.getElementById('home-search-btn').onclick = () => pushView(renderGlobalSearch);
    document.getElementById('home-settings-btn').onclick = () => pushView(renderSettings);
    document.getElementById('home-wird-card').onclick = () => pushView(renderWirdLog);
    document.getElementById('home-daily-dua').onclick = () => pushView(() => renderDuaReader(dailyDua));
    document.getElementById('short-tasbih').onclick = () => switchTab('tasbih');
    document.getElementById('short-fav').onclick = () => { librarySubTab = 'favorites'; switchTab('library'); };
    document.getElementById('short-mushaf').onclick = () => pushView(renderMushafIndex);
    document.getElementById('home-all-topics').onclick = () => switchTab('tumaninah');

    if (state.lastOpened) {
      document.getElementById('home-continue-card').onclick = () => openChapterReader(state.lastOpened.id);
    }

    container.querySelectorAll('[data-open-chapter]').forEach((el) => {
      el.onclick = () => openChapterReader(el.dataset.openChapter);
    });
    container.querySelectorAll('[data-open-topic]').forEach((el) => {
      el.onclick = () => pushView(() => renderTopicDetail(el.dataset.openTopic));
    });
  }

  /* ================= 2. ADHKAR TAB & READER ================= */
  function renderAdhkarList(filter = '') {
    const q = normalizeArabic(filter);
    const chapters = DATA.adhkarChapters.filter((ch) => !q || normalizeArabic(ch.title).includes(q));
    const daily = chapters.filter((c) => c.category === 'daily');
    const hisn = chapters.filter((c) => c.category === 'hisn');

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <h1 class="page-title">الأذكار</h1>
        <button class="icon-btn-gold" id="adhkar-global-search" aria-label="بحث شامل">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </button>
      </div>
      <div class="page-body" style="padding-top:6px;">
        <div class="search-box">
          <span class="search-icon-pos">⌕</span>
          <input type="search" id="adhkar-filter-input" class="search-input" placeholder="ابحث في أبواب الأذكار" value="${filter}" />
        </div>

        ${daily.length ? `
          <div class="section-header" style="margin-top:8px;"><h2 class="section-title">◈ الأذكار اليومية</h2></div>
          <div class="list-stack">
            ${daily.map((ch) => `
              <div class="luxury-card list-row-card clickable" data-open-chapter="${ch.id}">
                <div>
                  <div style="font-weight:700;font-size:1rem;">${ch.title}</div>
                  <div style="font-size:0.78rem;color:var(--muted);">${toArabicDigits(ch.items.length)} أذكار</div>
                </div>
                <span class="badge-gold">${toArabicDigits(ch.items.length)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${hisn.length ? `
          <div class="section-header"><h2 class="section-title">❖ أبواب حصن المسلم</h2></div>
          <div class="list-stack">
            ${hisn.map((ch) => `
              <div class="luxury-card list-row-card clickable" data-open-chapter="${ch.id}">
                <div style="font-weight:600;">${ch.title}</div>
                <span class="badge-gold">${toArabicDigits(ch.items.length)}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('adhkar-global-search').onclick = () => pushView(renderGlobalSearch);
    const input = document.getElementById('adhkar-filter-input');
    input.oninput = (e) => {
      renderAdhkarList(e.target.value);
      const next = document.getElementById('adhkar-filter-input');
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    };
    container.querySelectorAll('[data-open-chapter]').forEach((el) => {
      el.onclick = () => openChapterReader(el.dataset.openChapter);
    });
  }

  function openChapterReader(chapterId) {
    const ch = DATA.adhkarChapters.find((c) => c.id === chapterId) || DATA.adhkarChapters[0];
    readerState = {
      chapterId: ch.id,
      itemIndex: 0,
      remaining: ch.items[0].count,
      quietMode: false
    };
    state.lastOpened = { type: 'chapter', id: ch.id, title: ch.title };
    pushRecent({ key: `ch_${ch.id}`, type: 'chapter', title: ch.title, snippet: ch.items[0].text.slice(0, 70) + '…', refId: ch.id });
    saveState();
    pushView(renderAdhkarReader);
  }

  function renderAdhkarReader() {
    const ch = DATA.adhkarChapters.find((c) => c.id === readerState.chapterId);
    const item = ch.items[readerState.itemIndex];
    const total = ch.items.length;
    const progressPct = ((readerState.itemIndex + 1) / total) * 100;
    const favKey = `dhikr_${item.id}`;
    const fav = isFavorite(favKey);

    const circ = 2 * Math.PI * 78;
    const ratio = item.count > 0 ? (item.count - readerState.remaining) / item.count : 1;
    const offset = circ * (1 - ratio);

    const container = document.getElementById('view-container');
    container.innerHTML = `
      ${readerState.quietMode ? `
        <div class="page-header" style="justify-content:center;">
          <button class="btn-secondary-luxury" id="exit-quiet-btn" type="button">إنهاء القراءة الهادئة</button>
        </div>
      ` : `
        <div class="page-header">
          <div class="page-header-title-wrap">
            <button class="icon-btn-gold" id="reader-back" aria-label="رجوع">→</button>
            <h1 class="page-title" style="font-size:1.35rem;">${ch.title}</h1>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="icon-btn-gold ${fav ? 'active' : ''}" id="reader-fav" aria-label="مفضلة">♡</button>
            <button class="icon-btn-gold" id="reader-quiet" aria-label="القراءة الهادئة" title="وضع القراءة الهادئة">i</button>
          </div>
        </div>
      `}

      <div class="page-body" style="padding-top:6px;">
        ${!readerState.quietMode ? `
          <div class="reader-progress-wrap">
            <div class="reader-progress-track">
              <div class="reader-progress-fill" style="width:${progressPct}%"></div>
            </div>
            <span style="font-size:0.82rem;font-weight:700;color:var(--gold-deep);">
              ${toArabicDigits(readerState.itemIndex + 1)} / ${toArabicDigits(total)}
            </span>
          </div>
        ` : ''}

        <div class="luxury-card ornate dhikr-reading-card">
          <div class="arabic-script">${item.text}</div>
          ${!readerState.quietMode ? `<div class="source-caption">المصدر: ${item.source}</div>` : ''}
        </div>

        <div class="counter-stage">
          <button class="jewel-counter-btn" id="dhikr-counter-btn" type="button" aria-label="عدّاد الذكر">
            <svg class="jewel-ring-svg" viewBox="0 0 174 174">
              <circle cx="87" cy="87" r="78" fill="none" stroke="var(--gold-border)" stroke-width="5"/>
              <circle cx="87" cy="87" r="78" fill="none" stroke="var(--gold)" stroke-width="6" stroke-linecap="round"
                stroke-dasharray="${circ}" stroke-dashoffset="${offset}"/>
            </svg>
            <div class="jewel-counter-inner">
              <div class="jewel-counter-num">${readerState.remaining > 0 ? toArabicDigits(readerState.remaining) : '✓'}</div>
              <div class="jewel-counter-label">${readerState.remaining > 0 ? 'اضغط عند الانتهاء' : 'أُتمّ بحمد الله'}</div>
            </div>
          </button>
        </div>

        ${!readerState.quietMode ? `
          <div class="reader-toolbar">
            <button class="tool-chip" id="t-copy"><span>❐</span>نسخ</button>
            <button class="tool-chip" id="t-share"><span>↗</span>مشاركة</button>
            <button class="tool-chip" id="t-card"><span>▣</span>بطاقة</button>
            <button class="tool-chip" id="t-dec"><span>أ−</span>تصغير</button>
            <button class="tool-chip" id="t-inc"><span>أ+</span>تكبير</button>
            <button class="tool-chip" id="t-col"><span>＋</span>مجموعة</button>
          </div>
        ` : ''}

        <div class="reader-nav-row">
          <button class="btn-secondary-luxury" id="dhikr-prev" ${readerState.itemIndex === 0 ? 'disabled' : ''}>السابق</button>
          <button class="btn-primary-luxury" id="dhikr-next">${readerState.itemIndex === total - 1 ? 'إتمام الورد ✓' : 'التالي'}</button>
        </div>
      </div>
    `;

    if (readerState.quietMode) {
      document.getElementById('exit-quiet-btn').onclick = () => { readerState.quietMode = false; renderAdhkarReader(); };
    } else {
      document.getElementById('reader-back').onclick = goBack;
      document.getElementById('reader-quiet').onclick = () => { readerState.quietMode = true; renderAdhkarReader(); };
      document.getElementById('reader-fav').onclick = () => {
        toggleFavorite({ key: favKey, type: 'dhikr', title: ch.title, text: item.text, source: item.source });
        renderAdhkarReader();
      };
      document.getElementById('t-copy').onclick = () => copyText(`${item.text}\n(${item.source})`);
      document.getElementById('t-share').onclick = () => shareText(ch.title, `${item.text}\n${item.source}`);
      document.getElementById('t-card').onclick = () => generateDhikrCardPNG(ch.title, item.text, item.source);
      document.getElementById('t-dec').onclick = () => {
        state.settings.fontScale = Math.max(0.85, Number((state.settings.fontScale - 0.08).toFixed(2)));
        applySettings(); saveState();
      };
      document.getElementById('t-inc').onclick = () => {
        state.settings.fontScale = Math.min(1.4, Number((state.settings.fontScale + 0.08).toFixed(2)));
        applySettings(); saveState();
      };
      document.getElementById('t-col').onclick = () => openAddToCollectionModal({ key: favKey, type: 'dhikr', title: ch.title, text: item.text, source: item.source });
    }

    document.getElementById('dhikr-counter-btn').onclick = () => {
      haptic(16);
      if (readerState.remaining > 1) {
        readerState.remaining -= 1;
        renderAdhkarReader();
      } else {
        readerState.remaining = 0;
        if (readerState.itemIndex < total - 1) {
          readerState.itemIndex += 1;
          readerState.remaining = ch.items[readerState.itemIndex].count;
          renderAdhkarReader();
        } else {
          markWirdDone(ch.id);
          showToast('تقبّل الله منك، أتممت هذا الباب ✦');
          renderAdhkarReader();
        }
      }
    };

    document.getElementById('dhikr-prev').onclick = () => {
      if (readerState.itemIndex > 0) {
        readerState.itemIndex -= 1;
        readerState.remaining = ch.items[readerState.itemIndex].count;
        renderAdhkarReader();
      }
    };

    document.getElementById('dhikr-next').onclick = () => {
      if (readerState.itemIndex < total - 1) {
        readerState.itemIndex += 1;
        readerState.remaining = ch.items[readerState.itemIndex].count;
        renderAdhkarReader();
      } else {
        markWirdDone(ch.id);
        showToast('تم إتمام الورد بحمد الله ✦');
        goBack();
      }
    };
  }

  /* ================= 3. TUMANINAH TAB ================= */
  function renderTumaninah() {
    const prophetsCount = DATA.quranDuas.filter((d) => d.topics.includes('prophets')).length;
    const allCount = DATA.quranDuas.length;

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <h1 class="page-title">طمأنينة</h1>
        <button class="icon-btn-gold" id="tum-search" aria-label="بحث">⌕</button>
      </div>
      <p class="page-subtitle">أدعية وأذكار مرتبة حسب ما في قلبك. اختر ما يناسبك.</p>

      <div class="page-body" style="padding-top:4px;">
        <div class="featured-dual-grid">
          <div class="emerald-featured-card" data-open-topic="prophets">
            <span class="ornament-star">۞</span>
            <h3>أدعية الأنبياء</h3>
            <span>${toArabicDigits(prophetsCount)} أدعية من القرآن</span>
          </div>
          <div class="emerald-featured-card" data-open-topic="all_quran">
            <span class="ornament-star">✦</span>
            <h3>كل أدعية القرآن</h3>
            <span>${toArabicDigits(allCount)} أدعية من القرآن</span>
          </div>
        </div>

        <div class="list-stack">
          ${DATA.tumaninahTopics.map((t) => {
            const c = DATA.quranDuas.filter((d) => d.topics.includes(t.id)).length;
            return `
              <div class="luxury-card list-row-card clickable" data-open-topic="${t.id}">
                <div style="display:flex;align-items:center;gap:12px;">
                  <div class="quick-dhikr-icon">${t.icon}</div>
                  <div>
                    <div style="font-weight:700;">${t.title}</div>
                    <div style="font-size:0.78rem;color:var(--muted);">${toArabicDigits(c)} أدعية قرآنية</div>
                  </div>
                </div>
                <span style="color:var(--gold-deep);">←</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    document.getElementById('tum-search').onclick = () => pushView(renderGlobalSearch);
    container.querySelectorAll('[data-open-topic]').forEach((el) => {
      el.onclick = () => pushView(() => renderTopicDetail(el.dataset.openTopic));
    });
  }

  function renderTopicDetail(topicId) {
    let title = 'أدعية من القرآن';
    if (topicId === 'prophets') title = 'أدعية الأنبياء';
    else if (topicId === 'all_quran') title = 'كل أدعية القرآن';
    else {
      const found = DATA.tumaninahTopics.find((t) => t.id === topicId);
      if (found) title = found.title;
    }

    const list = DATA.quranDuas.filter((d) => d.topics.includes(topicId));
    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <div class="page-header-title-wrap">
          <button class="icon-btn-gold" id="topic-back" aria-label="رجوع">→</button>
          <h1 class="page-title" style="font-size:1.5rem;">${title}</h1>
        </div>
      </div>
      <div class="page-body" style="padding-top:6px;">
        <div class="section-header" style="margin-top:0;"><h2 class="section-title">۞ من القرآن الكريم</h2></div>
        <div class="list-stack">
          ${list.map((d) => `
            <div class="luxury-card ornate clickable" data-open-dua="${d.id}">
              <div style="font-size:0.84rem;font-weight:700;color:var(--emerald);margin-bottom:8px;">${d.title}</div>
              <div class="quran-script">${d.ayah}</div>
              <div class="source-caption">${d.ref}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    document.getElementById('topic-back').onclick = goBack;
    container.querySelectorAll('[data-open-dua]').forEach((el) => {
      el.onclick = () => {
        const dua = DATA.quranDuas.find((x) => x.id === el.dataset.openDua);
        if (dua) pushView(() => renderDuaReader(dua));
      };
    });
  }

  function renderDuaReader(dua) {
    const favKey = `dua_${dua.id}`;
    const fav = isFavorite(favKey);
    pushRecent({ key: favKey, type: 'dua', title: dua.title, snippet: dua.ayah, refId: dua.id });

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <div class="page-header-title-wrap">
          <button class="icon-btn-gold" id="dua-back" aria-label="رجوع">→</button>
          <h1 class="page-title" style="font-size:1.25rem;">${dua.title}</h1>
        </div>
        <button class="icon-btn-gold ${fav ? 'active' : ''}" id="dua-fav" aria-label="مفضلة">♡</button>
      </div>

      <div class="page-body" style="padding-top:6px;">
        <div class="luxury-card ornate" style="padding:26px 18px;text-align:center;margin-bottom:16px;">
          <div class="quran-script">${dua.ayah}</div>
          <div class="source-caption">${dua.ref}</div>
          <div style="font-size:0.74rem;color:var(--muted);margin-top:10px;">
            القرآن الكريم (رواية حفص). التفسير: التفسير الميسر، مجمع الملك فهد.
          </div>
        </div>

        <div class="luxury-card" style="margin-bottom:16px;">
          <div class="section-title" style="margin-bottom:8px;">✦ التفسير الميسر</div>
          <p style="margin:0;color:var(--ink-secondary);line-height:1.85;">${dua.tafsir}</p>
        </div>

        <div class="reader-toolbar" style="grid-template-columns:repeat(4,1fr);">
          <button class="tool-chip" id="d-copy"><span>❐</span>نسخ</button>
          <button class="tool-chip" id="d-share"><span>↗</span>مشاركة</button>
          <button class="tool-chip" id="d-card"><span>▣</span>بطاقة</button>
          <button class="tool-chip" id="d-col"><span>＋</span>مجموعة</button>
        </div>
      </div>
    `;

    document.getElementById('dua-back').onclick = goBack;
    document.getElementById('dua-fav').onclick = () => {
      toggleFavorite({ key: favKey, type: 'dua', title: dua.title, text: dua.ayah, source: dua.ref });
      renderDuaReader(dua);
    };
    document.getElementById('d-copy').onclick = () => copyText(`${dua.ayah}\n${dua.ref}`);
    document.getElementById('d-share').onclick = () => shareText(dua.title, `${dua.ayah}\n${dua.ref}`);
    document.getElementById('d-card').onclick = () => generateDhikrCardPNG(dua.title, dua.ayah, dua.ref);
    document.getElementById('d-col').onclick = () => openAddToCollectionModal({ key: favKey, type: 'dua', title: dua.title, text: dua.ayah, source: dua.ref });
  }

  /* ================= 4. TASBIH TAB & WIRD LOG ================= */
  function renderTasbih() {
    const today = todayKey();
    if (state.tasbih.todayDate !== today) {
      state.tasbih.todayDate = today;
      state.tasbih.todayTotal = 0;
      saveState();
    }

    const dhikr = DATA.tasbihAdhkar.find((d) => d.id === state.tasbih.dhikrId) || DATA.tasbihAdhkar[0];
    const target = state.tasbih.mode === 'recommended'
      ? dhikr.recommended
      : (state.tasbih.mode === 'custom' ? state.tasbih.customTarget : 0);

    const circ = 2 * Math.PI * 108;
    const progress = target > 0 ? Math.min(1, state.tasbih.count / target) : ((state.tasbih.count % 33) / 33);
    const offset = circ * (1 - progress);

    // 24 decorative gold beads around the ring
    const beadsSvg = Array.from({ length: 24 }).map((_, i) => {
      const angle = (i / 24) * Math.PI * 2 - Math.PI / 2;
      const cx = 119 + Math.cos(angle) * 97;
      const cy = 119 + Math.sin(angle) * 97;
      const lit = i < Math.round(progress * 24);
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.2" fill="${lit ? '#E6C983' : 'rgba(197,155,73,0.32)'}" stroke="#9E762F" stroke-width="0.8"/>`;
    }).join('');

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <h1 class="page-title">المسبحة</h1>
        <button class="icon-btn-gold" id="tasbih-log-top" aria-label="سجل الأيام">📅</button>
      </div>

      <div class="page-body" style="padding-top:4px;">
        <div class="h-scroll-pills">
          ${DATA.tasbihAdhkar.map((d) => `
            <button class="topic-pill ${d.id === dhikr.id ? 'active' : ''}" data-dhikr="${d.id}" type="button">${d.text}</button>
          `).join('')}
        </div>

        <div class="segmented-control">
          <button class="seg-btn ${state.tasbih.mode === 'recommended' ? 'active' : ''}" data-mode="recommended">عدد مشروع</button>
          <button class="seg-btn ${state.tasbih.mode === 'custom' ? 'active' : ''}" data-mode="custom">هدف شخصي</button>
          <button class="seg-btn ${state.tasbih.mode === 'free' ? 'active' : ''}" data-mode="free">عدّ حر</button>
        </div>

        <div style="text-align:center;font-size:0.84rem;color:var(--gold-deep);margin-bottom:6px;">
          ${state.tasbih.mode === 'recommended'
            ? `عدد مشروع من حصن المسلم: ${toArabicDigits(dhikr.recommended)}`
            : (state.tasbih.mode === 'custom'
              ? `هدفك الشخصي: ${toArabicDigits(state.tasbih.customTarget)} <button id="edit-target-btn" class="btn-ghost-gold" style="font-size:0.8rem;text-decoration:underline;">تعديل</button>`
              : 'عدّ حر بلا حدّ أقصى')}
        </div>

        <button class="tasbih-orb-btn" id="tasbih-tap-btn" type="button" aria-label="تسبيح">
          <svg style="position:absolute;inset:0;width:238px;height:238px;" viewBox="0 0 238 238">
            <circle cx="119" cy="119" r="108" fill="none" stroke="var(--gold-border)" stroke-width="4" transform="rotate(-90 119 119)"/>
            <circle cx="119" cy="119" r="108" fill="none" stroke="var(--gold)" stroke-width="5" stroke-linecap="round"
              stroke-dasharray="${circ}" stroke-dashoffset="${offset}" transform="rotate(-90 119 119)"/>
            ${beadsSvg}
          </svg>
          <div class="tasbih-orb-core">
            <div class="tasbih-dhikr-name">${dhikr.text}</div>
            <div class="tasbih-count-big">${toArabicDigits(state.tasbih.count)}</div>
            <div class="tasbih-target-sub">${target > 0 ? `${toArabicDigits(state.tasbih.count)} من ${toArabicDigits(target)}` : 'اضغط للتسبيح'}</div>
          </div>
        </button>

        <div class="luxury-card">
          <div class="setting-row">
            <span style="font-weight:700;color:var(--emerald);">مجموع اليوم</span>
            <span class="badge-gold">${toArabicDigits(state.tasbih.todayTotal)}</span>
          </div>
          <div class="setting-row">
            <span>اهتزاز عند العدّ</span>
            <label class="switch">
              <input type="checkbox" id="tasbih-vibrate" ${state.settings.vibrate ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </label>
          </div>
          <div class="setting-row">
            <span>وضع الصمت (بلا اهتزاز)</span>
            <label class="switch">
              <input type="checkbox" id="tasbih-silent" ${state.settings.silent ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </label>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;margin-top:14px;padding:0 4px;">
          <button class="btn-ghost-gold" id="tasbih-log-btn">سجل الأيام</button>
          <button class="btn-ghost-gold" id="tasbih-reset-btn">تصفير</button>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-dhikr]').forEach((btn) => {
      btn.onclick = () => {
        state.tasbih.dhikrId = btn.dataset.dhikr;
        state.tasbih.count = 0;
        saveState();
        renderTasbih();
      };
    });

    container.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.onclick = () => {
        state.tasbih.mode = btn.dataset.mode;
        state.tasbih.count = 0;
        saveState();
        renderTasbih();
      };
    });

    const editBtn = document.getElementById('edit-target-btn');
    if (editBtn) {
      editBtn.onclick = () => {
        const val = prompt('أدخل هدفك الشخصي للعدّ:', String(state.tasbih.customTarget));
        const num = parseInt(val, 10);
        if (num > 0) { state.tasbih.customTarget = num; saveState(); renderTasbih(); }
      };
    }

    document.getElementById('tasbih-tap-btn').onclick = () => {
      haptic(15);
      state.tasbih.count += 1;
      state.tasbih.todayTotal += 1;
      if (target > 0 && state.tasbih.count === target) {
        haptic(45);
        showToast('أتممت العدد المطلوب، تقبّل الله منك ✦');
      }
      saveState();
      renderTasbih();
    };

    document.getElementById('tasbih-vibrate').onchange = (e) => { state.settings.vibrate = e.target.checked; saveState(); };
    document.getElementById('tasbih-silent').onchange = (e) => { state.settings.silent = e.target.checked; saveState(); };
    document.getElementById('tasbih-reset-btn').onclick = () => { state.tasbih.count = 0; saveState(); renderTasbih(); showToast('تم تصفير العدّاد'); };
    document.getElementById('tasbih-log-btn').onclick = () => pushView(renderWirdLog);
    document.getElementById('tasbih-log-top').onclick = () => pushView(renderWirdLog);
  }

  function renderWirdLog() {
    const todayDone = getTodayWird();
    const days = Array.from({ length: 7 }).map((_, idx) => {
      const offset = idx - 6;
      const key = todayKey(offset);
      const d = new Date();
      d.setDate(d.getDate() + offset);
      const label = offset === 0 ? 'اليوم' : new Intl.DateTimeFormat('ar-EG', { weekday: 'long' }).format(d);
      const count = (state.wirdHistory[key] || []).length;
      return { label, count };
    }).reverse();

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <div class="page-header-title-wrap">
          <button class="icon-btn-gold" id="wird-back">→</button>
          <h1 class="page-title" style="font-size:1.5rem;">وردي اليوم</h1>
        </div>
      </div>

      <div class="page-body" style="padding-top:6px;">
        <div class="luxury-card" style="margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <strong style="color:var(--emerald);">وردك اليوم</strong>
            <span class="badge-gold">${toArabicDigits(todayDone.length)} من ٤</span>
          </div>
          ${DATA.dailyChapters.map((c) => {
            const done = todayDone.includes(c.id);
            return `
              <div class="setting-row">
                <span>${c.title}</span>
                <button class="${done ? 'btn-secondary-luxury' : 'btn-primary-luxury'}" style="padding:7px 14px;font-size:0.8rem;" data-start-wird="${c.id}">
                  ${done ? '✓ مُنجَز' : 'ابدأ'}
                </button>
              </div>
            `;
          }).join('')}
        </div>

        <div class="section-header"><h2 class="section-title">✦ آخر سبعة أيام</h2></div>
        <div class="luxury-card">
          ${days.map((day) => `
            <div class="setting-row">
              <span style="font-weight:${day.label === 'اليوم' ? '700' : '500'}">${day.label}</span>
              <div style="display:flex;align-items:center;gap:10px;">
                <div class="day-dots">
                  ${[0, 1, 2, 3].map((n) => `<span class="day-dot ${n < day.count ? 'done' : ''}"></span>`).join('')}
                </div>
                <span style="font-size:0.8rem;color:var(--gold-deep);min-width:44px;text-align:left;">${toArabicDigits(day.count)} من ٤</span>
              </div>
            </div>
          `).join('')}
        </div>

        <p style="text-align:center;font-size:0.8rem;color:var(--muted);margin-top:16px;">
          هذا سجلّ لتنظيمك الشخصي، وليس حكماً على عبادتك. تقبّل الله منك.
        </p>
      </div>
    `;

    document.getElementById('wird-back').onclick = goBack;
    container.querySelectorAll('[data-start-wird]').forEach((btn) => {
      btn.onclick = () => openChapterReader(btn.dataset.startWird);
    });
  }

  /* ================= 5. LIBRARY TAB ================= */
  function renderLibrary(filter = '') {
    const q = normalizeArabic(filter);
    let bodyHtml = '';

    if (librarySubTab === 'favorites') {
      const items = state.favorites.filter((f) => !q || normalizeArabic(f.title + f.text).includes(q));
      bodyHtml = items.length ? `
        <div class="list-stack">
          ${items.map((f) => `
            <div class="luxury-card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <strong style="color:var(--emerald);font-size:0.9rem;">${f.title}</strong>
                <button class="btn-ghost-gold" data-unfav="${f.key}" style="font-size:0.8rem;">إزالة</button>
              </div>
              <div class="arabic-script" style="font-size:1.15rem;">${f.text}</div>
              <div class="source-caption">${f.source || ''}</div>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="luxury-card" style="text-align:center;padding:30px 18px;color:var(--ink-secondary);">
          لم تضف شيئاً إلى المفضلة بعد. اضغط على القلب ♡ في أي ذكر أو دعاء أو آية.
        </div>
      `;
    } else if (librarySubTab === 'collections') {
      const cols = state.collections.filter((c) => !q || normalizeArabic(c.name).includes(q));
      bodyHtml = `
        <div class="list-stack" style="margin-bottom:16px;">
          ${cols.map((c) => `
            <div class="luxury-card ornate list-row-card clickable" data-open-col="${c.id}">
              <div>
                <div style="font-weight:700;">${c.name}</div>
                <div style="font-size:0.8rem;color:var(--gold-deep);">${toArabicDigits(c.items.length)} عناصر</div>
              </div>
              <span style="color:var(--gold-deep);">←</span>
            </div>
          `).join('')}
        </div>
        <p style="text-align:center;font-size:0.84rem;color:var(--muted);margin-bottom:14px;">
          أنشئ مجموعات لتنظيم ما تحب، مثل: أدعيتي في الصباح.
        </p>
        <button class="btn-primary-luxury full-width" id="new-collection-btn">+ مجموعة جديدة</button>
      `;
    } else {
      const rec = state.recent.filter((r) => !q || normalizeArabic(r.title + r.snippet).includes(q));
      bodyHtml = rec.length ? `
        <div class="list-stack">
          ${rec.map((r) => `
            <div class="luxury-card clickable" data-open-recent="${r.key}">
              <div style="font-weight:700;color:var(--emerald);margin-bottom:4px;">${r.title}</div>
              <div style="font-size:0.86rem;color:var(--ink-secondary);">${r.snippet}</div>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="luxury-card" style="text-align:center;padding:30px 18px;color:var(--ink-secondary);">
          ستظهر هنا الأذكار والأدعية التي تصفحتها مؤخراً.
        </div>
      `;
    }

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <h1 class="page-title">مكتبتي</h1>
        <button class="icon-btn-gold" id="lib-settings" aria-label="الإعدادات">⚙</button>
      </div>
      <div class="page-body" style="padding-top:4px;">
        <div class="segmented-control" style="margin-top:0;">
          <button class="seg-btn ${librarySubTab === 'favorites' ? 'active' : ''}" data-lib="favorites">المفضلة</button>
          <button class="seg-btn ${librarySubTab === 'collections' ? 'active' : ''}" data-lib="collections">مجموعاتي</button>
          <button class="seg-btn ${librarySubTab === 'recent' ? 'active' : ''}" data-lib="recent">الأخيرة</button>
        </div>

        <div class="search-box">
          <span class="search-icon-pos">⌕</span>
          <input type="search" id="lib-filter-input" class="search-input" placeholder="ابحث في المحفوظات" value="${filter}" />
        </div>

        ${bodyHtml}
      </div>
    `;

    document.getElementById('lib-settings').onclick = () => pushView(renderSettings);
    container.querySelectorAll('[data-lib]').forEach((b) => {
      b.onclick = () => { librarySubTab = b.dataset.lib; renderLibrary(); };
    });

    const inp = document.getElementById('lib-filter-input');
    inp.oninput = (e) => {
      renderLibrary(e.target.value);
      const next = document.getElementById('lib-filter-input');
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    };

    container.querySelectorAll('[data-unfav]').forEach((b) => {
      b.onclick = () => {
        state.favorites = state.favorites.filter((f) => f.key !== b.dataset.unfav);
        saveState();
        renderLibrary(filter);
      };
    });

    const newColBtn = document.getElementById('new-collection-btn');
    if (newColBtn) {
      newColBtn.onclick = () => {
        const name = prompt('اسم المجموعة الجديدة (مثل: أذكار السكينة):');
        if (name && name.trim()) {
          state.collections.push({ id: 'col_' + Date.now(), name: name.trim(), items: [] });
          saveState();
          renderLibrary();
          showToast('تم إنشاء المجموعة ✦');
        }
      };
    }

    container.querySelectorAll('[data-open-col]').forEach((el) => {
      el.onclick = () => {
        const col = state.collections.find((c) => c.id === el.dataset.openCol);
        if (!col) return;
        openModal(`
          <h3 style="margin:0 0 12px;color:var(--emerald);font-family:var(--font-serif);font-size:1.45rem;">${col.name}</h3>
          ${col.items.length ? `<div class="list-stack" style="margin-bottom:14px;">${col.items.map((it) => `
            <div class="luxury-card">
              <div style="font-weight:700;font-size:0.86rem;color:var(--gold-deep);margin-bottom:4px;">${it.title}</div>
              <div class="arabic-script" style="font-size:1.1rem;">${it.text}</div>
            </div>
          `).join('')}</div>` : `<p style="color:var(--muted);">لا توجد عناصر في هذه المجموعة بعد.</p>`}
          <button class="btn-secondary-luxury" style="width:100%" id="close-col-modal">إغلاق</button>
        `);
        document.getElementById('close-col-modal').onclick = closeModal;
      };
    });

    container.querySelectorAll('[data-open-recent]').forEach((el) => {
      el.onclick = () => {
        const rec = state.recent.find((r) => r.key === el.dataset.openRecent);
        if (!rec) return;
        if (rec.type === 'chapter') openChapterReader(rec.refId);
        else if (rec.type === 'dua') {
          const dua = DATA.quranDuas.find((d) => d.id === rec.refId);
          if (dua) pushView(() => renderDuaReader(dua));
        }
      };
    });
  }

  /* ================= 6. MUSHAF INDEX & SURAH READER ================= */
  function renderMushafIndex(filter = '') {
    const q = normalizeArabic(filter);
    const surahs = DATA.surahIndex.filter((s) => !q || normalizeArabic(s[1]).includes(q) || String(s[0]) === q);

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <div class="page-header-title-wrap">
          <button class="icon-btn-gold" id="mushaf-back">→</button>
          <h1 class="page-title" style="font-size:1.5rem;">المصحف الشريف</h1>
        </div>
      </div>

      <div class="page-body" style="padding-top:6px;">
        <div class="search-box">
          <span class="search-icon-pos">⌕</span>
          <input type="search" id="surah-filter-input" class="search-input" placeholder="ابحث عن سورة (مثل: الفاتحة، الضحى، الإخلاص)" value="${filter}" />
        </div>

        <div class="list-stack">
          ${surahs.map(([num, name, type, count]) => {
            const offline = Boolean(DATA.surahsOffline[num]);
            return `
              <div class="luxury-card list-row-card clickable" data-surah="${num}">
                <div style="display:flex;align-items:center;gap:12px;">
                  <span class="badge-gold">${toArabicDigits(num)}</span>
                  <div>
                    <div style="font-weight:700;font-family:var(--font-serif);font-size:1.2rem;">سورة ${name}</div>
                    <div style="font-size:0.78rem;color:var(--muted);">${type} • ${toArabicDigits(count)} آيات ${offline ? '• متاحة دون إنترنت' : ''}</div>
                  </div>
                </div>
                <span style="color:var(--gold-deep);">←</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    document.getElementById('mushaf-back').onclick = goBack;
    const inp = document.getElementById('surah-filter-input');
    inp.oninput = (e) => {
      renderMushafIndex(e.target.value);
      const next = document.getElementById('surah-filter-input');
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    };

    container.querySelectorAll('[data-surah]').forEach((el) => {
      el.onclick = () => pushView(() => renderSurahReader(Number(el.dataset.surah)));
    });
  }

  async function renderSurahReader(surahNum) {
    const meta = DATA.surahIndex.find((s) => s[0] === surahNum) || DATA.surahIndex[0];
    let surah = DATA.surahsOffline[surahNum];

    const container = document.getElementById('view-container');
    const draw = (ayahs, loadingMsg = '') => {
      container.innerHTML = `
        <div class="page-header">
          <div class="page-header-title-wrap">
            <button class="icon-btn-gold" id="surah-back">→</button>
            <h1 class="page-title" style="font-size:1.35rem;">المصحف الشريف</h1>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="icon-btn-gold" id="q-dec" title="تصغير الخط">أ−</button>
            <button class="icon-btn-gold" id="q-inc" title="تكبير الخط">أ+</button>
          </div>
        </div>

        <div class="page-body" style="padding-top:6px;">
          <div class="surah-banner">
            <h2>سورة ${meta[1]}</h2>
            <p>${meta[2]} • ${toArabicDigits(meta[3])} آيات</p>
          </div>

          <div class="luxury-card ornate mushaf-page">
            ${loadingMsg ? `<p style="text-align:center;color:var(--muted);">${loadingMsg}</p>` : `
              ${surahNum !== 1 && surahNum !== 9 ? `<div class="quran-script" style="text-align:center;color:var(--gold-deep);margin-bottom:14px;">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>` : ''}
              <div class="quran-script">
                ${ayahs.map((a, idx) => `${a}<span class="ayah-rosette">${toArabicDigits(idx + 1)}</span>`).join(' ')}
              </div>
            `}
          </div>

          <div class="reader-nav-row">
            <button class="btn-secondary-luxury" id="surah-prev" ${surahNum <= 1 ? 'disabled' : ''}>السورة السابقة</button>
            <button class="btn-primary-luxury" id="surah-next" ${surahNum >= 114 ? 'disabled' : ''}>السورة التالية</button>
          </div>
        </div>
      `;

      document.getElementById('surah-back').onclick = goBack;
      document.getElementById('q-dec').onclick = () => {
        state.settings.fontScale = Math.max(0.85, Number((state.settings.fontScale - 0.08).toFixed(2)));
        applySettings(); saveState();
      };
      document.getElementById('q-inc').onclick = () => {
        state.settings.fontScale = Math.min(1.4, Number((state.settings.fontScale + 0.08).toFixed(2)));
        applySettings(); saveState();
      };
      document.getElementById('surah-prev').onclick = () => { if (surahNum > 1) renderSurahReader(surahNum - 1); };
      document.getElementById('surah-next').onclick = () => { if (surahNum < 114) renderSurahReader(surahNum + 1); };
    };

    if (surah) {
      draw(surah.ayahs);
      return;
    }

    // Try cached in localStorage or fetch from alquran.cloud
    const cacheKey = `sakeenah_surah_${surahNum}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      draw(JSON.parse(cached));
      return;
    }

    draw([], 'جاري تحميل آيات السورة بالرسم العثماني…');
    try {
      const res = await fetch(`https://api.alquran.cloud/v1/surah/${surahNum}/quran-uthmani`);
      const json = await res.json();
      const ayahs = (json.data && json.data.ayahs) ? json.data.ayahs.map((a) => a.text) : [];
      if (ayahs.length) {
        try { localStorage.setItem(cacheKey, JSON.stringify(ayahs)); } catch {}
        draw(ayahs);
      } else {
        draw([], 'تعذّر تحميل السورة حالياً. تأكد من الاتصال بالإنترنت.');
      }
    } catch {
      draw([], 'هذه السورة تتطلب اتصالاً بالإنترنت في المرة الأولى لحفظها على جهازك.');
    }
  }

  /* ================= 7. GLOBAL OFFLINE SEARCH ================= */
  function renderGlobalSearch(query = '') {
    const q = normalizeArabic(query);
    const results = [];

    if (q.length >= 2) {
      DATA.adhkarChapters.forEach((ch) => {
        ch.items.forEach((it) => {
          if (normalizeArabic(it.text + ch.title).includes(q)) {
            results.push({ kind: 'ذكر', title: ch.title, text: it.text, action: () => openChapterReader(ch.id) });
          }
        });
      });
      DATA.quranDuas.forEach((d) => {
        if (normalizeArabic(d.title + d.ayah + d.tafsir).includes(q)) {
          results.push({ kind: 'دعاء قرآني', title: d.title, text: d.ayah, action: () => pushView(() => renderDuaReader(d)) });
        }
      });
      DATA.surahIndex.forEach(([num, name]) => {
        if (normalizeArabic(name).includes(q)) {
          results.push({ kind: 'سورة', title: `سورة ${name}`, text: `السورة رقم ${toArabicDigits(num)} في المصحف الشريف`, action: () => pushView(() => renderSurahReader(num)) });
        }
      });
    }

    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <div class="page-header-title-wrap">
          <button class="icon-btn-gold" id="search-back">→</button>
          <h1 class="page-title" style="font-size:1.5rem;">بحث</h1>
        </div>
      </div>

      <div class="page-body" style="padding-top:6px;">
        <div class="search-box">
          <span class="search-icon-pos">⌕</span>
          <input type="search" id="global-search-input" class="search-input" placeholder="ابحث في الأذكار والأدعية والقرآن" value="${query}" />
        </div>
        <p style="font-size:0.8rem;color:var(--muted);margin-top:-6px;margin-bottom:16px;">
          يعمل البحث دون إنترنت ويتجاوز التشكيل والهمزات.
        </p>

        <div class="list-stack">
          ${results.slice(0, 25).map((r, i) => `
            <div class="luxury-card clickable" data-res-idx="${i}">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <strong style="color:var(--emerald);">${r.title}</strong>
                <span class="badge-gold">${r.kind}</span>
              </div>
              <div style="font-size:0.88rem;color:var(--ink-secondary);">${r.text.slice(0, 120)}${r.text.length > 120 ? '…' : ''}</div>
            </div>
          `).join('')}
          ${q.length >= 2 && !results.length ? `<div class="luxury-card" style="text-align:center;color:var(--muted);">لم يتم العثور على نتائج مطابقة.</div>` : ''}
        </div>
      </div>
    `;

    document.getElementById('search-back').onclick = goBack;
    const inp = document.getElementById('global-search-input');
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
    inp.oninput = (e) => renderGlobalSearch(e.target.value);

    container.querySelectorAll('[data-res-idx]').forEach((el) => {
      el.onclick = () => results[Number(el.dataset.resIdx)].action();
    });
  }

  /* ================= 8. SETTINGS, ABOUT & PRIVACY ================= */
  function renderSettings() {
    const s = state.settings;
    const container = document.getElementById('view-container');
    container.innerHTML = `
      <div class="page-header">
        <div class="page-header-title-wrap">
          <button class="icon-btn-gold" id="set-back">→</button>
          <h1 class="page-title" style="font-size:1.5rem;">الإعدادات</h1>
        </div>
      </div>

      <div class="page-body" style="padding-top:4px;">
        <div class="section-header" style="margin-top:4px;"><h2 class="section-title">✦ المظهر</h2></div>
        <div class="luxury-card">
          <div class="segmented-control" style="margin-top:0;">
            <button class="seg-btn ${s.theme === 'system' ? 'active' : ''}" data-theme-set="system">حسب الجهاز</button>
            <button class="seg-btn ${s.theme === 'light' ? 'active' : ''}" data-theme-set="light">فاتح</button>
            <button class="seg-btn ${s.theme === 'dark' ? 'active' : ''}" data-theme-set="dark">داكن</button>
          </div>
          <div class="setting-row" style="flex-direction:column;align-items:stretch;">
            <div style="display:flex;justify-content:space-between;">
              <span>حجم الخط</span>
              <span style="color:var(--gold-deep);font-weight:700;">${toArabicDigits(Math.round(s.fontScale * 100))}%</span>
            </div>
            <input type="range" min="0.85" max="1.35" step="0.05" value="${s.fontScale}" id="font-slider" class="gold-slider" />
          </div>
          <div class="setting-row">
            <span>تباين عالٍ</span>
            <label class="switch"><input type="checkbox" id="set-contrast" ${s.highContrast ? 'checked' : ''} /><span class="switch-slider"></span></label>
          </div>
          <div class="setting-row">
            <span>تقليل الحركة</span>
            <label class="switch"><input type="checkbox" id="set-motion" ${s.reducedMotion ? 'checked' : ''} /><span class="switch-slider"></span></label>
          </div>
          <div class="setting-row">
            <span>اهتزاز عند العدّ</span>
            <label class="switch"><input type="checkbox" id="set-vibrate" ${s.vibrate ? 'checked' : ''} /><span class="switch-slider"></span></label>
          </div>
        </div>

        <div class="section-header"><h2 class="section-title">☽ التذكيرات المحلية</h2></div>
        <div class="luxury-card">
          ${[
            ['morning', 'أذكار الصباح'],
            ['evening', 'أذكار المساء'],
            ['sleep', 'أذكار النوم'],
            ['prayer', 'أذكار بعد الصلاة']
          ].map(([key, label]) => `
            <div class="setting-row">
              <span>${label}</span>
              <div style="display:flex;align-items:center;gap:10px;">
                <input type="time" value="${s.reminders[key].time}" data-rem-time="${key}" style="border:1px solid var(--gold-border);background:var(--sand);color:var(--ink);border-radius:10px;padding:4px 8px;font-family:var(--font-ui);" />
                <label class="switch"><input type="checkbox" data-rem-toggle="${key}" ${s.reminders[key].enabled ? 'checked' : ''} /><span class="switch-slider"></span></label>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="section-header"><h2 class="section-title">❖ بياناتي</h2></div>
        <div class="luxury-card">
          <div class="reader-nav-row" style="margin-bottom:10px;">
            <button class="btn-secondary-luxury" id="btn-backup">نسخ احتياطي</button>
            <button class="btn-secondary-luxury" id="btn-restore">استعادة</button>
          </div>
          <button class="btn-ghost-gold" id="btn-clear-data" style="width:100%;color:#B84444;">مسح بياناتي</button>
        </div>

        <div class="section-header"><h2 class="section-title">◈ عن التطبيق</h2></div>
        <div class="luxury-card">
          <div class="setting-row clickable" id="open-about"><span>عن سَكِينَة والمصادر</span><span style="color:var(--gold-deep);">←</span></div>
          <div class="setting-row clickable" id="open-privacy"><span>سياسة الخصوصية</span><span style="color:var(--gold-deep);">←</span></div>
        </div>
        <p style="text-align:center;color:var(--gold-deep);font-size:0.82rem;margin-top:16px;">الإصدار ٢.٠.٠ — الهوية الفخمة</p>
      </div>
    `;

    document.getElementById('set-back').onclick = goBack;
    container.querySelectorAll('[data-theme-set]').forEach((b) => {
      b.onclick = () => { state.settings.theme = b.dataset.themeSet; applySettings(); saveState(); renderSettings(); };
    });
    document.getElementById('font-slider').oninput = (e) => {
      state.settings.fontScale = Number(e.target.value);
      applySettings(); saveState();
    };
    document.getElementById('set-contrast').onchange = (e) => { state.settings.highContrast = e.target.checked; applySettings(); saveState(); };
    document.getElementById('set-motion').onchange = (e) => { state.settings.reducedMotion = e.target.checked; applySettings(); saveState(); };
    document.getElementById('set-vibrate').onchange = (e) => { state.settings.vibrate = e.target.checked; saveState(); };

    container.querySelectorAll('[data-rem-time]').forEach((inp) => {
      inp.onchange = (e) => { state.settings.reminders[inp.dataset.remTime].time = e.target.value; saveState(); };
    });
    container.querySelectorAll('[data-rem-toggle]').forEach((inp) => {
      inp.onchange = (e) => { state.settings.reminders[inp.dataset.remToggle].enabled = e.target.checked; saveState(); };
    });

    document.getElementById('btn-backup').onclick = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sakeenah-backup-${todayKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('تم تحميل النسخة الاحتياطية ✦');
    };

    document.getElementById('btn-restore').onclick = () => document.getElementById('restore-file-input').click();

    document.getElementById('btn-clear-data').onclick = () => {
      if (confirm('هل تريد مسح جميع المفضلة والمجموعات وسجل الأيام؟')) {
        localStorage.removeItem(STORAGE_KEY);
        state = structuredClone(DEFAULT_STATE);
        state.onboarded = true;
        saveState();
        applySettings();
        showToast('تم مسح البيانات بنجاح');
        renderSettings();
      }
    };

    document.getElementById('open-about').onclick = () => openModal(`
      <h3 style="margin:0 0 10px;color:var(--emerald);font-family:var(--font-serif);font-size:1.5rem;">عن سَكِينَة والمصادر</h3>
      <p style="color:var(--ink-secondary);line-height:1.85;">تطبيق <strong>سَكِينَة</strong> رفيق يومي هادئ للأذكار وأدعية القرآن والمصحف الشريف، صُمم ليعمل محلياً دون إعلانات أو تتبّع.</p>
      <ul style="color:var(--ink-secondary);padding-right:18px;line-height:1.9;">
        <li>الأذكار: حصن المسلم للشيخ سعيد بن وهف القحطاني.</li>
        <li>القرآن الكريم: رواية حفص عن عاصم بالرسم العثماني.</li>
        <li>التفسير: التفسير الميسر — مجمع الملك فهد لطباعة المصحف الشريف.</li>
      </ul>
      <button class="btn-primary-luxury full-width" id="m-close-a">إغلاق</button>
    `) || (document.getElementById('m-close-a').onclick = closeModal);

    document.getElementById('open-privacy').onclick = () => {
      openModal(`
        <h3 style="margin:0 0 10px;color:var(--emerald);font-family:var(--font-serif);font-size:1.5rem;">سياسة الخصوصية</h3>
        <p style="color:var(--ink-secondary);line-height:1.9;">خصوصيتك محفوظة بالكامل: لا يتطلب تطبيق سَكِينَة إنشاء حساب، ولا يجمع أي بيانات شخصية، ولا يحتوي على إعلانات أو أدوات تتبّع. جميع مفضلاتك ومجموعاتك وسجل وردك محفوظة محلياً داخل جهازك فقط.</p>
        <button class="btn-primary-luxury full-width" id="m-close-p">إغلاق</button>
      `);
      document.getElementById('m-close-p').onclick = closeModal;
    };
  }

  /* ================= ONBOARDING FLOW ================= */
  function renderOnboardingSlide() {
    const slide = DATA.onboarding[onboardingIndex];
    document.getElementById('onboarding-slide').innerHTML = `
      <div class="onboarding-icon-circle">${slide.icon}</div>
      <h2 class="onboarding-title">${slide.title}</h2>
      <p class="onboarding-desc">${slide.desc}</p>
    `;
    document.getElementById('onboarding-dots').innerHTML = DATA.onboarding.map((_, i) =>
      `<span class="onboarding-dot ${i === onboardingIndex ? 'active' : ''}"></span>`
    ).join('');
    document.getElementById('onboarding-next').textContent =
      onboardingIndex === DATA.onboarding.length - 1 ? 'ابدأ' : 'التالي';
  }

  function finishOnboarding() {
    state.onboarded = true;
    saveState();
    document.getElementById('onboarding-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    switchTab('home');
  }

  /* ================= BOOTSTRAP ================= */
  function init() {
    applySettings();

    // Restore JSON handler
    document.getElementById('restore-file-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result);
          state = { ...structuredClone(DEFAULT_STATE), ...imported, onboarded: true };
          saveState();
          applySettings();
          showToast('تمت استعادة بياناتك بنجاح ✦');
          renderSettings();
        } catch {
          showToast('ملف النسخة الاحتياطية غير صالح');
        }
      };
      reader.readAsText(file);
    });

    // Modal backdrop close
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    // Bottom navigation tabs
    document.querySelectorAll('#bottom-nav .nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Onboarding controls
    document.getElementById('onboarding-skip').onclick = finishOnboarding;
    document.getElementById('onboarding-next').onclick = () => {
      if (onboardingIndex < DATA.onboarding.length - 1) {
        onboardingIndex += 1;
        renderOnboardingSlide();
      } else {
        finishOnboarding();
      }
    };

    // Register Service Worker if supported
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    // Splash transition
    setTimeout(() => {
      const splash = document.getElementById('splash-screen');
      splash.classList.add('fade-out');
      setTimeout(() => splash.classList.add('hidden'), 600);

      if (state.onboarded) {
        document.getElementById('app-shell').classList.remove('hidden');
        switchTab('home');
      } else {
        document.getElementById('onboarding-screen').classList.remove('hidden');
        renderOnboardingSlide();
      }
    }, 1450);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
