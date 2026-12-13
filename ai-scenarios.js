/* 情境編輯與選用；只有 AI情境模擬頁持有麥克風與 LiveClient。 */
(function () {
  'use strict';
  window.DFAIScenarios = function (hooks) {
    const S = window.DFAISchema;
    const general = S.migrate(null, 'chat'); general.name = '日常對話';
    const study = S.defaults('教材陪練'); study.settings.requireMaterial = 'on';
    const builtins = [{ id: 'builtin-chat', scene: general }, { id: 'builtin-tutor', scene: study }];
    let items = [], hidden = [], selectedId = builtins[0].id, editingId = '', revision = 0, dirty = false, loading = false, loaded = false, generation = 0;
    // selectedId 是對話頁套用中的情境；viewingId 是設定頁正在看的那一份，兩者可以不同。
    let viewingId = builtins[0].id;
    let busy = false, allowBuiltins = true;
    const page = document.createElement('section'); page.id = 'ai-tutor'; page.className = 'page scenario-page'; page.hidden = true;
    page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); page.setAttribute('aria-label', 'AI 語音設定');
    page.innerHTML = '<header><button type="button" data-close>← 返回系統</button><div><h1>AI 語音設定</h1><p class="sub">情境設定庫 · 通話統一在 AI情境模擬</p></div><button type="button" data-use>前往對話</button></header>' +
      // 情境庫、名稱、模型收成頂端一列工具列，下面全部設定分組卡片依螢幕寬度排成多欄。
      '<div class="scenario-layout"><div class="scenario-toolbar"><label class="tb-library">情境<select data-library aria-label="已儲存的情境"></select></label>' +
      '<label class="tb-name">名稱<input data-name maxlength="80" placeholder="例如：溫柔老師、產品問答"></label>' +
      '<label class="tb-model">模型<select data-model><option value="gemini-4-live">Gemini 4 Live</option><option value="gemini-3.8-live">Gemini 3.8 Live</option><option value="gemini-3.8-live-extended-thinking">Gemini 3.8 Extended Thinking</option><option value="gpt-live-1.1">OpenAI GPT-Live-1.1</option><option value="gpt-live-1">OpenAI GPT-Live-1</option></select></label>' +
      '<div class="scenario-actions"><button type="button" data-new>＋ 新情境</button><button type="button" data-copy>複製</button><button type="button" data-reload>重新載入</button>' +
      '<details class="scenario-more"><summary>更多</summary><div><p class="note">每個帳號最多 200 個情境。儲存後，設定與教材會跟著帳號，可在手機、電腦使用。</p><button type="button" data-import="chat">匯入原語音對話</button><button type="button" data-import="tutor">匯入原教材陪練</button><button type="button" data-restore>恢復內建情境</button></div></details>' +
      '<label class="field-switch hint-toggle"><input type="checkbox" data-hints>顯示說明</label></div></div>' +
      '<div class="scenario-editor"><p class="note" data-provider-note hidden>GPT-Live 自動處理接話與插話；Gemini 的手動分段、偵測、思考及續線選項不套用。語音每分鐘 US$0.05，後端推理另計；字幕關閉仍可正常通話。</p>' +
      '<div class="scenario-legend">每格的標記：' +
      '<span><span class="field-badge badge-api">API</span>系統開關，一定照做</span>' +
      '<span><span class="field-badge badge-prompt">指令</span>寫進說明書，模型盡量照做</span>' +
      '<span><span class="field-badge badge-local">本機</span>只在你這邊生效，模型看不到</span></div>' +
      '<div class="scenario-cols" data-groups></div><label class="material-field" data-material-field><span class="field-title">一起儲存的教材<span class="field-badge badge-prompt" title="文字指令：教材會包成 &lt;教材&gt; 區塊，接在指令後面送出。">指令</span></span><textarea data-material maxlength="12000" placeholder="貼上教材；沒有教材也可以建立一般對話情境"></textarea><small class="count-line" data-count></small></label>' +
      '<details class="scenario-group"><summary>完整送出指令</summary><p class="note" data-instruction-note></p><h3>1. 建立通話時</h3><pre data-instruction></pre><h3>2. 接通後補送一次</h3><pre data-opening-instruction></pre><p class="note" data-opening-limit></p><h3>3. 時間到才送</h3><p class="note" data-nudge-note></p><pre data-nudge-instruction></pre><div data-brain-instructions><h3>大腦的系統指令</h3><pre data-brain-instruction></pre><div data-brain-opening-block><h3>Gemini 大腦的開場請求</h3><pre data-brain-opening></pre></div></div></details>' +
      '<details class="scenario-group"><summary>系統固定限制</summary><p class="note">設定管理只開放 DR136／DR252；學員須有分頁權限、情境授權及剩餘次數，每次最多 5 分鐘。所有讀寫先驗證登入。API Key 只留後端；票證只開一個新會話，並鎖定模型。學員使用共享情境時，系統也會鎖定角色指令。回覆為語音；Gemini 使用 16／24 kHz PCM，GPT-Live 使用 WebRTC。每分鐘最多 6 次取票、通話最長 30 分鐘、教材最多 12,000 字。Gemini Live 的 Google 網路搜尋與 GPT-Live 的大腦網路搜尋可在情境中分別開關。兩者都沒有操作內部系統的工具，改寫指令不會新增權限。這些不是情境可解除的限制。</p></details></div></div>' +
      '<footer class="scenario-footer"><p role="status" data-message>正在載入情境…</p><button type="button" data-delete>刪除</button><button type="button" class="primary" data-save>儲存情境</button><button type="button" data-save-use>儲存並套用</button></footer>';
    const find = sel => page.querySelector(sel), controls = {}, output = {}, switches = {}, marks = {};
    const name = find('[data-name]'), model = find('[data-model]'), material = find('[data-material]'), library = find('[data-library]');
    const selector = document.createElement('select'); selector.dataset.scenario = ''; selector.setAttribute('aria-label', '套用情境');
    const label = document.createElement('label'); label.className = 'scenario-picker'; label.append(document.createTextNode('情境'), selector);
    const callModel = document.createElement('select'); callModel.dataset.callModel = ''; callModel.setAttribute('aria-label', '本次通話模型');
    Array.from(model.options).forEach(o => callModel.add(new Option(o.text, o.value)));
    const modelLabel = document.createElement('label'); modelLabel.className = 'scenario-picker'; modelLabel.append(document.createTextNode('模型'), callModel);
    const picker = document.createElement('div'); picker.className = 'scenario-call-pickers'; picker.append(label, modelLabel);
    const info = document.createElement('p'); info.className = 'note scenario-info'; info.setAttribute('role', 'status');
    const access = new window.DFAIScenarioAccess(hooks.accessRpc);
    find('.scenario-editor').prepend(access.element);
    const groups = new Map();
    // 每格走哪條路：api＝打包進連線設定，prompt＝串成文字唸給模型，local＝只在瀏覽器／後端生效。
    const kindText = {
      api: ['API', '系統開關：建立通話時直接設定，系統一定照做。'],
      prompt: ['指令', '寫進說明書（instructions）：模型讀了會盡量照做，但不保證。不會出現在對話裡。'],
      local: ['本機', '本機設定：只在你的瀏覽器或我們的後端生效，語音模型看不到。']
    };
    const kinds = { voice: 'api', voice4: 'api', openaiVoice: 'api', detection: 'api', endSensitivity: 'api', prefixMs: 'api',
      pauseMs: 'api', interruption: 'api', thinking: 'api', thinking4: 'api', geminiWebSearch: 'api', openaiBrain: 'api', openaiEffort: 'api', openaiMaxTokens: 'api', openaiWebSearch: 'api', openaiLab: 'api local', resumption: 'api', compression: 'api', startSeconds: 'api',
      geminiLab: 'api local', automatic: 'api local', subtitles: 'api local', durationMinutes: 'api local',
      requireMaterial: 'local', materialLimit: 'local', echo: 'local', noiseSuppression: 'local',
      autoGainControl: 'local', reconnects: 'local', timeoutSeconds: 'local', requestsPerMinute: 'local', nudgeMinutes: 'local', gradingRule: 'local' };
    const kindNotes = {
      automatic: '手動模式同時關掉 API 的自動偵測，並在對話頁顯示按鈕。',
      subtitles: 'API 決定要不要開轉錄，前端決定顯示誰的字幕。',
      durationMinutes: 'Gemini：票證到時間真的失效。GPT-Live：只是瀏覽器計時，不是帳單上限。',
      pacePercent: '滑桿只是寫進指令的數字，不是播放器倍速。',
      sentences: '滑桿只是寫進指令的數字，說到句數不會被切斷。',
      questions: '滑桿只是寫進指令的數字，不是硬性題數。',
      openaiLab: '後端決定這通電話開哪些背景管道；前端面板只在打勾時出現。',
      gradingRule: '只在掛斷後交給評分模型；語音模型看不到，通話中不會評分。',
      nudgeMinutes: '瀏覽器自己計時，到點才把下面那句話送出去。Gemini 當成你說的話，GPT-Live 插一句應用指令。'
    };
    function badges(key) {
      return (kinds[key] || 'prompt').split(' ').map(kind => {
        const tag = document.createElement('span');
        tag.className = 'field-badge badge-' + kind;
        tag.textContent = kindText[kind][0];
        tag.title = kindText[kind][1] + (kindNotes[key] ? ' ' + kindNotes[key] : '');
        return tag;
      });
    }
    let voiceLibrary;
    const notes = new window.DFAIVoiceNotes(hooks.notesRpc, hooks.activity, () => { voiceNames(); voiceLibrary?.refresh(); });
    // 使用者取的名字蓋過官方標籤；沒取名就回到官方那一行。
    function voiceNames() {
      [['voice', ''], ['voice4', ''], ['openaiVoice', 'openai:']].forEach(([key, prefix]) => {
        if (!controls[key]) return;
        Array.from(controls[key].options).forEach(option => {
          const name = notes.alias(prefix + option.value);
          option.text = name ? option.value + ' · ' + name : option.dataset.label;
        });
      });
    }
    // 音色名字與備註平常收起來，要寫時再展開。
    const notesBox = document.createElement('details'); notesBox.className = 'voice-notes-box';
    const notesSummary = document.createElement('summary'); notesSummary.textContent = '音色名字與備註';
    notesBox.append(notesSummary, notes.element);
    const browse = document.createElement('button'); browse.type = 'button'; browse.className = 'voice-browse'; browse.dataset.voiceLibrary = '';
    function voiceInput() { return S.isOpenAI(model.value) ? controls.openaiVoice : model.value === 'gemini-4-live' ? controls.voice4 : controls.voice; }
    function catalogOption(id, label) {
      const select = controls.voice4;
      const extra = select.querySelector('[data-catalog]');
      if (extra && extra.value !== id) extra.remove();
      if (id && !Array.from(select.options).some(o => o.value === id)) {
        const option = new Option(label || id, id); option.dataset.catalog = ''; option.dataset.label = label || id; select.add(option);
      }
    }
    voiceLibrary = window.DFAIVoiceLibrary(hooks.catalogRpc, notes, (id, label) => {
      const input = voiceInput();
      if (input === controls.voice4) catalogOption(id, label);
      input.value = id; changed();
    }, () => { notesBox.append(notes.element); updateInstruction(); }, hooks.activity);
    page.append(voiceLibrary.element);
    browse.onclick = () => voiceLibrary.open(model.value, voiceInput().value);
    S.fields.forEach(f => {
      if (!groups.has(f.group)) {
        const details = document.createElement('details'); details.className = 'scenario-group';
        const summary = document.createElement('summary'); summary.textContent = f.group;
        const grid = document.createElement('div'); grid.className = 'scenario-grid'; details.append(summary, grid);
        details.open = true;
        find('[data-groups]').append(details); groups.set(f.group, grid);
      }
      const wrap = document.createElement('label'); wrap.className = f.type === 'text' ? 'text' : f.type === 'range' ? 'range' : 'pick';
      const title = document.createElement('span'); title.className = 'field-title'; title.textContent = f.label;
      if (f.hint) title.title = f.hint;
      title.append(...badges(f.key));
      // 標「指令」的每一格都給勾勾；沒打勾就整條關掉：欄位變灰、不能改，也不送出。
      if (!kinds[f.key]) {
        const box = document.createElement('input'); box.type = 'checkbox'; box.checked = true; box.dataset.switch = f.key;
        box.setAttribute('aria-label', f.label + '：送出這條指令');
        const gate = document.createElement('span'); gate.className = 'field-switch';
        gate.title = '打勾才會送出這條指令；沒打勾會變灰色，不能編輯。';
        gate.append(box, document.createTextNode('送出'));
        gate.onclick = event => { if (event.target !== box && !box.disabled) box.click(); };
        // 「刪除」勾勾只是標記：記在雲端共用一份，給之後整理欄位用，不影響送出內容。
        const mark = document.createElement('input'); mark.type = 'checkbox'; mark.dataset.mark = f.key;
        mark.setAttribute('aria-label', f.label + '：標記要刪除'); mark.style.accentColor = '#c0392b';
        const markGate = document.createElement('span'); markGate.className = 'field-switch'; markGate.style.color = '#c0392b';
        markGate.title = '標記這一項之後要刪掉；勾了會自動記住。';
        markGate.append(mark, document.createTextNode('刪除'));
        markGate.onclick = event => { if (event.target !== mark && !mark.disabled) mark.click(); };
        mark.onchange = saveMarks;
        title.append(gate, markGate); switches[f.key] = box; marks[f.key] = mark;
      }
      wrap.append(title);
      let input;
      if (f.type === 'select') {
        input = document.createElement('select');
        const voiceGroups = new Map();
        f.choices.forEach(([value, label, gender]) => {
          const option = new Option(label, value);
          if (!gender) { input.add(option); return; }
          option.dataset.label = label;
          if (!voiceGroups.has(gender)) {
            const group = document.createElement('optgroup'); group.label = gender;
            voiceGroups.set(gender, group);
          }
          voiceGroups.get(gender).append(option);
        });
        ['女聲', '男聲', '男女聲未標示'].forEach(gender => { if (voiceGroups.has(gender)) input.append(voiceGroups.get(gender)); });
      } else if (f.type === 'range') {
        input = document.createElement('input'); input.type = 'range'; input.min = f.min; input.max = f.max; input.step = f.step;
        const number = document.createElement('input'); number.type = 'number'; number.min = f.min; number.max = f.max; number.step = f.step;
        number.setAttribute('aria-label', f.label + '精確數值'); number.dataset.number = f.key;
        const line = document.createElement('span'); line.className = 'range-value'; line.append(number, document.createTextNode(f.unit));
        number.addEventListener('input', () => { input.value = number.value; changed(); });
        output[f.key] = number; wrap.append(line);
        input.addEventListener('input', () => { number.value = input.value; });
      } else {
        input = document.createElement('textarea'); input.rows = f.max <= 60 ? 1 : 2; input.maxLength = f.max;
      }
      input.dataset.setting = f.key; input.setAttribute('aria-label', f.label);
      if (switches[f.key]) { input.id = 'scenario-field-' + f.key; wrap.htmlFor = input.id; }
      wrap.append(input);
      if (f.hint) { const hint = document.createElement('small'); hint.textContent = f.hint; wrap.append(hint); }
      controls[f.key] = input; groups.get(f.group).append(wrap);
      if (f.key === 'voice' || f.key === 'openaiVoice') groups.get(f.group).append(notesBox);
    });
    groups.get('教材').append(find('[data-material-field]'));
    // 通話流程與連線設定固定同欄，讓長篇角色設定保有完整的直向空間。
    const callCard = groups.get('通話流程').parentElement, connectionCard = groups.get('連線（進階）').parentElement;
    const callStack = document.createElement('div'); callStack.className = 'scenario-call-stack';
    callCard.before(callStack); callStack.append(callCard, connectionCard);
    // 分組卡片排成等寬多欄，每張卡放進目前最矮的那一欄（瀑布流），寬螢幕不會留空欄。
    // 只在欄數、模型或說明開關改變時重排，打字中不搬動卡片、不會掉焦點。
    const board = find('[data-groups]'), cards = Array.from(board.children);
    let packed = '';
    function pack() {
      const width = board.clientWidth; if (!width) return;
      const n = Math.max(1, Math.floor((width + 10) / 330));
      const key = n + '|' + model.value + '|' + page.classList.contains('show-hints');
      if (key === packed) return; packed = key;
      const columns = Array.from({ length: n }, () => { const c = document.createElement('div'); c.className = 'scenario-col'; return c; });
      board.replaceChildren(...columns);
      cards.forEach(card => columns.reduce((a, b) => b.offsetHeight < a.offsetHeight ? b : a).append(card));
    }
    if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(pack)).observe(board);
    // 說明文字平常收起來（滑過欄位名稱看得到），需要時一鍵全部展開；只記在這台瀏覽器。
    const hintBox = find('[data-hints]');
    try { hintBox.checked = localStorage.getItem('defang.ai.scenario.hints') === 'on'; } catch (error) {}
    page.classList.toggle('show-hints', hintBox.checked);
    hintBox.onchange = () => {
      page.classList.toggle('show-hints', hintBox.checked); pack();
      try { localStorage.setItem('defang.ai.scenario.hints', hintBox.checked ? 'on' : 'off'); } catch (error) {}
    };
    // 內建情境可隱藏（帳號層級）；全部刪光時仍保底一份日常對話。
    function applyMarks(list) { Object.keys(marks).forEach(key => { marks[key].checked = (list || []).indexOf(key) >= 0; }); }
    let markSeq = 0;
    async function saveMarks() {
      const list = Object.keys(marks).filter(key => marks[key].checked), seq = ++markSeq;
      try { const result = await hooks.rpc({ action: 'marks', marks: list }); if (seq === markSeq) { applyMarks(result.marks); message('已記住要刪除的項目：' + list.length + ' 項'); } }
      catch (error) { if (seq === markSeq) message('刪除標記沒存到：' + error.message, true); }
    }
    function all() { const list = (allowBuiltins ? builtins.filter(b => hidden.indexOf(b.id) < 0) : []).concat(items); return list.length || !allowBuiltins ? list : [builtins[0]]; }
    function first() { return all().length ? all()[0].id : ''; }
    function deletable() { return !!editingId || (/^builtin-/.test(viewingId) && all().length > 1); }
    function current() { return all().find(item => item.id === selectedId) || all()[0]; }
    function message(text, error) { find('[data-message]').textContent = text; find('[data-message]').classList.toggle('error', !!error); }
    function read() {
      const settings = {};
      S.fields.forEach(f => { settings[f.key] = f.type === 'range' ? output[f.key].valueAsNumber : controls[f.key].value; });
      const off = Object.keys(switches).filter(key => !switches[key].checked);
      return S.normalize({ name: name.value, model: model.value, material: material.value, settings, off });
    }
    // 每個送出時機分開列出，與實際通話使用相同函式；文字段落都能在上方修改。
    function renderInstruction(scene) {
      const plan = S.delivery(scene), pre = find('[data-instruction]');
      pre.replaceChildren();
      plan.parts.forEach((part, i) => {
        const span = document.createElement('span');
        span.textContent = (i ? '\n' : '') + part.text;
        pre.append(span);
      });
      const label = value => Array.from(model.options).find(o => o.value === value).text;
      // 對話頁可以只改本次通話模型；那份才是真正送出的，不能讓預覽裝作沒這回事。
      const override = !dirty && viewingId === selectedId && callModel.value !== scene.model
        ? '對話頁本次通話模型選的是「' + label(callModel.value) + '」，真正通話會照那個模型的版本送出。' : '';
      find('[data-instruction-note]').textContent = '本次模型：' + label(scene.model) +
        '。以下按送出時間列出實際文字；上方欄位可修改或取消送出。{開場白} 會換成完整台詞，不另加開場句或偷偷截字。' + override;
      find('[data-opening-instruction]').textContent = plan.cue || '不送出';
      const openai = S.isOpenAI(scene.model);
      const limit = find('[data-opening-limit]');
      limit.textContent = openai && plan.cue ? 'GPT 補送內容：' + S.appendBytes(plan.cue) + ' / 500 位元組（保守長度限制，避免超過 API 上限）。' : '';
      limit.classList.remove('error');
      try { S.validateOpening(scene); } catch (error) { limit.textContent += ' ' + error.message; limit.classList.add('error'); }
      const nudge = scene.settings.nudgeMinutes > 0 && !(scene.off || []).includes('nudgeText') && scene.settings.nudgeText;
      find('[data-nudge-note]').textContent = nudge ? '通話第 ' + scene.settings.nudgeMinutes + ' 分鐘送出一次；若通話已結束則不送。' : '';
      find('[data-nudge-instruction]').textContent = nudge || '不送出';
      find('[data-brain-instructions]').hidden = !openai;
      find('[data-brain-instruction]').textContent = openai ? S.instruction(scene) : '';
      const ownBrain = openai && S.geminiBrains.includes(scene.settings.openaiBrain);
      find('[data-brain-opening-block]').hidden = !ownBrain;
      find('[data-brain-opening]').textContent = ownBrain ? S.greeting(scene) || '不送出' : '';
    }
    function updateInstruction() {
      const openai = S.isOpenAI(model.value);
      find('[data-provider-note]').hidden = !openai;
      controls.voice.closest('label').hidden = openai || model.value === 'gemini-4-live';
      controls.voice4.closest('label').hidden = true;
      controls.openaiVoice.closest('label').hidden = !openai;
      const activeVoice = voiceInput();
      activeVoice.closest('label').after(browse, notesBox);
      browse.textContent = '挑選與試聽音色 · ' + (notes.alias((openai ? 'openai:' : '') + activeVoice.value) || activeVoice.selectedOptions[0]?.text.split(' · ')[0] || activeVoice.value);
      if (!voiceLibrary.element.open) notes.select((openai ? 'openai:' : '') + activeVoice.value);
      ['automatic', 'detection', 'endSensitivity', 'prefixMs', 'pauseMs', 'interruption', 'resumption', 'compression', 'reconnects', 'startSeconds', 'timeoutSeconds'].forEach(k => { controls[k].closest('label').hidden = openai; });
      controls.thinking.closest('label').hidden = openai || model.value === 'gemini-4-live';
      controls.thinking4.closest('label').hidden = model.value !== 'gemini-4-live';
      controls.geminiWebSearch.closest('label').hidden = openai;
      controls.geminiLab.closest('label').hidden = openai;
      ['openaiBrain', 'openaiEffort', 'openaiMaxTokens', 'openaiWebSearch', 'openaiLab', 'openaiOpeningRule', 'waitingRule'].forEach(k => { if (controls[k]) controls[k].closest('label').hidden = !openai; });
      Object.keys(switches).forEach(key => {
        const on = switches[key].checked;
        controls[key].disabled = loading || !on;
        if (output[key]) output[key].disabled = controls[key].disabled;
        controls[key].closest('label').classList.toggle('field-off', !on);
      });
      controls.questionRule.disabled = loading || !switches.questionRule.checked || !switches.questions.checked || output.questions.valueAsNumber === 0;
      try { renderInstruction(read()); }
      catch (error) {
        find('[data-instruction]').textContent = error.message;
        find('[data-instruction-note]').textContent = '';
        ['[data-opening-instruction]', '[data-opening-limit]', '[data-nudge-note]', '[data-nudge-instruction]', '[data-brain-instruction]', '[data-brain-opening]'].forEach(sel => { find(sel).textContent = ''; });
      }
      find('[data-count]').textContent = material.value.length.toLocaleString() + ' / ' + output.materialLimit.value + ' 字';
      controls.thinking.disabled = loading || model.value !== 'gemini-3.8-live-extended-thinking';
      ['detection', 'endSensitivity', 'prefixMs', 'pauseMs'].forEach(k => {
        controls[k].disabled = loading || controls.automatic.value === 'off';
        if (output[k]) output[k].disabled = controls[k].disabled;
      });
      pack();
    }
    function changed() { dirty = true; message('尚未儲存 · 對話仍使用上次儲存的設定'); updateInstruction(); hooks.activity(); }
    function fill(scene, id, rev) {
      access.select(id);
      name.value = scene.name; model.value = scene.model; material.value = scene.material;
      catalogOption(scene.settings.voice4);
      S.fields.forEach(f => { controls[f.key].value = scene.settings[f.key]; if (output[f.key]) output[f.key].value = scene.settings[f.key]; });
      Object.keys(switches).forEach(key => { switches[key].checked = (scene.off || []).indexOf(key) < 0; });
      editingId = id || ''; revision = rev || 0; dirty = false;
      updateInstruction(); find('[data-delete]').disabled = !deletable() || loading;
      message(editingId ? '已載入 · 修改後記得儲存' : '這是新草稿 · 儲存後就能在對話頁選用');
    }
    function show(item) {
      if (!item || item.shared) return;
      viewingId = item.id; library.value = item.id;
      fill(item.scene, item.id.startsWith('builtin-') ? '' : item.id, item.revision);
    }
    function viewing() { return viewingId ? all().find(x => x.id === viewingId) || current() : null; }
    function discard() { return !(dirty || access.dirty) || window.confirm('這份情境或額度有尚未儲存的修改，要捨棄修改嗎？'); }
    function choices() {
      [selector, library].forEach(el => { el.replaceChildren(); all().filter(item => el !== library || !item.shared).forEach(item => el.add(new Option(item.scene.name + (item.shared ? ' · 剩餘 ' + item.remaining + ' 次' : item.id.startsWith('builtin-') ? ' · 內建' : ''), item.id))); });
      selector.value = selectedId; library.value = viewingId || editingId || selectedId;
      callModel.value = current() ? current().scene.model : general.model;
      picker.classList.toggle('editable-model', !!current() && !current().shared);
      callModel.disabled = busy || loading || !current() || !!current().shared;
      describe();
      if (hooks.change) hooks.change(current() ? current().scene : general);
    }
    function describe() {
      const item = current();
      if (!item) { info.textContent = ''; return; }
      info.textContent = current().scene.name + ' · ' + (current().scene.material ? '含教材' : '無教材') + ' · ' +
        (S.isOpenAI(callModel.value) ? 'GPT-Live：聲音與教材送至 OpenAI；US$0.05／分鐘，推理另計；自動接話與插話' : 'Gemini：聲音與教材送至 Google');
    }
    callModel.onchange = () => { describe(); updateInstruction(); hooks.change(S.normalize(Object.assign({}, current().scene, { model: callModel.value }))); hooks.activity(); };
    function lock(value) {
      loading = value;
      page.querySelectorAll('input,select,textarea,button').forEach(el => { if (!el.matches('[data-close]')) el.disabled = value; });
      selector.disabled = value || busy;
      callModel.disabled = value || busy || !current() || !!current().shared;
      find('[data-delete]').disabled = value || !deletable(); updateInstruction();
      notes.lock(value);
    }
    function normalizedItems(list) {
      return list.map(item => Object.assign({}, item, { scene: S.normalize(item.scene) }));
    }
    async function load(force) {
      if (loaded && !force) return;
      const version = ++generation; lock(true); info.textContent = '正在載入帳號情境…';
      try {
        const result = await hooks.rpc({ action: 'available' });
        if (version !== generation) return;
        allowBuiltins = result.allowBuiltins !== false;
        items = normalizedItems(result.items); hidden = result.hidden || []; applyMarks(result.marks);
        if (!all().some(item => item.id === selectedId)) selectedId = first();
        if (viewingId && !all().some(item => item.id === viewingId)) viewingId = selectedId;
        loaded = true; choices();
        if ((!dirty && !access.dirty) || force === true) { const item = viewing(); if (item) show(item); }
      } catch (error) { if (version === generation) { loaded = false; allowBuiltins = false; items = []; choices(); message(error.message, true); info.textContent = error.message; } }
      finally { if (version === generation) lock(false); }
    }
    async function save(use) {
      let scene;
      try { scene = read(); } catch (error) { message(error.message, true); return; }
      const version = generation; lock(true); message('儲存中…');
      try {
        const result = await hooks.rpc({ action: 'save', id: editingId, revision, scene });
        if (version !== generation) return;
        items = normalizedItems(result.items); hidden = result.hidden || []; selectedId = result.selectedId; viewingId = selectedId;
        choices(); show(current()); message('已儲存至你的帳號');
        if (use) hooks.use();
      } catch (error) { if (version === generation) message(error.message, true); }
      finally { if (version === generation) lock(false); }
    }
    selector.onchange = () => { selectedId = selector.value; if (!dirty) viewingId = selectedId; choices(); hooks.activity(); };
    library.onchange = () => {
      if (!discard()) { library.value = viewingId || editingId || selectedId; return; }
      show(all().find(x => x.id === library.value));
    };
    page.addEventListener('input', event => { if (!event.target.closest('[data-access]') && event.target.matches('input,textarea') && !event.target.matches('[data-mark],[data-hints]')) changed(); });
    page.addEventListener('change', event => { if (!event.target.closest('[data-access]') && event.target !== library && event.target.matches('select')) changed(); });
    find('[data-new]').onclick = () => { if (discard()) { viewingId = ''; fill(S.defaults()); } };
    find('[data-copy]').onclick = () => { try { const scene = read(); scene.name = (scene.name + ' 副本').slice(0, 80); viewingId = ''; fill(scene); dirty = true; message('已複製成新草稿，請儲存'); } catch (error) { message(error.message, true); } };
    find('[data-reload]').onclick = () => { if (discard()) load(true); };
    find('[data-save]').onclick = () => save(false); find('[data-save-use]').onclick = () => save(true);
    find('[data-use]').onclick = () => {
      if (!dirty && editingId) selectedId = editingId;
      choices(); hooks.use();
    };
    find('[data-delete]').onclick = async () => {
      if (!deletable() || !window.confirm('確定刪除「' + name.value + '」？')) return;
      const version = generation; lock(true);
      try {
        const result = await hooks.rpc(editingId ? { action: 'delete', id: editingId, revision } : { action: 'hide', id: viewingId });
        if (version !== generation) return;
        items = normalizedItems(result.items); hidden = result.hidden || []; selectedId = first(); viewingId = selectedId; choices(); show(current()); message('已刪除');
      } catch (error) { if (version === generation) message(error.message, true); }
      finally { if (version === generation) lock(false); }
    };
    find('[data-restore]').onclick = async () => {
      if (!discard()) return;
      const version = generation; lock(true);
      try {
        const result = await hooks.rpc({ action: 'restore' });
        if (version !== generation) return;
        hidden = result.hidden || []; choices(); message('已恢復內建情境');
      } catch (error) { if (version === generation) message(error.message, true); }
      finally { if (version === generation) lock(false); }
    };
    page.querySelectorAll('[data-import]').forEach(button => { button.onclick = () => {
      if (!discard()) return;
      try {
        const old = JSON.parse(localStorage.getItem('defang.ai.settings.v1.' + button.dataset.import));
        if (!old) { message('這個瀏覽器沒有這份舊設定'); return; }
        viewingId = ''; fill(S.migrate(old, button.dataset.import)); dirty = true; message('已匯入成草稿，儲存後就能選用');
      } catch (error) { message('無法匯入：' + error.message, true); }
    }; });
    choices(); fill(general);
    return { page, selector, picker, info, load, current: () => S.normalize(Object.assign({}, current() ? current().scene : general, { model: callModel.value || general.model })),
      selected: () => current(),
      get canStart() { return loaded && !loading && !!current() && (!current().shared || current().remaining > 0); },
      consumed: ticket => { const item = items.find(x => x.id === ticket.sceneId); if (item && Number.isInteger(ticket.remaining)) { item.remaining = ticket.remaining; choices(); } },
      get loading() { return loading; },
      edit: () => { notes.load(); if (!dirty) { const item = viewing(); if (item) show(item); } },
      lock: value => { busy = value; selector.disabled = busy || loading; callModel.disabled = busy || loading || !current() || !!current().shared; },
      reset: () => { generation++; voiceLibrary.reset(); notes.reset(); items = []; hidden = []; allowBuiltins = true; selectedId = builtins[0].id; viewingId = selectedId; loaded = false; loading = false; dirty = false; choices(); fill(general); lock(false); },
      close: () => voiceLibrary.close()
    };
  };
})();
