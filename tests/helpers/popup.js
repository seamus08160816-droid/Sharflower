// Toolbar popups are real Chrome targets, but are not exposed in Playwright's pages().
export async function attachPopup(cdp, targetId, onEvent = () => {}) {
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
  let sequence = 0;
  const pending = new Map(), events = new Map();
  const receive = event => {
    if (event.sessionId !== sessionId) return;
    const message = JSON.parse(event.message), request = pending.get(message.id);
    if (request) {
      pending.delete(message.id); clearTimeout(request.timer);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    }
    if (message.method) onEvent(message.method, message.params);
    const listener = events.get(message.method);
    if (listener) { events.delete(message.method); clearTimeout(listener.timer); listener.resolve(message.params); }
  };
  cdp.on('Target.receivedMessageFromTarget', receive);
  const send = async (method, params = {}) => {
    const id = ++sequence;
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Popup command timed out: ${method}`)); }, 10_000);
      pending.set(id, { resolve, reject, timer });
    });
    await cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) });
    return response;
  };
  return {
    send,
    async evaluate(expression) {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result?.value;
    },
    event(method) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { events.delete(method); reject(new Error(`Popup event timed out: ${method}`)); }, 10_000);
        events.set(method, { resolve, timer });
      });
    },
    async detach() {
      cdp.off('Target.receivedMessageFromTarget', receive);
      for (const request of [...pending.values(), ...events.values()]) clearTimeout(request.timer);
      await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
    }
  };
}
