import {
  SAINTS,
  ERAS,
  REGIONS,
  MIRACLE_CATEGORIES,
  MIRACLE_SPOTLIGHTS,
  MONTHS
} from './data/index.js';
import { CATHOLIC_BIBLE_BOOKS, FEATURED_PASSAGES } from './data/bible-index.js';
import { UI_TRANSLATIONS, WORLD_LANGUAGES } from './data/i18n.js?v=20261228e';
import { answerQuestion } from './assistant.js';
import { initWebGLScene } from './scene3d.js?v=20261228e';
import { ECUMENICAL_COUNCILS, VATICAN_II_DOCUMENTS, APPROVED_APPARITIONS } from './data/councils.js?v=20261228e';
import { getLiturgicalSeason, ROSARY_MYSTERIES, getTodaysMysteryKey, CATHOLIC_GUIDES, DEVOTION_LINKS } from './data/devotions.js?v=20261228e';
import { translatePage, getSavedLanguage, saveLanguage, resetOriginalTextCache } from './translator.js?v=20261230a';

const FALLBACK_PORTRAIT = './assets/icon-192.png?v=20261228e';
const FALLBACK_ART = './assets/manuscript.jpg';
const PAGE_STEP = 16;

const UNIVERSAL_CATEGORIES = [
  { id: 'catholic-saints', label: 'Catholic Saints', wikiCat: 'Category:Catholic_saints' },
  { id: 'martyrs', label: 'Christian Martyrs', wikiCat: 'Category:Christian_martyrs' },
  { id: 'india-saints', label: 'Saints of India', wikiCat: 'Category:Indian_Roman_Catholic_saints' },
  { id: 'doctors', label: 'Doctors of the Church', wikiCat: 'Category:Doctors_of_the_Church' },
  { id: 'beatified', label: 'Beatified (Blesseds)', wikiCat: 'Category:Beatified_people' },
  { id: 'apparitions', label: 'Marian Apparitions', wikiCat: 'Category:Marian_apparitions' },
  { id: 'eucharistic-miracles', label: 'Eucharistic Miracles', wikiCat: 'Category:Eucharistic_miracles' },
  { id: 'biblical-miracles', label: 'Miracles of Jesus', wikiCat: 'Category:Miracles_of_Jesus' },
  { id: 'female-saints', label: 'Women Saints', wikiCat: 'Category:Female_Christian_saints' },
  { id: 'patron-saints', label: 'Patron Saints', wikiCat: 'Category:Patron_saints' }
];

const state = {
  search: '',
  era: 'all',
  region: 'All Regions',
  miracle: 'all',
  letter: 'all',
  sort: 'alpha',
  onlySaved: false,
  visibleCount: PAGE_STEP,
  selectedMonth: new Date().getMonth() + 1,
  activeSaintId: null,
  activeUniversalTitle: null,
  readerFontPx: 17,
  theme: 'dark',
  // World Language state
  lang: 'en',
  wikiLang: 'en',
  // Universal 10,000+ live archive state
  uniCategory: 'catholic-saints',
  uniQuery: '',
  uniMode: 'saints',
  uniItems: [],
  uniContinue: null,
  uniNextOffset: null,
  uniTotalHits: null,
  uniLoading: false,
  // Catholic Bible state
  bibleBookNr: 43, // Start at Gospel of John 1
  bibleChapter: 1,
  bibleTranslation: 'drc',
  bibleFontPx: 18,
  bibleVerses: [],
  bibleTab: 'all',
  bibleBookSearch: '',
  bibleVerseFilter: ''
};

const el = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// Escape HTML first, then safely render *italic* editorial phrases (zero XSS risk)
function formatRichText(str) {
  return escapeHtml(str).replace(/\*([^*\n]{1,120})\*/g, '<em>$1</em>');
}

function stripCtrl(s) {
  return String(s ?? '').replace(/[\x00-\x1F\x7F]/g, '');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function safeHttpUrl(url, fallback = '') {
  if (!url) return fallback;
  const trimmed = stripCtrl(url).trim();
  if (!trimmed || trimmed.startsWith('//')) return fallback;
  if (trimmed.startsWith('./') || trimmed.startsWith('/')) {
    return escapeHtml(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return escapeHtml(parsed.href);
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function showToast(msg) {
  const toast = el('toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('show');
  window.clearTimeout(showToast._timer);
  showToast._timer = window.setTimeout(() => toast.classList.remove('show'), 2500);
}

function getEraLabel(eraId) {
  return ERAS.find((e) => e.id === eraId) || { label: eraId, numeral: '•' };
}

function cleanSortName(saint) {
  return saint.name.replace(/^Sts?\.\s+(Pope\s+|Sir\s+)?/i, '').trim();
}

function getTotalMiracles() {
  return SAINTS.reduce((sum, s) => sum + (s.miracles?.length || 0), 0);
}

// Delegated CSP-safe image fallback (zero inline onerror attributes!)
document.addEventListener('error', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLImageElement)) return;
  const fallback = target.dataset.fallback;
  if (fallback && !target.dataset.fallbackApplied) {
    target.dataset.fallbackApplied = '1';
    target.src = fallback;
  }
}, true);

// =====================================================================
// SCROLL ANIMATIONS, PROGRESS BAR, PARALLAX & BACK TO TOP
// =====================================================================
function initScrollExperience() {
  const progressBar = el('scroll-progress');
  const header = el('site-header');
  const heroBg = el('hero-bg');
  const topBtn = el('back-to-top');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let ticking = false;
  function updateScroll() {
    const y = window.scrollY || 0;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (progressBar) {
      progressBar.style.width = `${Math.min(100, (y / max) * 100)}%`;
    }
    if (header) {
      header.classList.toggle('scrolled', y > 24);
    }
    if (topBtn) {
      topBtn.classList.toggle('visible', y > 520);
    }
    const hudChapter = el('hud-chapter');
    if (hudChapter) {
      hudChapter.classList.toggle('visible', y > 160);
    }
    if (heroBg && !reducedMotion && y < 900) {
      heroBg.style.transform = `translate3d(0, ${y * 0.16}px, 0) scale(1.04)`;
    }
    ticking = false;
  }

  window.addEventListener('scroll', () => {
    if (!ticking) {
      window.requestAnimationFrame(updateScroll);
      ticking = true;
    }
  }, { passive: true });
  updateScroll();

  if (topBtn) {
    topBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  const revealEls = document.querySelectorAll('.reveal');
  if (reducedMotion || !('IntersectionObserver' in window)) {
    revealEls.forEach((node) => node.classList.add('in-view'));
  } else {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view', 'visible');
          if (entry.target.classList.contains('manifesto-section')) {
            animateAllStatCounters();
          }
          observer.unobserve(entry.target);
        }
      }
    }, { threshold: 0.01, rootMargin: '160px 0px 120px 0px' });

    revealEls.forEach((node) => observer.observe(node));
    // Ensure sections jumped to via nav links reveal immediately (no blank flash)
    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href^="#"]');
      if (!link) return;
      const id = (link.getAttribute('href') || '').slice(1);
      const target = id ? document.getElementById(id) : null;
      if (target && target.classList.contains('reveal')) {
        target.classList.add('in-view', 'visible');
      }
    });
    // Safety fallback: reveal anything already above the fold
    window.setTimeout(() => {
      revealEls.forEach((node) => {
        const rect = node.getBoundingClientRect();
        if (rect.top < window.innerHeight + 220) node.classList.add('in-view', 'visible');
      });
    }, 120);
  }

  initInteractiveMotion(reducedMotion);
}

let statsAnimated = false;
function animateCounter(node, target, duration = 1100) {
  if (!node || !Number.isFinite(target) || target <= 0) return;
  const token = String(Date.now() + Math.random());
  node.dataset.animToken = token;
  node.dataset.targetVal = String(target);
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    node.textContent = target.toLocaleString();
    return;
  }
  const startVal = Math.max(0, parseInt((node.textContent || '0').replace(/[^\d]/g, ''), 10) || 0);
  const from = startVal > 0 && startVal < target ? startVal : 0;
  let start = null;
  function frame(now) {
    if (node.dataset.animToken !== token) return;
    if (start === null) start = now;
    const latestTarget = parseInt(node.dataset.targetVal || String(target), 10) || target;
    const t = Math.max(0, Math.min(1, (now - start) / duration));
    const eased = 1 - Math.pow(1 - t, 3);
    const current = Math.round(from + (latestTarget - from) * eased);
    node.textContent = current.toLocaleString();
    if (t < 1) {
      window.requestAnimationFrame(frame);
    } else {
      node.textContent = latestTarget.toLocaleString();
    }
  }
  window.requestAnimationFrame(frame);
}

function setStatExact(id, val) {
  const node = el(id);
  if (!node || !Number.isFinite(val) || val <= 0) return;
  node.dataset.animToken = 'exact';
  node.dataset.targetVal = String(val);
  node.textContent = val.toLocaleString();
}

function animateAllStatCounters() {
  if (statsAnimated) return;
  statsAnimated = true;
  const saintsTarget = SAINTS.length;
  const miraclesTarget = getTotalMiracles();
  const catalogTarget = catalogState.loaded ? catalogState.entries.length : 14487;
  animateCounter(el('stat-saints'), saintsTarget, 900);
  animateCounter(el('stat-miracles'), miraclesTarget, 1000);
  animateCounter(el('stat-catalog'), catalogTarget, 1250);
}

// =====================================================================
// PROVENANCE & SOURCE ENGINE (Pope · Book/Scripture · Origin · Link)
// Strictly grounded in repo data — never fabricates Church approvals
// =====================================================================
const papalCanonMap = new Map();
function normalizeSaintKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^(saint|st\.?|blessed|bl\.?|venerable|pope|our lady of)\s+/i, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function loadPapalProvenance() {
  try {
    const resp = await fetch('./data/papal-canonizations.json?v=20261230i');
    if (!resp.ok) return;
    const data = await resp.json();
    for (const r of (data.records || [])) {
      const k = normalizeSaintKey(r.name);
      if (k && !papalCanonMap.has(k)) papalCanonMap.set(k, r);
    }
  } catch {
    // Graceful fallback to inline saint.canonized text
  }
}

const SCRIPTURE_REF_RE = /\b(?:(?:1|2|3|I|II|III)\s+)?(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Tobit|Judith|Esther|Maccabees|Job|Psalms?|Proverbs|Ecclesiastes|Song of Songs|Wisdom|Sirach|Isaiah|Jeremiah|Lamentations|Baruch|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelation|Gospel of [A-Z][a-z]+)(?:\s+\d{1,3}(?:[:.,]\d{1,3}(?:[–-]\d{1,3})?)?)?\b/g;

function extractBookRefs(text) {
  const hits = String(text || '').match(SCRIPTURE_REF_RE) || [];
  const seen = new Set();
  const out = [];
  for (const h of hits) {
    const clean = h.trim();
    if (!seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
  }
  return out.slice(0, 3);
}

function getSaintProvenance(saint) {
  const rec = papalCanonMap.get(normalizeSaintKey(saint.name)) || papalCanonMap.get(normalizeSaintKey(saint.fullName));
  const canonText = String(saint.canonized || '');
  const popeMatch = rec?.pope || (canonText.match(/Pope\s+(?:St\.\s+|Saint\s+|Blessed\s+)?[A-Z][a-z]+(?:\s+[IVX]+)?/i)?.[0] || '');
  const authority = rec
    ? `${rec.pope}${rec.date ? ` (${rec.date})` : ''}`
    : canonText || 'See linked source record';
  const scriptureHits = extractBookRefs([
    ...(saint.story || []),
    ...(saint.miracles || []).map((m) => `${m.title || ''} ${m.description || ''} ${m.date || ''} ${m.explanation || ''}`),
    saint.quote?.source || ''
  ].join(' '));
  const bookOrDoc = scriptureHits.length
    ? scriptureHits.join('; ')
    : (saint.sourceTitle || 'Historical reference archive');
  const whereFrom = [saint.origin, saint.region].filter(Boolean).join(' · ') || 'See source record';
  const shortPope = popeMatch || (/pre[- ]?congregation/i.test(canonText) ? 'Pre-Congregation' : /tradition/i.test(canonText) ? 'Traditional' : /blessed/i.test(canonText) ? 'Beatified (see source)' : 'Catholic Record');
  const shortBook = scriptureHits[0] || (String(saint.sourceTitle || '').replace(/^Wikipedia\s*[—–-]\s*/i, '').slice(0, 34) || 'Source Archive');
  return {
    authority,
    shortPope,
    bookOrDoc,
    shortBook,
    whereFrom,
    decreeUrl: rec?.url || '',
    sourceUrl: saint.sourceUrl || '',
    sourceLabel: saint.sourceTitle || 'Reference Page'
  };
}

function getMiracleProvenance(saint, m) {
  const refs = extractBookRefs(`${m.title || ''} ${m.date || ''} ${m.description || ''} ${m.explanation || ''}`);
  const sourceUrl = m.sourceUrl || saint.sourceUrl || '';
  const whereFrom = saint.origin || saint.region || '';
  return {
    book: refs.length ? refs.join(', ') : (saint.sourceTitle || 'Encyclopedia / Historical Record'),
    whereFrom,
    sourceUrl
  };
}

function initInteractiveMotion(reducedMotion) {
  if (reducedMotion || window.matchMedia('(hover: none)').matches) return;

  // Pointer-reactive subtle parallax on the 3D hero collage
  const hero = document.querySelector('.hero');
  const collage = el('hero-collage');
  if (hero && collage) {
    let raf = 0;
    hero.addEventListener('pointermove', (e) => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        const rect = hero.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        collage.style.transform = `translate3d(${(nx * 14).toFixed(1)}px, ${(ny * 10).toFixed(1)}px, 0) rotateY(${(nx * 4.5).toFixed(2)}deg) rotateX(${(-ny * 3.5).toFixed(2)}deg)`;
        raf = 0;
      });
    }, { passive: true });
    hero.addEventListener('pointerleave', () => {
      collage.style.transform = '';
    });
  }

  // Cursor-tracking radial spotlight glow + real 3D perspective hover tilt on glass cards
  let activeTiltCard = null;
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.tilt-card, .saint-card, .artwork-card, .cat-entry, .mtype-card, .cal-card, .uni-card, .feast-today-card');
    if (activeTiltCard && activeTiltCard !== card) {
      activeTiltCard.style.removeProperty('--tilt-x');
      activeTiltCard.style.removeProperty('--tilt-y');
      activeTiltCard = null;
    }
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    card.style.setProperty('--mx', `${lx}px`);
    card.style.setProperty('--my', `${ly}px`);

    if (rect.width >= 140 && rect.height >= 90 && document.documentElement.getAttribute('data-theme') === 'dark') {
      const px = lx / Math.max(1, rect.width) - 0.5;
      const py = ly / Math.max(1, rect.height) - 0.5;
      const maxDeg = card.classList.contains('holo-card') ? 6 : card.classList.contains('bento-tile') ? 2.5 : 3;
      card.style.setProperty('--tilt-x', `${(-py * maxDeg).toFixed(2)}deg`);
      card.style.setProperty('--tilt-y', `${(px * maxDeg).toFixed(2)}deg`);
      activeTiltCard = card;
    }
  }, { passive: true });

  document.addEventListener('pointerleave', () => {
    if (activeTiltCard) {
      activeTiltCard.style.removeProperty('--tilt-x');
      activeTiltCard.style.removeProperty('--tilt-y');
      activeTiltCard = null;
    }
  });

  // Live Scroll-Driven HUD Chapter Indicator
  const hudNum = el('hud-num');
  const hudLabel = el('hud-label');
  const sections = [
    { id: 'top', num: '01', label: 'ORIGIN' },
    { id: 'manifesto', num: '02', label: 'ARCHIVE' },
    { id: 'miracles-gallery', num: '03', label: 'GALLERY' },
    { id: 'explore', num: '04', label: 'SAINTS' },
    { id: 'bible', num: '05', label: 'SCRIPTURE' },
    { id: 'universal', num: '06', label: 'INDEX 15K' },
    { id: 'calendar', num: '07', label: 'CALENDAR' },
    { id: 'guide', num: '08', label: 'PROTOCOL' },
    { id: 'councils', num: '09', label: 'COUNCILS' }
  ];
  if (hudNum && hudLabel && 'IntersectionObserver' in window) {
    const chObs = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const hit = sections.find((s) => s.id === entry.target.id);
          if (hit) {
            hudNum.textContent = hit.num;
            hudLabel.textContent = hit.label;
          }
        }
      }
    }, { rootMargin: '-38% 0px -52% 0px', threshold: 0 });
    for (const s of sections) {
      const node = el(s.id);
      if (node) chObs.observe(node);
    }
  }
}

