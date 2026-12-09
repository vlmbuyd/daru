import React, {useState} from 'react';
import {GUIDANCE_LIMIT, type ReplyGuidance} from '../replyGuidance';
import {useProfile} from '../useProfile';

const examples = ['결론부터 두세 문장으로 알려 줘.', '여러 일정은 시간순으로 정리해 줘.', '마감이 임박한 일을 먼저 알려 줘.'];

export function ReplySettings({compact = false}: {compact?:boolean}) {
  const {profile, ready, save} = useProfile();
  const saved = profile.replyGuidance;
  const [draft, setDraft] = useState<{text:string; original:string}>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState(false);
  const original = saved?.text ?? '';
  const value = draft?.text ?? original;
  const stale = !!draft && draft.original !== original && !busy;
  const changed = value.trim() !== original;
  const enabled = !!saved?.enabled;
  const edit = (text:string) => {
    setDraft({text, original:draft?.original ?? original});
    setNotice('');
    setRemoving(false);
  };
  async function apply(guidance?: ReplyGuidance) {
    if (busy || !ready || stale) return;
    setBusy(true);
    const ok = await save(p => ({...p, replyGuidance:guidance}));
    if (ok) { setDraft(undefined); setRemoving(false); }
    setNotice(!ok ? '저장하지 못했어요. 다시 시도해 주세요.' : !guidance ? '답변 지침을 삭제했어요.'
      : guidance.enabled ? '답변 지침을 저장했어요.' : '답변 지침을 껐어요. 내용은 그대로 남아 있어요.');
    setBusy(false);
  }
  return <section className="reply-settings" aria-labelledby="reply-title">
    <div className="setting-row">
      <div><h3 id="reply-title">답변 방식</h3>
        {!compact && <p className="muted">기본적으로 핵심부터 짧게 답하고, 여러 일정은 목록으로 정리해요.</p>}
      </div>
      <button type="button" role="switch" className={'switch' + (enabled ? ' is-on' : '')} aria-label="답변 지침 사용"
        aria-checked={enabled} disabled={!saved || !ready || busy || changed || removing}
        onClick={() => saved && void apply({...saved, enabled:!enabled})}><span /></button>
    </div>
    <form onSubmit={e => { e.preventDefault(); if (changed && value.trim() && !removing) void apply({text:value.trim(), enabled:saved?.enabled ?? true}); }}>
      <label htmlFor="reply-guidance">사용자 지정 지침</label>
      <p className="muted" id="reply-help">{compact ? '말투와 답변 순서를 정할 수 있어요.' : '원하는 말투나 답변 순서를 적어 주세요. 대화에서 “앞으로 답변은 세 줄로 요약해 줘”라고 말해도 여기에 저장돼요.'}</p>
      <textarea rows={compact ? 3 : 6} id="reply-guidance" maxLength={GUIDANCE_LIMIT} value={value} aria-describedby="reply-help"
        disabled={!ready || busy || removing} onChange={e => edit(e.target.value)} placeholder="예) 오늘 마감할 일을 먼저 알려 줘."
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
      {!compact && <div className="reply-examples" role="group" aria-label="예시 추가">
        {examples.map(example => <button type="button" key={example} className="ghost small"
          disabled={!ready || busy || removing || value.includes(example) || value.length + example.length + 1 > GUIDANCE_LIMIT}
          onClick={() => edit([value.trimEnd(), example].filter(Boolean).join('\n'))}>{example}</button>)}
      </div>}
      <div className="reply-actions">
        {removing ? <>
          <span>저장한 답변 지침을 삭제할까요?</span>
          <button type="button" className="ghost small" disabled={busy} onClick={() => setRemoving(false)}>취소</button>
          <button type="button" className="ghost small danger" disabled={busy} onClick={() => void apply()}>삭제</button>
        </> : <>
          {saved && <button type="button" className="link danger" disabled={busy || changed || stale} onClick={() => setRemoving(true)}>지침 삭제</button>}
          <small className="muted">{value.length.toLocaleString('ko-KR')} / 1,500자</small>
          {(changed || stale) && <button type="button" className="ghost small" disabled={busy}
            onClick={() => { setDraft(undefined); setNotice(''); }}>{stale ? '최신 지침 불러오기' : '취소'}</button>}
          <button type="submit" className="primary small" disabled={!ready || busy || !changed || stale || !value.trim()}>지침 저장</button>
        </>}
      </div>
    </form>
    {stale ? <p role="alert">다른 창에서 지침이 바뀌었어요. 최신 지침을 불러온 뒤 수정해 주세요.</p> : notice && <p role="status">{notice}</p>}
    <p className="muted">{compact ? '켠 지침은 대화할 때 ChatGPT나 Claude에 보내요.' : '지침을 켜면 대화할 때 선택한 ChatGPT나 Claude에 함께 보내요. 기본 다루에서는 지침을 확인하고 수정할 수 있어요. 일정 저장과 삭제 확인 방식은 바뀌지 않아요.'}</p>
  </section>;
}
