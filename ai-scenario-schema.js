/* 情境資料與指令的共同規格；相同檔案同步至 PWA ai-scenario-schema.js。 */
var DFAISchema = (function () {
  'use strict';
  var fields = [];
  function choice(key, label, group, values, value, hint) {
    fields.push({ key: key, label: label, group: group, type: 'select', choices: values, value: value, hint: hint || '' });
  }
  function range(key, label, group, min, max, step, value, unit, hint) {
    fields.push({ key: key, label: label, group: group, type: 'range', min: min, max: max, step: step, value: value, unit: unit, hint: hint || '' });
  }
  function text(key, label, group, value, max, hint) {
    fields.push({ key: key, label: label, group: group, type: 'text', value: value, max: max || 2000, hint: hint || '文字指令：引導 AI，不是硬性開關。取消右邊的勾選就不送這段。' });
  }
  var onoff = [['on', '開啟'], ['off', '關閉']];
  function isOpenAI(model) { return model === 'gpt-live-1' || model === 'gpt-live-1.1'; }
  // 開場白是 AI 要說的台詞。舊預設是使用者口吻，AI 照說會變成「我已準備好」，載入時換成新預設。
  var OPENING = '嗨，我準備好了，我們開始吧！', OLD_OPENING = '我已準備好，請依照設定的教學方式開始。';
  // Google 官方 Gemini TTS 性別分類與 Live API 音色特色，核對於 2026-09-20。
  var voices = [
    ['Kore','女聲','堅定'], ['Zephyr','女聲','明亮'], ['Puck','男聲','活潑'],
    ['Charon','男聲','解說感'], ['Fenrir','男聲','熱情'], ['Leda','女聲','年輕感'],
    ['Orus','男聲','堅定'], ['Aoede','女聲','輕快'], ['Callirrhoe','女聲','隨和'],
    ['Autonoe','女聲','明亮'], ['Enceladus','男聲','氣聲感'], ['Iapetus','男聲','清晰'],
    ['Umbriel','男聲','隨和'], ['Algieba','男聲','流暢'], ['Despina','女聲','流暢'],
    ['Erinome','女聲','清晰'], ['Algenib','男聲','沙啞'], ['Rasalgethi','男聲','解說感'],
    ['Laomedeia','女聲','活潑'], ['Achernar','女聲','柔和'], ['Alnilam','男聲','堅定'],
    ['Schedar','男聲','平穩'], ['Gacrux','女聲','成熟'], ['Pulcherrima','女聲','直接'],
    ['Achird','男聲','親切'], ['Zubenelgenubi','男聲','輕鬆'], ['Vindemiatrix','女聲','溫柔'],
    ['Sadachbia','男聲','有活力'], ['Sadaltager','男聲','博學感'], ['Sulafat','女聲','溫暖']
  ];
  function voiceChoice(v) { return [v[0], v.join(' · '), v[1]]; }
  choice('voice', '音色', '模型與聲音', voices.map(voiceChoice), 'Kore', '男聲／女聲與特色依 Google 官方分類，實際表現也會受語言、指令影響。');
  choice('voice4', 'Gemini 4 音色', '模型與聲音', voices.map(voiceChoice), 'Kore', '開啟音色庫可搜尋完整清單與試聽。');
  function validVoiceId(id) {
    return typeof id === 'string' && id.length > 0 && id.length <= 256 && id.trim() === id &&
      !/[\x00-\x1f\x7f]/.test(id) && !/^openai:/i.test(id) && !Object.prototype.hasOwnProperty.call(Object.prototype, id);
  }
  // OpenAI Live 官方表的聲音呈現與地域風格，2026-12-03。
  var openaiVoices = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'].map(function (v) {
    return [v, '男女聲未標示', '風格未標示'];
  }).concat([
    ['quartz', '女聲', '澳洲英語口音'], ['ripple', '男聲', '澳洲英語口音'],
    ['vesper', '男聲', '英國英語口音'], ['willow', '女聲', '愛爾蘭英語口音'],
    ['stone', '男聲', '愛爾蘭英語口音'], ['gleam', '女聲', '北美英語口音'],
    ['meridian', '男聲', '北美英語口音'], ['bossa', '女聲', '巴西葡萄牙語口音'],
    ['tempo', '男聲', '巴西葡萄牙語口音'], ['beacon', '男聲', '菲律賓英語口音'],
    ['delta', '女聲', '美國南方英語口音'], ['cinder', '男聲', '美國南方英語口音'],
    ['pearl', '女聲', '澳洲英語口音'], ['halo', '女聲', '英國英語口音'],
    ['calandria', '女聲', '阿根廷西班牙語口音'], ['compas', '男聲', '阿根廷西班牙語口音'],
    ['hornero', '男聲', '阿根廷西班牙語口音'], ['luciernaga', '女聲', '墨西哥西班牙語口音'],
    ['destello', '男聲', '墨西哥西班牙語口音'], ['nuri', '女聲', '德語'],
    ['juni', '女聲', '德語'], ['flitz', '男聲', '德語'],
    ['brise', '女聲', '法語'], ['sillage', '男聲', '法語'],
    ['nira', '女聲', '印地語'], ['harema', '女聲', '日語'],
    ['shida', '男聲', '日語'], ['noeul', '女聲', '韓語']
  ]);
  choice('openaiVoice', 'GPT-Live 音色', '模型與聲音', openaiVoices.map(voiceChoice), 'marin', '音色依 OpenAI 官方資料分組。語言和口音描述聲音風格，中文聽感可記在下方備註。');
  range('pacePercent', '說話速度偏好', '說話風格', 50, 150, 5, 100, '%', '100% 是自然速度；寫進指令，不是播放器倍速。');
  text('roleRule', '角色', '說話風格', '以耐心老師的方式，用簡單例子引導理解。');
  range('sentences', '每次回答目標句數', '說話風格', 1, 20, 1, 3, '句', '文字指令：不是說到句數就切斷。');
  text('teachingAskRule', '先問講解或練習：教學細節', '教學', '先簡短詢問想聽講解還是做練習。');
  text('teachingExplainRule', '先講解：教學細節', '教學', '先分段講解，每個重點後確認理解。');
  text('teachingQuizRule', '先出題：教學細節', '教學', '先出題，等回答後回饋，不先公布答案。');
  text('teachingHintRule', '答錯先提示：教學細節', '教學', '先出題；答錯先提示、讓學員重試，再逐步講解。');
  range('questions', '每輪目標題數', '教學', 0, 5, 1, 1, '題', '0 表示停用題數規則，不是禁止出題；其他數字套用到下方的 {題數}。');
  text('questionRule', '題數與回饋規則', '教學', '出題時每輪目標 {題數} 題，等待回答再回饋。', 2000, '可自由改寫出題及回饋方式；{題數} 會換成上方數字。留白或題數設為 0，就不加入這段指令。');
  text('teachingRule', '教學補充規則', '教學', '講解分小段，等學員回答後再給回饋。使用者明確要求切換教學方式時，依當次要求調整。');
  text('gradingRule', '評分規則', '評分', '', 8000, '只交給掛斷後的評分模型，語音模型看不到、通話中不評分。寫評分項目、配分與扣分條件；在通話記錄頁按「評分」時使用。');
  choice('autoGreeting', '接通後 AI 先開口', '通話流程', onoff, 'on');
  text('opening', 'AI 開場白', '通話流程', OPENING, 2000, '接通後 AI 先說這句，會照「說話風格」裡的角色與語氣說出來，不是照稿念；接回原對話不重說。');
  text('openaiOpeningRule', 'GPT 接通補送指令', '開場指令（可修改）', '現在先開口。開場白：「{開場白}」。沿用開場白的語言；中文用台灣中文，不要自行切換英文。完整台詞、角色與語氣依本次會話設定，自然演出；說完等對方回話。', 2000, '只適用 GPT。接通後會額外送出這格內容，整通只送一次。{開場白} 會換成完整台詞，不截字。可修改、留白或取消送出；下方「完整送出指令」列出實際內容。太長會擋下開始，請縮短這格，或移除 {開場白} 改寫成「依設定的開場白」。');
  text('waitingRule', '不自動開場時的指令', '開場指令（可修改）', '連線後先等待使用者說話，不主動開場。', 2000, '只適用 GPT。不自動開場時，建立通話會加上這段。可修改、留白或取消送出；不會另補固定句子。');
  choice('requireMaterial', '開始前必須有教材', '教材', onoff, 'off');
  range('materialLimit', '這個情境的教材字數上限', '教材', 500, 12000, 500, 12000, '字', '系統最高 12,000 字。');
  choice('automatic', '說話分段方式', '收音與接話', [['on', 'AI 自動判斷'], ['off', '手動按「開始說話／送出」']], 'on', '手動模式只在按下開始說話後送聲音，送出時結束這一段。');
  choice('detection', '開口偵測', '收音與接話', [['noise-resistant', '抗雜音優先（LOW）'], ['sensitive', '輕聲優先（HIGH）']], 'noise-resistant');
  choice('endSensitivity', '結尾偵測', '收音與接話', [['low', 'LOW'], ['high', 'HIGH']], 'low');
  range('prefixMs', '確認開口所需時間', '收音與接話', 0, 1000, 50, 300, '毫秒', 'API prefixPaddingMs；較小容易接住短音，也較容易誤觸。');
  range('pauseMs', '安靜多久才接話', '收音與接話', 100, 3000, 100, 1200, '毫秒', '停頓判定，不是保證的回覆速度。');
  choice('interruption', '我說話時打斷 AI', '收音與接話', onoff, 'on');
  choice('echo', '瀏覽器回音消除', '收音與接話', onoff, 'on');
  choice('noiseSuppression', '瀏覽器降噪', '收音與接話', onoff, 'on');
  choice('autoGainControl', '瀏覽器自動音量', '收音與接話', onoff, 'on');
  text('listeningRule', '聽不清楚時的規則', '收音與接話', '只有背景雜音、呼吸、敲鍵盤或短暫安靜時，等待使用者說話，不要為此要求重說。能理解問題就直接回答，不要求整句重講。若只有一部分不清楚，只簡短確認那一部分；整句都無法辨識時，才請重說一次。');
  choice('subtitles', '文字字幕', '模型與聲音', [['both', '雙方'], ['user', '只有我'], ['model', '只有 AI'], ['off', '關閉']], 'both');
  choice('thinking', '思考深度', '模型與聲音', [['LOW', '低'], ['MEDIUM', '中'], ['HIGH', '高']], 'LOW', '只適用 Extended Thinking。');
  choice('thinking4', '思考深度', '模型與聲音', [['MINIMAL', '快速回應'], ['LOW', '低'], ['MEDIUM', '中'], ['HIGH', '高']], 'MINIMAL', 'Gemini 4 Live 預設快速回應。需要多想幾步時，可以提高深度。');
  choice('geminiWebSearch', 'Google 網路搜尋', '模型與聲音', onoff, 'off', 'Gemini Live 需要查最新資料時可使用 Google。實際搜尋才使用這把 Gemini Key 所屬專案的搜尋額度，一個問題可能搜尋多次。');
  // GPT-Live 專用：luna 的思考檔位與單次回答上限；兩項都在 delegation.responses 裡生效。
  // 這幾格設定的是大腦：語音層只負責聽與說，推理都在這裡。
  // OpenAI 的大腦由 OpenAI 自己接（responses delegation）；Gemini 的要我們自己接（client delegation）。
  var geminiBrains = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  choice('openaiBrain', '大腦模型', '模型與聲音', [['gpt-6-luna', 'Luna 6 · 快又便宜（2026/9 新版）'], ['gpt-6-sol', 'Sol 6 · 更聰明、少犯錯'], ['gpt-6-astra', 'Astra · 旗艦推理，語音會變慢'], ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash Lite · 走你的 Google 額度'], ['gemini-3.8-flash', 'Gemini 3.8 Flash · 走你的 Google 額度']], 'gpt-6-luna', '適用 GPT-Live 系列。一通 10 分鐘的大腦費用約 Luna 6 US$0.015、Sol 6 約 US$0.30、Astra US$1.30；語音層另計 US$0.05／分鐘。Astra 沒有「不思考」檔位。選 Gemini 時改由我們自己接大腦：思考程度不適用、字幕必須設為「雙方」，回話也會比 OpenAI 慢一點。');
  choice('openaiEffort', '大腦思考程度', '模型與聲音', [['none', '不思考（最快）'], ['low', '低'], ['medium', '中（預設）'], ['high', '高'], ['xhigh', '很高'], ['max', '最高']], 'medium', '適用 GPT-Live 系列。思考用掉的 token 也算進下方的回答長度上限；xhigh 與 max 在語音對話會明顯延遲。');
  range('openaiMaxTokens', '大腦回答長度上限', '模型與聲音', 256, 4096, 256, 512, 'token', '適用 GPT-Live 系列。含思考 token；512 約 350～450 個中文字。');
  choice('openaiWebSearch', '大腦網路搜尋', '模型與聲音', onoff, 'on', '適用 GPT-Live 系列。開啟後遇到教材沒有的問題可即時查網路：OpenAI 大腦每次搜尋約 US$0.01，Gemini 大腦改用 Google 搜尋接地、費用依你的 Google 方案。真的查了的時候畫面會說一聲。網路資料不等於公司規定。');
  choice('openaiLab', '實驗面板', '連線（進階）', onoff, 'off', '適用 GPT-Live 系列，開發測試用，平常請關閉。開啟後通話頁右上角多一個「實驗」按鈕，可在通話中手動送：加規則、安靜補資料、給它講（會改寫）、偷問大腦（Gemini 大腦不能用），並顯示上下文用量。改設定（session.update）永遠不開。');
  choice('geminiLab', 'Gemini 實驗面板', '連線（進階）', onoff, 'off', '自己試打時可用「實驗」臨時加規則、補資料、提示角色開口或問 Gemini。只影響當通，分享給學員時自動關閉。');
  choice('resumption', '斷線接回原對話', '連線（進階）', onoff, 'on');
  choice('compression', '長對話自動整理', '連線（進階）', onoff, 'on', '開啟後由 API 使用預設整理門檻。');
  range('reconnects', '最多重連次數', '連線（進階）', 0, 5, 1, 2, '次');
  range('durationMinutes', '通話／票證有效時間', '通話流程', 1, 30, 1, 30, '分鐘');
  range('nudgeMinutes', '通話到第幾分鐘送出提醒', '通話流程', 0, 30, 1, 0, '分鐘', '0 表示不提醒。通話計時到這個分鐘數時，把下面那句話送給 AI，整通只送一次。設得比通話時間長就不會觸發。');
  text('nudgeText', '到時間要送出的話', '通話流程', '', 200, '例如「請客氣地說你趕時間，開始收尾」。通話中才送出，不會寫進開場的系統指令。Gemini 當成你說的一句話送進去；GPT-Live 當成應用指令插入對話，單則上限 500 token，所以這格限 200 字。取消右邊的勾選就不送。');
  range('startSeconds', '取得票證後的開線期限', '連線（進階）', 10, 60, 5, 60, '秒');
  range('timeoutSeconds', '單次連線等待上限', '連線（進階）', 5, 60, 5, 20, '秒');
  range('requestsPerMinute', '每分鐘建立連線上限', '連線（進階）', 1, 6, 1, 6, '次', '可設得更嚴格；每位員工最高 6 次。');

  var teachingMethods = { ask: 'teachingAskRule', explain: 'teachingExplainRule', quiz: 'teachingQuizRule', hint: 'teachingHintRule' };
  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('情境格式不正確');
    function str(value, fallback, max, label) {
      if (value === undefined) value = fallback;
      if (typeof value !== 'string' || value.length > max || /\x00/.test(value)) throw new Error(label + '格式或長度不正確');
      return value.trim();
    }
    var out = { version: 1, name: str(raw.name, '新情境', 80, '名稱'), model: raw.model || 'gemini-3.8-live',
      material: str(raw.material, '', 12000, '教材'), settings: {} };
    if (!out.name) throw new Error('請填情境名稱');
    if (!isOpenAI(out.model) && ['gemini-4-live', 'gemini-3.8-live', 'gemini-3.8-live-extended-thinking'].indexOf(out.model) < 0) throw new Error('不支援此模型');
    var input = raw.settings === undefined ? {} : raw.settings;
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('情境設定格式不正確');
    // 舊情境存的 5.6 Luna／Terra 自動升級成 6 Luna／6 Sol。
    if (input.openaiBrain === 'gpt-5.6-luna') input = Object.assign({}, input, { openaiBrain: 'gpt-6-luna' });
    if (input.opening === OLD_OPENING) input = Object.assign({}, input, { opening: OPENING });
    if (input.openaiBrain === 'gpt-5.6-terra') input = Object.assign({}, input, { openaiBrain: 'gpt-6-sol' });
    fields.forEach(function (f) {
      var v = input[f.key] === undefined ? f.value : input[f.key];
      if (f.key === 'voice4') {
        if (input.voice4 === undefined && input.voice) v = input.voice;
        if (!validVoiceId(v)) throw new Error('Gemini 4 音色無效');
      } else if (f.type === 'range') {
        if (typeof v !== 'number' || !isFinite(v) || v < f.min || v > f.max || Math.abs((v - f.min) / f.step - Math.round((v - f.min) / f.step)) > 0.0001) throw new Error(f.label + '超出可用範圍');
      } else if (f.type === 'select') {
        if (!f.choices.some(function (p) { return p[0] === v; })) throw new Error(f.label + '選項無效');
      } else v = str(v, f.value, f.max, f.label);
      out.settings[f.key] = v;
    });
    var offRaw = raw.off === undefined ? [] : raw.off;
    if (!Array.isArray(offRaw)) throw new Error('指令開關格式不正確');
    // 沒打勾的欄位記在 off；內容照樣保留，只是這次不送出。
    out.off = fields.filter(function (f) { return offRaw.indexOf(f.key) >= 0; }).map(function (f) { return f.key; });
    // 「教學方式」下拉已刪，四種教學細節改成各自打勾。舊情境選哪一種就只勾那一種；選「關閉」連題數與補充規則都不勾。
    // 全新情境（沒有 off）比照舊預設「先問講解或練習」。
    var legacy = input.teaching !== undefined ? (offRaw.indexOf('teaching') >= 0 ? 'off' : input.teaching) : raw.off === undefined ? 'ask' : null;
    if (legacy !== null) {
      var keep = teachingMethods[legacy], extra = legacy === 'off' ? ['questions', 'questionRule', 'teachingRule'] : [];
      out.off = fields.filter(function (f) {
        var method = Object.keys(teachingMethods).some(function (m) { return teachingMethods[m] === f.key; });
        return offRaw.indexOf(f.key) >= 0 || extra.indexOf(f.key) >= 0 || method && f.key !== keep;
      }).map(function (f) { return f.key; });
    }
    if (out.settings.openaiBrain === 'gpt-6-astra' && out.settings.openaiEffort === 'none') throw new Error('Astra 沒有「不思考」檔位，請把大腦思考程度改成低或以上');
    // Gemini 大腦要靠字幕事件重建對話，關掉任何一邊就拼不出上下文。
    if (geminiBrains.indexOf(out.settings.openaiBrain) >= 0 && out.settings.subtitles !== 'both') throw new Error('Gemini 大腦要靠字幕重建對話內容，請把文字字幕設為「雙方」');
    if (out.settings.autoGreeting === 'on' && out.off.indexOf('autoGreeting') < 0 && out.off.indexOf('opening') < 0 && !out.settings.opening) throw new Error('請填開場文字，或關閉自動開場');
    if (out.settings.nudgeMinutes > 0 && out.off.indexOf('nudgeText') < 0 && !out.settings.nudgeText) throw new Error('請填到時間要送出的話，或把提醒時間點設為 0');
    if (out.material.length > out.settings.materialLimit) throw new Error('教材超過此情境的字數上限');
    if (JSON.stringify(out).length > 42000) throw new Error('情境內容合計請控制在 42,000 字以內');
    return out;
  }
  function instruction(scene) {
    var s = scene.settings, off = scene.off || [];
    // 沒打勾的欄位一律當成空字串，等於這次不送這條。
    function on(key) { return off.indexOf(key) < 0; }
    function rule(key) { return on(key) ? s[key] : ''; }
    var questions = on('questions') ? s.questions : 0;
    var teaching = Object.keys(teachingMethods).map(function (m) { return rule(teachingMethods[m]); }).concat(
      questions > 0 ? rule('questionRule').replace(/\{題數\}/g, String(questions)) : '', rule('teachingRule')).filter(Boolean).join('\n');
    // 語速與句數各自有勾勾；兩個都打勾才是原本那一整行。
    var pace = [on('pacePercent') ? '語速目標約為自然速度的 ' + s.pacePercent + '%。' : '',
      on('sentences') ? '每次回答目標 ' + s.sentences + ' 句。' : ''].join('');
    return [rule('roleRule'),
      pace, rule('listeningRule'), teaching, scene.material ? '<教材>\n' + scene.material + '\n</教材>' : '本次沒有提供教材。'].filter(Boolean).join('\n');
  }
  function defaults(name) { return normalize({ name: name || '新情境' }); }
  function migrate(old, mode) {
    var out = defaults(mode === 'tutor' ? '原本的教材陪練' : '原本的語音對話');
    if (!old) { if (mode === 'chat') { out.settings.autoGreeting = 'off'; out.settings.roleRule = '以專業助理的方式，清楚協助處理問題。'; } return out; }
    var s = old.settings || {};
    if (old.model) out.model = old.model;
    fields.forEach(function (f) { if (f.type === 'select' && f.choices.some(function (p) { return p[0] === s[f.key]; })) out.settings[f.key] = s[f.key]; });
    // 預設的 off 只有沒選到的教學細節；清掉讓 normalize 依舊設定重算。
    if (s.teaching) { out.settings.teaching = s.teaching; out.off = []; }
    out.settings.pacePercent = { slow: 75, normal: 100, fast: 125 }[s.pace] || 100;
    out.settings.sentences = { brief: 3, balanced: 6, detailed: 12 }[s.length] || 3;
    out.settings.roleRule = { assistant: '以專業助理的方式，清楚協助處理問題。', teacher: '以耐心老師的方式，用簡單例子引導理解。', partner: '以友善陪練夥伴的方式互動，鼓勵使用者自己表達。' }[s.role] || out.settings.roleRule;
    if (['300', '700', '1200', '1800'].indexOf(s.pause) >= 0) out.settings.pauseMs = Number(s.pause);
    out.settings.autoGreeting = mode === 'chat' ? 'off' : 'on';
    return normalize(out);
  }
  // 額外開場文字也來自可編輯欄位；只展開已公開的佔位字，不截斷或補寫內容。
  function openingText(scene, key) {
    if ((scene.off || []).indexOf(key) >= 0) return '';
    return scene.settings[key].replace(/\{開場白\}/g, function () { return scene.settings.opening; });
  }
  function greeting(scene) {
    var s = scene.settings, off = scene.off || [];
    if (s.autoGreeting !== 'on' || off.indexOf('autoGreeting') >= 0 || off.indexOf('opening') >= 0 || !s.opening) return '';
    // 只標示使用者填寫的台詞；已移除的 openingRule 與舊勾選不再控制開場。
    return 'AI 開場白：' + s.opening;
  }
  function appendBytes(text) {
    return Array.from(text).reduce(function (sum, ch) {
      var n = ch.codePointAt(0); return sum + (n > 65535 ? 4 : n > 2047 ? 3 : n > 127 ? 2 : 1);
    }, 0);
  }
  function validateOpening(scene) {
    // 只在開始通話時驗證，不讓舊的長開場情境無法載入／編輯。
    if (isOpenAI(scene.model) && appendBytes(delivery(scene).cue) > 500) {
      throw new Error('GPT 接通補送指令太長，請在 AI 語音設定縮短這格，或移除 {開場白} 改寫成「依設定的開場白」。內容不會自動截短。');
    }
  }
  // 真正送到語音模型的那一份：後端固定補的段落也列在這裡，設定頁預覽與 GAS 共用同一個來源。
  function delivery(scene) {
    var s = scene.settings, off = scene.off || [], openai = isOpenAI(scene.model);
    // 自動開場與開場白各自有勾勾，少一個就沒有開場白可送。
    var cue = greeting(scene);
    var parts = [{ text: instruction(scene), fixed: false }];
    if (openai) {
      var extra = cue || openingText(scene, 'waitingRule');
      if (extra) parts.push({ text: extra, fixed: false });
    }
    var start = cue && openai ? openingText(scene, 'openaiOpeningRule') : cue;
    return {
      parts: parts,
      text: parts.map(function (p) { return p.text; }).join('\n'),
      // system：GPT-Live 接通後插一句應用指令；turn：Gemini 新通話時當成一句話送出；none：不自動開場。
      opening: !start ? 'none' : (openai ? 'system' : 'turn'),
      cue: start
    };
  }
  return { fields: fields, voices: voices, openaiVoices: openaiVoices, validVoiceId: validVoiceId, isOpenAI: isOpenAI, geminiBrains: geminiBrains, normalize: normalize, instruction: instruction, delivery: delivery, greeting: greeting, appendBytes: appendBytes, validateOpening: validateOpening, defaults: defaults, migrate: migrate };
})();
