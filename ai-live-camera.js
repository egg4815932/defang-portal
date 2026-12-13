/* Gemini Live 的自願視訊輸入。鏡頭只在外殼開啟，影格保留在記憶體。 */
(function () {
  'use strict';
  async function listCameras() {
    try {
      return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId)
        .map(d => ({deviceId:d.deviceId, label:d.label}));
    } catch (_) { return []; }
  }
  function auxiliary(label) {
    return /\b(?:virtual|infrared|IR)\b|虛擬|紅外線/i.test(label || '');
  }
  window.DFAICameraDevice = function (sendFrame, notify) {
    let current = null, nextShare = 0;
    function stop(message) {
      const run = current;
      if (!run) return;
      current = null;
      clearInterval(run.timer);
      if (run.stream) run.stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
      run.video.pause(); run.video.srcObject = null; run.video.remove();
      notify({ state: 'off', message });
    }
    async function start(deviceId) {
      if (current) return;
      const video = document.createElement('video'), canvas = document.createElement('canvas');
      const run = current = { video };
      video.muted = true; video.autoplay = true; video.playsInline = true; video.setAttribute('playsinline', '');
      video.setAttribute('aria-hidden','true');
      video.style.cssText = 'position:absolute;width:1px;height:1px;pointer-events:none;opacity:0';
      document.body.append(video);
      try {
        if (!navigator.mediaDevices?.getUserMedia || document.hidden) throw new Error('請在前景的 HTTPS 網頁開啟鏡頭');
        async function acquire(id) {
          const selection = id ? {deviceId:{exact:id}} : {facingMode:{ideal:'user'}};
          const stream = await navigator.mediaDevices.getUserMedia({audio:false, video:{
            ...selection, width:{ideal:960}, height:{ideal:720}
          }});
          if (current !== run) { stream.getTracks().forEach(track => track.stop()); return; }
          run.stream = stream;
          const track = stream.getVideoTracks()[0];
          if (!track) throw new Error('找不到可用鏡頭');
          return track;
        }
        let track = await acquire(deviceId);
        if (!track) return;
        const devices = await listCameras();
        if (current !== run) return;
        const activeId = t => t.getSettings().deviceId;
        const label = t => t.label || devices.find(d => d.deviceId === activeId(t))?.label;
        if (!deviceId && auxiliary(label(track))) {
          const color = devices.find(d => d.deviceId !== activeId(track) && d.label && !auxiliary(d.label));
          if (color) {
            track.stop();
            track = await acquire(color.deviceId);
            if (!track) return;
          }
        }
        track.onended = () => { if (current === run) stop('鏡頭已中斷'); };
        video.srcObject = run.stream;
        await video.play();
        if (current !== run) return;
        notify({state:'on', devices, source:label(track) || '瀏覽器提供的鏡頭'});
        // 省電：送給 Gemini 的那張維持 768px、每秒一張；其餘只給自己看的預覽用 480px 小畫布、每秒 5 張。
        const small = document.createElement('canvas');
        let sent = false;
        function capture() {
          if (current !== run) return;
          if (document.hidden) { stop(); return; }
          if (track.muted || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
            notify({ state:'on', message:'正在等候鏡頭畫面' }); return;
          }
          try {
            const now = performance.now(), share = now >= nextShare, target = share ? canvas : small;
            const scale = Math.min(1, (share ? 768 : 480) / Math.max(video.videoWidth, video.videoHeight));
            const width = Math.max(1, Math.round(video.videoWidth * scale)), height = Math.max(1, Math.round(video.videoHeight * scale));
            if (target.width !== width || target.height !== height) { target.width = width; target.height = height; }
            target.getContext('2d').drawImage(video, 0, 0, width, height);
            const data = target.toDataURL('image/jpeg', share ? 0.76 : 0.7).split(',')[1];
            // 900 而不是 1000：計時器每 200ms 一拍，抓滿 1000 會拖到第 1200ms，變成每秒不到一張。
            if (share) { sent = !!sendFrame(data); nextShare = now + 900; }
            notify({ state:'on', data, sent });
          } catch (_) { stop('無法取得鏡頭影格，請重新開啟'); }
        }
        run.timer = setInterval(capture, 200);
        capture();
      } catch (error) {
        if (current === run) stop(({NotAllowedError:'鏡頭權限未開啟，請在瀏覽器允許使用相機', NotFoundError:'找不到可用鏡頭，請重新選擇來源',
          OverconstrainedError:'選擇的鏡頭無法使用，請改選其他來源',
          NotReadableError:'鏡頭無法使用，請確認其他程式是否正在使用'})[error.name] || error.message);
      }
    }
    return {start, stop, list:listCameras};
  };

  window.DFAICameraPanel = function (view, dialog, settingsButton) {
    const box = document.createElement('section'); box.className = 'camera-panel';
    box.innerHTML = '<h3>鏡頭</h3><label>鏡頭來源<select data-camera-source><option value="">自動選擇鏡頭</option></select></label>' +
      '<button type="button" data-camera>開啟鏡頭</button><p class="note" role="status"></p><p class="note" data-source-name hidden></p><img hidden alt="鏡頭目前的取景">' +
      '<p class="note" data-camera-help hidden>只看到打叉圖示？可改選其他鏡頭，或打開筆電的相機隱私開關或遮罩。</p>';
    dialog.querySelector('.utility-content').prepend(box);
    const selfView = document.createElement('figure'); selfView.className = 'call-self-view'; selfView.hidden = true;
    selfView.innerHTML = '<img alt="你目前的鏡頭畫面"><figcaption></figcaption>';
    view.page.querySelector('header').after(selfView);
    const selfImage = selfView.querySelector('img'), caption = selfView.querySelector('figcaption');
    const select = box.querySelector('select'), source = box.querySelector('[data-source-name]'), help = box.querySelector('[data-camera-help]');
    const button = box.querySelector('button'), preview = box.querySelector('img'), status = box.querySelector('p');
    let state, lastModel = view.model.value, timer, listVersion = 0;
    function setDevices(devices) {
      const chosen = select.value;
      const options = devices.filter(d => d.deviceId).map((d,i) => new Option(d.label || ('鏡頭 ' + (i+1)), d.deviceId));
      if (chosen && !options.some(o => o.value === chosen)) options.push(select.selectedOptions[0]);
      select.replaceChildren(new Option('自動選擇鏡頭',''), ...options);
      select.value = chosen;
    }
    async function loadDevices() {
      const version = ++listVersion;
      const devices = await device.list();
      if (version === listVersion) setDevices(devices);
    }
    function update(event) {
      const changed = state !== event.state;
      state = event.state;
      if (event.devices) { ++listVersion; setDevices(event.devices); }
      if (event.source) { source.textContent = '使用中：' + event.source; source.hidden = false; }
      if (changed) {
        if (state !== 'on') { source.hidden = true; source.textContent = ''; }
        help.hidden = state !== 'on';
        if (state !== 'pending') clearTimeout(timer);
        button.textContent = {off:'開啟鏡頭',pending:'取消開啟',on:'關閉鏡頭'}[state];
        button.setAttribute('aria-pressed', String(state === 'on'));
        settingsButton.classList.toggle('camera-on', state === 'on');
        settingsButton.setAttribute('aria-label', state === 'on' ? '收音與鏡頭設定，鏡頭已開啟' : '收音與鏡頭設定');
      }
      const message = event.message || (state === 'off' ? '接通前可先取景。接通後每秒最多分享一張，使用 Gemini 影像輸入額度。'
        : state === 'pending' ? '正在等候鏡頭權限…' : event.sent ? '正在分享給 Gemini' : '本機取景中');
      if (status.textContent !== message) status.textContent = message;
      if (event.data) {
        selfImage.src = preview.src = 'data:image/jpeg;base64,' + event.data;
        preview.hidden = selfView.hidden = false;
        const text = event.sent ? '你的畫面 · 分享中' : '你的畫面 · 本機取景';
        if (caption.textContent !== text) caption.textContent = text;
      } else {
        preview.hidden = selfView.hidden = true; preview.removeAttribute('src'); selfImage.removeAttribute('src');
      }
    }
    const device = window.DFAIProxyCamera ? window.DFAIProxyCamera(update) :
      window.DFAICameraDevice(data => view.client?.videoFrame?.(data), update);
    function stop(message) {
      if (state === 'off') return;
      device.stop(); update({state:'off', message});
    }
    function refresh() {
      const openai = window.DFAISchema.isOpenAI(view.model.value);
      if (lastModel !== view.model.value || openai || (view.testing && view.busy)) stop();
      lastModel = view.model.value;
      select.disabled = button.disabled = openai || !!(view.testing && view.busy);
      if (state === 'off' && button.disabled) status.textContent = openai ? '請選 Gemini Live 模型使用鏡頭。' : '請先結束麥克風測試。';
      else if (state === 'off' && status.dataset.unavailable === 'true') update({state:'off'});
      status.dataset.unavailable = String(button.disabled);
    }
    function start() {
      ++listVersion;
      update({state:'pending'});
      timer = setTimeout(() => stop('未能開啟鏡頭，請檢查瀏覽器相機權限'), 45000);
      device.start(select.value);
    }
    button.onclick = () => { if (state === 'off') start(); else stop(); };
    select.onchange = () => { if (state !== 'off') { stop(); start(); } };
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('pagehide', () => stop());
    update({state:'off'}); refresh();
    return {stop, refresh, loadDevices};
  };
})();