// =====================================================================
// WORLD LANGUAGE SWITCHER (REAL FULL-PAGE TRANSLATION · 109 LANGUAGES)
// Uses Google Translate's official translate.goog web proxy for 100%
// full-page translation (every saint, miracle, Bible verse, modal, and
// button) across Android, iOS, Windows, macOS, and Linux—zero cookie
// failures! Falls back instantly to built-in UI dictionaries offline.
// =====================================================================
const RTL_LANGS = new Set(['ar', 'ur', 'he', 'fa', 'ps', 'sd', 'yi', 'ku']);
const PROD_ORIGIN = 'https://miraclesp.xyz/';
const TRANSLATE_PROXY_ORIGIN = 'https://miraclesp-xyz.translate.goog/';

function isTranslateProxyHost() {
  return location.hostname.endsWith('.translate.goog');
}

function isProductionHost() {
  return location.hostname === 'miraclesp.xyz' || location.hostname === 'www.miraclesp.xyz' || isTranslateProxyHost();
}

function buildTranslateProxyUrl(code) {
  const tl = encodeURIComponent(code);
  return `${TRANSLATE_PROXY_ORIGIN}?_x_tr_sl=en&_x_tr_tl=${tl}&_x_tr_hl=${tl}&_x_tr_pto=wapp`;
}

function getProxyActiveLang() {
  if (!isTranslateProxyHost()) return null;
  const params = new URLSearchParams(location.search);
  return params.get('_x_tr_tl') || null;
}

let origEnCaptured = false;

function captureEnglishOriginals() {
  if (origEnCaptured) return;
  origEnCaptured = true;
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    node.dataset.enOrig = node.textContent;
  });
  const heroTitleEl = el('hero-title');
  if (heroTitleEl) heroTitleEl.dataset.enHtml = heroTitleEl.innerHTML;
  const heroInput = el('hero-search-input');
  if (heroInput) heroInput.dataset.enPh = heroInput.placeholder;
  resetOriginalTextCache(document.body);
}

function applyBuiltInUiPack(code) {
  const pack = UI_TRANSLATIONS[code] || UI_TRANSLATIONS.en;
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.dataset.i18n;
    if (code === 'en') {
      if (node.dataset.enOrig) node.textContent = node.dataset.enOrig;
    } else if (pack[key]) {
      node.textContent = pack[key];
    }
  });
  const heroTitleEl = el('hero-title');
  if (heroTitleEl) {
    if (code === 'en') {
      heroTitleEl.innerHTML = heroTitleEl.dataset.enHtml || 'Miracles<br />that make people<br /><span class="hero-accent">wonder</span>';
    } else if (pack.heroTitle) {
      heroTitleEl.innerHTML = pack.heroTitle;
    }
  }
  const heroInput = el('hero-search-input');
  if (heroInput) {
    heroInput.placeholder = code === 'en' ? (heroInput.dataset.enPh || heroInput.placeholder) : (pack.searchPlaceholder || heroInput.placeholder);
  }
}

function getCurrentWikiHost() {
  const host = state.wikiLang || 'en';
  return `https://${host}.wikipedia.org/w/api.php`;
}

function applyLanguage(code, toastMsg = true, _allowRedirect = false) {
  const langObj = WORLD_LANGUAGES.find((l) => l.code === code) || WORLD_LANGUAGES[0];
  const prevLang = state.lang;
  state.lang = langObj.code;
  state.wikiLang = langObj.wiki || 'en';

  saveLanguage(langObj.code);
  document.documentElement.lang = langObj.code;
  document.documentElement.dir = RTL_LANGS.has(langObj.code) ? 'rtl' : 'ltr';
  const codeBadge = el('lang-code-label');
  if (codeBadge) {
    codeBadge.classList.add('notranslate');
    codeBadge.textContent = langObj.code.toUpperCase().slice(0, 2);
  }

  // Optional secondary link in modal (never auto-redirects out of installed PWA!)
  const fullLink = el('google-translate-full-link');
  if (fullLink) {
    if (langObj.code === 'en') {
      fullLink.href = PROD_ORIGIN;
      fullLink.textContent = 'View Original English ↗';
    } else {
      fullLink.href = buildTranslateProxyUrl(langObj.code);
      fullLink.textContent = `Open Web Copy (${langObj.name}) ↗`;
    }
  }

  // Always restore pure English originals before applying a new target language
  const switchCleanly = prevLang !== 'en' && prevLang !== langObj.code;
  if (switchCleanly || langObj.code === 'en') {
    applyBuiltInUiPack('en');
  }

  if (langObj.code === 'en') {
    void translatePage('en', {
      onStatus: () => {
        applyBuiltInUiPack('en');
        if (toastMsg) showToast('Language set to English');
      }
    });
  } else {
    // Apply instant built-in UI pack first (works offline / slow networks),
    // then run live full-page translation across EVERY remaining dynamic card, modal & text node!
    const startTranslation = () => {
      applyBuiltInUiPack(langObj.code);
      void translatePage(langObj.code, {
        root: document.body,
        onStatus: (status) => {
          if (!toastMsg) return;
          if (status === 'translating') {
            showToast(`Translating full app to ${langObj.native}…`);
          } else if (status === 'done') {
            showToast(`Translated to ${langObj.native} (${langObj.name}) ✓`);
          } else if (status === 'partial') {
            showToast(`Showing built-in ${langObj.native} — reconnect for full-page translation`);
          }
        }
      });
    };
    if (switchCleanly) {
      // Restore cached original English text nodes first, then translate cleanly into the new language
      void translatePage('en').then(() => {
        applyBuiltInUiPack('en');
        startTranslation();
      });
    } else {
      startTranslation();
    }
  }

  renderLanguageGrid(el('lang-search-input')?.value || '');

  if (state.uniQuery) {
    void loadUniversalSearch(state.uniQuery, state.uniMode, 0, false);
  }
}

function renderLanguageGrid(query = '') {
  const q = query.trim().toLowerCase();
  const filtered = WORLD_LANGUAGES.filter((l) =>
    !q || l.name.toLowerCase().includes(q) || l.native.toLowerCase().includes(q) || l.code.toLowerCase().includes(q)
  );

  el('lang-grid').innerHTML = filtered.map((l) => `
    <button class="lang-option ${state.lang === l.code ? 'active' : ''}" type="button" data-pick-lang="${escapeHtml(l.code)}">
      <strong>${escapeHtml(l.native)}</strong>
      <span>${escapeHtml(l.name)}${UI_TRANSLATIONS[l.code] ? ' · Built-in' : ''}</span>
    </button>
  `).join('');
}

function openLangModal() {
  renderLanguageGrid('');
  const m = el('lang-modal');
  m.classList.add('open');
  m.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  window.setTimeout(() => el('lang-search-input')?.focus(), 120);
}

function closeLangModal() {
  const m = el('lang-modal');
  m.classList.remove('open');
  m.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

// =====================================================================
// HERO & FEAST DAY SPOTLIGHT
// =====================================================================
function renderTodaySpotlight(overrideSaint = null) {
  const now = new Date();
  const m = now.getMonth() + 1;
  const d = now.getDate();

  let featured = overrideSaint || SAINTS.find((s) => s.feastMonth === m && s.feastDate === d);
  let label = overrideSaint ? `Featured Spotlight &middot; ${escapeHtml(overrideSaint.feastDay || 'Special')}` : `Today's Feast &middot; ${MONTHS[m - 1]} ${d}`;

  if (!featured) {
    const sorted = [...SAINTS].sort((a, b) => (a.feastMonth * 100 + a.feastDate) - (b.feastMonth * 100 + b.feastDate));
    featured = sorted.find((s) => (s.feastMonth * 100 + s.feastDate) >= (m * 100 + d)) || sorted[0];
    label = `Upcoming Feast &middot; ${escapeHtml(featured.feastDay)}`;
  }

  const card = el('feast-today-card');
  if (!card || !featured) return;

  card.innerHTML = `
    <div class="feast-today-media">
      <img
        src="${safeHttpUrl(featured.image, FALLBACK_PORTRAIT)}"
        data-fallback="${FALLBACK_PORTRAIT}"
        alt="${escapeHtml(featured.fullName)}"
        referrerpolicy="no-referrer"
      />
      <span class="feast-today-date">${label}</span>
    </div>
    <div class="feast-today-body">
      <p class="feast-today-kicker">Featured in the Archive</p>
      <h2 class="feast-today-name">${escapeHtml(featured.name)}</h2>
      <p class="feast-today-desc">${formatRichText(featured.shortSummary)}</p>
      <button class="feast-today-action" type="button" data-open-saint="${escapeHtml(featured.id)}">
        Read Story &amp; Miracles &rarr;
      </button>
    </div>
  `;
}

// =====================================================================
// MIRACLE MASTERPIECES & SACRED SHRINES GALLERY
// =====================================================================
function renderSpotlightGallery() {
  const container = el('spotlight-gallery');
  if (!container) return;

  container.innerHTML = MIRACLE_SPOTLIGHTS.map((item) => `
    <article class="artwork-card">
      <div class="artwork-frame" data-open-saint="${escapeHtml(item.saintId)}" role="button" tabindex="0" aria-label="Open ${escapeHtml(item.saintName)}">
        <img
          src="${safeHttpUrl(item.image, FALLBACK_ART)}"
          data-fallback="${FALLBACK_ART}"
          alt="${escapeHtml(item.title)}"
          loading="lazy"
          referrerpolicy="no-referrer"
        />
        <span class="artwork-tag">${escapeHtml(item.category)}</span>
      </div>
      <div class="artwork-body">
        <div class="artwork-meta">${escapeHtml(item.saintName)} &middot; ${escapeHtml(item.year)}</div>
        <h3 class="artwork-title" data-open-saint="${escapeHtml(item.saintId)}">${escapeHtml(item.title)}</h3>
        <p class="artwork-desc">${formatRichText(item.explanation)}</p>
        <div class="artwork-footer">
          <button class="reset-btn editorial-arrow-link" style="text-decoration:none;" type="button" data-open-saint="${escapeHtml(item.saintId)}">Examine the case &rarr;</button>
          ${item.commonsUrl
            ? `<a class="link-subtle" href="${safeHttpUrl(item.commonsUrl)}" target="_blank" rel="noopener noreferrer">Image source &nearr;</a>`
            : item.sourceUrl
              ? `<a class="link-subtle" href="${safeHttpUrl(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source &nearr;</a>`
              : ''}
        </div>
      </div>
    </article>
  `).join('');
}

// =====================================================================
// CURATED DIRECTORY (105+ SAINTS)
// =====================================================================
function populateFilterControls() {
  el('filter-region').innerHTML = REGIONS
    .map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`)
    .join('');

  el('filter-miracle').innerHTML = MIRACLE_CATEGORIES
    .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`)
    .join('');

  el('era-tabs').innerHTML = ERAS.map((era) => {
    const count = era.id === 'all' ? SAINTS.length : SAINTS.filter((s) => s.era === era.id).length;
    return `
      <button class="era-chip ${state.era === era.id ? 'active' : ''}" type="button" role="tab" aria-selected="${state.era === era.id}" data-era="${escapeHtml(era.id)}">
        <span class="numeral">${escapeHtml(era.numeral)}</span>
        <span>${escapeHtml(era.label)}</span>
        <span style="opacity:.65;font-size:.72rem;">(${count})</span>
      </button>
    `;
  }).join('');

  renderAlphaBar();
}

function renderAlphaBar() {
  const available = new Set(SAINTS.map((s) => cleanSortName(s)[0].toUpperCase()));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  el('alpha-bar').innerHTML = `
    <span class="alpha-label">Index:</span>
    <button class="alpha-btn ${state.letter === 'all' ? 'active' : ''}" type="button" data-letter="all">All</button>
    ${letters.map((ch) => `
      <button
        class="alpha-btn ${state.letter === ch ? 'active' : ''}"
        type="button"
        data-letter="${ch}"
        ${available.has(ch) ? '' : 'disabled'}
      >${ch}</button>
    `).join('')}
  `;
}

function getFilteredSaints() {
  const q = state.search.trim().toLowerCase();

  let list = SAINTS.filter((saint) => {
    if (state.onlySaved && !savedSaintsSet.has(saint.id)) return false;
    if (state.era !== 'all' && saint.era !== state.era) return false;
    if (state.region !== 'All Regions' && saint.region !== state.region) return false;
    if (state.miracle !== 'all' && !(saint.miracleCategories || []).includes(state.miracle)) return false;
    if (state.letter !== 'all' && (cleanSortName(saint)[0] || '').toUpperCase() !== state.letter) return false;

    if (q) {
      const haystack = [
        saint.name, saint.fullName, saint.title, saint.origin, saint.region,
        saint.feastDay, saint.shortSummary, saint.canonized,
        ...(saint.patronage || []), ...(saint.symbols || []),
        ...(saint.story || []),
        ...(saint.miracles || []).map((m) => `${m.title || ''} ${m.type || ''} ${m.description || ''} ${m.explanation || ''}`),
        saint.explanation?.historicalContext || '', saint.explanation?.spiritualMeaning || ''
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    }
    return true;
  });

  if (state.sort === 'alpha') {
    list.sort((a, b) => cleanSortName(a).localeCompare(cleanSortName(b)));
  } else if (state.sort === 'chronological') {
    list.sort((a, b) => (a.birthYear || 0) - (b.birthYear || 0));
  } else if (state.sort === 'newest') {
    list.sort((a, b) => (b.birthYear || 0) - (a.birthYear || 0));
  } else if (state.sort === 'feast') {
    list.sort((a, b) => ((a.feastMonth || 99) * 100 + (a.feastDate || 99)) - ((b.feastMonth || 99) * 100 + (b.feastDate || 99)));
  }

  return list;
}

function renderDirectory() {
  const filtered = getFilteredSaints();
  const visible = filtered.slice(0, state.visibleCount);
  const grid = el('saints-grid');
  const empty = el('empty-state');
  const countEl = el('results-count');
  const resetBtn = el('reset-filters-btn');
  const moreWrap = el('load-more-wrap');

  updateSavedUiCounters();

  const isFiltered =
    state.onlySaved ||
    state.search.trim() !== '' ||
    state.era !== 'all' ||
    state.region !== 'All Regions' ||
    state.miracle !== 'all' ||
    state.letter !== 'all';

  resetBtn.hidden = !isFiltered;
  countEl.innerHTML = filtered.length === SAINTS.length
    ? `Showing <strong>${visible.length}</strong> of <strong>${SAINTS.length}</strong> curated flagship saints`
    : `Found <strong>${filtered.length}</strong> matching saint${filtered.length === 1 ? '' : 's'}${filtered.length > visible.length ? ` (showing ${visible.length})` : ''}`;

  if (filtered.length === 0) {
    grid.innerHTML = '';
    empty.hidden = false;
    moreWrap.innerHTML = '';
    return;
  }

  empty.hidden = true;
  grid.innerHTML = visible.map((saint) => {
    const era = getEraLabel(saint.era);
    const mCount = (saint.miracles || []).length;
    const isSaved = savedSaintsSet.has(saint.id);
    const prov = getSaintProvenance(saint);
    return `
      <article class="saint-card" data-open-saint="${escapeHtml(saint.id)}" role="button" tabindex="0" aria-label="Read about ${escapeHtml(saint.name)}">
        <div class="saint-portrait${!saint.image ? ' is-fallback' : ''}">
          <img
            src="${safeHttpUrl(saint.image, FALLBACK_PORTRAIT)}"
            data-fallback="${FALLBACK_PORTRAIT}"
            alt="${escapeHtml(saint.fullName)}"
            loading="lazy"
            referrerpolicy="no-referrer"
          />
          <span class="saint-era-badge">${escapeHtml(era.numeral)} &middot; ${escapeHtml(saint.region === 'Middle East & Africa' ? 'East & Africa' : saint.region)}</span>
          <button class="saint-save-btn${isSaved ? ' saved' : ''}" type="button" data-save-saint="${escapeHtml(saint.id)}" aria-label="${isSaved ? 'Remove from saved saints' : 'Save saint'}" aria-pressed="${isSaved}" title="${isSaved ? 'Saved' : 'Save saint'}">${isSaved ? '&#9733;' : '&#9734;'}</button>
          <div class="saint-feast-pill">
            <span>Feast: ${escapeHtml(saint.feastDay)}</span>
            <span class="saint-miracle-count">${mCount} miracle${mCount === 1 ? '' : 's'}</span>
          </div>
        </div>
        <div class="saint-card-body">
          <span class="saint-card-eyebrow">${escapeHtml(saint.category || (/blessed/i.test(saint.title || '') ? 'BLESSED' : /miracle/i.test(saint.title || '') ? 'MIRACLE' : 'SAINT'))}</span>
          <h3 class="saint-card-name">${escapeHtml(saint.name)}</h3>
          <p class="saint-card-title">${escapeHtml(saint.title)}</p>
          <p class="saint-card-dates">${escapeHtml(saint.lived)}${saint.origin && !saint.title.toLowerCase().includes(saint.origin.toLowerCase().slice(0, 16)) && !saint.origin.toLowerCase().includes(saint.title.toLowerCase().slice(0, 16)) ? ` &middot; ${escapeHtml(saint.origin)}` : ''}</p>
          <p class="saint-card-summary">${formatRichText(saint.shortSummary)}</p>
          <div class="saint-card-prov" title="Authority and source reference">
            <span><strong>Authority:</strong> ${escapeHtml(prov.shortPope)}</span>
            <span><strong>Source:</strong> ${escapeHtml(prov.shortBook)}</span>
          </div>
          <div class="patron-row">
            ${(saint.patronage || []).slice(0, 3).map((p) => `<span class="patron-tag">${escapeHtml(p)}</span>`).join('')}
          </div>
          <div class="saint-card-footer">
            <span class="editorial-arrow-link">Read the story &rarr;</span>
          </div>
        </div>
      </article>
    `;
  }).join('');

  if (filtered.length > visible.length) {
    const remaining = filtered.length - visible.length;
    moreWrap.innerHTML = `
      <button class="btn-primary" type="button" id="load-more-btn">Load More (${remaining} remaining)</button>
      <button class="btn-secondary" type="button" id="show-all-btn">Show All ${filtered.length}</button>
    `;
    el('load-more-btn').addEventListener('click', () => {
      state.visibleCount += PAGE_STEP;
      renderDirectory();
    });
    el('show-all-btn').addEventListener('click', () => {
      state.visibleCount = filtered.length;
      renderDirectory();
    });
  } else {
    moreWrap.innerHTML = '';
  }

  document.querySelectorAll('#era-tabs .era-chip').forEach((btn) => {
    const active = btn.dataset.era === state.era;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.alpha-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.letter === state.letter);
  });
}

function resetFilters() {
  state.onlySaved = false;
  state.search = '';
  state.era = 'all';
  state.region = 'All Regions';
  state.miracle = 'all';
  state.letter = 'all';
  state.visibleCount = PAGE_STEP;
  if (el('filter-search')) el('filter-search').value = '';
  if (el('hero-search-input')) el('hero-search-input').value = '';
  if (el('filter-region')) el('filter-region').value = 'All Regions';
  if (el('filter-miracle')) el('filter-miracle').value = 'all';
  renderDirectory();
}

// =====================================================================
// COMPLETE 73-BOOK CATHOLIC BIBLE READER (DRC + WEB)
// =====================================================================
function initBibleControls() {
  el('featured-passages').innerHTML = FEATURED_PASSAGES.map((p) => `
    <button class="passage-chip" type="button" data-bible-jump="${p.nr}:${p.chapter}">${escapeHtml(p.label)}</button>
  `).join('');

  el('bible-book-select').innerHTML = CATHOLIC_BIBLE_BOOKS.map((b) =>
    `<option value="${b.nr}">${escapeHtml(b.name)}${b.deuterocanon ? ' ★' : ''} (${b.testament})</option>`
  ).join('');

  renderBibleChapterOptions();
  renderBibleBooksGrid();
}

function renderBibleChapterOptions() {
  const book = CATHOLIC_BIBLE_BOOKS.find((b) => b.nr === state.bibleBookNr) || CATHOLIC_BIBLE_BOOKS[0];
  el('bible-book-select').value = String(book.nr);
  el('bible-chapter-select').innerHTML = Array.from({ length: book.chapters }, (_, i) =>
    `<option value="${i + 1}">Chapter ${i + 1}</option>`
  ).join('');
  el('bible-chapter-select').value = String(Math.min(state.bibleChapter, book.chapters));
}

function renderBibleBooksGrid() {
  const q = state.bibleBookSearch.trim().toLowerCase();
  const list = CATHOLIC_BIBLE_BOOKS.filter((b) => {
    if (state.bibleTab === 'OT' && b.testament !== 'OT') return false;
    if (state.bibleTab === 'NT' && b.testament !== 'NT') return false;
    if (state.bibleTab === 'deut' && !b.deuterocanon) return false;
    if (q) {
      return `${b.name} ${b.group} ${b.summary}`.toLowerCase().includes(q);
    }
    return true;
  });

  el('bible-books-grid').innerHTML = list.map((b) => `
    <button class="book-card ${b.nr === state.bibleBookNr ? 'active' : ''}" type="button" data-bible-book="${b.nr}">
      <div class="book-card-top">
        <span class="book-group">${escapeHtml(b.group)}</span>
        ${b.deuterocanon ? '<span class="deut-pill">Deuterocanon</span>' : ''}
      </div>
      <div class="book-name">${escapeHtml(b.name)}</div>
      <p class="book-ch-count">${b.chapters} chapter${b.chapters === 1 ? '' : 's'}</p>
      <p class="book-summary">${escapeHtml(b.summary)}</p>
    </button>
  `).join('');

  document.querySelectorAll('[data-bible-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.bibleTab === state.bibleTab);
  });
}

function renderBibleVerses() {
  const book = CATHOLIC_BIBLE_BOOKS.find((b) => b.nr === state.bibleBookNr) || CATHOLIC_BIBLE_BOOKS[0];
  const container = el('bible-verses');
  container.style.setProperty('--bible-size', `${state.bibleFontPx}px`);

  const q = state.bibleVerseFilter.trim().toLowerCase();
  const filtered = state.bibleVerses.filter((v) =>
    !q || String(v.verse).includes(q) || v.text.toLowerCase().includes(q)
  );

  if (filtered.length === 0) {
    container.innerHTML = `<p class="bible-loading">No verses match "${escapeHtml(q)}" in ${escapeHtml(book.name)} ${state.bibleChapter}.</p>`;
    return;
  }

  container.innerHTML = filtered.map((v) => `
    <span class="verse-line" data-copy-verse="${escapeHtml(`${book.name} ${state.bibleChapter}:${v.verse} — "${v.text.trim()}"`)}">
      <sup class="verse-num">${escapeHtml(v.verse)}</sup>${escapeHtml(v.text.trim())}
    </span>
  `).join('');
}

async function loadBibleChapter(nr, chapter, scrollToReader = false) {
  const book = CATHOLIC_BIBLE_BOOKS.find((b) => b.nr === Number(nr)) || CATHOLIC_BIBLE_BOOKS[0];
  const ch = Math.max(1, Math.min(Number(chapter) || 1, book.chapters));
  state.bibleBookNr = book.nr;
  state.bibleChapter = ch;
  state.bibleVerseFilter = '';
  el('bible-verse-filter').value = '';

  renderBibleChapterOptions();
  renderBibleBooksGrid();

  el('bible-meta').textContent = `${book.testament === 'OT' ? 'Old Testament' : 'New Testament'} · ${book.group}${book.deuterocanon ? ' · Deuterocanonical' : ''}`;
  el('bible-chapter-title').textContent = `${book.name} ${ch}`;
  el('bible-summary').textContent = book.summary;
  el('bible-verses').innerHTML = `<p class="bible-loading">Loading ${escapeHtml(book.name)} Chapter ${ch}…</p>`;

  if (scrollToReader) {
    el('bible-reader').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  try {
    let verses = [];
    if (state.bibleTranslation === 'drc') {
      const resp = await fetch(`https://api.getbible.net/v2/douayrheims/${book.nr}/${ch}.json`);
      if (!resp.ok) throw new Error('DRC fetch failed');
      const data = await resp.json();
      verses = (data.verses || []).map((v) => ({ verse: v.verse, text: v.text }));
    } else {
      const resp = await fetch(`https://bible-api.com/${encodeURIComponent(book.webName)}+${ch}?translation=web`);
      if (!resp.ok) throw new Error('WEB fetch failed');
      const data = await resp.json();
      verses = (data.verses || []).map((v) => ({ verse: v.verse, text: v.text }));
    }
    state.bibleVerses = verses;
    renderBibleVerses();
  } catch {
    // Automatic secondary fallback between DRC and WEB
    try {
      const fallbackUrl = state.bibleTranslation === 'drc'
        ? `https://bible-api.com/${encodeURIComponent(book.webName)}+${ch}?translation=web`
        : `https://api.getbible.net/v2/douayrheims/${book.nr}/${ch}.json`;
      const resp = await fetch(fallbackUrl);
      if (!resp.ok) throw new Error('Fallback failed');
      const data = await resp.json();
      state.bibleVerses = (data.verses || []).map((v) => ({ verse: v.verse, text: v.text }));
      renderBibleVerses();
    } catch {
      el('bible-verses').innerHTML = `<p class="bible-loading">Could not load Scripture right now. You can read directly at <a href="https://bible.usccb.org/bible" target="_blank" rel="noopener noreferrer">USCCB Bible &nearr;</a>.</p>`;
    }
  }
}

