/* 情境編輯器內的音色挑選頁。選取、試聽、套用是獨立操作。 */
(function () {
  'use strict';
  const groups = ['女聲', '男聲', '中性聲', '男女聲未標示'];
  const pageSize = 24;
  const languageNames = new Map();
  function languageLabel(code) {
    if (!code) return '';
    if (!languageNames.has(code)) {
      try { languageNames.set(code, new Intl.DisplayNames(['zh-TW'], { type: 'language' }).of(code)); }
      catch (_) { languageNames.set(code, code); }
    }
    return languageNames.get(code);
  }
  function fold(value) { return value.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/臺/g, '台'); }
  window.DFAIVoiceLibrary = function (rpc, notes, apply, restore, activity) {
    const dialog = document.createElement('dialog'); dialog.className = 'voice-library'; dialog.setAttribute('aria-label', '音色庫');
    dialog.innerHTML = '<header><div><h2>音色庫</h2><span data-v-provider></span></div><button type="button" data-v-close>關閉</button></header>' +
      '<div class="voice-filters"><input type="search" data-v-search aria-label="搜尋音色" placeholder="搜尋名稱、語言、口音或備註">' +
      '<select data-v-gender aria-label="聲音分類"><option value="">全部聲音</option></select><label><input type="checkbox" data-v-marked> 有註記</label></div>' +
      '<div class="voice-columns"><section class="voice-results"><div class="voice-count"><span data-v-count aria-live="polite"></span><button type="button" data-v-retry hidden>重試載入</button></div>' +
      '<div class="voice-list" data-v-list></div><nav aria-label="音色清單分頁"><button type="button" data-v-prev>上一頁</button><span data-v-page></span><button type="button" data-v-next>下一頁</button></nav></section>' +
      '<section class="voice-detail"><h3 data-v-name></h3><p data-v-desc></p><div class="voice-actions"><button type="button" data-v-play></button><button type="button" data-v-stop hidden>停止</button></div>' +
      '<p role="status" data-v-status></p><div data-v-notes></div><button class="primary" type="button" data-v-use>套用到情境</button></section></div>';
    const el = k => dialog.querySelector('[data-v-' + k + ']');
    groups.forEach(g => el('gender').add(new Option(g, g)));
    const player = window.DFAIVoiceSamples(rpc, (message, playing) => {
      el('status').textContent = message; el('stop').hidden = !playing;
      if (selected && dialog.open) {
        const label = player.label(model, selected);
        el('play').textContent = label;
        const line = el('list').querySelector('[aria-pressed="true"]')?.nextElementSibling;
        if (line) {
          line.textContent = label.includes('計費') ? '試聽 · 計費' : '試聽';
          line.title = label; line.setAttribute('aria-label', el('name').textContent + ' · ' + label);
        }
      }
    });
    let model = '', selected = '', items = [], position = 0, full = null, generation = 0, catalogStatus = '';
    const key = id => (window.DFAISchema.isOpenAI(model) ? 'openai:' : '') + id;
    function row(v) {
      const language = (v.language || '').split('、').filter(Boolean).map(code => languageLabel(code) + ' ' + code).join('、');
      const detail = [language, v.detail].filter(Boolean).join(' · ');
      return { ...v, detail, search: fold([v.id, v.name, detail, v.gender].join(' ')) };
    }
    function useCatalog() {
      const schema = window.DFAISchema, local = schema.isOpenAI(model) ? schema.openaiVoices : schema.voices;
      const map = new Map(local.map(([id, gender, detail]) => [id, { id, name: id, gender, detail }]));
      if (model === 'gemini-4-live' && full) for (const v of full) {
        const base = map.get(v.id);
        map.set(v.id, { ...v, gender: v.gender === '男女聲未標示' && base ? base.gender : v.gender, detail: v.detail || base?.detail || '' });
      }
      if (!map.has(selected)) map.set(selected, { id: selected, name: selected, gender: '男女聲未標示', detail: '情境目前使用的音色' });
      items = [...map.values()].map(row).sort((a, b) => groups.indexOf(a.gender) - groups.indexOf(b.gender) || a.name.localeCompare(b.name));
    }
    function detail(id, audition) {
      const v = items.find(item => item.id === id);
      if (!v) return;
      if (selected !== id) player.stop();
      selected = id; notes.select(key(id));
      el('name').textContent = notes.alias(key(id)) || v.name;
      el('desc').textContent = [v.id, v.gender, v.detail].filter(Boolean).join(' · ');
      el('play').textContent = player.label(model, id);
      for (const b of el('list').querySelectorAll('[data-voice-id]')) b.setAttribute('aria-pressed', String(b.dataset.voiceId === id));
      if (audition) player.play(model, id);
    }
    function render() {
      const needle = fold(el('search').value.trim()).split(/\s+/).filter(Boolean), gender = el('gender').value;
      const list = items.filter(v => {
        if (gender && gender !== v.gender) return false;
        const mine = notes.annotation(key(v.id));
        if (el('marked').checked && !mine.note && !mine.alias) return false;
        return !needle.length || needle.every(q => (v.search + ' ' + fold(mine.alias + ' ' + mine.note)).includes(q));
      });
      const pages = Math.max(1, Math.ceil(list.length / pageSize));
      position = Math.min(position, pages - 1);
      el('count').textContent = [list.length.toLocaleString() + ' 個音色', catalogStatus].filter(Boolean).join(' · ');
      el('page').textContent = (position + 1) + ' / ' + pages;
      el('prev').disabled = !position; el('next').disabled = position + 1 >= pages;
      const fragment = document.createDocumentFragment(); let last = '';
      for (const v of list.slice(position * pageSize, (position + 1) * pageSize)) {
        if (last !== v.gender) { const h = document.createElement('h4'); h.textContent = last = v.gender; fragment.append(h); }
        const line = document.createElement('div'); line.className = 'voice-line';
        const select = document.createElement('button'); select.type = 'button'; select.dataset.voiceId = v.id;
        select.setAttribute('aria-pressed', String(v.id === selected));
        const title = document.createElement('strong'), desc = document.createElement('span'), mine = notes.annotation(key(v.id));
        title.textContent = mine.alias ? mine.alias + ' · ' + v.name : v.name;
        desc.textContent = mine.note || v.detail || v.id;
        select.append(title, desc); select.onclick = () => detail(v.id, false);
        const play = document.createElement('button'); play.type = 'button'; play.className = 'voice-listen';
        const playback = player.label(model, v.id);
        play.textContent = playback.includes('計費') ? '試聽 · 計費' : '試聽';
        play.title = playback; play.setAttribute('aria-label', v.name + ' · ' + playback);
        play.onclick = () => { detail(v.id, true); };
        line.append(select, play); fragment.append(line);
      }
      if (!list.length) { const p = document.createElement('p'); p.textContent = '沒有符合的音色，請換個關鍵字或分類。'; fragment.append(p); }
      el('list').replaceChildren(fragment); el('list').scrollTop = 0;
    }
    async function fetchCatalog() {
      const version = ++generation; catalogStatus = '正在載入 Google 完整清單'; el('retry').hidden = true; render();
      try {
        const data = await rpc({ action: 'catalog' });
        if (version !== generation || !dialog.open) return;
        full = data; catalogStatus = ''; useCatalog(); render(); detail(selected, false);
      } catch (error) {
        if (version !== generation || !dialog.open) return;
        catalogStatus = error.message; el('retry').hidden = false; render();
      }
    }
    const cost = document.createElement('p'); cost.className = 'voice-cost';
    cost.textContent = '標示「計費」的試聽會使用 API 額度產生中文短句。官方音檔可免費播放。';
    dialog.querySelector('.voice-results').append(cost);
    el('retry').onclick = fetchCatalog;
    for (const control of ['search', 'gender', 'marked']) el(control).oninput = () => { position = 0; render(); activity(); };
    el('prev').onclick = () => { position--; render(); }; el('next').onclick = () => { position++; render(); };
    el('play').onclick = () => detail(selected, true); el('stop').onclick = () => player.stop('已停止試聽');
    function close() {
      if (!dialog.open) return;
      generation++; player.stop(); dialog.close(); restore();
    }
    el('close').onclick = close; dialog.oncancel = e => { e.preventDefault(); close(); };
    el('use').onclick = () => { const id = selected, v = items.find(item => item.id === id); close(); apply(id, v.name); };
    dialog.addEventListener('input', e => e.stopPropagation());
    dialog.addEventListener('change', e => e.stopPropagation());
    dialog.addEventListener('click', activity);
    document.addEventListener('visibilitychange', () => { if (document.hidden && dialog.open) player.stop(); });
    window.addEventListener('pagehide', close);
    return { element: dialog, close, reset() { close(); full = null; items = []; player.reset(); },
      refresh() { if (dialog.open) { render(); detail(selected, false); } },
      open(value, id) {
        model = value; selected = id; position = 0; catalogStatus = ''; el('retry').hidden = true;
        el('search').value = el('gender').value = ''; el('marked').checked = false;
        el('provider').textContent = model.replace(/^gemini-/, 'Gemini ').replace(/^gpt-live-/, 'GPT-Live ').replace('-live', ' Live');
        el('notes').append(notes.element); dialog.showModal(); useCatalog(); render(); detail(selected, false);
        if (model === 'gemini-4-live' && !full) fetchCatalog();
      }
    };
  };
})();
