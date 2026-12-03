/* Gemini 通話中的手動提示，只使用後端已開放實驗面板的票證。 */
(function (root) {
  'use strict';
  root.DFGeminiLab = function (client, kind, input) {
    const run = client.run;
    if (!run?.ticket?.labEnabled || run.testing) return { why: '這通電話沒有開啟 Gemini 實驗面板' };
    if (!run.ready || run.ticket.expiresAt <= Date.now()) return { why: '通話尚未接通或已到期' };
    if (typeof input !== 'string' || !input.trim() || input.length > 400) return { why: '請輸入 1 至 400 字' };
    if (!['rule', 'quiet', 'say', 'ask'].includes(kind)) return { why: '無效的實驗操作' };
    const text = input.trim();
    let packet;
    if (kind === 'rule' && run.ticket.model === 'gemini-4-live') {
      // contextUpdate 取代整份系統指令，保留開場時的角色、教材與本通先前加的每一條規則。
      const previous = run.labInstruction || run.ticket.setup.systemInstruction;
      packet = { contextUpdate: { systemInstruction: { ...previous, parts: [...previous.parts, { text }] } } };
    } else {
      let content = text;
      if (kind === 'rule') content = '這通對話接下來請遵守以下規則：\n' + text;
      if (kind === 'say') content = '請用目前角色的口吻向對方說出以下內容：\n' + text;
      packet = { clientContent: { turns: [{ role: 'user', parts: [{ text: content }] }], turnComplete: kind === 'say' || kind === 'ask' } };
    }
    if (!client.send(run, packet)) return { why: '連線中斷，提示沒有送出' };
    if (packet.contextUpdate) run.labInstruction = packet.contextUpdate.systemInstruction;
    return { types: Object.keys(packet) };
  };
})(typeof window !== 'undefined' ? window : globalThis);