function stepBibleChapter(delta) {
  const idx = CATHOLIC_BIBLE_BOOKS.findIndex((b) => b.nr === state.bibleBookNr);
  const book = CATHOLIC_BIBLE_BOOKS[idx];
  if (!book) return;
  const nextCh = state.bibleChapter + delta;
  if (nextCh >= 1 && nextCh <= book.chapters) {
    void loadBibleChapter(book.nr, nextCh);
  } else if (delta > 0 && idx + 1 < CATHOLIC_BIBLE_BOOKS.length) {
    void loadBibleChapter(CATHOLIC_BIBLE_BOOKS[idx + 1].nr, 1);
  } else if (delta < 0 && idx - 1 >= 0) {
    const prevBook = CATHOLIC_BIBLE_BOOKS[idx - 1];
    void loadBibleChapter(prevBook.nr, prevBook.chapters);
  }
}

// =====================================================================
// UNIVERSAL 10,000+ LIVE SAINTS & MIRACLES EXPLORER (MULTILINGUAL!)
// =====================================================================
function safeWikiLang(code) {
  const s = String(code || 'en').trim().toLowerCase();
  return /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(s) ? s : 'en';
}

function normalizeDirectWikiPage(p, wikiLang) {
  const imgFile = p.pageimage || null;
  const host = safeWikiLang(wikiLang);
  return {
    title: p.title || '',
    extract: (p.extract || '').trim(),
    description: p.description || '',
    thumb: p.thumbnail?.source ? p.thumbnail.source.split('?')[0] : null,
    imageFile: imgFile,
    commonsUrl: imgFile ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(imgFile)}` : null,
    sourceUrl: p.fullurl || `https://${host}.wikipedia.org/wiki/${encodeURIComponent((p.title || '').replace(/ /g, '_'))}`
  };
}

async function fetchWikiDirect(directParams, wikiLang = 'en') {
  const host = safeWikiLang(wikiLang);
  const qs = new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...directParams });
  const resp = await fetch(`https://${host}.wikipedia.org/w/api.php?${qs.toString()}`);
  if (!resp.ok) throw new Error('Archive unavailable');
  return await resp.json();
}

function renderUniversalTabs() {
  el('universal-cat-tabs').innerHTML = UNIVERSAL_CATEGORIES.map((c) => `
    <button
      class="era-chip ${!state.uniQuery && state.uniCategory === c.id ? 'active' : ''}"
      type="button"
      role="tab"
      aria-selected="${!state.uniQuery && state.uniCategory === c.id}"
      data-uni-cat="${escapeHtml(c.id)}"
    >${escapeHtml(c.label)}</button>
  `).join('');
}

function renderUniversalGrid() {
  const grid = el('universal-grid');
  const status = el('universal-status');
  const moreWrap = el('universal-more-wrap');

  if (state.uniLoading && state.uniItems.length === 0) {
    status.textContent = 'Loading live global entries…';
    grid.innerHTML = Array.from({ length: 8 }, () => '<div class="uni-skeleton" aria-hidden="true"></div>').join('');
    moreWrap.innerHTML = '';
    return;
  }

  if (state.uniItems.length === 0) {
    status.textContent = 'No live entries found for this filter. Try another search term or switch back to English.';
    grid.innerHTML = '';
    moreWrap.innerHTML = '';
    return;
  }

  if (state.uniQuery) {
    const hitsLabel = state.uniTotalHits ? ` from ~${state.uniTotalHits.toLocaleString()} indexed articles` : '';
    status.innerHTML = `Showing <strong>${state.uniItems.length}</strong> live results (${state.wikiLang.toUpperCase()}) for &ldquo;${escapeHtml(state.uniQuery)}&rdquo;${hitsLabel}`;
  } else {
    const catObj = UNIVERSAL_CATEGORIES.find((c) => c.id === state.uniCategory);
    status.innerHTML = `Browsing <strong>${escapeHtml(catObj?.label || 'Catholic Saints')}</strong> &mdash; <strong>${state.uniItems.length}</strong> loaded live (tap any card for full biography &amp; source)`;
  }

  grid.innerHTML = state.uniItems.map((item) => `
    <article class="uni-card" data-open-uni="${escapeHtml(item.title)}" role="button" tabindex="0" aria-label="Open ${escapeHtml(item.title)}">
      <div class="uni-thumb-wrap">
        <img
          src="${safeHttpUrl(item.thumb, FALLBACK_ART)}"
          data-fallback="${FALLBACK_ART}"
          alt="${escapeHtml(item.title)}"
          loading="lazy"
          referrerpolicy="no-referrer"
        />
        <span class="uni-badge">${state.uniQuery ? 'Live Search' : 'Archive'}</span>
      </div>
      <div class="uni-body">
        <h3 class="uni-title">${escapeHtml(item.title)}</h3>
        ${item.description ? `<p class="uni-desc">${escapeHtml(item.description)}</p>` : ''}
        <p class="uni-extract">${escapeHtml(item.extract || 'Tap to load full biography, verified artwork, and source attribution.')}</p>
      </div>
    </article>
  `).join('');

  const hasMore = state.uniQuery ? state.uniNextOffset !== null : Boolean(state.uniContinue);
  if (hasMore) {
    moreWrap.innerHTML = `
      <button class="btn-primary" type="button" id="uni-load-more-btn" ${state.uniLoading ? 'disabled' : ''}>
        ${state.uniLoading ? 'Loading…' : 'Load More Entries'}
      </button>
    `;
    el('uni-load-more-btn').addEventListener('click', () => {
      if (state.uniQuery) {
        void loadUniversalSearch(state.uniQuery, state.uniMode, state.uniNextOffset, true);
      } else {
        void loadUniversalCategory(state.uniCategory, state.uniContinue, true);
      }
    });
  } else {
    moreWrap.innerHTML = '';
  }
}

async function loadUniversalCategory(catId, cont = null, append = false) {
  const cat = UNIVERSAL_CATEGORIES.find((c) => c.id === catId) || UNIVERSAL_CATEGORIES[0];
  state.uniCategory = cat.id;
  state.uniQuery = '';
  state.uniLoading = true;
  if (!append) {
    state.uniItems = [];
    state.uniContinue = null;
  }
  renderUniversalTabs();
  renderUniversalGrid();

  try {
    const directParams = {
      action: 'query',
      generator: 'categorymembers',
      gcmtitle: cat.wikiCat,
      gcmtype: 'page',
      gcmlimit: '16',
      prop: 'pageimages|extracts|description|info',
      inprop: 'url',
      piprop: 'thumbnail|name',
      pithumbsize: '480',
      exintro: '1',
      explaintext: '1',
      exchars: '260',
      exlimit: 'max'
    };
    if (cont) directParams.gcmcontinue = cont;

    const data = await fetchWikiDirect(directParams, 'en');
    const items = (data.query?.pages || []).filter((p) => p.ns === 0).map((p) => normalizeDirectWikiPage(p, 'en'));
    state.uniItems = append ? [...state.uniItems, ...items] : items;
    state.uniContinue = data.continue?.gcmcontinue || null;
    state.uniNextOffset = null;
  } catch {
    el('universal-status').textContent = 'Live archive temporarily unreachable. Browse all 105 curated flagship saints above.';
  } finally {
    state.uniLoading = false;
    renderUniversalGrid();
  }
}

async function loadUniversalSearch(query, mode = 'saints', offset = 0, append = false) {
  const clean = query.trim();
  if (clean.length < 2) return;
  state.uniQuery = clean;
  state.uniMode = mode;
  state.uniLoading = true;
  if (!append) {
    state.uniItems = [];
    state.uniNextOffset = null;
    state.uniTotalHits = null;
  }
  renderUniversalTabs();
  renderUniversalGrid();

  const wLang = state.wikiLang || 'en';
  try {
    const scopedQ = wLang === 'en'
      ? (mode === 'miracles'
        ? `${clean} Catholic miracle OR apparition OR shrine`
        : `${clean} Catholic saint OR martyr OR blessed`)
      : clean;
    const data = await fetchWikiDirect({
      action: 'query',
      generator: 'search',
      gsrsearch: scopedQ,
      gsrlimit: '16',
      gsroffset: String(offset),
      prop: 'pageimages|extracts|description|info',
      inprop: 'url',
      piprop: 'thumbnail|name',
      pithumbsize: '480',
      exintro: '1',
      explaintext: '1',
      exchars: '260',
      exlimit: 'max'
    }, wLang);

    const items = (data.query?.pages || [])
      .sort((a, b) => (a.index || 0) - (b.index || 0))
      .map((p) => normalizeDirectWikiPage(p, wLang));

    state.uniItems = append ? [...state.uniItems, ...items] : items;
    state.uniNextOffset = data.continue?.gsroffset ?? null;
    state.uniTotalHits = data.query?.searchinfo?.totalhits ?? null;
    state.uniContinue = null;
  } catch {
    el('universal-status').textContent = 'Live search temporarily unavailable. Please try again shortly.';
  } finally {
    state.uniLoading = false;
    renderUniversalGrid();
  }
}

