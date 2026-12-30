// =====================================================================
// MIRACLESPROOF — Live In-App Full-Page Translator (109 Languages)
// Translates EVERY visible DOM text node (static + dynamically rendered)
// directly inside the website & installed PWA via Google Translate's
// CORS-enabled endpoint, with caching, MutationObserver & clean restore.
// =====================================================================

const GT_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const LANG_PREF_KEY = 'mp_lang_v1';
const CACHE_PREFIX = 'mp_tr_cache_v1_';
const MAX_CACHE_ENTRIES = 1200;
const SEP = '\n918273645\n';
const SEP_RE = /\s*918273645\s*/;
const MAX_BATCH_CHARS = 1200;
const MAX_CONCURRENCY = 4;

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'SVG', 'PATH', 'CANVAS', 'CODE', 'PRE', 'NOSCRIPT', 'TEXTAREA', 'OPTION']);
const origTextMap = new WeakMap();      // Text node -> original English string
const origAttrMap = new WeakMap();      // Element -> { placeholder?, title?, ariaLabel? }
const memCaches = new Map();            // lang -> Map(original -> translated)
const inFlight = new Set();             // currently queued `lang::text` keys

let currentLang = 'en';
let observer = null;
let mutateTimer = null;
let isApplying = false;
let runSeq = 0;

function getCache(lang) {
  let m = memCaches.get(lang);
  if (m) return m;
  m = new Map();
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + lang);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string') m.set(k, v);
        }
      }
    }
  } catch {}
  memCaches.set(lang, m);
  return m;
}

let saveTimer = null;
function scheduleSaveCache(lang) {
  if (saveTimer) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    try {
      const m = memCaches.get(lang);
      if (!m) return;
      const entries = [...m.entries()];
      const trimmed = entries.length > MAX_CACHE_ENTRIES ? entries.slice(-MAX_CACHE_ENTRIES) : entries;
      localStorage.setItem(CACHE_PREFIX + lang, JSON.stringify(Object.fromEntries(trimmed)));
    } catch {}
  }, 600);
}

export function getSavedLanguage() {
  try {
    const saved = localStorage.getItem(LANG_PREF_KEY);
    return saved && typeof saved === 'string' ? saved : 'en';
  } catch {
    return 'en';
  }
}

export function saveLanguage(code) {
  try {
    localStorage.setItem(LANG_PREF_KEY, String(code || 'en'));
  } catch {}
}

function shouldSkipElement(el) {
  if (!el || el.nodeType !== 1) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.closest('.notranslate, [translate="no"], #webgl-canvas, .ai-messages')) return true;
  return false;
}

function isTranslatableText(str) {
  const s = (str || '').trim();
  if (!s || s.length < 2) return false;
  // Must contain at least one Latin letter (skip numbers, pure symbols, already-non-Latin UI labels)
  if (!/[A-Za-z]/.test(s)) return false;
  // Skip short technical tokens like "SYS.01 //", "EN", "ML", "DRC"
  if (/^SYS\.\d+/i.test(s)) return false;
  // Skip URLs or emails
  if (/^https?:\/\//i.test(s)) return false;
  return true;
}

function preserveWhitespace(original, translated) {
  const lead = (original.match(/^\s*/) || [''])[0];
  const trail = (original.match(/\s*$/) || [''])[0];
  return `${lead}${String(translated).trim()}${trail}`;
}

function collectNodes(root = document.body) {
  const textNodes = [];
  const attrTargets = [];
  if (!root) return { textNodes, attrTargets };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || shouldSkipElement(parent)) return NodeFilter.FILTER_REJECT;
      const val = origTextMap.has(node) ? origTextMap.get(node) : node.nodeValue;
      return isTranslatableText(val) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });

  let n;
  while ((n = walker.nextNode())) {
    if (!origTextMap.has(n)) origTextMap.set(n, n.nodeValue);
    textNodes.push(n);
  }

  root.querySelectorAll('input[placeholder], textarea[placeholder], [title], [aria-label]').forEach((el) => {
    if (shouldSkipElement(el)) return;
    if (!origAttrMap.has(el)) {
      origAttrMap.set(el, {
        placeholder: el.getAttribute('placeholder'),
        title: el.getAttribute('title'),
        ariaLabel: el.getAttribute('aria-label')
      });
    }
    attrTargets.push(el);
  });

  return { textNodes, attrTargets };
}

function restoreEnglish(root = document.body) {
  if (!root) return;
  isApplying = true;
  try {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (origTextMap.has(n)) n.nodeValue = origTextMap.get(n);
    }
    root.querySelectorAll('input[placeholder], textarea[placeholder], [title], [aria-label]').forEach((el) => {
      const orig = origAttrMap.get(el);
      if (!orig) return;
      if (orig.placeholder !== null) el.setAttribute('placeholder', orig.placeholder);
      if (orig.title !== null) el.setAttribute('title', orig.title);
      if (orig.ariaLabel !== null) el.setAttribute('aria-label', orig.ariaLabel);
    });
  } finally {
    isApplying = false;
  }
}

