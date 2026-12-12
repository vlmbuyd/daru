// Speech revises words within a window, then rolls forward after a pause.
// Offsets are UTF-16 in both SFTranscriptionSegment and JS string.slice.
function createTranscript() {
  let committed = '', prefix = '', previous;
  const value = () => [committed, prefix, previous?.text].filter(Boolean).join(' ');

  function update({text, sequence = 0, segments = [], complete, type}, at = Date.now()) {
    text = text?.trimEnd();
    if (!text?.trim() || (previous && sequence < previous.sequence)) return value();
    if (previous) {
      const old = previous.text;
      // A final callback is terminal for this request. Noise can replay its result.
      if (sequence === previous.sequence && previous.final) return value();
      // Timestamp revisions alone are not new speech (for example after a sneeze).
      if (sequence === previous.sequence && text === old) {
        previous = {...previous, at, complete, final: type === 'final'};
        return value();
      }
      const start = segments[0]?.start;
      const last = previous.segments.at(-1);
      const fresh = sequence !== previous.sequence;
      if (fresh) {
        committed = value();
        prefix = '';
      } else if (prefix && text.startsWith(prefix) && text.includes(old)) {
        // A final result can expand back to include the entire request.
        prefix = '';
      } else if (text.startsWith(old)) {
        // Some recognizers shift timestamps while returning cumulative text.
      } else if (last && start >= last.end - 0.04 && start > previous.segments[0].start + 0.1) {
        prefix = [prefix, old].filter(Boolean).join(' ');
      } else if (!text.startsWith(old)) {
        if (last && start > previous.segments[0].start + 0.1) {
          // A sliding window may include the tail of the previous utterance.
          const overlap = previous.segments.find(s => s.end > start + 0.04);
          if (overlap?.offset > 0) {
            const before = old.slice(0, overlap.offset).trim();
            if (before && !text.startsWith(before)) prefix = [prefix, before].filter(Boolean).join(' ');
          }
        } else if ((previous.complete || (at - previous.at > 1200 && text.length < old.length))
          && !old.startsWith(text) && !text.startsWith(old.slice(0, 3))) {
          // Some on-device recognizers reset timestamps after finalizing a phrase.
          prefix = [prefix, old].filter(Boolean).join(' ');
        }
      }
    }
    previous = {text, sequence, segments, complete, at, final: type === 'final'};
    return value();
  }
  return {update, value};
}

function coversRecording(live, polished) {
  const words = text => text.replace(/[^\p{L}\p{N}]/gu, '');
  const before = words(live), after = words(polished);
  if (!after) return false;
  if (before.length < 10) return !before.endsWith(after) || before === after;
  if (after.length < before.length * 0.7 || (after.length < before.length && before.endsWith(after))) return false;
  // A missing first phrase can be small relative to a long recording.
  const head = before.slice(0, 12);
  return Array.from({length: head.length - 1}, (_, i) => head.slice(i, i + 2))
    .some(pair => after.slice(0, 20).includes(pair));
}

module.exports = {createTranscript, coversRecording};