async function openUniversalModal(title) {
  state.activeSaintId = null;
  state.activeUniversalTitle = title;

  const content = el('modal-content');
  content.style.setProperty('--reader-size', `${state.readerFontPx}px`);
  content.innerHTML = `<div class="modal-body"><p class="prose-text">Loading verified biography and image source for <strong>${escapeHtml(title)}</strong>…</p></div>`;

  const backdrop = el('saint-modal');
  backdrop.classList.add('open');
  backdrop.setAttribute('aria-hidden', 'false');
  backdrop.scrollTop = 0;
  document.body.style.overflow = 'hidden';

  const wLang = state.uniQuery ? (state.wikiLang || 'en') : 'en';
  try {
    const data = await fetchWikiDirect({
      action: 'query',
      redirects: '1',
      titles: title,
      prop: 'pageimages|extracts|description|info',
      inprop: 'url',
      piprop: 'thumbnail|name',
      pithumbsize: '720',
      exintro: '1',
      explaintext: '1',
      exlimit: '1'
    }, wLang);

    const page = normalizeDirectWikiPage((data.query?.pages || [])[0] || { title }, wLang);
    const paragraphs = (page.extract || 'Full historical details are available at the linked reference source below.')
      .split(/\n+/)
      .filter((p) => p.trim().length > 0);

    content.innerHTML = `
      <div class="modal-hero">
        <figure class="modal-portrait-wrap">
          <div class="modal-portrait-frame">
            <img
              src="${safeHttpUrl(page.thumb, FALLBACK_ART)}"
              data-fallback="${FALLBACK_ART}"
              alt="${escapeHtml(page.title)}"
              referrerpolicy="no-referrer"
            />
          </div>
          <figcaption class="source-caption">
            ${page.description ? `<div>${escapeHtml(page.description)}</div>` : ''}
            ${page.imageFile ? `<div style="opacity:.78;margin-top:2px;">File: ${escapeHtml(page.imageFile.replaceAll('_', ' '))}</div>` : ''}
            <div class="source-caption-links">
              ${page.commonsUrl ? `<a href="${safeHttpUrl(page.commonsUrl)}" target="_blank" rel="noopener noreferrer">Image Source (Commons) &nearr;</a>` : ''}
              <a href="${safeHttpUrl(page.sourceUrl)}" target="_blank" rel="noopener noreferrer">Full Article Source &nearr;</a>
            </div>
          </figcaption>
        </figure>
        <div>
          <p class="modal-era-line">Universal 10,000+ Archive &middot; Live Entry</p>
          <h2 class="modal-saint-name" id="modal-title">${escapeHtml(page.title)}</h2>
          ${page.description ? `<p class="modal-saint-title">${escapeHtml(page.description)}</p>` : ''}
          <p class="prose-text" style="font-size:0.94rem;">Loaded live from the public Wikipedia &amp; Wikimedia Commons archive.</p>
          <div style="margin-top:18px;">
            <a class="btn-primary" href="${safeHttpUrl(page.sourceUrl)}" target="_blank" rel="noopener noreferrer">Read Complete Source Article &nearr;</a>
          </div>
        </div>
      </div>
      <div class="modal-body">
        <section class="prose-section">
          <h3>Encyclopedia Summary</h3>
          <div class="prose-text">
            ${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
          </div>
        </section>
      </div>
    `;
  } catch {
    content.innerHTML = `<div class="modal-body"><p>Could not load details right now. Please try again shortly.</p></div>`;
  }
}

// =====================================================================
// FEAST DAY CALENDAR & MIRACLE TAXONOMY
// =====================================================================
function renderCalendar() {
  const now = new Date();
  const todayMonth = now.getMonth() + 1;
  const todayDate = now.getDate();

  el('month-tabs').innerHTML = MONTHS.map((name, idx) => {
    const mNum = idx + 1;
    const count = SAINTS.filter((s) => s.feastMonth === mNum).length;
    return `
      <button class="month-btn ${state.selectedMonth === mNum ? 'active' : ''}" type="button" role="tab" aria-selected="${state.selectedMonth === mNum}" data-month="${mNum}">
        ${name.slice(0, 3)} <span style="opacity:.68;">(${count})</span>
      </button>
    `;
  }).join('');

  const saintsInMonth = SAINTS
    .filter((s) => s.feastMonth === state.selectedMonth && s.feastDate >= 1 && s.feastDay !== 'See Source Archive')
    .sort((a, b) => a.feastDate - b.feastDate);

  el('calendar-grid').innerHTML = saintsInMonth.map((s) => {
    const isToday = s.feastMonth === todayMonth && s.feastDate === todayDate;
    return `
      <button class="cal-card ${isToday ? 'today' : ''}" type="button" data-open-saint="${escapeHtml(s.id)}">
        <img
          class="cal-thumb${!s.image ? ' is-fallback' : ''}"
          src="${safeHttpUrl(s.image, FALLBACK_PORTRAIT)}"
          data-fallback="${FALLBACK_PORTRAIT}"
          alt="${escapeHtml(s.name)}"
          loading="lazy"
          referrerpolicy="no-referrer"
        />
        <div>
          <div class="cal-date">${escapeHtml(s.feastDay)}${isToday ? ' &middot; Today' : ''}</div>
          <div class="cal-name">${escapeHtml(s.name)}</div>
          <p class="cal-sub">${escapeHtml(s.title)}</p>
        </div>
      </button>
    `;
  }).join('');
}

function renderMiracleTypes() {
  el('miracle-types-grid').innerHTML = MIRACLE_CATEGORIES
    .filter((c) => c.id !== 'all')
    .map((c) => {
      const count = SAINTS.filter((s) => s.miracleCategories.includes(c.id)).length;
      return `
        <button class="mtype-card" type="button" data-filter-miracle="${escapeHtml(c.id)}">
          <h4>${escapeHtml(c.label)}</h4>
          <p>${escapeHtml(c.desc)}</p>
          <span class="mtype-count">${count} curated saints &rarr;</span>
        </button>
      `;
    }).join('');
}

// =====================================================================
// CURATED SAINT DETAIL READER MODAL
// =====================================================================
function openSaintModal(saintId, pushHash = true) {
  const saint = SAINTS.find((s) => s.id === saintId);
  if (!saint) return;

  state.activeSaintId = saint.id;
  state.activeUniversalTitle = null;
  const era = getEraLabel(saint.era);

  const relatedSaints = (saint.related || [])
    .map((id) => SAINTS.find((x) => x.id === id))
    .filter(Boolean);

  const content = el('modal-content');
  content.style.setProperty('--reader-size', `${state.readerFontPx}px`);

  content.innerHTML = `
    <div class="modal-hero">
      <figure class="modal-portrait-wrap">
        <div class="modal-portrait-frame">
          <img
            src="${safeHttpUrl(saint.image, FALLBACK_PORTRAIT)}"
            data-fallback="${FALLBACK_PORTRAIT}"
            alt="${escapeHtml(saint.fullName)}"
            referrerpolicy="no-referrer"
          />
        </div>
        <figcaption class="source-caption">
          ${saint.imageCaption ? `<div>${escapeHtml(saint.imageCaption)}</div>` : ''}
          ${saint.imageFile ? `<div style="opacity:.78;margin-top:2px;">File: ${escapeHtml(saint.imageFile.replaceAll('_', ' '))}</div>` : ''}
          <div class="source-caption-links">
            ${saint.commonsUrl ? `<a href="${safeHttpUrl(saint.commonsUrl)}" target="_blank" rel="noopener noreferrer">Image Source (Commons) &nearr;</a>` : ''}
            ${saint.sourceUrl ? `<a href="${safeHttpUrl(saint.sourceUrl)}" target="_blank" rel="noopener noreferrer">Biography Source &nearr;</a>` : ''}
          </div>
        </figcaption>
      </figure>

      <div>
        <div class="modal-era-row">
          <p class="modal-era-line">Era ${escapeHtml(era.numeral)} &middot; ${escapeHtml(era.label)} &middot; ${escapeHtml(saint.region)}</p>
          <button class="modal-save-btn${savedSaintsSet.has(saint.id) ? ' saved' : ''}" type="button" data-save-saint="${escapeHtml(saint.id)}" aria-pressed="${savedSaintsSet.has(saint.id)}">${savedSaintsSet.has(saint.id) ? '&#9733; Saved' : '&#9734; Save Saint'}</button>
        </div>
        <h2 class="modal-saint-name" id="modal-title">${escapeHtml(saint.name)}</h2>
        <p class="modal-saint-full">${escapeHtml(saint.fullName)}</p>
        <p class="modal-saint-title">${escapeHtml(saint.title)}</p>

        <dl class="meta-ledger">
          <div class="meta-item"><dt>Feast Day</dt><dd>${escapeHtml(saint.feastDay)}</dd></div>
          <div class="meta-item"><dt>Lived</dt><dd>${escapeHtml(saint.lived)}</dd></div>
          ${saint.origin && saint.origin.toLowerCase() !== (saint.title || '').toLowerCase() ? `<div class="meta-item"><dt>Origin / Ministry</dt><dd>${escapeHtml(saint.origin)}</dd></div>` : ''}
          <div class="meta-item"><dt>Canonized / Status</dt><dd>${escapeHtml(saint.canonized)}</dd></div>
          ${(saint.patronage || []).length ? `<div class="meta-item"><dt>Patronage</dt><dd>${escapeHtml((saint.patronage || []).join(', '))}</dd></div>` : ''}
          ${(saint.symbols || []).length ? `<div class="meta-item"><dt>Iconography &amp; Symbols</dt><dd>${escapeHtml((saint.symbols || []).join(', '))}</dd></div>` : ''}
        </dl>

        <div class="detail-quote">
          <blockquote>&ldquo;${escapeHtml(saint.quote.text)}&rdquo;</blockquote>
          <cite>&mdash; ${escapeHtml(saint.quote.source)}</cite>
        </div>
      </div>
    </div>

    <div class="modal-body">
      ${(() => {
        const prov = getSaintProvenance(saint);
        return `
          <section class="provenance-ledger" aria-label="Source and provenance">
            <div class="provenance-head">
              <span class="provenance-eyebrow">&#10022; WHERE THIS RECORD COMES FROM</span>
              ${prov.decreeUrl ? `<a class="provenance-link" href="${safeHttpUrl(prov.decreeUrl)}" target="_blank" rel="noopener noreferrer">Papal List &nearr;</a>` : (prov.sourceUrl ? `<a class="provenance-link" href="${safeHttpUrl(prov.sourceUrl)}" target="_blank" rel="noopener noreferrer">Primary Record &nearr;</a>` : '')}
            </div>
            <dl class="provenance-grid">
              <div>
                <dt>Pope / Authority</dt>
                <dd>${escapeHtml(prov.authority)}</dd>
              </div>
              <div>
                <dt>Book / Scripture / Source</dt>
                <dd>${escapeHtml(prov.bookOrDoc)}</dd>
              </div>
              <div>
                <dt>Where From / Origin</dt>
                <dd>${escapeHtml(prov.whereFrom)}</dd>
              </div>
            </dl>
          </section>
        `;
      })()}

      <section class="prose-section">
        <h3>The Life &amp; Story</h3>
        <div class="prose-text">
          ${saint.story.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
        </div>
      </section>

      <section class="prose-section">
        <h3>Recorded Miracles &amp; Explanations</h3>
        ${saint.miracles.map((m) => {
          const isCanon = /canonization|verified/i.test(m.type);
          const mProv = getMiracleProvenance(saint, m);
          return `
            <article class="miracle-item">
              <div class="miracle-head">
                <h4 class="miracle-title">${escapeHtml(m.title)}</h4>
                <span class="miracle-type-badge ${isCanon ? 'canon' : ''}">${escapeHtml(m.type)}</span>
              </div>
              <p class="miracle-date">${escapeHtml(m.date)}</p>
              <p class="miracle-desc">${escapeHtml(m.description)}</p>
              <div class="miracle-explanation">
                <strong>Explanation &amp; Source Context</strong>
                ${escapeHtml(m.explanation)}
                <div class="miracle-prov-row">
                  <span><strong>Book / Source:</strong> ${escapeHtml(mProv.book)}</span>
                  ${mProv.whereFrom ? `<span><strong>Origin:</strong> ${escapeHtml(mProv.whereFrom)}</span>` : ''}
                  ${mProv.sourceUrl ? `<a class="link-subtle" href="${safeHttpUrl(mProv.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open source &nearr;</a>` : ''}
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </section>

      <section class="prose-section">
        <h3>Historical Context &amp; Spiritual Meaning</h3>
        <div class="explanation-grid">
          <div class="expl-card">
            <h4>Historical Context</h4>
            <p>${escapeHtml(saint.explanation.historicalContext)}</p>
          </div>
          <div class="expl-card">
            <h4>Spiritual Meaning</h4>
            <p>${escapeHtml(saint.explanation.spiritualMeaning)}</p>
          </div>
          <div class="expl-card">
            <h4>Why the Church Honors This Saint</h4>
            <p>${escapeHtml(saint.explanation.whyHonored)}</p>
          </div>
        </div>
      </section>

      ${saint.gallery && saint.gallery.length > 0 ? `
        <section class="prose-section">
          <h3>Related Masterpieces &amp; Pilgrimage Sites</h3>
          <div class="extra-gallery-grid">
            ${saint.gallery.map((g) => `
              <figure class="extra-art-card">
                <img
                  src="${safeHttpUrl(g.thumb, FALLBACK_ART)}"
                  data-fallback="${FALLBACK_ART}"
                  alt="${escapeHtml(g.sourceTitle)}"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                />
                <figcaption>
                  <strong>${escapeHtml(g.sourceTitle)}</strong>
                  ${g.caption ? `<div>${escapeHtml(g.caption)}</div>` : ''}
                  ${g.commonsUrl ? `<a href="${safeHttpUrl(g.commonsUrl)}" target="_blank" rel="noopener noreferrer">View Wikimedia Source &nearr;</a>` : ''}
                </figcaption>
              </figure>
            `).join('')}
          </div>
        </section>
      ` : ''}

      <section class="prose-section">
        <div class="prayer-box">
          <h4>Short Reflection &amp; Prayer</h4>
          <p>&ldquo;${escapeHtml(saint.prayer)}&rdquo;</p>
        </div>
      </section>

      <section class="prose-section">
        <h3>Entry Source &amp; Reference Links</h3>
        <div class="sources-box">
          <ul class="sources-list">
            <li>
              <span><strong>Encyclopedia Biography:</strong> ${escapeHtml(saint.sourceTitle)}</span>
              <a href="${safeHttpUrl(saint.sourceUrl)}" target="_blank" rel="noopener noreferrer">Read Source &nearr;</a>
            </li>
            ${saint.commonsUrl ? `
              <li>
                <span><strong>Image File (author &amp; licence on linked page):</strong> Wikimedia Commons (${escapeHtml(saint.imageFile?.replaceAll('_', ' ') || 'File')})</span>
                <a href="${safeHttpUrl(saint.commonsUrl)}" target="_blank" rel="noopener noreferrer">Inspect File &nearr;</a>
              </li>
            ` : ''}
            <li>
              <span><strong>Official Vatican &amp; Canonization Directory:</strong> Dicastery for the Causes of Saints</span>
              <a href="https://www.causesanti.va/en.html" target="_blank" rel="noopener noreferrer">causesanti.va &nearr;</a>
            </li>
            <li>
              <span><strong>Historical Reference (early 1900s edition):</strong> New Advent — check newer facts against Vatican / Dicastery pages</span>
              <a href="https://www.newadvent.org/cathen/" target="_blank" rel="noopener noreferrer">newadvent.org &nearr;</a>
            </li>
          </ul>
        </div>
      </section>

      ${relatedSaints.length > 0 ? `
        <section class="prose-section" style="margin-bottom:0;">
          <h3>Connected Saints</h3>
          <div class="related-row">
            ${relatedSaints.map((r) => `
              <button class="related-chip" type="button" data-open-saint="${escapeHtml(r.id)}">
                <img
                  src="${safeHttpUrl(r.image, FALLBACK_PORTRAIT)}"
                  data-fallback="${FALLBACK_PORTRAIT}"
                  alt="${escapeHtml(r.name)}"
                  referrerpolicy="no-referrer"
                />
                <span>${escapeHtml(r.name)}</span>
              </button>
            `).join('')}
          </div>
        </section>
      ` : ''}
    </div>
  `;

  const backdrop = el('saint-modal');
  backdrop.classList.add('open');
  backdrop.setAttribute('aria-hidden', 'false');
  backdrop.scrollTop = 0;
  document.body.style.overflow = 'hidden';

  if (pushHash) history.replaceState(null, '', `#saint/${saint.id}`);
}

