import {memo, type ReactNode} from 'react';

// Model output is untrusted. Only create known React elements with text children.
const clock = /(?<![\d:])(?:(?:오전|오후) ?)?(?:(?:[01]?\d|2[0-3]):[0-5]\d|24:00|(?:[01]?\d|2[0-4])시(?!간)(?: ?[0-5]?\d분| ?반)?)(?![\d:])/g;
function times(text: string) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const m of text.matchAll(clock)) {
    parts.push(text.slice(start, m.index), <span className="reply-clock" key={m.index}>{m[0]}</span>);
    start = m.index + m[0].length;
  }
  return start ? [...parts, text.slice(start)] : text;
}

function inline(text: string) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const m of text.matchAll(/`([^`\n]+)`|\*\*([^*\n]+)\*\*/g)) {
    parts.push(times(text.slice(start, m.index)), m[1] !== undefined
      ? <code key={m.index}>{m[1]}</code>
      : <strong key={m.index}>{times(m[2])}</strong>);
    start = m.index + m[0].length;
  }
  return [...parts, times(text.slice(start))];
}

const bullet = /^\s*(?:[-*·•]|(\d{1,3})[.)])\s+(.+)$/;
const fence = /^\s*```[^`]*$/;

export const ChatReply = memo(function ChatReply({text}: {text: string}) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const first = i;
    if (!lines[i].trim()) { i++; continue; }
    if (fence.test(lines[i])) {
      const start = ++i;
      while (i < lines.length && lines[i].trim() !== '```') i++;
      blocks.push(<pre key={first}><code>{lines.slice(start, i).join('\n')}</code></pre>);
      i++;
      continue;
    }
    let match = lines[i].match(bullet);
    if (match) {
      const ordered = !!match[1];
      const items: ReactNode[] = [];
      while (match && !!match[1] === ordered) {
        items.push(<li key={i} value={ordered ? Number(match[1]) : undefined}>{inline(match[2])}</li>);
        match = lines[++i]?.match(bullet);
      }
      blocks.push(ordered ? <ol key={first}>{items}</ol> : <ul key={first}>{items}</ul>);
      continue;
    }
    i++;
    while (i < lines.length && lines[i].trim() && !fence.test(lines[i]) && !bullet.test(lines[i])) i++;
    blocks.push(<p key={first}>{inline(lines.slice(first, i).join('\n'))}</p>);
  }
  return <div className="msg-text chat-reply">{blocks}</div>;
});
