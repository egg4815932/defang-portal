/* 官方示範音檔與短句試聽。只播放 AI 聲音；不開麥克風。 */
(function () {
  'use strict';
  const demos = {
    quartz: '1PFbTZw8zqwIUUkcRicjRX/4bf434689dd541cc9db0c97fe55b0198/09-quartz-en-AU.wav',
    ripple: '76qMZnK0JWBzeTvQ8K0bIH/b47969e72b1caf496b98f1678a029150/01-ripple-en-AU.wav',
    vesper: '1NMR9b8Ne4v2Ud81l1odbi/bdd651671ece12ac7ee908f5b9377f5d/02-vesper-en-GB.wav',
    willow: '5UkWYwYetfl4KObT2EWa1g/6c6006064c71993fe904dcae405d6242/03-willow-en-IE.wav',
    stone: '7ki21O7xR0neO1pVbgqjei/9867fcf088fedb813f248b062ada43fa/04-stone-en-IE.wav',
    gleam: '4LtEN6YDjAZe1ToQHIzI72/c278fbd258dd560695ee5d77bdf893d8/06-gleam-en-US.wav',
    meridian: '5Yez0vxl4ZJwmyCLr7V54u/754bd2814443fc398e5923dc1c95442b/05-meridian-en-US.wav',
    bossa: '5s9AVTrpCSFH4Ig44aou94/89217d80051656d6a33576579b3d1e3f/07-bossa-pt-BR.wav',
    tempo: '2R2C0kUh8R5R76SvvWZd5J/6c50f1bb7f6c9c9cae42f16b2d7de240/08-tempo-pt-BR.wav',
    beacon: '503aEoumNzR2tdEmDCO5cs/72697c87ff192da198b580388e93a9eb/11-beacon-en-PH.wav',
    delta: '1xp2o3XyW8DzgoueK7SN3Z/95771e125ac40ee30ea56fd31df6c9d9/12-delta-en-US.wav',
    cinder: 'VmkCwriUTcdTqu1s5ndIV/9d80f316e7a88f90f91ed8046cb1860b/13-cinder-en-US.wav'
  };
  function official(model, id) {
    if (window.DFAISchema.isOpenAI(model)) {
      if (Object.hasOwn(demos, id)) return 'https://assets.ctfassets.net/kftzwdyauwt9/' + demos[id];
      if (['alloy', 'ash', 'coral', 'echo', 'sage', 'shimmer'].includes(id)) return 'https://cdn.openai.com/API/docs/audio/' + id + '.wav';
    } else if (window.DFAISchema.voices.some(v => v[0] === id)) {
      return 'https://www.gstatic.com/aistudio/voices/samples/' + encodeURIComponent(id) + '.wav';
    }
    return '';
  }
  window.DFAIVoiceSamples = function (rpc, status) {
    const cache = new Map();
    let current = null, creating = Promise.resolve();
    function hangup(id) { if (id) rpc({ action: 'close', sessionId: id }).catch(() => {}); }
    function stop(message) {
      const r = current;
      current = null;
      if (r) {
        clearTimeout(r.timer);
        if (r.finishIce) r.finishIce();
        if (r.socket && r.socket.readyState < WebSocket.CLOSING) r.socket.close();
        if (r.pc) {
          try { if (r.channel?.readyState === 'open') r.channel.send('{"type":"session.close"}'); } catch (_) {}
          r.pc.close();
        }
        if (r.stream) r.stream.getTracks().forEach(t => t.stop());
        if (r.context) r.context.close().catch(() => {});
        if (r.audio) { r.audio.onended = r.audio.onerror = null; r.audio.pause(); r.audio.srcObject = null; r.audio.removeAttribute('src'); r.audio.load(); r.audio.remove(); }
        hangup(r.sessionId);
      }
      status(message || '', false);
    }
    async function geminiSample(r, id) {
      const ticket = await rpc({ action: 'sample', voice: id });
      if (current !== r) return;
      const endpoint = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=';
      const socket = r.socket = new WebSocket(endpoint + encodeURIComponent(ticket.token));
      socket.binaryType = 'arraybuffer';
      return new Promise((resolve, reject) => {
        const chunks = []; let length = 0;
        socket.onopen = () => socket.send(JSON.stringify({ setup: ticket.setup }));
        socket.onclose = socket.onerror = () => reject(new Error('Gemini 試聽連線已中斷'));
        socket.onmessage = e => {
          try {
            const msg = JSON.parse(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data));
            if (msg.setupComplete) socket.send(JSON.stringify({ realtimeInput: { text: '請開始試聽。' } }));
            const content = msg.serverContent || {};
            for (const p of content.modelTurn?.parts || []) {
              if (!p.inlineData?.mimeType?.startsWith('audio/pcm')) continue;
              const bytes = Uint8Array.from(atob(p.inlineData.data), c => c.charCodeAt(0));
              chunks.push(bytes); length += bytes.length;
            }
            if (length > 24 * 48000) throw new Error('試聽音訊過長');
            if (!content.turnComplete && !content.generationComplete) return;
            if (length < 2) throw new Error('Gemini 未傳回試聽聲音');
            const buffer = r.context.createBuffer(1, Math.floor(length / 2), 24000);
            const pcm = new Uint8Array(length); let offset = 0;
            for (const chunk of chunks) { pcm.set(chunk, offset); offset += chunk.length; }
            const view = new DataView(pcm.buffer), channel = buffer.getChannelData(0);
            for (let i = 0; i < channel.length; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
            socket.onmessage = null; socket.close(); resolve(buffer);
          } catch (error) { reject(error); }
        };
      });
    }
    async function live(r, model, id) {
      const context = r.context, pc = r.pc = new RTCPeerConnection();
      const silent = context.createMediaStreamDestination(), constant = context.createConstantSource();
      constant.offset.value = 0; constant.connect(silent); constant.start();
      r.stream = silent.stream; pc.addTrack(r.stream.getAudioTracks()[0], r.stream);
      const channel = r.channel = pc.createDataChannel('oai-events');
      pc.ontrack = e => {
        if (r !== current) return;
        const stream = e.streams[0] || new MediaStream([e.track]);
        r.audio.srcObject = stream;
        r.audio.play().catch(() => {
          if (r !== current) return;
          r.audio.muted = true;
          context.createMediaStreamSource(stream).connect(context.destination);
        });
      };
      pc.onconnectionstatechange = () => { if (current === r && pc.connectionState === 'failed') stop('試聽連線中斷，請再試一次'); };
      channel.onmessage = e => {
        if (r !== current) return;
        const event = JSON.parse(e.data);
        if (event.type === 'session.started') {
          status('正在試聽 ' + id, true); clearTimeout(r.timer);
          r.timer = setTimeout(() => { if (current === r) stop('試聽結束'); }, 10000);
        } else if (event.type === 'error' || event.type === 'session.closed') stop(event.type === 'error' ? 'OpenAI 未能播放此音色' : '試聽結束');
      };
      await pc.setLocalDescription(await pc.createOffer());
      if (current === r && pc.iceGatheringState !== 'complete') await new Promise(resolve => {
        function check() { if (pc.iceGatheringState === 'complete') finish(); }
        function finish() {
          clearTimeout(timeout); pc.removeEventListener('icegatheringstatechange', check);
          r.finishIce = null; resolve();
        }
        const timeout = setTimeout(finish, 3000); r.finishIce = finish;
        pc.addEventListener('icegatheringstatechange', check); check();
      });
      if (current !== r) return;
      const request = creating.then(() => current === r ? rpc({ action: 'openai', voice: id, model, sdp: pc.localDescription.sdp }) : null);
      creating = request.catch(() => {});
      const result = await request;
      if (!result) return;
      if (current !== r) { hangup(result.sessionId); return; }
      r.sessionId = result.sessionId;
      await pc.setRemoteDescription({ type: 'answer', sdp: result.sdp });
    }
    async function play(model, id) {
      stop();
      const r = current = {}, url = official(model, id);
      status('準備試聽 ' + id + '…', true);
      try {
        if (url || window.DFAISchema.isOpenAI(model)) {
          r.audio = document.createElement('audio'); r.audio.setAttribute('playsinline', ''); r.audio.hidden = true; document.body.append(r.audio);
        }
        if (url) {
          r.audio.src = url;
          r.audio.onended = () => { if (current === r) stop('試聽結束'); };
          r.audio.onerror = () => { if (current === r) stop('官方音檔未能播放，請再試一次'); };
          await r.audio.play(); if (current === r) status('正在試聽 ' + id, true); return;
        }
        r.context = new (window.AudioContext || window.webkitAudioContext)();
        await r.context.resume();
        if (current !== r) return;
        r.timer = setTimeout(() => { if (current === r) stop('試聽等待逾時，請再試一次'); }, 35000);
        if (window.DFAISchema.isOpenAI(model)) { await live(r, model, id); return; }
        let buffer = cache.get(id);
        if (!buffer) {
          buffer = await geminiSample(r, id);
          if (current !== r) return;
          if (cache.size >= 24) cache.delete(cache.keys().next().value);
          cache.set(id, buffer);
        }
        clearTimeout(r.timer); const source = r.context.createBufferSource();
        source.buffer = buffer; source.connect(r.context.destination);
        source.onended = () => { if (current === r) stop('試聽結束'); };
        source.start(); status('正在試聽 ' + id, true);
      } catch (error) { if (current === r) stop('試聽失敗：' + error.message); }
    }
    return { play, stop, reset: () => { stop(); cache.clear(); }, label(model, id) {
      if (official(model, id)) return '試聽官方音檔';
      return cache.has(id) && !window.DFAISchema.isOpenAI(model) ? '重播試聽' : '試聽中文短句（API 計費）';
    } };
  };
})();