async function fetchSingle(text, lang) {
  const url = `${GT_ENDPOINT}?client=gtx&sl=en&tl=${encodeURIComponent(lang)}&dt=t`;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams({ q: text }),
      signal: ctrl.signal
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (!Array.isArray(data?.[0])) return text;
    return data[0].map((seg) => (seg && seg[0] ? seg[0] : '')).join('');
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchBatch(strings, lang) {
  if (strings.length === 1) {
    return [await fetchSingle(strings[0], lang)];
  }
  const joined = strings.join(SEP);
  const translated = await fetchSingle(joined, lang);
  const parts = translated.split(SEP_RE);
  if (parts.length === strings.length) {
    return parts.map((p) => p.trim());
  }
  // Safe fallback if delimiter count drifted
  const out = [];
  for (const s of strings) {
    try {
      out.push(await fetchSingle(s, lang));
    } catch {
      out.push(s);
    }
  }
  return out;
}

function applyCachedToDom(nodes, attrs, cache) {
  isApplying = true;
  try {
    for (const node of nodes) {
      const orig = origTextMap.get(node);
      if (!orig) continue;
      const key = orig.trim();
      if (cache.has(key)) {
        const nextVal = preserveWhitespace(orig, cache.get(key));
        if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
      }
    }
    for (const el of attrs) {
      const orig = origAttrMap.get(el);
      if (!orig) continue;
      if (orig.placeholder && cache.has(orig.placeholder.trim())) {
        el.setAttribute('placeholder', cache.get(orig.placeholder.trim()));
      }
      if (orig.title && cache.has(orig.title.trim())) {
        el.setAttribute('title', cache.get(orig.title.trim()));
      }
    }
  } finally {
    isApplying = false;
  }
}

export function resetOriginalTextCache(root = document.body) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (n.nodeValue && n.nodeValue.trim()) {
      origTextMap.set(n, n.nodeValue);
    }
  }
  root.querySelectorAll('input[placeholder], textarea[placeholder], [title], [aria-label]').forEach((el) => {
    origAttrMap.set(el, {
      placeholder: el.getAttribute('placeholder'),
      title: el.getAttribute('title'),
      ariaLabel: el.getAttribute('aria-label')
    });
  });
}

export async function translatePage(lang, { root = document.body, onStatus = null } = {}) {
  currentLang = lang || 'en';
  saveLanguage(currentLang);
  const mySeq = ++runSeq;

  if (currentLang === 'en') {
    stopTranslatorObserver();
    restoreEnglish(document.body);
    if (onStatus) onStatus('done', 0);
    return;
  }

  ensureTranslatorObserver();
  const cache = getCache(currentLang);
  const { textNodes, attrTargets } = collectNodes(root);

  // Immediately paint anything already cached!
  applyCachedToDom(textNodes, attrTargets, cache);

  // Gather unique uncached strings
  const neededSet = new Set();
  for (const n of textNodes) {
    const key = (origTextMap.get(n) || '').trim();
    if (isTranslatableText(key) && !cache.has(key) && !inFlight.has(`${currentLang}::${key}`)) {
      neededSet.add(key);
    }
  }
  for (const el of attrTargets) {
    const orig = origAttrMap.get(el);
    if (!orig) continue;
    for (const val of [orig.placeholder, orig.title]) {
      const key = (val || '').trim();
      if (isTranslatableText(key) && !cache.has(key) && !inFlight.has(`${currentLang}::${key}`)) {
        neededSet.add(key);
      }
    }
  }

  const needed = [...neededSet];
  if (needed.length === 0) {
    if (onStatus) onStatus('done', 0);
    return;
  }

  if (onStatus) onStatus('translating', needed.length);

  // Chunk strings cleanly into compact batches
  const batches = [];
  let cur = [];
  let curLen = 0;
  for (const s of needed) {
    inFlight.add(`${currentLang}::${s}`);
    if (cur.length > 0 && (curLen + s.length + SEP.length > MAX_BATCH_CHARS || cur.length >= 16)) {
      batches.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push(s);
    curLen += s.length + SEP.length;
  }
  if (cur.length > 0) batches.push(cur);

  let nextIdx = 0;
  let hadError = false;
  async function worker() {
    while (nextIdx < batches.length) {
      if (mySeq !== runSeq) return;
      const batch = batches[nextIdx++];
      try {
        const res = await fetchBatch(batch, currentLang);
        for (let i = 0; i < batch.length; i++) {
          const src = batch[i];
          const tr = res[i];
          if (typeof tr === 'string' && tr.trim()) {
            cache.set(src, tr.trim());
          }
          inFlight.delete(`${currentLang}::${src}`);
        }
        scheduleSaveCache(currentLang);
        if (mySeq === runSeq) {
          applyCachedToDom(textNodes, attrTargets, cache);
        }
      } catch {
        hadError = true;
        for (const src of batch) inFlight.delete(`${currentLang}::${src}`);
      }
    }
  }

  const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, batches.length) }, () => worker());
  await Promise.all(workers);

  if (mySeq === runSeq && onStatus) {
    onStatus(hadError ? 'partial' : 'done', needed.length);
  }
}

export function ensureTranslatorObserver() {
  if (observer || !document.body) return;
  observer = new MutationObserver((mutations) => {
    if (isApplying || currentLang === 'en') return;
    let needsRun = false;
    for (const m of mutations) {
      if (m.type === 'childList' && m.addedNodes.length > 0) {
        for (const node of m.addedNodes) {
          const el = node.nodeType === 1 ? node : node.parentElement;
          if (el && !shouldSkipElement(el)) {
            needsRun = true;
            break;
          }
        }
      }
      if (needsRun) break;
    }
    if (!needsRun) return;
    if (mutateTimer) window.clearTimeout(mutateTimer);
    mutateTimer = window.setTimeout(() => {
      mutateTimer = null;
      if (currentLang !== 'en') {
        void translatePage(currentLang, { root: document.body });
      }
    }, 180);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

export function stopTranslatorObserver() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (mutateTimer) {
    window.clearTimeout(mutateTimer);
    mutateTimer = null;
  }
}
