(() => {
  if (globalThis.SharflowerSourceControls) return;
  globalThis.SharflowerSourceControls = ({ read, buttons, usable, position, report }) => {
    const commands = new Map();
    const now = () => globalThis.performance?.now?.() ?? Date.now();
    let busy = false;
    const publish = () => { try { Promise.resolve(report(true)).catch(() => {}); } catch {} };
    async function execute(message) {
      if (!['previous', 'next', 'play', 'pause'].includes(message.action)) throw new Error('지원하지 않는 제어입니다.');
      if (busy) throw new Error('원본 플레이어의 다른 입력을 확인하고 있어요. 잠시 후 다시 눌러 주세요.');
      const key = ['play', 'pause'].includes(message.action) ? 'play' : message.action;
      busy = true;
      try {
        const deadline = now() + 2600;
        let button = buttons()[key];
        if (!button) throw new Error('현재 사용할 수 없는 기능입니다.');
        const readyUntil = now() + 1000;
        while (!usable(button) && now() < readyUntil) {
          await new Promise(resolve => setTimeout(resolve, 50));
          button = buttons()[key];
        }
        if (!usable(button)) throw new Error('현재 사용할 수 없는 기능입니다.');
        const before = read(), originalPosition = position();
        if (message.expectedUrl && before.track?.sourceUrl !== message.expectedUrl) throw new Error('곡이 변경되었습니다. 다시 눌러 주세요.');
        const already = message.action === 'play' && before.state === 'playing' || message.action === 'pause' && before.state === 'paused';
        if (!already) button.click();
        do {
          const after = read();
          const restarted = ['previous', 'next'].includes(message.action) && originalPosition > 1 && position() < originalPosition - .5;
          const changed = after.track?.sourceUrl && after.track.sourceUrl !== before.track?.sourceUrl;
          const success = message.action === 'play' ? after.state === 'playing' : message.action === 'pause' ? after.state === 'paused' : restarted || changed;
          if (success) { publish(); return { ok: true, state: after.state }; }
          await new Promise(resolve => setTimeout(resolve, 50));
        } while (now() < deadline);
        publish(); throw new Error('원본 플레이어에서 변경을 확인하지 못했어요. 다시 눌러 주세요.');
      } finally { busy = false; }
    }
    return message => {
      if (typeof message.commandId !== 'string' || !message.commandId || message.commandId.length > 100) return Promise.resolve({ ok: false, error: '잘못된 재생 입력입니다.' });
      if (commands.has(message.commandId)) return commands.get(message.commandId);
      const result = execute(message).catch(error => ({ ok: false, error: error.message }));
      commands.set(message.commandId, result);
      if (commands.size > 100) commands.delete(commands.keys().next().value);
      return result;
    };
  };
})();
