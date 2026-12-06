export class ProfileAutosave {
  constructor({ values, save, isCurrent = () => true, onSaved = () => {}, delay = 600 }) {
    this.values = { ...values }; this.save = save; this.isCurrent = isCurrent; this.onSaved = onSaved; this.delay = delay;
    this.pending = new Map(); this.revision = 0; this.saving = false; this.error = ''; this.saved = false;
  }
  notify() { this.onChange?.(); }
  sync(values) {
    for (const [key, value] of Object.entries(values)) if (!this.pending.has(key) && !this.sent?.has(key)) this.values[key] = value;
    this.notify();
  }
  set(key, value, immediate = false) {
    this.values[key] = value; this.pending.set(key, { value, revision: ++this.revision });
    this.error = ''; this.saved = false; clearTimeout(this.timer); this.notify();
    if (immediate) return this.flush();
    this.timer = setTimeout(() => this.flush(), this.delay);
  }
  flush() {
    clearTimeout(this.timer);
    if (this.running) return this.running;
    this.running = this.drain().finally(() => { this.running = null; this.notify(); });
    return this.running;
  }
  async drain() {
    while (this.pending.size) {
      if (!this.isCurrent()) { this.pending.clear(); return; }
      const sent = new Map(this.pending), body = {};
      for (const [key, entry] of sent) {
        if (key === 'displayName') {
          const value = String(entry.value).trim();
          if (!value || value.length > 30) { sent.delete(key); continue; }
          body[key] = value;
        } else if (key === 'avatarUrl') body[key] = entry.value;
      }
      if (!sent.size) { this.error = '이름을 1~30자로 입력해 주세요.'; this.notify(); return; }
      this.sent = sent; this.saving = true; this.notify();
      try {
        await this.save(body);
        for (const [key, entry] of sent) if (this.pending.get(key)?.revision === entry.revision) {
          this.pending.delete(key); this.values[key] = body[key];
        }
        this.saved = true; this.error = '';
        Promise.resolve(this.onSaved()).catch(() => {});
      } catch (error) { this.error = error.message || '저장하지 못했어요. 다시 시도해 주세요.'; return; }
      finally { this.saving = false; this.sent = null; this.notify(); }
    }
  }
}