function closeSaintModal() {
  const backdrop = el('saint-modal');
  backdrop.classList.remove('open');
  backdrop.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  state.activeSaintId = null;
  state.activeUniversalTitle = null;
  if (location.hash.startsWith('#saint/')) {
    history.replaceState(null, '', '#explore');
  }
}

function navigateModal(delta) {
  if (!state.activeSaintId) return;
  const list = getFilteredSaints().length > 0 ? getFilteredSaints() : SAINTS;
  const idx = list.findIndex((s) => s.id === state.activeSaintId);
  const currentIdx = idx === -1 ? SAINTS.findIndex((s) => s.id === state.activeSaintId) : idx;
  const pool = idx === -1 ? SAINTS : list;
  const next = pool[(currentIdx + delta + pool.length) % pool.length];
  if (next) openSaintModal(next.id, true);
}

// =====================================================================
// THEME & EVENTS
// =====================================================================
function applyTheme(theme) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  const moon = el('theme-icon-moon');
  const sun = el('theme-icon-sun');
  if (moon) moon.style.display = state.theme === 'dark' ? 'none' : 'block';
  if (sun) sun.style.display = state.theme === 'dark' ? 'block' : 'none';
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', state.theme === 'dark' ? '#0E0E0D' : '#F6F4EE');
}

function toggleTheme() {
  const next = state.theme === 'light' ? 'dark' : 'light';
  applyTheme(next);
  try { localStorage.setItem('mp_theme_v3', next); } catch {}
}

function bindEvents() {
  document.addEventListener('click', (e) => {
    if (e.target.closest('#modal-close-btn')) { e.preventDefault(); closeSaintModal(); return; }
    if (e.target.closest('#lang-close-btn')) { e.preventDefault(); closeLangModal(); return; }
    if (e.target.closest('#sof-next-verse')) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('mp:next-verse'));
      return;
    }

    const saveBtn = e.target.closest('[data-save-saint]');
    if (saveBtn) {
      e.preventDefault();
      e.stopPropagation();
      toggleSavedSaint(saveBtn.dataset.saveSaint);
      return;
    }

    const openTarget = e.target.closest('[data-open-saint]');
    if (openTarget) { e.preventDefault(); openSaintModal(openTarget.dataset.openSaint); return; }

    const uniTarget = e.target.closest('[data-open-uni]');
    if (uniTarget) { e.preventDefault(); void openUniversalModal(uniTarget.dataset.openUni); return; }

    const uniCatBtn = e.target.closest('[data-uni-cat]');
    if (uniCatBtn) { el('universal-search-input').value = ''; void loadUniversalCategory(uniCatBtn.dataset.uniCat, null, false); return; }

    const eraBtn = e.target.closest('[data-era]');
    if (eraBtn) { state.era = eraBtn.dataset.era; state.visibleCount = PAGE_STEP; renderDirectory(); return; }

    const alphaBtn = e.target.closest('[data-letter]');
    if (alphaBtn && !alphaBtn.disabled) { state.letter = alphaBtn.dataset.letter; state.visibleCount = PAGE_STEP; renderDirectory(); return; }

    const monthBtn = e.target.closest('[data-month]');
    if (monthBtn) { state.selectedMonth = Number(monthBtn.dataset.month); renderCalendar(); return; }

    const mtypeBtn = e.target.closest('[data-filter-miracle]');
    if (mtypeBtn) {
      state.miracle = mtypeBtn.dataset.filterMiracle;
      state.era = 'all'; state.letter = 'all'; state.visibleCount = PAGE_STEP;
      el('filter-miracle').value = state.miracle;
      renderDirectory();
      el('explore').scrollIntoView({ behavior: 'smooth' });
      return;
    }

    const bibleTabBtn = e.target.closest('[data-bible-tab]');
    if (bibleTabBtn) { state.bibleTab = bibleTabBtn.dataset.bibleTab; renderBibleBooksGrid(); return; }

    const bibleBookBtn = e.target.closest('[data-bible-book]');
    if (bibleBookBtn) { void loadBibleChapter(Number(bibleBookBtn.dataset.bibleBook), 1, true); return; }

    const bibleJump = e.target.closest('[data-bible-jump]');
    if (bibleJump) {
      const [nr, ch] = bibleJump.dataset.bibleJump.split(':').map(Number);
      void loadBibleChapter(nr, ch, true);
      return;
    }

    const verseTarget = e.target.closest('[data-copy-verse]');
    if (verseTarget) {
      const text = verseTarget.dataset.copyVerse;
      navigator.clipboard?.writeText(text)
        .then(() => showToast('Verse copied to clipboard'))
        .catch(() => showToast('Tap and hold to copy verse'));
      return;
    }

    const pickLang = e.target.closest('[data-pick-lang]');
    if (pickLang) {
      applyLanguage(pickLang.dataset.pickLang, true, true);
      closeLangModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-open-saint]') && e.target.tagName !== 'BUTTON') {
      openSaintModal(e.target.dataset.openSaint);
    }
    if (e.key === 'Enter' && e.target.matches('[data-open-uni]') && e.target.tagName !== 'BUTTON') {
      void openUniversalModal(e.target.dataset.openUni);
    }
    if (e.key === 'Escape') {
      const adminModal = el('admin-modal');
      if (adminModal && adminModal.classList.contains('open')) return;
      if (el('lang-modal')?.classList.contains('open')) closeLangModal();
      else if (el('saint-modal')?.classList.contains('open')) closeSaintModal();
    } else if (e.key === 'ArrowRight' && state.activeSaintId) {
      navigateModal(1);
    } else if (e.key === 'ArrowLeft' && state.activeSaintId) {
      navigateModal(-1);
    } else if (e.key === '/' && !state.activeSaintId && !state.activeUniversalTitle && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      el('explore')?.scrollIntoView({ behavior: 'smooth' });
      window.setTimeout(() => el('filter-search')?.focus(), 220);
    }
  });

  el('saved-filter-btn')?.addEventListener('click', () => {
    state.onlySaved = !state.onlySaved;
    state.visibleCount = PAGE_STEP;
    if (state.onlySaved && savedSaintsSet.size === 0) {
      showToast('Tap ☆ on any saint card to save it here');
    }
    renderDirectory();
  });

  el('hero-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = el('hero-search-input').value;
    state.search = q; state.letter = 'all'; state.visibleCount = PAGE_STEP;
    el('filter-search').value = q;
    renderDirectory();
    if (q.trim().length >= 2) {
      el('universal-search-input').value = q;
      void loadUniversalSearch(q, 'saints', 0, false);
    }
    el('explore').scrollIntoView({ behavior: 'smooth' });
  });

  el('universal-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = el('universal-search-input').value;
    const mode = el('universal-mode').value;
    if (q.trim().length < 2) { void loadUniversalCategory(state.uniCategory, null, false); return; }
    void loadUniversalSearch(q, mode, 0, false);
  });

  el('filter-search').addEventListener('input', (e) => {
    state.search = e.target.value; el('hero-search-input').value = state.search;
    state.visibleCount = PAGE_STEP; renderDirectory();
  });
  el('filter-region').addEventListener('change', (e) => { state.region = e.target.value; state.visibleCount = PAGE_STEP; renderDirectory(); });
  el('filter-miracle').addEventListener('change', (e) => { state.miracle = e.target.value; state.visibleCount = PAGE_STEP; renderDirectory(); });
  el('filter-sort').addEventListener('change', (e) => { state.sort = e.target.value; renderDirectory(); });
  el('reset-filters-btn').addEventListener('click', resetFilters);
  el('empty-reset-btn').addEventListener('click', resetFilters);

  // Bible controls
  el('bible-book-select').addEventListener('change', (e) => void loadBibleChapter(Number(e.target.value), 1));
  el('bible-chapter-select').addEventListener('change', (e) => void loadBibleChapter(state.bibleBookNr, Number(e.target.value)));
  el('bible-translation-select').addEventListener('change', (e) => {
    state.bibleTranslation = e.target.value;
    void loadBibleChapter(state.bibleBookNr, state.bibleChapter);
  });
  el('bible-prev-ch').addEventListener('click', () => stepBibleChapter(-1));
  el('bible-next-ch').addEventListener('click', () => stepBibleChapter(1));
  el('bible-font-dec').addEventListener('click', () => { state.bibleFontPx = Math.max(14, state.bibleFontPx - 1); renderBibleVerses(); });
  el('bible-font-inc').addEventListener('click', () => { state.bibleFontPx = Math.min(26, state.bibleFontPx + 1); renderBibleVerses(); });
  el('bible-verse-filter').addEventListener('input', (e) => { state.bibleVerseFilter = e.target.value; renderBibleVerses(); });
  el('bible-book-search').addEventListener('input', (e) => { state.bibleBookSearch = e.target.value; renderBibleBooksGrid(); });

  // Language picker modal
  el('lang-btn').addEventListener('click', openLangModal);
  el('lang-close-btn').addEventListener('click', closeLangModal);
  el('lang-modal').addEventListener('click', (e) => { if (e.target === el('lang-modal')) closeLangModal(); });
  el('lang-search-input').addEventListener('input', (e) => renderLanguageGrid(e.target.value));

  // Header & modal controls
  el('theme-toggle').addEventListener('click', toggleTheme);
  el('quick-search-btn').addEventListener('click', () => {
    el('explore').scrollIntoView({ behavior: 'smooth' });
    window.setTimeout(() => el('filter-search').focus(), 220);
  });
  const mobileMenuBtn = el('mobile-menu-btn');
  const navLinksEl = el('nav-links');
  mobileMenuBtn.setAttribute('aria-expanded', 'false');
  mobileMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = navLinksEl.classList.toggle('open');
    mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
  });
  navLinksEl.addEventListener('click', (e) => {
    if (e.target.closest('a')) {
      navLinksEl.classList.remove('open');
      mobileMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('click', (e) => {
    if (navLinksEl.classList.contains('open') && !e.target.closest('.header-inner')) {
      navLinksEl.classList.remove('open');
      mobileMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && navLinksEl.classList.contains('open')) {
      navLinksEl.classList.remove('open');
      mobileMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });

  el('saint-modal').addEventListener('click', (e) => { if (e.target === el('saint-modal')) closeSaintModal(); });
  el('modal-close-btn').addEventListener('click', closeSaintModal);
  el('modal-prev-btn').addEventListener('click', () => navigateModal(-1));
  el('modal-next-btn').addEventListener('click', () => navigateModal(1));
  el('font-dec-btn').addEventListener('click', () => {
    state.readerFontPx = Math.max(14, state.readerFontPx - 1);
    el('modal-content').style.setProperty('--reader-size', `${state.readerFontPx}px`);
  });
  el('font-inc-btn').addEventListener('click', () => {
    state.readerFontPx = Math.min(22, state.readerFontPx + 1);
    el('modal-content').style.setProperty('--reader-size', `${state.readerFontPx}px`);
  });
  el('copy-link-btn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(window.location.href); showToast('Direct link copied to clipboard'); }
    catch { showToast('Copy the URL from your address bar to share'); }
  });
  el('print-btn').addEventListener('click', () => window.print());

  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#saint/')) openSaintModal(location.hash.slice('#saint/'.length), false);
  });

  // Ask MIRACLESPROOF AI Studio drawer
  const aiFab = el('ai-fab');
  const aiDrawer = el('ai-drawer');
  const aiClose = el('ai-close-btn');
  const aiClear = el('ai-clear-btn');
  const aiForm = el('ai-form');
  const aiInput = el('ai-input');
  const aiMessages = el('ai-messages');
  const aiSend = el('ai-send-btn');
  const aiStatusPill = el('ai-status-pill');
  const aiStatusText = el('ai-status-text');
  const aiWelcomeHtml = aiMessages ? aiMessages.innerHTML : '';

  function setAiStatus(text, busy) {
    if (aiStatusText) aiStatusText.textContent = text;
    if (aiStatusPill) aiStatusPill.classList.toggle('is-busy', Boolean(busy));
  }

  function formatChatTime() {
    try {
      return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function toggleAiDrawer(forceOpen) {
    if (!aiDrawer) return;
    const isOpen = typeof forceOpen === 'boolean' ? forceOpen : !aiDrawer.classList.contains('open');
    aiDrawer.classList.toggle('open', isOpen);
    aiDrawer.setAttribute('aria-hidden', String(!isOpen));
    document.body.classList.toggle('ai-open', isOpen && window.innerWidth <= 640);
    if (isOpen && window.innerWidth > 640) {
      window.setTimeout(() => aiInput?.focus(), 180);
    }
  }

  function scrollAiToBottom() {
    if (aiMessages) {
      window.requestAnimationFrame(() => {
        aiMessages.scrollTop = aiMessages.scrollHeight;
      });
    }
  }

  async function submitAiQuestion(raw) {
    const q = (raw || '').trim();
    if (!q || !aiMessages) return;

    const userWrap = document.createElement('div');
    userWrap.className = 'ai-msg-row ai-row-user';
    const userBubble = document.createElement('div');
    userBubble.className = 'ai-msg ai-msg-user';
    userBubble.textContent = q;
    const userMeta = document.createElement('span');
    userMeta.className = 'ai-msg-time';
    userMeta.textContent = formatChatTime();
    userWrap.appendChild(userBubble);
    userWrap.appendChild(userMeta);
    aiMessages.appendChild(userWrap);

    const botWrap = document.createElement('div');
    botWrap.className = 'ai-msg-row ai-row-bot';
    const botMeta = document.createElement('div');
    botMeta.className = 'ai-bot-meta';
    botMeta.innerHTML = '<span class="ai-bot-dot" aria-hidden="true">&#10013;</span><span>MIRACLESPROOF</span><span class="ai-msg-time">' + escapeHtml(formatChatTime()) + '</span>';
    const loadingBubble = document.createElement('div');
    loadingBubble.className = 'ai-msg ai-msg-bot';
    loadingBubble.innerHTML = '<div class="ai-typing" aria-label="Searching"><span></span><span></span><span></span><em>Searching archive &amp; AI…</em></div>';
    botWrap.appendChild(botMeta);
    botWrap.appendChild(loadingBubble);
    aiMessages.appendChild(botWrap);
    scrollAiToBottom();

    if (aiInput) aiInput.value = '';
    if (aiSend) aiSend.disabled = true;
    setAiStatus('Thinking…', true);
    try {
      const reply = await answerQuestion(q, state.wikiLang || 'en');
      loadingBubble.innerHTML = reply.html;
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'ai-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(loadingBubble.innerText.replace(/\s*Copy\s*$/, '').trim());
          copyBtn.textContent = 'Copied';
          window.setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1400);
        } catch {
          copyBtn.textContent = 'Unavailable';
        }
      });
      botMeta.appendChild(copyBtn);
    } catch {
      loadingBubble.textContent = 'Sorry, I could not search right now. Please try again.';
    } finally {
      if (aiSend) aiSend.disabled = false;
      setAiStatus('Ready', false);
      scrollAiToBottom();
    }
  }

  aiFab?.addEventListener('click', () => toggleAiDrawer());
  aiClose?.addEventListener('click', () => toggleAiDrawer(false));
  aiClear?.addEventListener('click', () => {
    if (aiMessages) {
      aiMessages.innerHTML = aiWelcomeHtml;
      setAiStatus('Ready', false);
      aiInput?.focus();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && aiDrawer?.classList.contains('open')) {
      toggleAiDrawer(false);
    }
  });
  aiForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    void submitAiQuestion(aiInput.value);
  });
  aiMessages?.addEventListener('click', (e) => {
    const promptBtn = e.target.closest('[data-ai-prompt]');
    if (promptBtn) {
      void submitAiQuestion(promptBtn.dataset.aiPrompt);
      return;
    }
    const openSaintBtn = e.target.closest('[data-open-saint], [data-open-uni], [data-bible-jump]');
    if (openSaintBtn && window.innerWidth <= 760) {
      toggleAiDrawer(false);
    }
  });
}

// =====================================================================
// 12,018 STORED OFFLINE SAINTS & MIRACLES CATALOG
// Instant client-side search, category filter & A–Z browsing in <10ms.
// =====================================================================
const catalogState = {
  loaded: false,
  categories: {},
  entries: [],
  counts: {},
  cat: 'all',
  letter: 'all',
  query: '',
  visible: 48
};

