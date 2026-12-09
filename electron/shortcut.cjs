// One global shortcut. Space works with one modifier (⌥ Space); letters and digits need two.
const VALID = /^(?:(?:CommandOrControl|Command|Control|Alt|Shift|Super)\+)+(?:[A-Z0-9]|Space)$/;
const modifierCount = value => value.split('+').length - 1;

class ShortcutController {
  constructor(native, open) { this.native = native; this.open = open; this.current = ''; this.message = '해제됨'; }
  set(value) {
    const bad = typeof value !== 'string' || value.length > 100
      || (value && (!VALID.test(value) || modifierCount(value) < (value.endsWith('+Space') ? 1 : 2)));
    if (bad) return {accelerator: this.current, ok: false, message: '수정키와 Space, 또는 수정키 2개 이상과 영문자·숫자 하나를 조합해 주세요.'};
    if (value === this.current) return this.status();
    if (value) {
      let ok = false;
      try { ok = this.native.register(value, this.open); } catch {}
      if (!ok) return {accelerator: this.current, ok: false, message: '등록하지 못했어요. 다른 앱이 쓰는 조합일 수 있어요. 기존 설정을 유지했어요.'};
    }
    if (this.current) this.native.unregister(this.current);
    this.current = value;
    this.message = value ? '어느 앱에서든 동작해요.' : '해제됨';
    return this.status();
  }
  status() { return {accelerator: this.current, ok: true, message: this.message}; }
}

module.exports = {ShortcutController};
