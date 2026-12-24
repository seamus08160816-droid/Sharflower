// One queue for every overlay/window. Never retry a possibly executed media command.
export class ControlQueue {
  constructor({ capacity = 16, maxAge = 10_000, timeout = 4_000, now = () => performance.now() } = {}) {
    this.capacity = capacity; this.maxAge = maxAge; this.timeout = timeout; this.now = now;
    this.items = []; this.running = false;
  }
  // Skip commands must start immediately or be dropped. Only play/pause may wait.
  skip(key, execute) {
    const now = this.now();
    if (this.running || (this.lastSkip?.key === key && now - this.lastSkip.at < 800)) {
      return Promise.reject(new Error('잠시 후 다시 눌러 주세요.'));
    }
    this.lastSkip = { key, at: now };
    return this.enqueue(key, execute);
  }
  enqueue(key, execute) {
    if (this.items.length + Number(this.running) >= this.capacity) return Promise.reject(new Error('입력이 많아요. 잠시 후 다시 눌러 주세요.'));
    return new Promise((resolve, reject) => {
      this.items.push({ key, execute, resolve, reject, at: this.now() });
      this.drain();
    });
  }
  has(key) { return this.activeKey === key || this.items.some(item => item.key === key); }
  cancel(key, error) {
    const keep = [];
    for (const item of this.items) {
      if (item.key === key) item.reject(error); else keep.push(item);
    }
    this.items = keep;
  }
  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.items.length) {
        const item = this.items.shift(), controller = new AbortController();
        this.activeKey = item.key;
        let timer;
        try {
          if (this.now() - item.at >= this.maxAge) throw new Error('대기하던 재생 입력이 만료됐어요. 다시 눌러 주세요.');
          const result = await Promise.race([
            Promise.resolve().then(() => item.execute(controller.signal)),
            new Promise((_, reject) => { timer = setTimeout(() => {
              controller.abort(); reject(new Error('원본 플레이어의 응답이 늦어요. 연결을 확인하고 다시 눌러 주세요.'));
            }, this.timeout); })
          ]);
          item.resolve(result);
        } catch (error) {
          controller.abort();
          item.reject(error);
          // Discard the rest of this burst after an uncertain result, so it cannot
          // unexpectedly skip tracks when the player eventually reconnects.
          this.cancel(item.key, error);
        } finally { clearTimeout(timer); this.activeKey = null; }
      }
    } finally { this.running = false; }
  }
}