function renderCatalogTabs() {
  const tabs = el('catalog-cat-tabs');
  if (!tabs) return;
  const order = ['cs', 'ct', 'cm', 'mr', 'ma', 'bl', 'dr', 'vn', 'ps', 'mj', 'in'];
  const total = catalogState.entries.length;
  const chips = [
    `<button class="era-chip ${catalogState.cat === 'all' ? 'active' : ''}" type="button" data-cat10k="all">All (${total.toLocaleString()})</button>`
  ];
  for (const code of order) {
    const n = catalogState.counts[code] || 0;
    if (!n) continue;
    chips.push(
      `<button class="era-chip ${catalogState.cat === code ? 'active' : ''}" type="button" data-cat10k="${escapeHtml(code)}">${escapeHtml(catalogState.categories[code] || code)} (${n.toLocaleString()})</button>`
    );
  }
  tabs.innerHTML = chips.join('');
}

function renderCatalogAlpha() {
  const bar = el('catalog-alpha-bar');
  if (!bar) return;
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  bar.innerHTML = `
    <span class="alpha-label">A–Z:</span>
    <button class="alpha-btn ${catalogState.letter === 'all' ? 'active' : ''}" type="button" data-cat10k-letter="all">All</button>
    ${letters.map((ch) => `<button class="alpha-btn ${catalogState.letter === ch ? 'active' : ''}" type="button" data-cat10k-letter="${ch}">${ch}</button>`).join('')}
  `;
}

function renderCatalog10k() {
  const grid = el('catalog-grid');
  const status = el('catalog-status');
  const moreWrap = el('catalog-more-wrap');
  if (!grid || !status || !moreWrap) return;

  if (!catalogState.loaded) {
    status.textContent = 'Loading stored 14,487 saints, blesseds & miracles catalog…';
    return;
  }

  const q = catalogState.query.trim().toLowerCase();
  const filtered = catalogState.entries.filter(([title, code]) => {
    if (catalogState.cat !== 'all' && code !== catalogState.cat) return false;
    if (catalogState.letter !== 'all') {
      const clean = title.replace(/^(Saint|St\.|Blessed|Venerable|Pope)\s+/i, '');
      const ch = (clean[0] || title[0] || '').toUpperCase();
      if (ch !== catalogState.letter) return false;
    }
    if (q && !title.toLowerCase().includes(q)) return false;
    return true;
  });

  const shown = filtered.slice(0, catalogState.visible);
  status.innerHTML = filtered.length === catalogState.entries.length
    ? `Showing <strong>${shown.length.toLocaleString()}</strong> of <strong>${catalogState.entries.length.toLocaleString()}</strong> stored saints, blesseds, martyrs &amp; miracles (tap any entry for full story &amp; real image)`
    : `Found <strong>${filtered.length.toLocaleString()}</strong> matching entries${filtered.length > shown.length ? ` (showing ${shown.length.toLocaleString()})` : ''}`;

  if (filtered.length === 0) {
    grid.innerHTML = '<p class="bible-loading">No matching entries. Try clearing the letter or category filter.</p>';
    moreWrap.innerHTML = '';
    return;
  }

  grid.innerHTML = shown.map(([title, code]) => `
    <button class="cat-entry" type="button" data-open-uni="${escapeHtml(title)}">
      <span class="cat-entry-badge">${escapeHtml(catalogState.categories[code] || 'Archive')}</span>
      <span class="cat-entry-title">${escapeHtml(title)}</span>
    </button>
  `).join('');

  if (filtered.length > shown.length) {
    const rem = filtered.length - shown.length;
    moreWrap.innerHTML = `<button class="btn-primary btn-ember" type="button" id="cat10k-more-btn">Load 48 More (${rem.toLocaleString()} remaining)</button>`;
    el('cat10k-more-btn').addEventListener('click', () => {
      catalogState.visible += 48;
      renderCatalog10k();
    });
  } else {
    moreWrap.innerHTML = '';
  }

  renderCatalogTabs();
  renderCatalogAlpha();
}

async function initCatalog10k() {
  try {
    const resp = await fetch('./data/catalog-10k.json?v=20261228e');
    if (!resp.ok) throw new Error('Catalog fetch failed');
    const data = await resp.json();
    catalogState.categories = data.categories || {};
    catalogState.entries = data.entries || [];
    catalogState.counts = {};
    for (const [, code] of catalogState.entries) {
      catalogState.counts[code] = (catalogState.counts[code] || 0) + 1;
    }
    catalogState.loaded = true;

    const totalStr = catalogState.entries.length.toLocaleString();
    setStatExact('stat-catalog', catalogState.entries.length);
    if (el('catalog-total-eyebrow')) el('catalog-total-eyebrow').textContent = totalStr;
    renderCatalog10k();
  } catch {
    if (el('catalog-status')) {
      el('catalog-status').textContent = 'Could not load offline catalog — switch to Live Photo Gallery to browse.';
    }
  }

  // Bind catalog interactions
  document.addEventListener('click', (e) => {
    const viewBtn = e.target.closest('[data-uni-view]');
    if (viewBtn) {
      const view = viewBtn.dataset.uniView;
      el('uni-mode-catalog').classList.toggle('active', view === 'catalog');
      el('uni-mode-gallery').classList.toggle('active', view === 'gallery');
      el('catalog-panel').hidden = view !== 'catalog';
      el('live-gallery-panel').hidden = view !== 'gallery';
      return;
    }
    const catBtn = e.target.closest('[data-cat10k]');
    if (catBtn) {
      catalogState.cat = catBtn.dataset.cat10k;
      catalogState.visible = 48;
      renderCatalog10k();
      return;
    }
    const letterBtn = e.target.closest('[data-cat10k-letter]');
    if (letterBtn) {
      catalogState.letter = letterBtn.dataset.cat10kLetter;
      catalogState.visible = 48;
      renderCatalog10k();
    }
  });

  el('catalog-search-input')?.addEventListener('input', (e) => {
    catalogState.query = e.target.value;
    catalogState.visible = 48;
    renderCatalog10k();
  });

  el('catalog-reset-btn')?.addEventListener('click', () => {
    catalogState.cat = 'all';
    catalogState.letter = 'all';
    catalogState.query = '';
    catalogState.visible = 48;
    if (el('catalog-search-input')) el('catalog-search-input').value = '';
    renderCatalog10k();
  });
}

async function loadExtendedSaints() {
  try {
    const resp = await fetch('./data/extended-saints.json?v=20261228e');
    if (!resp.ok) return;
    const extras = await resp.json();
    if (!Array.isArray(extras) || extras.length === 0) return;

    const existingIds = new Set(SAINTS.map((s) => s.id));
    let added = 0;
    for (const s of extras) {
      if (!s || !s.id || existingIds.has(s.id)) continue;
      existingIds.add(s.id);
      SAINTS.push(s);
      added++;
    }
    if (added === 0) return;

    const saintsStr = SAINTS.length.toLocaleString();
    setStatExact('stat-saints', SAINTS.length);
    setStatExact('stat-miracles', getTotalMiracles());
    const catStr = catalogState.loaded ? catalogState.entries.length.toLocaleString() : '14,487';
    const subD = document.querySelector('.ai-sub-desktop');
    const subM = document.querySelector('.ai-sub-mobile');
    if (subD) subD.textContent = `${saintsStr} Saints · 73-Book Bible · ${catStr} Index`;
    if (subM) subM.textContent = `${saintsStr} Saints · 73 Books · 14.5K`;

    populateFilterControls();
    renderDirectory();
    renderMiracleTypes();
    renderCalendar();
  } catch {
    // Graceful fallback: keep the 105 core hand-curated saints active
  }
}

function initNorthfoldInteractions() {
  const prevBtn = el('gallery-prev-btn');
  const nextBtn = el('gallery-next-btn');
  const gallery = el('spotlight-gallery');
  const slideGallery = (dir) => {
    if (!gallery) return;
    const card = gallery.querySelector('.artwork-card');
    const step = card ? Math.round(card.getBoundingClientRect().width + 20) : 356;
    const nextLeft = Math.max(0, Math.min(gallery.scrollWidth - gallery.clientWidth, gallery.scrollLeft + dir * step));
    gallery.scrollTo({ left: nextLeft, behavior: 'smooth' });
  };
  if (prevBtn && gallery) {
    prevBtn.addEventListener('click', (e) => { e.preventDefault(); slideGallery(-1); });
  }
  if (nextBtn && gallery) {
    nextBtn.addEventListener('click', (e) => { e.preventDefault(); slideGallery(1); });
  }

  // v9.0: "Signs of Faith" rotating Scripture verse blockquote
  const verseBtn = el('sof-next-verse');
  const verseText = el('sof-verse-text');
  const verseRef = el('sof-verse-ref');
  if (verseBtn && verseText && verseRef) {
    const VERSES = [
      ['Blessed are they that have not seen, and have believed.', 'John 20:29 · Douay-Rheims'],
      ['Thy faith hath made thee whole.', 'Luke 17:19 · Douay-Rheims'],
      ['With God all things are possible.', 'Matthew 19:26 · Douay-Rheims'],
      ['If thou canst believe, all things are possible to him that believeth.', 'Mark 9:22 · Douay-Rheims'],
      ['The Lord ruleth me: and I shall want nothing.', 'Psalm 22:1 (23:1) · Douay-Rheims'],
      ['Did I not say to thee, that if thou believe, thou shalt see the glory of God?', 'John 11:40 · Douay-Rheims'],
      ['And now there remain faith, hope, and charity, these three: but the greatest of these is charity.', '1 Corinthians 13:13 · Douay-Rheims']
    ];
    let vi = 0;
    const renderVerse = () => {
      verseText.textContent = `“${VERSES[vi][0]}”`;
      verseRef.textContent = VERSES[vi][1];
    };
    const advanceVerse = () => {
      vi = (vi + 1) % VERSES.length;
      verseText.classList.remove('sof-verse-pop');
      void verseText.offsetWidth;
      verseText.classList.add('sof-verse-pop');
      renderVerse();
    };
    window.addEventListener('mp:next-verse', advanceVerse);
  }

  // v9.0: "Signs of Faith" floating skewed hero deck pointer parallax
  const sofDeck = el('sof-deck');
  const heroBox = el('nf-hero');
  if (sofDeck && heroBox && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && window.matchMedia?.('(pointer: fine)').matches) {
    heroBox.addEventListener('pointermove', (e) => {
      const dx = ((e.clientX / Math.max(1, window.innerWidth)) - 0.5) * 28;
      const dy = ((e.clientY / Math.max(1, window.innerHeight)) - 0.5) * 18;
      sofDeck.style.translate = `${dx.toFixed(1)}px ${dy.toFixed(1)}px`;
    }, { passive: true });
    heroBox.addEventListener('pointerleave', () => {
      sofDeck.style.translate = '0px 0px';
    });
  }

  // Right-edge Cinema Chapter Rail active indicator
  const railLinksEarly = Array.from(document.querySelectorAll('#cinema-rail a[data-rail]'));
  if (railLinksEarly.length && 'IntersectionObserver' in window) {
    const setRailActive = (id) => {
      railLinksEarly.forEach((a) => a.classList.toggle('active', a.dataset.rail === id));
    };
    const rObs = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) setRailActive(entry.target.id === 'nf-hero' ? 'top' : entry.target.id);
      });
    }, { rootMargin: '-42% 0px -48% 0px', threshold: 0 });
    ['nf-hero', 'manifesto', 'miracles-gallery', 'explore', 'bible', 'universal', 'devotions', 'councils'].forEach((id) => {
      const sec = el(id);
      if (sec) rObs.observe(sec);
    });
    railLinksEarly.forEach((a) => a.addEventListener('click', () => setRailActive(a.dataset.rail)));
  }

  const viewport = el('nf-spiral-viewport');
  const stage = el('nf-spiral-stage');
  if (!viewport || !stage) return;
  const cards = Array.from(stage.querySelectorAll('.nf-spiral-card'));
  const total = cards.length;
  if (!total) return;

  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let angle = 0;
  let velocity = 0;
  let isDragging = false;
  let heroVisible = true;
  let startX = 0;
  let dragDist = 0;
  let lastX = 0;

  function layoutCards() {
    const mobile = window.innerWidth < 680;
    const radiusX = mobile ? Math.min(108, window.innerWidth * 0.28) : Math.min(220, window.innerWidth * 0.16);
    const radiusZ = mobile ? 80 : 185;
    const yStep = mobile ? 20 : 42;
    const centerY = ((total - 1) * yStep) * 0.5;

    cards.forEach((card, idx) => {
      const theta = ((idx / total) * Math.PI * 2) + angle;
      const x = Math.sin(theta) * radiusX;
      const z = Math.cos(theta) * radiusZ;
      const y = (idx * yStep) - centerY + Math.sin(theta * 0.5) * (mobile ? 6 : 10);
      const rotY = (theta * 180 / Math.PI) * 0.24;
      const rotZ = Math.sin(theta) * (mobile ? 3 : 5);
      const scale = (mobile ? 0.72 : 0.74) + ((z + radiusZ) / (radiusZ * 2)) * 0.28;
      const opacity = z < -35 ? 0.20 : (0.50 + ((z + radiusZ) / (radiusZ * 2)) * 0.50);
      const zIndex = Math.round(z + 300);

      card.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateY(${rotY.toFixed(1)}deg) rotateZ(${rotZ.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      card.style.opacity = opacity.toFixed(2);
      card.style.zIndex = String(zIndex);
    });
  }

  let rafId = null;
  function tick() {
    if (!heroVisible && !isDragging) {
      rafId = null;
      return;
    }
    if (!isDragging) {
      if (Math.abs(velocity) > 0.0002) {
        angle += velocity;
        velocity *= 0.94;
      } else if (!prefersReduced) {
        angle += 0.0022;
      }
    }
    layoutCards();
    rafId = window.requestAnimationFrame(tick);
  }
  function ensureTick() {
    if (!rafId) rafId = window.requestAnimationFrame(tick);
  }

  const heroEl = el('nf-hero');
  if (heroEl && 'IntersectionObserver' in window) {
    const hObs = new IntersectionObserver((entries) => {
      heroVisible = entries.some((e) => e.isIntersecting);
      if (heroVisible) ensureTick();
    }, { threshold: 0.02 });
    hObs.observe(heroEl);
  }

  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    isDragging = true;
    startX = e.clientX;
    lastX = e.clientX;
    dragDist = 0;
    velocity = 0;
    viewport.classList.add('is-dragging');
    ensureTick();
  });
  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    dragDist += Math.abs(e.clientX - startX);
    startX = e.clientX;
    angle += dx * 0.0065;
    velocity = dx * 0.0032;
  }, { passive: true });
  window.addEventListener('pointerup', () => {
    if (!isDragging) return;
    isDragging = false;
    viewport.classList.remove('is-dragging');
  });
  stage.addEventListener('click', (e) => {
    if (dragDist > 10) {
      e.preventDefault();
      e.stopPropagation();
      dragDist = 0;
    }
  }, true);

  window.addEventListener('resize', layoutCards, { passive: true });
  layoutCards();
  ensureTick();

  // Northfold signature trailing vermilion cursor ring (desktop fine pointer only)
  if (!prefersReduced && window.matchMedia?.('(pointer: fine)').matches && !document.getElementById('nf-cursor-ring')) {
    const ring = document.createElement('div');
    ring.id = 'nf-cursor-ring';
    ring.className = 'nf-cursor-ring';
    ring.setAttribute('aria-hidden', 'true');
    const dot = document.createElement('span');
    dot.className = 'nf-cursor-dot';
    ring.appendChild(dot);
    document.body.appendChild(ring);

    let cx = window.innerWidth * 0.5;
    let cy = window.innerHeight * 0.5;
    let tx = cx;
    let ty = cy;
    let shown = false;

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      tx = e.clientX;
      ty = e.clientY;
      if (!shown) {
        shown = true;
        cx = tx;
        cy = ty;
        ring.classList.add('is-active');
      }
      const interactive = e.target.closest?.('a, button, summary, [role="button"], .nf-spiral-card, input, select');
      ring.classList.toggle('is-hover', Boolean(interactive));
    }, { passive: true });
    document.addEventListener('pointerleave', () => ring.classList.remove('is-active'));

    const moveCursor = () => {
      cx += (tx - cx) * 0.22;
      cy += (ty - cy) * 0.22;
      ring.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
      window.requestAnimationFrame(moveCursor);
    };
    window.requestAnimationFrame(moveCursor);
  }

  // v8.0: Cursor-reactive volumetric hero spotlight (desktop fine pointer)
  const heroSpotlight = el('cinema-spotlight');
  if (heroEl && heroSpotlight && !prefersReduced && window.matchMedia?.('(pointer: fine)').matches) {
    heroEl.addEventListener('pointermove', (e) => {
      const r = heroEl.getBoundingClientRect();
      heroSpotlight.style.setProperty('--hx', `${(((e.clientX - r.left) / Math.max(1, r.width)) * 100).toFixed(1)}%`);
      heroSpotlight.style.setProperty('--hy', `${(((e.clientY - r.top) / Math.max(1, r.height)) * 100).toFixed(1)}%`);
    }, { passive: true });
  }

  // v8.0: Right-edge Cinema Chapter Rail active indicator
  const railLinks = Array.from(document.querySelectorAll('#cinema-rail a[data-rail]'));
  if (railLinks.length && 'IntersectionObserver' in window) {
    const setRailActive = (id) => {
      railLinks.forEach((a) => a.classList.toggle('active', a.dataset.rail === id));
    };
    const rObs = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          setRailActive(entry.target.id === 'nf-hero' ? 'top' : entry.target.id);
        }
      });
    }, { rootMargin: '-42% 0px -48% 0px', threshold: 0 });
    ['nf-hero', 'manifesto', 'miracles-gallery', 'explore', 'bible', 'universal', 'devotions', 'councils'].forEach((id) => {
      const sec = el(id);
      if (sec) rObs.observe(sec);
    });
    railLinks.forEach((a) => a.addEventListener('click', () => setRailActive(a.dataset.rail)));
  }
}

