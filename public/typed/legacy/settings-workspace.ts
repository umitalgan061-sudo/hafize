// @ts-nocheck
(function exposeHafizeSettingsWorkspace(root, factory) {
  'use strict';
  const api = factory();
  root.HafizeSettingsWorkspace = api;
  if (!root.document) return;
  const install = () => api.mount(root.document, root);
  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})(typeof globalThis !== 'undefined' ? globalThis : self, function createHafizeSettingsWorkspace() {
  'use strict';

  const THEME_KEY = 'hafize.theme.v1';
  const REDUCED_MOTION_KEY = 'hafize.reduced-motion.v1';
  const STORAGE_KEY = 'hafize.conversations.v1';
  const WORKSPACE_EVENT = 'hafize:workspace-changed';
  const STYLE_ID = 'settingsWorkspaceStyle';
  const STYLE_PATH = '/settings-workspace.css';
  const WORKSPACE_ID = 'settingsWorkspace';
  // Shared with app-shell.ts, which sends these notes with every request.
  const MEMORY_KEY = 'hafize.memory.v1';
  // The server keeps the notes now; this only bounds the copy shown here, which agent-extras fills with up to 200.
  const MEMORY_MAX = 200;
  const MEMORY_TEXT_MAX = 300;

  // Review hints for the Hafıza list (gap analysis: memory merge and staleness). Hints only: the
  // owner decides with the note's own Sil button; nothing is merged or deleted by itself.
  const STALE_MS = 180 * 86_400_000;
  const normalNote = (text) => String(text || '').normalize('NFC').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const wordsOf = (text) => new Set(normalNote(text).split(' ').filter((word) => word.length > 2));
  function memoryReviewHints(notes, now = Date.now()) {
    const hints = new Map();
    const timeOf = (note) => { const t = Date.parse(note.updatedAt || note.createdAt || ''); return Number.isFinite(t) ? t : NaN; };
    const list = Array.isArray(notes) ? notes.slice(0, 500) : [];
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i], b = list[j];
        if (hints.has(a.id) && hints.has(b.id)) continue;
        const same = normalNote(a.text) && normalNote(a.text) === normalNote(b.text);
        let similar = false;
        if (!same) {
          const wa = wordsOf(a.text), wb = wordsOf(b.text);
          if (wa.size >= 4 && wb.size >= 4) { const shared = [...wa].filter((w) => wb.has(w)).length; similar = shared / (wa.size + wb.size - shared) >= 0.7; }
        }
        if (!same && !similar) continue;
        // The older note gets the hint; with no dates, the later one in the list.
        const ta = timeOf(a), tb = timeOf(b);
        const [older, newer] = Number.isFinite(ta) && Number.isFinite(tb) && ta < tb ? [a, b] : [b, a];
        if (!hints.has(older.id)) hints.set(older.id, { kind: same ? 'duplicate' : 'similar', text: same ? 'Aynı not daha yeni haliyle de kayıtlı; birini silebilirsin.' : 'Çok benzer bir not var: “' + String(newer.text).slice(0, 80) + '”. Gerekirse birini silebilirsin.' });
      }
    }
    for (const note of list) {
      if (hints.has(note.id)) continue;
      const t = timeOf(note);
      if (Number.isFinite(t) && now - t >= STALE_MS) hints.set(note.id, { kind: 'stale', text: '180 günden uzun süredir güncellenmedi; hâlâ doğruysa bırakabilirsin.' });
    }
    return hints;
  }

  function readMemory(storage) {
    try {
      const value = JSON.parse(storage?.getItem?.(MEMORY_KEY) || '[]');
      return Array.isArray(value) ? value.filter((note) => note && typeof note.id === 'string' && typeof note.text === 'string').slice(0, MEMORY_MAX) : [];
    } catch {
      return [];
    }
  }

  function writeMemory(storage, notes) {
    return writeStorage(storage, MEMORY_KEY, notes.length ? JSON.stringify(notes) : null);
  }

  function readTheme(storage, mediaMatch) {
    const stored = storage?.getItem?.(THEME_KEY);
    return stored === 'light' || stored === 'dark' ? stored : (mediaMatch ? 'dark' : 'light');
  }

  function readReducedMotion(storage) {
    return storage?.getItem?.(REDUCED_MOTION_KEY) === 'true';
  }

  function writeStorage(storage, key, value) {
    try {
      if (value === null) storage?.removeItem?.(key);
      else storage?.setItem?.(key, value);
      return true;
    } catch {
      return false;
    }
  }

  function readConversations(storage) {
    try {
      const parsed = JSON.parse(storage?.getItem?.(STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function formatCount(storage) {
    const conversations = readConversations(storage);
    const messages = conversations.reduce((total, item) => total + (Array.isArray(item?.messages) ? item.messages.length : 0), 0);
    return { conversations: conversations.length, messages };
  }

  function ensureStyle(documentRef) {
    if (!documentRef?.head || !documentRef.createElement) return false;
    if (documentRef.getElementById?.(STYLE_ID)) return true;
    const link = documentRef.createElement('link');
    link.id = STYLE_ID;
    link.rel = 'stylesheet';
    link.href = STYLE_PATH;
    documentRef.head.append(link);
    return true;
  }

  function buildPanel(documentRef, title, description) {
    const panel = documentRef.createElement('section');
    panel.className = 'settings-panel';
    const heading = documentRef.createElement('h2');
    heading.textContent = title;
    const copy = documentRef.createElement('p');
    copy.textContent = description;
    panel.append(heading, copy);
    return panel;
  }

  function buildRow(documentRef, label, description) {
    const row = documentRef.createElement('div');
    row.className = 'settings-row';
    const copy = documentRef.createElement('div');
    copy.className = 'settings-copy';
    const title = documentRef.createElement('span');
    title.className = 'settings-label';
    title.textContent = label;
    const detail = documentRef.createElement('p');
    detail.textContent = description;
    copy.append(title, detail);
    const control = documentRef.createElement('div');
    control.className = 'settings-control';
    row.append(copy, control);
    return { row, control };
  }

  function makeSelect(documentRef, options, value) {
    const select = documentRef.createElement('select');
    for (const option of options) {
      const item = documentRef.createElement('option');
      item.value = option.value;
      item.textContent = option.label;
      item.selected = option.value === value;
      select.append(item);
    }
    return select;
  }

  function makeButton(documentRef, text, className = '') {
    const button = documentRef.createElement('button');
    button.type = 'button';
    button.textContent = text;
    if (className) button.classList.add(className);
    return button;
  }

  function makeSwitch(documentRef, label, checked) {
    const wrap = documentRef.createElement('label');
    wrap.className = 'settings-switch';
    const input = documentRef.createElement('input');
    input.type = 'checkbox';
    input.checked = checked;
    const text = documentRef.createElement('span');
    text.textContent = label;
    wrap.append(input, text);
    return { wrap, input };
  }

  function createView(documentRef, storage, rootRef) {
    const section = documentRef.createElement('section');
    section.id = WORKSPACE_ID;
    section.className = 'settings-workspace';
    section.hidden = true;
    section.tabIndex = -1;
    section.setAttribute('aria-labelledby', `${WORKSPACE_ID}Title`);

    const appearance = buildPanel(documentRef, 'Görünüm', 'Hafize’nin görünümünü ve hareket davranışını bu cihazda yerel olarak ayarla.');
    const header = documentRef.createElement('header');
    header.className = 'hz-settings-page-header';
    const eyebrow = documentRef.createElement('span');
    eyebrow.className = 'hz-settings-page-eyebrow';
    eyebrow.textContent = 'Çalışma alanı';
    const heading = documentRef.createElement('h1');
    heading.className = 'hz-settings-page-title';
    heading.id = `${WORKSPACE_ID}Title`;
    heading.textContent = 'Ayarlar';
    const description = documentRef.createElement('p');
    description.className = 'hz-settings-page-description';
    description.textContent = 'Görünümü, hafızayı, modelleri, ses seçeneklerini ve uygulama tercihlerini yönet.';
    header.append(eyebrow, heading, description);
    section.append(header);

    const theme = buildRow(documentRef, 'Tema', 'Açık, koyu veya sistem temasını kullan.');
    const themeStored = storage?.getItem?.(THEME_KEY);
    const themeSelect = makeSelect(documentRef, [
      { value: 'system', label: 'Sistem' },
      { value: 'light', label: 'Açık' },
      { value: 'dark', label: 'Koyu' }
    ], themeStored === 'light' || themeStored === 'dark' ? themeStored : 'system');
    themeSelect.setAttribute('aria-label', 'Tema');
    theme.control.append(themeSelect);

    const motion = buildRow(documentRef, 'Azaltılmış hareket', 'Animasyonları ve geçişleri mümkün olduğunca azalt.');
    const motionSwitch = makeSwitch(documentRef, 'Etkin', readReducedMotion(storage));
    motion.control.append(motionSwitch.wrap);
    appearance.append(theme.row, motion.row);

    const memory = buildPanel(documentRef, 'Hafıza', 'Hafize’nin senin hakkında hatırladığı notlar. Yalnızca sana açık olarak saklanır; geçmiş sohbet özetleri ve kayıtlı şablonlar da burada tutulur. Sohbette “bunu hatırla” ya da “bunu unut” da diyebilirsin.');
    const memoryList = documentRef.createElement('ul');
    memoryList.className = 'settings-memory-list';
    const memoryAdd = documentRef.createElement('form');
    memoryAdd.className = 'settings-memory-add';
    const memoryInput = documentRef.createElement('input');
    memoryInput.type = 'text';
    memoryInput.maxLength = MEMORY_TEXT_MAX;
    memoryInput.placeholder = 'Örn. Kısa ve maddeli yanıtları severim.';
    memoryInput.setAttribute('aria-label', 'Hafızaya eklenecek not');
    const memoryAddBtn = makeButton(documentRef, 'Ekle');
    memoryAddBtn.type = 'submit';
    memoryAdd.append(memoryInput, memoryAddBtn);
    const memoryActions = documentRef.createElement('div');
    memoryActions.className = 'settings-actions';
    const memoryClearBtn = makeButton(documentRef, 'Tümünü unut', 'settings-danger');
    const memoryExportBtn = makeButton(documentRef, 'Dışa aktar (JSONL)');
    memoryActions.append(memoryExportBtn, memoryClearBtn);
    // Labels Hafize put on the notes; choosing one shows only those notes.
    const memoryFilters = documentRef.createElement('div');
    memoryFilters.className = 'settings-memory-filters';
    memoryFilters.setAttribute('role', 'group');
    memoryFilters.setAttribute('aria-label', 'Notları etikete göre süz');
    let memoryFilter = '';
    memory.append(memoryFilters, memoryList, memoryAdd, memoryActions);

    const data = buildPanel(documentRef, 'Yerel sohbet verileri', 'Sohbet geçmişi bu tarayıcının yerel depolamasında tutulur; bu ekran sunucuya veri göndermez.');
    const stats = buildRow(documentRef, 'Depolama özeti', 'Tarayıcıdaki mevcut yerel sohbet ve mesaj sayısını gösterir.');
    const statText = documentRef.createElement('span');
    statText.className = 'settings-stat';
    stats.control.append(statText);
    const dataActions = documentRef.createElement('div');
    dataActions.className = 'settings-actions';
    const refreshBtn = makeButton(documentRef, 'Özeti yenile');
    const clearBtn = makeButton(documentRef, 'Tüm sohbet geçmişini sil', 'settings-danger');
    dataActions.append(refreshBtn, clearBtn);
    data.append(stats.row, dataActions);

    const app = buildPanel(documentRef, 'Uygulama', 'PWA kurulumu ve temel klavye kısayolları.');
    const install = buildRow(documentRef, 'PWA', 'Tarayıcın destekliyorsa Hafize’yi uygulama olarak kur.');
    const installBtn = makeButton(documentRef, 'Uygulamayı yükle');
    install.control.append(installBtn);
    const shortcut = buildRow(documentRef, 'Klavye', 'Sohbet aramasına hızlıca geçmek için');
    const key = documentRef.createElement('span');
    key.className = 'settings-kbd';
    key.textContent = 'Ctrl / ⌘ + Shift + F';
    shortcut.control.append(key);
    app.append(install.row, shortcut.row);

    const tools = buildPanel(documentRef, 'Araçlar ve stüdyolar', 'Sohbet alanını sade tutmak için yardımcı çalışma araçlarına buradan ulaş.');
    tools.id = 'settingsToolLinks';
    const legal = buildPanel(documentRef, 'Gizlilik ve kullanım koşulları', 'Hafize’nin veri işleme açıklamalarını ve kullanım koşullarını incele.');
    legal.id = 'settingsLegalLinks';
    const deviceLocation = buildRow(documentRef, 'Bu cihazın konum paylaşımı', 'Paylaşım durumunu gör, izinlerini yönet veya paylaşımı kaldır.');
    deviceLocation.row.id = 'ownerDeviceSettingsRow';
    deviceLocation.row.hidden = true;
    deviceLocation.control.id = 'ownerDeviceSettings';
    legal.append(deviceLocation.row);
    function addLink(panel, label, description, href, external = false) {
      const item = buildRow(documentRef, label, description);
      const link = documentRef.createElement('a');
      link.className = 'soft-btn settings-destination-link';
      link.href = href;
      link.textContent = external ? 'Aç ↗' : 'Aç';
      link.setAttribute('aria-label', label + (external ? ' (harici site)' : ' sayfasını aç'));
      if (external) link.rel = 'noopener noreferrer';
      item.control.append(link);
      panel.append(item.row);
    }
    addLink(tools, 'CSV ve kod değişikliklerini incele', 'Dosyaları, tablo verilerini ve kod farklarını incele.', '/file-analysis.html');
    addLink(tools, 'Görev planını denetle', 'Görev planını ve yürütme adımlarını kontrol et.', '/task-plan.html');
    addLink(tools, 'Ağırlık laboratuvarı', 'Ağırlık ve model deneyleri çalışma alanı.', 'https://weight-space06.web.app/lab.html', true);
    addLink(tools, 'Ses ve montaj stüdyosu', 'Ses ve montaj araçlarını aç.', '/studio.html');
    addLink(legal, 'Gizlilik', 'Verilerin nasıl işlendiğini ve paylaşım tercihlerini öğren.', '/privacy.html');
    addLink(legal, 'Koşullar', 'Hafize kullanım koşullarını incele.', '/terms.html');
    const account = buildPanel(documentRef, 'Hesap ve yönetim', 'Hesap yetkisini kontrol et. Yetkili yöneticiysen sol menüde Yeni sohbet düğmesinin altında Yönetim merkezi görünür.');
    account.id = 'settingsAccountLinks';
    const accountState = documentRef.createElement('p');
    accountState.id = 'settingsAdminStatus';
    accountState.setAttribute('role', 'status');
    accountState.textContent = 'Hesap yetkisi doğrulanıyor…';
    account.append(accountState);
    const refreshAccount = makeButton(documentRef, 'Hesap yetkisini yenile');
    const accountActions = documentRef.createElement('div');
    accountActions.className = 'settings-actions';
    const reverifyAccount = documentRef.createElement('a');
    reverifyAccount.id = 'settingsGoogleReverify';
    reverifyAccount.className = 'soft-btn settings-destination-link';
    reverifyAccount.href = '/api/auth/google/start';
    reverifyAccount.textContent = 'Google ile yeniden giriş yap';
    reverifyAccount.hidden = true;
    accountActions.append(refreshAccount, reverifyAccount);
    account.append(accountActions);
    refreshAccount.addEventListener('click', () => { if (typeof rootRef?.CustomEvent === 'function') rootRef.dispatchEvent?.(new rootRef.CustomEvent('hafize:refresh-admin-session')); });
    section.append(appearance, account, tools, legal, memory, data, app);

    function renderMemory() {
      const all = readMemory(storage);
      // "otomatik" says who wrote the note, not what it is about, and nearly every note has it.
      const tagsOf = (note) => (Array.isArray(note.tags) ? note.tags.map(String).filter((tag) => tag !== 'otomatik') : []);
      const tags = [...new Set(all.flatMap(tagsOf))];
      if (memoryFilter && !tags.includes(memoryFilter)) memoryFilter = '';
      memoryFilters.replaceChildren();
      memoryFilters.hidden = !tags.length;
      for (const tag of ['', ...tags]) {
        const choose = makeButton(documentRef, tag || 'Tümü', 'settings-memory-filter');
        choose.setAttribute('aria-pressed', String(tag === memoryFilter));
        choose.addEventListener('click', () => { memoryFilter = tag; renderMemory(); });
        memoryFilters.append(choose);
      }
      const notes = memoryFilter ? all.filter((note) => tagsOf(note).includes(memoryFilter)) : all;
      memoryList.replaceChildren();
      memoryClearBtn.disabled = !all.length;
      if (!notes.length) {
        const empty = documentRef.createElement('li');
        empty.className = 'settings-memory-empty';
        empty.textContent = all.length ? 'Bu etikette not yok.' : 'Henüz kayıtlı not yok.';
        memoryList.append(empty);
        return;
      }
      const hints = memoryReviewHints(all);
      const counts = { duplicate: 0, similar: 0, stale: 0 };
      for (const hint of hints.values()) counts[hint.kind] += 1;
      if (hints.size) {
        const summary = documentRef.createElement('li');
        summary.className = 'settings-memory-review';
        summary.textContent = 'İnceleme önerisi: ' + [counts.duplicate ? counts.duplicate + ' tekrar' : '', counts.similar ? counts.similar + ' benzer' : '', counts.stale ? counts.stale + ' eski not' : ''].filter(Boolean).join(', ') + '. Hiçbir not kendiliğinden silinmez.';
        memoryList.append(summary);
      }
      for (const note of notes) {
        const item = documentRef.createElement('li');
        const text = documentRef.createElement('span');
        text.textContent = note.text;
        const hint = hints.get(note.id);
        if (hint) {
          const label = documentRef.createElement('small');
          label.className = 'settings-memory-hint';
          label.textContent = hint.text;
          text.append(documentRef.createElement('br'), label);
        }
        for (const tag of tagsOf(note)) {
          const label = documentRef.createElement('span');
          label.className = 'settings-memory-tag';
          label.textContent = tag;
          text.append(' ', label);
        }
        const remove = makeButton(documentRef, 'Sil');
        remove.setAttribute('aria-label', `Notu sil: ${note.text}`);
        remove.addEventListener('click', () => {
          writeMemory(storage, readMemory(storage).filter((entry) => entry.id !== note.id));
          notifyRemote({ action: 'delete', id: note.id });
          renderMemory();
          announce('Not silindi.');
        });
        item.append(text, remove);
        memoryList.append(item);
      }
    }

    function onMemoryAdd(event) {
      event.preventDefault();
      const text = memoryInput.value.replace(/\s+/g, ' ').trim().slice(0, MEMORY_TEXT_MAX);
      if (!text) return;
      const notes = readMemory(storage);
      if (notes.length >= MEMORY_MAX) return announce('Hafıza dolu; önce bir notu sil.');
      if (!notes.some((note) => note.text.toLocaleLowerCase('tr') === text.toLocaleLowerCase('tr'))) {
        const id = `u${Date.now().toString(36)}`;
        notes.push({ id, text, createdAt: new Date().toISOString() });
        if (!writeMemory(storage, notes)) return announce('Not kaydedilemedi.');
        notifyRemote({ action: 'add', id, text });
      }
      memoryInput.value = '';
      renderMemory();
      announce('Hafize bunu hatırlayacak.');
    }

    function onMemoryClear() {
      if (!readMemory(storage).length) return;
      if (!rootRef?.confirm?.('Hafize’nin hatırladığı tüm notlar silinsin mi?')) return;
      writeMemory(storage, []);
      notifyRemote({ action: 'purge' });
      renderMemory();
      announce('Hafıza temizlendi.');
    }

    function notifyRemote(detail) {
      try { rootRef?.dispatchEvent?.(new rootRef.CustomEvent('hafize:memory-remote', { detail })); } catch {}
    }

    memoryAdd.addEventListener('submit', onMemoryAdd);
    memoryClearBtn.addEventListener('click', onMemoryClear);
    memoryExportBtn.addEventListener('click', () => notifyRemote({ action: 'export' }));
    rootRef?.addEventListener?.('hafize:memory-changed', renderMemory);
    rootRef?.addEventListener?.('storage', (event) => { if (event.key === MEMORY_KEY) renderMemory(); });
    renderMemory();

    function announce(text) {
      const toast = documentRef.querySelector('#toast');
      if (!toast || !text) return;
      toast.textContent = text;
      toast.classList.remove('hidden');
      rootRef?.setTimeout?.(() => toast.classList.add('hidden'), 2600);
    }

    function paintTheme(value) {
      const dark = value === 'dark' || (value === 'system' && rootRef?.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
      documentRef.documentElement.dataset.theme = dark ? 'dark' : 'light';
      documentRef.querySelector('#themeToggle')?.setAttribute('aria-pressed', String(dark));
      documentRef.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#202122' : '#f7f5f0');
    }

    function refreshStats() {
      const value = formatCount(storage);
      statText.textContent = `${value.conversations} sohbet · ${value.messages} mesaj`;
    }

    function onThemeChange() {
      const value = themeSelect.value;
      writeStorage(storage, THEME_KEY, value === 'system' ? null : value);
      paintTheme(value);
      announce(`Tema: ${themeSelect.options[themeSelect.selectedIndex]?.textContent || value}`);
    }

    function onMotionChange() {
      const enabled = motionSwitch.input.checked;
      writeStorage(storage, REDUCED_MOTION_KEY, enabled ? 'true' : 'false');
      documentRef.documentElement.dataset.reducedMotion = String(enabled);
      announce(enabled ? 'Azaltılmış hareket açıldı.' : 'Azaltılmış hareket kapatıldı.');
    }

    function onClear() {
      if (!readConversations(storage).length) return announce('Silinecek yerel sohbet geçmişi yok.');
      if (!rootRef?.confirm?.('Tüm yerel sohbet geçmişi silinsin mi? Bu işlem geri alınamaz.')) return;
      try { storage?.removeItem?.(STORAGE_KEY); } catch { return announce('Yerel geçmiş silinemedi.'); }
      if (typeof rootRef?.location?.reload === 'function') return rootRef.location.reload();
      refreshStats();
      documentRef.querySelector('#conversationList')?.replaceChildren?.();
      announce('Yerel sohbet geçmişi silindi.');
    }

    function onInstall() {
      const installControl = documentRef.querySelector('#installBtn');
      const available = installControl?.hidden === false;
      installControl?.click?.();
      if (!available) announce('Kurulum bu tarayıcıda şu anda kullanılamıyor.');
    }

    themeSelect.addEventListener('change', onThemeChange);
    rootRef?.addEventListener?.('hafize:theme-changed', (event) => {
      themeSelect.value = event?.detail?.theme === 'dark' ? 'dark' : 'light';
    });
    motionSwitch.input.addEventListener('change', onMotionChange);
    refreshBtn.addEventListener('click', refreshStats);
    clearBtn.addEventListener('click', onClear);
    installBtn.addEventListener('click', onInstall);
    refreshStats();
    documentRef.documentElement.dataset.reducedMotion = String(readReducedMotion(storage));
    return section;
  }

  function mount(documentRef = globalThis.document, rootRef = globalThis) {
    if (!documentRef || !documentRef.querySelector?.('.main')) return null;
    const existing = documentRef.getElementById?.(WORKSPACE_ID);
    if (existing) return existing;
    ensureStyle(documentRef);
    const rail = documentRef.querySelector('.utility-rail');
    const primary = documentRef.querySelector('.primary-column');
    const main = documentRef.querySelector('.main');
    if (!rail || !primary || !main) return null;
    const storage = rootRef?.localStorage;
    const view = createView(documentRef, storage, rootRef);
    rail.prepend(view);
    if (typeof rootRef?.CustomEvent === 'function') rootRef.dispatchEvent?.(new rootRef.CustomEvent('hafize:settings-admin-ready'));
    const navButtons = Array.from(documentRef.querySelectorAll('.nav-item'));
    const settingsButton = navButtons[3];
    settingsButton?.removeAttribute?.('disabled');

    function setSettingsNavigation(active) {
      navButtons.forEach((button, index) => {
        const isActive = active ? index === 3 : index !== 3 && button.classList.contains('active');
        button.classList.toggle('active', isActive);
        if (isActive) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
    }

    function showSettings() {
      view.hidden = false;
      primary.hidden = true;
      main.setAttribute('data-workspace', 'settings');
      const intro = documentRef.querySelector('#workspaceNavigationIntro');
      if (intro) intro.hidden = true;
      for (const node of Array.from(rail.children || [])) {
        if (node !== view && node !== intro) node.hidden = true;
      }
      rail.setAttribute('aria-label', 'Hafize ayarlar çalışma alanı');
      setSettingsNavigation(true);
      if (typeof rootRef?.CustomEvent === 'function') rootRef.dispatchEvent?.(new rootRef.CustomEvent('hafize:refresh-admin-session'));
      view.focus();
    }

    function restoreNavigation(event) {
      if (event?.detail?.workspace === 'settings') showSettings();
      else view.hidden = true;
      if (event?.detail?.workspace !== 'settings') setSettingsNavigation(false);
    }

    const onSettingsClick = (event) => {
      event.preventDefault();
      showSettings();
      const sidebar = documentRef.querySelector('#sidebar');
      const toggle = documentRef.querySelector('#sidebarToggle');
      if (sidebar?.classList?.contains('open') && typeof toggle?.click === 'function') toggle.click();
    };

    settingsButton?.addEventListener('click', onSettingsClick);
    rootRef?.addEventListener?.(WORKSPACE_EVENT, restoreNavigation);
    view.hidden = true;
    return Object.freeze({ view, showSettings, refresh: () => formatCount(storage) });
  }

  return Object.freeze({ THEME_KEY, REDUCED_MOTION_KEY, STORAGE_KEY, readTheme, readReducedMotion, readConversations, formatCount, memoryReviewHints, mount });
});

// The global above stays the browser contract; these exports let the same
// module be imported directly by tests and other typed modules.
const hafizesettingsworkspaceApi = (typeof globalThis !== 'undefined' ? globalThis : self).HafizeSettingsWorkspace;
export default hafizesettingsworkspaceApi;
export const {
  THEME_KEY,
  REDUCED_MOTION_KEY,
  STORAGE_KEY,
  readTheme,
  readReducedMotion,
  readConversations,
  formatCount,
  memoryReviewHints,
  mount
} = hafizesettingsworkspaceApi;
