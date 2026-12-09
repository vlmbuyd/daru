const KEY = /^(?:[A-Z0-9]|Space|F(?:[1-9]|1[0-9]|2[0-4])|Up|Down|Left|Right|Return|Tab|,|\.|\/|;|'|\[|\]|\\|=|-)$/;
const MODIFIERS = ['CommandOrControl', 'Command', 'Control', 'Alt', 'Shift', 'Super'];

function validShortcut(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || value.length > 100) return false;
  const parts = value.split('+');
  const key = parts.pop();
  if (!KEY.test(key) || parts.some(part => !MODIFIERS.includes(part)) || new Set(parts).size !== parts.length) return false;
  // Shift alone still types ordinary characters. Keep the earlier Shift+Space setting readable.
  return parts.some(part => part !== 'Shift') || (key === 'Space' && parts.includes('Shift')) || /^F\d+$/.test(key);
}

class ShortcutController {
  constructor(native, open) {
    this.native = native;
    this.open = open;
    this.current = '';
  }

  set(value) {
    if (!validShortcut(value)) return this.error('⌘, ⌥, ⌃ 중 하나와 다른 키를 함께 눌러 주세요.');
    if (value === this.current) return this.status();
    if (value) {
      let registered = false;
      try { registered = this.native.register(value, this.open); } catch {}
      if (!registered) return this.error('Mac이나 다른 앱에서 이미 쓰는 조합일 수 있어요. 다른 키를 눌러 주세요.');
    }
    if (this.current) this.native.unregister(this.current);
    this.current = value;
    return this.status();
  }

  error(message) { return {accelerator: this.current, ok: false, message}; }
  status() { return {accelerator: this.current, ok: true, message: ''}; }
}

/** The two bindings share one file. Finish each write or rollback before handling the next edit. */
function createShortcuts({native, commands, defaults, saved, persist}) {
  const controllers = new Map();
  const statuses = new Map();
  const preferences = {};
  let queue = Promise.resolve();
  let capture;
  for (const [name, open] of Object.entries(commands)) {
    const controller = new ShortcutController(native, () => {
      if (capture?.(controller.current)) return;
      open();
    });
    controllers.set(name, controller);
    const value = typeof saved?.[name] === 'string' ? saved[name] : defaults[name];
    preferences[name] = value;
    statuses.set(name, controller.set(value));
  }

  async function change(name, value) {
    const controller = controllers.get(name);
    if (!controller) throw Error('변경할 단축키를 찾지 못했어요.');
    for (const [other, binding] of controllers) {
      if (value && other !== name && binding.current === value) {
        return controller.error(other === 'chat' ? '채팅 창에 쓰는 단축키예요. 다른 조합을 눌러 주세요.' : '오늘 할 일 창에 쓰는 단축키예요. 다른 조합을 눌러 주세요.');
      }
    }
    const previous = controller.current;
    const result = controller.set(value);
    if (!result.ok) return result;
    try {
      await persist({...preferences, [name]: value});
      preferences[name] = value;
      statuses.set(name, result);
      return result;
    } catch {
      const restored = controller.set(previous);
      const error = controller.error(restored.ok
        ? '새 단축키를 저장하지 못해 이전 설정을 복원했어요.'
        : '단축키를 저장하지 못했어요. 현재 표시된 조합을 다시 확인해 주세요.');
      statuses.set(name, error);
      return error;
    }
  }
  return {
    get: name => statuses.get(name),
    set(name, value) {
      const job = queue.then(() => change(name, value));
      queue = job.catch(() => {});
      return job;
    },
    onCapture(fn) { capture = fn; },
  };
}

module.exports = {ShortcutController, createShortcuts};
