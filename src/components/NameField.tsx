import React, {useState} from 'react';
import {useProfile} from '../useProfile';
import {displayName} from '../profile';
import {Mascot} from './Mascot';

export function NameField({welcome = false}: {welcome?: boolean}) {
  const {profile, save, ready} = useProfile();
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const name = draft ?? profile.name ?? '';
  async function submit(value: string) {
    if (!ready || busy) return;
    setBusy(true);
    const ok = await save(p => ({...p, name: value.trim()}));
    setBusy(false);
    if (ok) setDraft(undefined);
    setMessage(ok ? '이름을 저장했어요.' : '이름을 저장하지 못했어요. 다시 시도해 주세요.');
  }
  return <form className={'name-field' + (welcome ? ' welcome-name' : '')}
    onSubmit={e => { e.preventDefault(); void submit(name); }}>
    {welcome && <Mascot size={34} mood="happy" />}
    <div>
      <strong>{welcome ? '어떻게 불러 드릴까요?' : '채팅에서 부를 이름'}</strong>
      <small>{name.trim() ? displayName(name.trim()) + '오늘 일정을 확인해 볼까요?' : '이름이나 별명을 입력해 주세요.'}</small>
    </div>
    <input type="text" aria-label="채팅에서 부를 이름" maxLength={30} value={name} placeholder="이름 또는 별명"
      disabled={busy || !ready} onChange={e => { setDraft(e.target.value); setMessage(''); }} />
    <button type="submit" className="primary small" disabled={!ready || busy || (welcome ? !name.trim() : name.trim() === (profile.name ?? ''))}>이름 저장</button>
    {welcome && <button type="button" className="ghost small" onClick={() => void submit('')} disabled={!ready || busy}>건너뛰기</button>}
    {message && <small role="status">{message}</small>}
  </form>;
}
