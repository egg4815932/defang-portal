/* 共用傳輸層；兩個獨立介面各自持有一個 client，不保存 Key、教材或錄音。 */
(function (root) {
  'use strict';
  const ENDPOINT = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=';
  function encode(buffer) {
    const bytes = new Uint8Array(buffer);
    let text = '';
    for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
    return btoa(text);
  }
  function decode(text) {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const view = new DataView(bytes.buffer);
    const samples = new Float32Array(Math.floor(bytes.length / 2));
    for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
    return samples;
  }
  // 收音放大＋軟限幅：放大後的尖峰圓滑壓在 0.95 以內，不會被硬切成破音。
  // WaveShaper 只吃 ±1，所以先縮成 1/4 再由曲線放回，300% 也碰不到曲線邊界。
  const BOOST_ROOM = 4;
  function micBoost(context) {
    const gain = context.createGain(), shaper = context.createWaveShaper(), curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 2048 - 1) * BOOST_ROOM, a = Math.abs(x);
      curve[i] = Math.sign(x) * (a <= 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25));
    }
    shaper.curve = curve;
    gain.connect(shaper);
    return { input: gain, output: shaper, set(value) { gain.gain.value = value / BOOST_ROOM; },
      disconnect() { gain.disconnect(); shaper.disconnect(); } };
  }
  function boostValue(value) {
    const v = Number(value);
    return Number.isFinite(v) ? Math.max(0.5, Math.min(3, v)) : 1;
  }
  root.DFMicBoost = micBoost;
  root.DFMicBoostValue = boostValue;
  class LiveClient {
    constructor(callbacks, processorUrl) {
      this.callbacks = callbacks;
      this.processorUrl = processorUrl;
      this.gain = 1;
      this.boost = 1;
      this.run = null;
    }
    emit(name, value) { if (this.callbacks[name]) this.callbacks[name](value); }
    async start(getTicket, deviceId, captureSettings) {
      this.stop();
      const run = { ready: false, muted: false, reconnects: 0, testing: !getTicket,
        lastFrame: Date.now(), lastSound: Date.now(), sentAudio: false };
      run.settings = captureSettings || {};
      run.manualSpeaking = false;
      this.run = run;
      const current = () => this.run === run;
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('此瀏覽器無法使用麥克風，請用最新版 Safari 或 Chrome 開啟德芳 App');
        }
        this.emit('state', '正在開啟麥克風…');
        const Context = root.AudioContext || root.webkitAudioContext;
        if (!Context) throw new Error('此瀏覽器不支援即時音訊');
        run.context = new Context();
        // 啟動手勢內喚醒，但不讓尚未取得裝置時的 resume 卡住權限流程。
        run.context.resume().catch(() => {});
        const audio = { channelCount: 1, echoCancellation: run.settings.echo !== 'off', noiseSuppression: run.settings.noiseSuppression !== 'off', autoGainControl: run.settings.autoGainControl !== 'off', deviceId: { exact: deviceId || 'default' } };
        let stream;
        try { stream = await navigator.mediaDevices.getUserMedia({ audio }); }
        catch (error) {
          // 手選裝置不可偷偷替換；沒有手選時才退回瀏覽器預設，權限類錯誤不重試以免重複跳提示。
          if (deviceId || error.name === 'NotAllowedError' || error.name === 'SecurityError') throw error;
          if (!current()) return false;
          this.emit('state', '系統預設麥克風開不起來，改用瀏覽器預設再試［' + (error.name || '未知') + '］');
          delete audio.deviceId;
          stream = await navigator.mediaDevices.getUserMedia({ audio });
        }
        if (!current()) { stream.getTracks().forEach(track => track.stop()); return false; }
        run.stream = stream;
        run.context.resume().catch(() => {});
        this.emit('device', { label: stream.getAudioTracks()[0].label || '系統預設麥克風',
          id: stream.getAudioTracks()[0].getSettings ? stream.getAudioTracks()[0].getSettings().deviceId : '' });
        if (!run.context.audioWorklet) throw new Error('此瀏覽器不支援即時收音，請更新 Safari 或 Chrome');
        await run.context.audioWorklet.addModule(this.processorUrl);
        if (!current()) return false;
        run.input = run.context.createMediaStreamSource(stream);
        run.processor = new AudioWorkletNode(run.context, 'defang-pcm');
        run.processor.onprocessorerror = () => { if (current()) this.fail(run, '收音處理中斷，請重新開始；若仍失敗請更新瀏覽器'); };
        run.processor.port.onmessage = event => {
          if (!current()) return;
          run.lastFrame = Date.now();
          const samples = new Int16Array(event.data);
          const bands = new Array(24).fill(0);
          let power = 0;
          for (let i = 0; i < samples.length; i++) {
            const value = samples[i] / 32768;
            power += value * value;
            const band = Math.min(23, Math.floor(i * 24 / samples.length));
            bands[band] = Math.max(bands[band], Math.abs(value));
          }
          const level = Math.sqrt(power / (samples.length || 1));
          if (!run.muted && level > 0.003) run.lastSound = Date.now();
          if (!run.muted) this.emit('inputLevel', { level: level, bands: bands });
          if (run.muted) return;
          if (run.testing) { this.emit('inputPCM', { buffer: event.data, sent: false }); return; }
          if (!run.ready) return;
          if (run.settings.automatic === 'off' && !run.manualSpeaking) return;
          if (run.socket.bufferedAmount > 128000) {
            this.fail(run, '網路太慢，已停止通話；請換穩定的網路再開始');
            return;
          }
          if (this.send(run, { realtimeInput: { audio: { data: encode(event.data), mimeType: 'audio/pcm;rate=16000' } } })) {
            run.sentAudio = true;
            this.emit('inputPCM', { buffer: event.data, sent: true });
          }
        };
        run.boost = micBoost(run.context); run.boost.set(this.boost);
        run.input.connect(run.boost.input); run.boost.output.connect(run.processor);
        run.processor.connect(run.context.destination);
        run.output = run.context.createAnalyser();
        run.output.fftSize = 1024;
        run.volume = run.context.createGain(); run.volume.gain.value = this.gain;
        run.output.connect(run.volume); run.volume.connect(run.context.destination);
        if (!run.testing) {
          await run.context.audioWorklet.addModule(new URL('ai-live-playback.js?v=20260919-8', new URL(this.processorUrl, location.href)).href);
          if (!current()) return false;
          run.player = new AudioWorkletNode(run.context, 'defang-playback', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
          run.player.connect(run.output);
          run.player.onprocessorerror = () => { if (current()) this.fail(run, '播放處理中斷，請重新開始'); };
          run.player.port.onmessage = ({ data }) => {
            if (current() && data.type === 'overflow') this.fail(run, '音訊累積過多，已停止通話；請重新開始');
          };
        }
        const outputSamples = new Float32Array(run.output.fftSize);
        run.monitor = setInterval(() => {
          if (!current()) return;
          const now = Date.now();
          const running = run.context.state === 'running';
          const track = run.stream.getAudioTracks()[0];
          let inputState = run.muted ? 'muted' : !running ? 'paused' : track.muted ? 'blocked' :
            now - run.lastFrame > 3000 ? 'stalled' : now - run.lastSound > 8000 ? 'quiet' :
            run.testing ? 'testing' : run.ready && run.sentAudio ? 'sending' : 'connecting';
          this.emit('inputState', inputState);
          run.output.getFloatTimeDomainData(outputSamples);
          let power = 0;
          const bands = new Array(24).fill(0);
          for (let i = 0; i < outputSamples.length; i++) {
            power += outputSamples[i] * outputSamples[i];
            const band = Math.min(23, Math.floor(i * 24 / outputSamples.length));
            bands[band] = Math.max(bands[band], Math.abs(outputSamples[i]));
          }
          this.emit('outputLevel', { level: running ? Math.sqrt(power / outputSamples.length) : 0, bands: running ? bands : [] });
        }, 80);
        stream.getAudioTracks().forEach(track => {
          track.onended = () => { if (current()) this.fail(run, '麥克風已中斷，請重新開始'); };
        });
        if (run.testing) { this.emit('state', '麥克風測試中，聲音只在這台裝置檢查，不傳送給 Gemini'); return true; }
        this.emit('state', '正在連接 Gemini…');
        const ticket = await getTicket();
        if (!current()) return false;
        run.ticket = ticket;
        run.expiry = setTimeout(() => this.fail(run, '本次通話已達設定期限，請按開始建立新對話', true),
          Math.max(0, ticket.expiresAt - Date.now()));
        this.connect(run, false);
        return true;
      } catch (error) {
        if (!current()) return false;
        const message = error.name === 'NotAllowedError' ? '麥克風未開放，請在瀏覽器允許後重新開始' :
          error.name === 'NotFoundError' || error.name === 'OverconstrainedError' ? '找不到選擇的麥克風，請改選其他裝置' :
          error.name === 'NotReadableError' ? '麥克風無法開啟，請檢查系統麥克風權限或其他程式是否占用' : error.message;
        // 名稱一定要留在畫面上：iOS Safari 常常只給名稱不給說明，實機回報才追得下去。
        this.fail(run, (message || '連線失敗，請稍後再試') + (error.name ? '［' + error.name + '］' : ''));
        return false;
      }
    }
    connect(run, resume) {
      if (this.run !== run) return;
      run.ready = false;
      run.manualSpeaking = false;
      run.sentAudio = false;
      if (run.socket) {
        run.socket.onclose = null;
        run.socket.onmessage = null;
        run.socket.onerror = null;
        run.socket.close();
      }
      const socket = new WebSocket(ENDPOINT + encodeURIComponent(run.ticket.token));
      run.socket = socket;
      let messages = Promise.resolve();
      run.timeout = setTimeout(() => this.fail(run, '連線逾時，請稍後再試'), ((run.settings || {}).timeoutSeconds || 20) * 1000);
      socket.onopen = () => {
        if (this.run !== run || run.socket !== socket) return;
        const setup = JSON.parse(JSON.stringify(run.ticket.setup));
        if (resume && run.labInstruction) setup.systemInstruction = run.labInstruction;
        if (resume) setup.sessionResumption = { handle: run.resumeHandle };
        socket.send(JSON.stringify({ setup: setup }));
      };
      socket.onmessage = event => {
        messages = messages.then(async () => {
          if (this.run !== run || run.socket !== socket) return;
          const raw = typeof event.data === 'string' ? event.data : await event.data.text();
          if (this.run === run && run.socket === socket) this.receive(run, JSON.parse(raw), resume);
        }).catch(() => { if (this.run === run && run.socket === socket) this.fail(run, '音訊處理失敗，請重新開始'); });
      };
      socket.onerror = () => { if (this.run === run && run.socket === socket) this.fail(run, '無法連接 Gemini，請檢查網路後重試'); };
      socket.onclose = event => {
        if (this.run !== run || run.socket !== socket) return;
        if ((event.code === 1006 || event.code === 1011) && this.resume(run)) return;
        const text = event.code === 1008 ? 'Gemini 拒絕本次連線，請確認模型權限、API 設定與額度' : '通話已中斷，請按開始重新連線';
        this.fail(run, text);
      };
    }
    resume(run) {
      const settings = run.settings || {};
      if (settings.resumption === 'off' || !run.resumeHandle || run.reconnects >= (settings.reconnects === undefined ? 2 : settings.reconnects) || run.ticket.expiresAt - Date.now() < 10000) return false;
      run.reconnects++;
      clearTimeout(run.timeout);
      this.clearAudio(run);
      this.emit('state', '正在接回原本的對話…');
      this.connect(run, true);
      return true;
    }
    receive(run, message, resumed) {
      if (message.error) { this.fail(run, 'Gemini 無法完成本次連線，請檢查模型設定與額度'); return; }
      if (message.setupComplete) {
        clearTimeout(run.timeout);
        run.ready = true;
        if (!resumed && !run.testing && window.DFAIChime) window.DFAIChime(run.context);
        this.emit('ready', { resumed: resumed, labEnabled: run.ticket.labEnabled === true });
        this.emit('state', run.muted ? '麥克風已靜音' : '已連線，可以開始說話');
      }
      if (message.sessionResumptionUpdate) {
        const update = message.sessionResumptionUpdate;
        run.resumeHandle = update.resumable ? update.newHandle : '';
      }
      const content = message.serverContent || {};
      if (content.groundingMetadata && run.ticket.setup?.tools?.some(tool => tool.googleSearch)) {
        this.emit('grounding', content.groundingMetadata);
      }
      if (content.interrupted) { this.clearAudio(run); this.emit('turn'); }
      if (content.inputTranscription && content.inputTranscription.text) {
        this.emit('text', { role: 'user', text: content.inputTranscription.text });
        this.emit('activity');
      }
      if (content.outputTranscription && content.outputTranscription.text) {
        this.emit('text', { role: 'model', text: content.outputTranscription.text });
      }
      ((content.modelTurn && content.modelTurn.parts) || []).forEach(part => {
        if (part.inlineData && /^audio\/pcm/.test(part.inlineData.mimeType || '')) this.play(run, part.inlineData);
      });
      const status = message.interactionStatus || content.interactionStatus;
      if (status === 'IN_PROGRESS') this.emit('state', 'AI 正在思考…你仍然可以說話');
      const fastTurn = run.ticket.model === 'gemini-3.8-live' ||
        (run.ticket.model === 'gemini-4-live' && (run.ticket.setup?.generationConfig?.thinkingConfig?.thinkingLevel || 'MINIMAL') === 'MINIMAL');
      if (status === 'IDLE' || (content.turnComplete && fastTurn && status !== 'IN_PROGRESS')) {
        this.emit('state', run.muted ? '麥克風已靜音' : '已連線，可以繼續說話');
      }
      if (content.turnComplete) this.emit('turn');
      if (message.goAway && !this.resume(run)) this.fail(run, '本次連線即將結束，請按開始建立新對話');
    }
    play(run, data) {
      const rateMatch = /rate=(\d+)/.exec(data.mimeType || '');
      const rate = rateMatch ? Number(rateMatch[1]) : 24000;
      const samples = decode(data.data);
      if (!samples.length) return;
      if (rate !== 24000) throw new Error('不支援的回覆音訊採樣率');
      run.player.port.postMessage({ type: 'audio', samples }, [samples.buffer]);
    }
    send(run, value) {
      if (this.run === run && run.ready && run.socket && run.socket.readyState === 1) {
        run.socket.send(JSON.stringify(value)); return true;
      }
      return false;
    }
    videoFrame(data) {
      const run = this.run;
      if (!run?.ready || run.testing || run.muted || !run.ticket || run.ticket.expiresAt <= Date.now() ||
          !run.socket || run.socket.bufferedAmount > 256000 || (run.settings?.automatic === 'off' && !run.manualSpeaking)) return false;
      return this.send(run, {realtimeInput:{video:{mimeType:'image/jpeg', data}}});
    }
    prompt(text) {
      const run = this.run;
      if (!run) return;
      if ((run.settings || {}).automatic === 'off') this.send(run, { clientContent: { turns: [{ role: 'user', parts: [{ text: text }] }], turnComplete: true } });
      else this.send(run, { realtimeInput: { text: text } });
    }
    lab(kind, text) {
      const result = root.DFGeminiLab(this, kind, text);
      this.emit('lab', { kind: 'sent', channel: kind, ...result });
      return result;
    }
    manualTurn() {
      const run = this.run;
      if (!run || !run.ready || run.muted || (run.settings || {}).automatic !== 'off') return false;
      const key = run.manualSpeaking ? 'activityEnd' : 'activityStart';
      if (!this.send(run, { realtimeInput: { [key]: {} } })) return false;
      run.manualSpeaking = !run.manualSpeaking;
      return true;
    }
    volume(value) {
      this.gain = Math.max(0, Math.min(3, Number(value) || 0));
      if (this.run && this.run.volume) this.run.volume.gain.value = this.gain;
    }
    inputBoost(value) {
      this.boost = boostValue(value);
      if (this.run && this.run.boost) this.run.boost.set(this.boost);
    }
    resumeAudio() {
      const run = this.run;
      if (!run) return;
      run.context.resume().catch(() => { if (this.run === run) this.fail(run, '無法恢復音訊，請結束後重新開始'); });
    }
    mute(value) {
      const run = this.run;
      if (!run) return;
      run.muted = value;
      run.lastSound = Date.now();
      if (run.stream) run.stream.getAudioTracks().forEach(track => { track.enabled = !value; });
      if (value && (run.settings || {}).automatic === 'off') {
        if (run.manualSpeaking) this.send(run, { realtimeInput: { activityEnd: {} } });
        run.manualSpeaking = false;
      } else if (value) this.send(run, { realtimeInput: { audioStreamEnd: true } });
      if (value) this.emit('inputLevel', { level: 0, bands: [] });
      this.emit('state', value ? '麥克風已靜音' : '已連線，可以繼續說話');
    }
    clearAudio(run) {
      if (run.player) run.player.port.postMessage({ type: 'clear' });
    }
    fail(run, message, expired) {
      if (this.run !== run) return;
      this.stop(expired);
      this.emit('error', message);
    }
    stop(expired) {
      const run = this.run;
      this.run = null;
      if (!run) return;
      clearTimeout(run.timeout);
      clearTimeout(run.expiry);
      clearInterval(run.monitor);
      if (run.socket) {
        run.socket.onclose = null; run.socket.onerror = null; run.socket.onmessage = null;
        run.socket.close();
      }
      if (run.stream) run.stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
      if (run.processor) { run.processor.port.onmessage = null; run.processor.onprocessorerror = null; run.processor.disconnect(); }
      if (run.input) run.input.disconnect();
      if (run.boost) run.boost.disconnect();
      this.clearAudio(run);
      if (run.player) { run.player.port.onmessage = null; run.player.onprocessorerror = null; run.player.disconnect(); }
      if (run.output) run.output.disconnect();
      if (run.volume) run.volume.disconnect();
      this.emit('inputLevel', { level: 0, bands: [] });
      this.emit('outputLevel', { level: 0, bands: [] });
      this.emit('inputState', 'idle');
      if (run.context && run.context.state !== 'closed' && !(expired === true && root.DFAIEndChime && root.DFAIEndChime(run.context))) run.context.close().catch(function () {});
      this.emit('ended');
    }
  }
  root.DFLiveClient = LiveClient;
  if (typeof module !== 'undefined' && module.exports) module.exports = { LiveClient: LiveClient, decode: decode, encode: encode };
})(typeof window !== 'undefined' ? window : globalThis);