function init() {
  let savedTheme = 'dark';
  try {
    const t = localStorage.getItem('mp_theme_v3');
    if (t === 'dark' || t === 'light') savedTheme = t;
  } catch {}
  applyTheme(savedTheme);
  el('stat-saints').textContent = SAINTS.length.toLocaleString();
  el('stat-miracles').textContent = getTotalMiracles().toLocaleString();

  renderTodaySpotlight();
  renderSpotlightGallery();
  initNorthfoldInteractions();
  populateFilterControls();
  renderDirectory();
  initBibleControls();
  renderCalendar();
  renderMiracleTypes();
  renderUniversalTabs();
  bindEvents();
  initScrollExperience();
  initWebGLScene();
  initCouncils();
  initDevotions();
  initAdminStudio();
  captureEnglishOriginals();
  const proxyLang = getProxyActiveLang();
  const savedLang = getSavedLanguage();
  const bootLang = (proxyLang && proxyLang !== 'en') ? proxyLang : (savedLang && savedLang !== 'en' ? savedLang : 'en');
  applyLanguage(bootLang, false, false);
  const splash = el('boot-splash');
  if (splash) {
    window.setTimeout(() => {
      splash.classList.add('is-hidden');
      window.setTimeout(() => splash.remove(), 520);
    }, 380);
  }
  void fetchLiveSiteConfig();
  void loadPapalProvenance().then(() => { renderDirectory(); });
  void loadExtendedSaints();
  void initCatalog10k();

  void loadBibleChapter(43, 1, false); // Start calmly at Gospel of John 1
  void loadUniversalCategory('catholic-saints', null, false);

  if (location.hash.startsWith('#saint/')) {
    openSaintModal(location.hash.slice('#saint/'.length), false);
  }
}


// =====================================================================
// SECURE ADMIN STUDIO (Cloudflare Worker Secrets Auth — Zero Repo Passwords)
// =====================================================================
const ADMIN_WORKER_URL = 'https://miraclesproof-admin.jionuj09.workers.dev';
let adminSessionToken = null;

function applySiteConfigOverrides(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  if (typeof cfg.banner === 'string' && cfg.banner.trim()) {
    let banner = document.getElementById('site-announcement-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'site-announcement-banner';
      banner.className = 'site-announcement-banner';
      banner.setAttribute('role', 'status');
      const mainEl = document.querySelector('main');
      mainEl?.parentNode?.insertBefore(banner, mainEl);
    }
    banner.textContent = stripCtrl(cfg.banner).trim().slice(0, 160);
    banner.hidden = false;
  } else {
    const existing = document.getElementById('site-announcement-banner');
    if (existing) existing.hidden = true;
  }
  if (typeof cfg.eyebrow === 'string' && cfg.eyebrow.trim()) {
    const node = document.querySelector('[data-i18n="heroEyebrow"]');
    if (node) node.textContent = stripCtrl(cfg.eyebrow).trim().slice(0, 70);
  }
  if (typeof cfg.lead === 'string' && cfg.lead.trim()) {
    const node = document.querySelector('[data-i18n="heroLead"]');
    if (node) node.textContent = stripCtrl(cfg.lead).trim().slice(0, 320);
  }
  if (typeof cfg.spotlight === 'string' && cfg.spotlight.trim()) {
    const match = SAINTS.find((s) => s.id === cfg.spotlight.trim());
    if (match) renderTodaySpotlight(match);
  }
}

async function fetchLiveSiteConfig() {
  // Only fetch live config once the owner deploys & connects the private Admin Worker
  try {
    if (localStorage.getItem('mp_admin_worker_ready') !== '1') return;
  } catch { return; }
  try {
    const resp = await fetchWithTimeout(`${ADMIN_WORKER_URL}/config`, { method: 'GET' }, 8000);
    if (!resp.ok) return;
    const data = await resp.json();
    applySiteConfigOverrides(data);
  } catch {
    // Admin Worker optional — silent no-op when not yet deployed
  }
}

function initAdminStudio() {
  const openBtn = el('open-admin-btn');
  const modal = el('admin-modal');
  const closeBtn = el('admin-close-btn');
  const loginForm = el('admin-login-form');
  const loginStatus = el('admin-login-status');
  const dash = el('admin-dashboard');
  const logoutBtn = el('admin-logout-btn');
  const editorForm = el('admin-editor-form');
  const saveStatus = el('admin-save-status');

  if (!modal) return;

  function openModal() {
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  openBtn?.addEventListener('click', openModal);
  closeBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('open')) closeModal();
  });
  if (location.hash === '#admin') openModal();

  // Instant active underline feedback on primary nav clicks
  document.querySelectorAll('.nav-links a[href^="#"]').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.nav-links a').forEach((a) => a.classList.remove('active'));
      link.classList.add('active');
    });
  });

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = el('admin-user')?.value.trim() || '';
    const password = el('admin-pass')?.value || '';
    if (!username || !password) return;
    if (loginStatus) {
      loginStatus.className = 'admin-status';
      loginStatus.textContent = 'Verifying via private Cloudflare Worker…';
    }
    try {
      if (el('admin-pass')) el('admin-pass').value = '';
      const resp = await fetchWithTimeout(`${ADMIN_WORKER_URL}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      }, 10000);
      const contentType = resp.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await resp.json().catch(() => ({}))
        : {};
      if (!resp.ok || !data.token) {
        if (loginStatus) {
          loginStatus.className = 'admin-status is-error';
          loginStatus.textContent = data.error || (
            !contentType.includes('application/json')
              ? 'Admin Worker returned an HTML page instead of the JSON API. Paste cloudflare/admin-worker.js into your Worker, or click "Open Direct Worker Login ↗" below.'
              : 'Invalid credentials or Worker not yet configured.'
          );
        }
        return;
      }
      adminSessionToken = data.token;
      try { localStorage.setItem('mp_admin_worker_ready', '1'); } catch {}
      if (el('admin-pass')) el('admin-pass').value = '';
      loginForm.hidden = true;
      dash.hidden = false;
      if (data.config) {
        if (el('cfg-banner')) el('cfg-banner').value = data.config.banner || '';
        if (el('cfg-eyebrow')) el('cfg-eyebrow').value = data.config.eyebrow || '';
        if (el('cfg-lead')) el('cfg-lead').value = data.config.lead || '';
        if (el('cfg-spotlight')) el('cfg-spotlight').value = data.config.spotlight || '';
      }
      if (saveStatus && data.kvBound === false) {
        saveStatus.className = 'admin-status is-error';
        saveStatus.textContent = 'Signed in, but KV binding SITE_CONFIG is not attached yet — publishing edits requires binding SITE_CONFIG in Cloudflare.';
      }
    } catch {
      if (loginStatus) {
        loginStatus.className = 'admin-status is-error';
        loginStatus.textContent = 'Could not reach the Admin Worker JSON API (CORS or format mismatch). Replace miraclesproof-admin with cloudflare/admin-worker.js, or click "Open Direct Worker Login ↗" below.';
      }
    }
  });

  logoutBtn?.addEventListener('click', () => {
    adminSessionToken = null;
    dash.hidden = true;
    loginForm.hidden = false;
    if (loginStatus) loginStatus.textContent = 'Signed out safely.';
  });

  editorForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!adminSessionToken) return;
    const payload = {
      banner: el('cfg-banner')?.value.trim() || '',
      eyebrow: el('cfg-eyebrow')?.value.trim() || '',
      lead: el('cfg-lead')?.value.trim() || '',
      spotlight: el('cfg-spotlight')?.value.trim() || ''
    };
    if (saveStatus) {
      saveStatus.className = 'admin-status';
      saveStatus.textContent = 'Publishing live changes…';
    }
    try {
      const resp = await fetch(`${ADMIN_WORKER_URL}/config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminSessionToken}`
        },
        body: JSON.stringify(payload)
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        if (saveStatus) {
          saveStatus.className = 'admin-status is-error';
          saveStatus.textContent = data.error || 'Could not save changes. Please sign in again.';
        }
        return;
      }
      applySiteConfigOverrides(payload);
      if (saveStatus) {
        saveStatus.className = 'admin-status is-ok';
        saveStatus.textContent = 'Published live for all visitors!';
      }
    } catch {
      if (saveStatus) {
        saveStatus.className = 'admin-status is-error';
        saveStatus.textContent = 'Network error saving changes.';
      }
    }
  });
}


// =====================================================================
// OFFICIAL VATICAN LIBRARY (345 DOCS), COUNCILS & APPROVED APPARITIONS
// =====================================================================
let activeCouncilTab = 'vatican';
let vaticanDocs = [];
let papalRecords = [];
let allPopes = [];
let vaticanQuery = '';
let vaticanPope = 'all';
let vaticanVisible = 24;

function renderVaticanPopes() {
  const sel = el('vatican-pope-select');
  if (!sel) return;
  if (activeCouncilTab === 'popes') {
    const prev = vaticanPope;
    sel.innerHTML = '<option value="all">All 267 Popes (St. Peter → Leo XIV)</option>'
      + '<option value="status:Saint">Canonized Saints</option>'
      + '<option value="status:Blessed">Blesseds</option>'
      + '<option value="status:Venerable">Venerables</option>'
      + '<option value="has:vatican">With Vatican.va Page</option>'
      + '<option value="sort:newest">Newest First (Leo XIV → Peter)</option>';
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
    else { sel.value = 'all'; vaticanPope = 'all'; }
    return;
  }
  const list = activeCouncilTab === 'papal' ? papalRecords : vaticanDocs;
  const prev = vaticanPope;
  sel.innerHTML = '<option value="all">All Popes &amp; Holy See Sources</option>';
  const popes = [...new Set(list.map((d) => d.pope))];
  for (const p of popes) {
    const opt = document.createElement('option');
    opt.value = p;
    const count = list.filter((d) => d.pope === p).length;
    opt.textContent = `${p} (${count})`;
    sel.appendChild(opt);
  }
  if (popes.includes(prev)) sel.value = prev;
  else { sel.value = 'all'; vaticanPope = 'all'; }
}

function renderCouncils() {
  const grid = el('councils-grid');
  const filterRow = el('vatican-filter-row');
  const moreWrap = el('vatican-more-wrap');
  const searchInp = el('vatican-search-input');
  if (!grid) return;

  const showFilter = activeCouncilTab === 'vatican' || activeCouncilTab === 'papal' || activeCouncilTab === 'popes';
  if (filterRow) filterRow.style.display = showFilter ? 'flex' : 'none';
  if (searchInp) {
    searchInp.placeholder = activeCouncilTab === 'papal'
      ? 'Search canonized saint, date, Pope (e.g. Carlo Acutis, Leo XIV, Francis)…'
      : activeCouncilTab === 'popes'
        ? 'Search any Pope (#1–#267), birth name, origin, or year (e.g. Peter, Leo XIV, Chicago)…'
        : 'Search encyclicals, Catechism, Canon Law, Leo XIV, Francis…';
  }
  if (moreWrap) moreWrap.innerHTML = '';

  if (activeCouncilTab === 'popes') {
    if (!allPopes.length) {
      grid.innerHTML = '<p class="section-sub" style="grid-column:1/-1;">Loading all 267 legitimate Popes of the Catholic Church…</p>';
      return;
    }
    const q = vaticanQuery.trim().toLowerCase();
    let filtered = allPopes.filter((p) => {
      if (vaticanPope === 'status:Saint' && !/saint/i.test(p.status || '')) return false;
      if (vaticanPope === 'status:Blessed' && !/blessed/i.test(p.status || '')) return false;
      if (vaticanPope === 'status:Venerable' && !/venerable/i.test(p.status || '')) return false;
      if (vaticanPope === 'has:vatican' && !p.vaticanUrl) return false;
      if (q && !(`#${p.num} ${p.num} ${p.name} ${p.birthName} ${p.origin} ${p.pontificate} ${p.status} ${p.note}`.toLowerCase().includes(q))) return false;
      return true;
    });
    if (vaticanPope === 'sort:newest') filtered = [...filtered].reverse();
    const shown = filtered.slice(0, vaticanVisible);
    if (!shown.length) {
      grid.innerHTML = '<p class="section-sub" style="grid-column:1/-1;">No matching Popes found. Try clearing your search filter.</p>';
      return;
    }
    grid.innerHTML = shown.map((p) => `
      <article class="council-card">
        <div class="council-meta">
          <span class="council-badge${p.status ? ' approved' : ''}">Pope #${p.num}${p.status ? ` &middot; ${escapeHtml(p.status)}` : ''}</span>
          <span class="council-date">${escapeHtml(p.pontificate)}</span>
        </div>
        <h3 class="council-title">${escapeHtml(p.status && /saint/i.test(p.status) ? `Pope St. ${p.name}` : p.status === 'Blessed' ? `Pope Bl. ${p.name}` : `Pope ${p.name}`)}</h3>
        ${p.birthName ? `<p class="council-sub"><strong>Birth name:</strong> ${escapeHtml(p.birthName)}</p>` : ''}
        ${p.origin ? `<p class="council-desc"><strong>Origin:</strong> ${escapeHtml(p.origin)}</p>` : ''}
        ${p.note ? `<p class="council-desc" style="opacity:.88;">${escapeHtml(p.note)}</p>` : ''}
        <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:auto;">
          ${p.vaticanUrl ? `<a class="link-subtle council-link" href="${safeHttpUrl(p.vaticanUrl)}" target="_blank" rel="noopener noreferrer">Official vatican.va &nearr;</a>` : ''}
          ${p.url ? `<a class="link-subtle council-link" href="${safeHttpUrl(p.url)}" target="_blank" rel="noopener noreferrer">Biography &nearr;</a>` : ''}
        </div>
      </article>
    `).join('');
    if (moreWrap && filtered.length > shown.length) {
      const rem = filtered.length - shown.length;
      moreWrap.innerHTML = `<button class="btn-primary btn-ember" type="button" id="vatican-more-btn">Load 24 More (${rem} remaining)</button>`;
      el('vatican-more-btn')?.addEventListener('click', () => {
        vaticanVisible += 24;
        renderCouncils();
      });
    }
  } else if (activeCouncilTab === 'vatican') {
    if (!vaticanDocs.length) {
      grid.innerHTML = '<p class="section-sub" style="grid-column:1/-1;">Loading 345 official documents from Vatican.va archive…</p>';
      return;
    }
    const q = vaticanQuery.trim().toLowerCase();
    const filtered = vaticanDocs.filter((d) => {
      if (vaticanPope !== 'all' && d.pope !== vaticanPope) return false;
      if (q && !(`${d.title} ${d.pope} ${d.type} ${d.year}`.toLowerCase().includes(q))) return false;
      return true;
    });
    const shown = filtered.slice(0, vaticanVisible);
    if (!shown.length) {
      grid.innerHTML = '<p class="section-sub" style="grid-column:1/-1;">No matching Vatican documents found. Try clearing your search filter.</p>';
      return;
    }
    grid.innerHTML = shown.map((d) => `
      <article class="council-card">
        <div class="council-meta">
          <span class="council-badge">${escapeHtml(d.type)}</span>
          <span class="council-date">${escapeHtml(d.year || 'Official')}</span>
        </div>
        <h3 class="council-title">${escapeHtml(d.title)}</h3>
        <p class="council-sub">${escapeHtml(d.pope)}</p>
        <a class="link-subtle council-link" href="${safeHttpUrl(d.url)}" target="_blank" rel="noopener noreferrer">Read on vatican.va &nearr;</a>
      </article>
    `).join('');
    if (moreWrap && filtered.length > shown.length) {
      const rem = filtered.length - shown.length;
      moreWrap.innerHTML = `<button class="btn-primary btn-ember" type="button" id="vatican-more-btn">Load 24 More (${rem} remaining)</button>`;
      el('vatican-more-btn')?.addEventListener('click', () => {
        vaticanVisible += 24;
        renderCouncils();
      });
    }
  } else if (activeCouncilTab === 'papal') {
    if (!papalRecords.length) {
      grid.innerHTML = '<p class="section-sub" style="grid-column:1/-1;">Loading 372 papal canonization records…</p>';
      return;
    }
    const q = vaticanQuery.trim().toLowerCase();
    const filtered = papalRecords.filter((r) => {
      if (vaticanPope !== 'all' && r.pope !== vaticanPope) return false;
      if (q && !(`${r.name} ${r.pope} ${r.date} ${r.place}`.toLowerCase().includes(q))) return false;
      return true;
    });
    const shown = filtered.slice(0, vaticanVisible);
    if (!shown.length) {
      grid.innerHTML = '<p class="section-sub" style="grid-column:1/-1;">No matching papal canonization records found.</p>';
      return;
    }
    grid.innerHTML = shown.map((r) => `
      <article class="council-card">
        <div class="council-meta">
          <span class="council-badge approved">Canonized</span>
          <span class="council-date">${escapeHtml(r.date)}</span>
        </div>
        <h3 class="council-title">${escapeHtml(r.name)}</h3>
        <p class="council-sub">${escapeHtml(r.pope)}</p>
        ${r.place ? `<p class="council-desc">${escapeHtml(r.place)}</p>` : ''}
        <a class="link-subtle council-link" href="${safeHttpUrl(r.url)}" target="_blank" rel="noopener noreferrer">Source Record &nearr;</a>
      </article>
    `).join('');
    if (moreWrap && filtered.length > shown.length) {
      const rem = filtered.length - shown.length;
      moreWrap.innerHTML = `<button class="btn-primary btn-ember" type="button" id="vatican-more-btn">Load 24 More (${rem} remaining)</button>`;
      el('vatican-more-btn')?.addEventListener('click', () => {
        vaticanVisible += 24;
        renderCouncils();
      });
    }
  } else if (activeCouncilTab === 'vatican2') {
    grid.innerHTML = VATICAN_II_DOCUMENTS.map((d) => `
      <article class="council-card">
        <div class="council-meta">
          <span class="council-badge">${escapeHtml(d.type)}</span>
          <span class="council-date">${escapeHtml(d.date)}</span>
        </div>
        <h3 class="council-title">${escapeHtml(d.latin)}</h3>
        <p class="council-sub">${escapeHtml(d.english)}</p>
        <p class="council-desc">${escapeHtml(d.summary)}</p>
        <a class="link-subtle council-link" href="${safeHttpUrl(d.url)}" target="_blank" rel="noopener noreferrer">Read on vatican.va &nearr;</a>
      </article>
    `).join('');
  } else if (activeCouncilTab === 'councils') {
    grid.innerHTML = ECUMENICAL_COUNCILS.map((c) => `
      <article class="council-card">
        <div class="council-meta">
          <span class="council-badge">Council #${c.num}</span>
          <span class="council-date">${escapeHtml(c.year)}</span>
        </div>
        <h3 class="council-title">${escapeHtml(c.name)}</h3>
        <p class="council-sub">Pope: ${escapeHtml(c.pope)}</p>
        <p class="council-desc">${escapeHtml(c.focus)}</p>
        <a class="link-subtle council-link" href="${safeHttpUrl(c.url)}" target="_blank" rel="noopener noreferrer">Reference Source &nearr;</a>
      </article>
    `).join('');
  } else {
    grid.innerHTML = APPROVED_APPARITIONS.map((a) => `
      <article class="council-card">
        <div class="council-meta">
          <span class="council-badge approved">${escapeHtml(a.year)}</span>
          <span class="council-date">${escapeHtml(a.location)}</span>
        </div>
        <h3 class="council-title">${escapeHtml(a.name)}</h3>
        <p class="council-sub">${escapeHtml(a.status)}</p>
        <a class="link-subtle council-link" href="${safeHttpUrl(a.url)}" target="_blank" rel="noopener noreferrer">Reference Page &nearr;</a>
      </article>
    `).join('');
  }
}

