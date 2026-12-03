/* Gemini Live 的自願視訊輸入。鏡頭只在外殼開啟，影格保留在記憶體。 */
(function () {
  'use strict';
  window.DFAICameraDevice = function (sendFrame, notify) {
    let current = null;
    function stop(message) {
      const run = current;
      if (!run) return;
      current = null;
      clearInterval(run.timer);
      if (run.stream) run.stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
      run.video.pause(); run.video.srcObject = null; run.video.remove();
      notify({ state: 'off', message });
    }
    async function start() {
      if (current) return;
      const video = document.createElement('video'), canvas = document.createElement('canvas');
      const run = current = { video };
      video.muted = true; video.autoplay = true; video.playsInline = true; video.setAttribute('playsinline', '');
      video.setAttribute('aria-hidden','true');
      video.style.cssText = 'position:absolute;width:1px;height:1px;pointer-events:none;opacity:0';
      document.body.append(video);
      try {
        if (!navigator.mediaDevices?.getUserMedia || document.hidden) throw new Error('請在前景的 HTTPS 網頁開啟鏡頭');
        const stream = await navigator.mediaDevices.getUserMedia({audio:false, video:{
          facingMode:{ideal:'environment'}, width:{ideal:960}, height:{ideal:720}
        }});
        if (current !== run) { stream.getTracks().forEach(track => track.stop()); return; }
        run.stream = stream;
        const track = stream.getVideoTracks()[0];
        if (!track) throw new Error('找不到可用鏡頭');
        track.onended = () => { if (current === run) stop('鏡頭已中斷'); };
        video.srcObject = stream;
        await video.play();
        if (current !== run) return;
        const context = canvas.getContext('2d');
        function capture() {
          if (current !== run) return;
          if (document.hidden) { stop(); return; }
          if (track.muted || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
            notify({ state:'on', message:'正在等候鏡頭畫面' }); return;
          }
          try {
            const scale = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
            canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const data = canvas.toDataURL('image/jpeg', 0.76).split(',')[1];
            notify({ state:'on', data, sent:!!sendFrame(data) });
          } catch (_) { stop('無法取得鏡頭影格，請重新開啟'); }
        }
        run.timer = setInterval(capture, 1000);
        capture();
      } catch (error) {
        if (current === run) stop(({NotAllowedError:'鏡頭權限未開啟，請在瀏覽器允許使用相機', NotFoundError:'這台裝置找不到鏡頭',
          NotReadableError:'鏡頭無法使用，請確認其他程式是否正在使用'})[error.name] || error.message);
      }
    }
    return {start, stop};
  };

  window.DFAICameraPanel = function (view, dialog, settingsButton) {
    const box = document.createElement('section'); box.className = 'camera-panel';
    box.innerHTML = '<h3>鏡頭</h3><button type="button" data-camera>開啟鏡頭</button><p class="note" role="status"></p><img hidden alt="鏡頭目前的取景">';
    dialog.querySelector('.utility-content').prepend(box);
    const button = box.querySelector('button'), preview = box.querySelector('img'), status = box.querySelector('p');
    let state = 'off', lastModel = view.model.value, timer;
    function update(event) {
      state = event.state;
      if (state !== 'pending') clearTimeout(timer);
      button.textContent = {off:'開啟鏡頭',pending:'取消開啟',on:'關閉鏡頭'}[state];
      button.setAttribute('aria-pressed', String(state === 'on'));
      settingsButton.classList.toggle('camera-on', state === 'on');
      settingsButton.setAttribute('aria-label', state === 'on' ? '收音與鏡頭設定，鏡頭已開啟' : '收音與鏡頭設定');
      status.textContent = event.message || (state === 'off' ? '接通前可先取景。接通後每秒最多分享一張，使用 Gemini 影像輸入額度。'
        : state === 'pending' ? '正在等候鏡頭權限…' : event.sent ? '正在分享給 Gemini' : '本機取景中');
      if (event.data) { preview.src = 'data:image/jpeg;base64,' + event.data; preview.hidden = false; }
      else { preview.hidden = true; preview.removeAttribute('src'); }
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
      button.disabled = openai || !!(view.testing && view.busy);
      if (state === 'off' && button.disabled) status.textContent = openai ? '請選 Gemini Live 模型使用鏡頭。' : '請先結束麥克風測試。';
      else if (state === 'off' && status.dataset.unavailable === 'true') update({state:'off'});
      status.dataset.unavailable = String(button.disabled);
    }
    button.onclick = () => {
      if (state !== 'off') { stop(); return; }
      update({state:'pending'});
      timer = setTimeout(() => stop('未能開啟鏡頭，請檢查瀏覽器相機權限'), 45000);
      device.start();
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('pagehide', () => stop());
    update({state:'off'}); refresh();
    return {stop, refresh};
  };
})();