async function loadVaticanDocs() {
  try {
    const [vResp, pResp, popesResp] = await Promise.all([
      fetchWithTimeout('./data/vatican.json?v=20261230l', {}, 12000),
      fetchWithTimeout('./data/papal-canonizations.json?v=20261230l', {}, 12000),
      fetchWithTimeout('./data/popes.json?v=20261230l', {}, 12000)
    ]);
    if (vResp.ok) {
      const vData = await vResp.json();
      vaticanDocs = Array.isArray(vData.documents) ? vData.documents : [];
    }
    if (pResp.ok) {
      const pData = await pResp.json();
      papalRecords = Array.isArray(pData.records) ? pData.records : [];
    }
    if (popesResp.ok) {
      const popesData = await popesResp.json();
      allPopes = Array.isArray(popesData.popes) ? popesData.popes : [];
    }
    renderVaticanPopes();
    renderCouncils();
  } catch {
    const grid = el('councils-grid');
    if (grid && (activeCouncilTab === 'vatican' || activeCouncilTab === 'papal' || activeCouncilTab === 'popes')) {
      grid.innerHTML = '<p class="section-sub" style="grid-column:1/-1;">Unable to load Vatican archive right now. Please refresh.</p>';
    }
  }
}

function initCouncils() {
  const wrap = el('councils-tabs');
  if (!wrap) return;
  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-council-tab]');
    if (!btn) return;
    activeCouncilTab = btn.dataset.councilTab;
    vaticanVisible = 24;
    vaticanPope = 'all';
    vaticanQuery = '';
    if (el('vatican-search-input')) el('vatican-search-input').value = '';
    wrap.querySelectorAll('.uni-mode-btn').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    renderVaticanPopes();
    renderCouncils();
  });
  el('vatican-search-input')?.addEventListener('input', (e) => {
    vaticanQuery = e.target.value || '';
    vaticanVisible = 24;
    renderCouncils();
  });
  el('vatican-pope-select')?.addEventListener('change', (e) => {
    vaticanPope = e.target.value || 'all';
    vaticanVisible = 24;
    renderCouncils();
  });
  renderCouncils();
  void loadVaticanDocs();
}

// =====================================================================
// SAVED SAINTS BOOKMARKS & DAILY CATHOLIC COMPANION (#devotions)
// =====================================================================
const SAVED_KEY = 'mp_saved_saints_v1';
const ROSARY_KEY = 'mp_rosary_state_v1';

function loadSavedSet() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

const savedSaintsSet = loadSavedSet();

function persistSavedSet() {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify([...savedSaintsSet]));
  } catch {}
}

function updateSavedUiCounters() {
  const n = savedSaintsSet.size;
  const countEl = el('saved-count');
  const btn = el('saved-filter-btn');
  if (countEl) countEl.textContent = String(n);
  if (btn) {
    btn.classList.toggle('active', state.onlySaved);
    btn.setAttribute('aria-pressed', String(state.onlySaved));
  }
}

function toggleSavedSaint(saintId) {
  if (!saintId) return;
  const adding = !savedSaintsSet.has(saintId);
  if (adding) savedSaintsSet.add(saintId);
  else savedSaintsSet.delete(saintId);
  persistSavedSet();
  updateSavedUiCounters();

  document.querySelectorAll(`[data-save-saint="${CSS.escape(saintId)}"]`).forEach((btn) => {
    btn.classList.toggle('saved', adding);
    btn.setAttribute('aria-pressed', String(adding));
    if (btn.classList.contains('modal-save-btn')) {
      btn.innerHTML = adding ? '&#9733; Saved' : '&#9734; Save Saint';
    } else {
      btn.innerHTML = adding ? '&#9733;' : '&#9734;';
      btn.title = adding ? 'Saved' : 'Save saint';
      btn.setAttribute('aria-label', adding ? 'Remove from saved saints' : 'Save saint');
    }
  });
  if (state.onlySaved) renderDirectory();
  showToast(adding ? 'Saved to your Saints list' : 'Removed from Saved Saints');
}

function loadRosaryState() {
  const fallback = { mystery: getTodaysMysteryKey(), decade: 0, bead: 0 };
  try {
    const raw = JSON.parse(localStorage.getItem(ROSARY_KEY) || 'null');
    if (!raw || !ROSARY_MYSTERIES[raw.mystery]) return fallback;
    return {
      mystery: raw.mystery,
      decade: Math.max(0, Math.min(4, Number(raw.decade) || 0)),
      bead: Math.max(0, Math.min(10, Number(raw.bead) || 0))
    };
  } catch {
    return fallback;
  }
}

let activeDevotionTab = 'rosary';
let rosaryState = loadRosaryState();

function persistRosaryState() {
  try {
    localStorage.setItem(ROSARY_KEY, JSON.stringify(rosaryState));
  } catch {}
}

function renderLiturgicalBanner() {
  const banner = el('liturgical-banner');
  if (!banner) return;
  const now = new Date();
  const lit = getLiturgicalSeason(now);
  const dateStr = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const todaysKey = getTodaysMysteryKey(now);
  const todayMystery = ROSARY_MYSTERIES[todaysKey];
  banner.innerHTML = `
    <div class="lit-left">
      <span class="lit-swatch" style="background:${escapeHtml(lit.swatch)};" aria-hidden="true"></span>
      <div>
        <div class="lit-eyebrow">${escapeHtml(dateStr)} &middot; Vestment Color: <strong>${escapeHtml(lit.color)}</strong></div>
        <h3 class="lit-title">${escapeHtml(lit.season)}</h3>
        <p class="lit-note">${escapeHtml(lit.note)}</p>
      </div>
    </div>
    <div class="lit-right">
      <span class="lit-chip-label">Today’s Rosary</span>
      <button class="btn-secondary lit-rosary-jump" type="button" id="lit-jump-today">${escapeHtml(todayMystery.name)} &rarr;</button>
    </div>
  `;
  el('lit-jump-today')?.addEventListener('click', () => {
    rosaryState.mystery = todaysKey;
    persistRosaryState();
    activeDevotionTab = 'rosary';
    syncDevotionTabs();
    renderDevotionPanel();
  });
}

function syncDevotionTabs() {
  document.querySelectorAll('#devotion-tabs [data-dev-tab]').forEach((b) => {
    const active = b.dataset.devTab === activeDevotionTab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
}

function renderDevotionPanel() {
  const panel = el('devotion-panel');
  if (!panel) return;

  if (activeDevotionTab === 'rosary') {
    const mys = ROSARY_MYSTERIES[rosaryState.mystery] || ROSARY_MYSTERIES.joyful;
    const currentItem = mys.items[rosaryState.decade] || mys.items[0];
    const completed = rosaryState.decade * 10 + rosaryState.bead;
    const pct = Math.min(100, Math.round((completed / 50) * 100));
    const beads = Array.from({ length: 10 }, (_, idx) => {
      const done = idx < rosaryState.bead;
      return `<button class="rosary-bead${done ? ' done' : ''}" type="button" data-rosary-bead="${idx + 1}" aria-label="Hail Mary ${idx + 1} of 10" aria-pressed="${done}">${idx + 1}</button>`;
    }).join('');
    panel.innerHTML = `
      <div class="rosary-shell">
        <div class="rosary-mystery-tabs" role="tablist" aria-label="Rosary mysteries">
          ${Object.values(ROSARY_MYSTERIES).map((m) => `
            <button class="mystery-tab${m.id === rosaryState.mystery ? ' active' : ''}" type="button" data-mystery-key="${escapeHtml(m.id)}" role="tab" aria-selected="${m.id === rosaryState.mystery}">
              <strong>${escapeHtml(m.name)}</strong>
              <span>${escapeHtml(m.days)}</span>
            </button>
          `).join('')}
        </div>

        <div class="rosary-grid">
          <div class="rosary-active-card">
            <div class="rosary-progress-meta">
              <span>Decade ${rosaryState.decade + 1} of 5 &middot; ${escapeHtml(currentItem.scripture)}</span>
              <span><strong>${completed}/50</strong> Hail Marys (${pct}%)</span>
            </div>
            <div class="rosary-progress-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
            <h3 class="rosary-current-title">${escapeHtml(currentItem.title)}</h3>
            <p class="rosary-fruit">Spiritual Fruit: <strong>${escapeHtml(currentItem.fruit)}</strong></p>
            <p class="rosary-reflection">${escapeHtml(currentItem.reflection)}</p>

            <div class="rosary-beads" role="group" aria-label="10 Hail Mary beads">
              ${beads}
            </div>

            <div class="rosary-actions">
              <button class="btn-primary btn-ember" type="button" id="rosary-next-btn">${rosaryState.bead >= 10 ? (rosaryState.decade >= 4 ? 'Rosary Complete — Restart' : 'Next Decade &rarr;') : 'Next Bead (+1)'}</button>
              <button class="btn-secondary" type="button" id="rosary-reset-btn">Reset Counter</button>
            </div>
            <p class="rosary-hint">Progress saves automatically on your device (works offline).</p>
          </div>

          <div class="rosary-list-card">
            <h4>All Five ${escapeHtml(mys.name)}</h4>
            <div class="rosary-decade-list">
              ${mys.items.map((it, idx) => `
                <button class="decade-row${idx === rosaryState.decade ? ' active' : ''}${idx < rosaryState.decade ? ' done' : ''}" type="button" data-rosary-decade="${idx}">
                  <span class="decade-num">${idx < rosaryState.decade ? '&#10003;' : idx + 1}</span>
                  <span>
                    <strong>${escapeHtml(it.title.replace(/^\d+\.\s*/, ''))}</strong>
                    <small>${escapeHtml(it.scripture)} &middot; ${escapeHtml(it.fruit)}</small>
                  </span>
                </button>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    el('rosary-next-btn')?.addEventListener('click', () => {
      if (rosaryState.bead < 10) {
        rosaryState.bead += 1;
      } else if (rosaryState.decade < 4) {
        rosaryState.decade += 1;
        rosaryState.bead = 0;
        showToast(`Beginning ${mys.items[rosaryState.decade].title}`);
      } else {
        rosaryState.decade = 0;
        rosaryState.bead = 0;
        showToast('Rosary completed — Amen! Counter reset.');
      }
      persistRosaryState();
      renderDevotionPanel();
    });

    el('rosary-reset-btn')?.addEventListener('click', () => {
      rosaryState.decade = 0;
      rosaryState.bead = 0;
      persistRosaryState();
      renderDevotionPanel();
      showToast('Rosary counter reset');
    });
    return;
  }

  if (activeDevotionTab === 'guides') {
    panel.innerHTML = `
      <div class="guides-grid">
        ${CATHOLIC_GUIDES.map((g) => `
          <article class="guide-ref-card">
            <div class="guide-ref-top">
              <span class="council-badge">${escapeHtml(g.tag)}</span>
              <a class="link-subtle" href="${safeHttpUrl(g.url)}" target="_blank" rel="noopener noreferrer">Catechism &nearr;</a>
            </div>
            <h3>${escapeHtml(g.title)}</h3>
            <ul class="guide-ref-list">
              ${g.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
            </ul>
          </article>
        `).join('')}
      </div>
    `;
    return;
  }

  // Official Vatican prayers & links
  panel.innerHTML = `
    <div class="councils-grid">
      ${DEVOTION_LINKS.map((d) => {
        const isInternal = d.url.startsWith('#');
        const href = isInternal ? d.url : safeHttpUrl(d.url);
        return `
          <article class="council-card">
            <div class="council-meta"><span class="council-badge">${isInternal ? 'Built-In' : 'Official Vatican.va'}</span></div>
            <h3 class="council-title">${escapeHtml(d.title)}</h3>
            <p class="council-desc">${escapeHtml(d.desc)}</p>
            <a class="link-subtle council-link" href="${href}"${isInternal ? '' : ' target="_blank" rel="noopener noreferrer"'}>${isInternal ? 'Open Bible Reader &rarr;' : 'Open Official Text &nearr;'}</a>
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function initDevotions() {
  if (!el('devotions')) return;
  renderLiturgicalBanner();
  renderDevotionPanel();
  el('devotion-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dev-tab]');
    if (!btn) return;
    activeDevotionTab = btn.dataset.devTab;
    syncDevotionTabs();
    renderDevotionPanel();
  });
  el('devotion-panel')?.addEventListener('click', (e) => {
    const mBtn = e.target.closest('[data-mystery-key]');
    if (mBtn && ROSARY_MYSTERIES[mBtn.dataset.mysteryKey]) {
      rosaryState.mystery = mBtn.dataset.mysteryKey;
      rosaryState.decade = 0;
      rosaryState.bead = 0;
      persistRosaryState();
      renderDevotionPanel();
      return;
    }
    const dBtn = e.target.closest('[data-rosary-decade]');
    if (dBtn) {
      rosaryState.decade = Math.max(0, Math.min(4, Number(dBtn.dataset.rosaryDecade) || 0));
      rosaryState.bead = 0;
      persistRosaryState();
      renderDevotionPanel();
      return;
    }
    const bBtn = e.target.closest('[data-rosary-bead]');
    if (bBtn) {
      rosaryState.bead = Math.max(0, Math.min(10, Number(bBtn.dataset.rosaryBead) || 0));
      persistRosaryState();
      renderDevotionPanel();
    }
  });
}

init();
