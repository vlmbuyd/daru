import React from 'react';
import type {LoginProvider, LoginStatus} from '../cloud/providers';

export function CloudLogin({providers, status, busy, onLogin, onRetry, welcome = false}: {
  providers: LoginProvider[]; status: LoginStatus; busy: boolean;
  onLogin: (provider: LoginProvider) => void; onRetry: () => void; welcome?: boolean;
}) {
  return <>
    <button className="login-google" disabled={busy || !providers.includes('google')} onClick={() => onLogin('google')}>
      {welcome && <b aria-hidden="true">G</b>} Google로 {welcome ? '시작하기' : '로그인'}
    </button>
    <button className="login-kakao" disabled={busy || !providers.includes('kakao')} onClick={() => onLogin('kakao')}>
      {welcome && <b aria-hidden="true">●</b>} 카카오로 {welcome ? '시작하기' : '로그인'}
    </button>
    {status === 'checking' && <p className="plop-login-note" role="status">로그인 연결을 확인하고 있어요.</p>}
    {status === 'unavailable' && <p className="plop-login-note" role="status">로그인 연결을 확인하지 못했어요. <button className="plop-text-button" onClick={onRetry}>다시 확인</button></p>}
    {(status === 'unconfigured' || status === 'ready' && providers.length === 0) && <p className="plop-login-note">로그인 연결을 준비 중이에요. 지금 기록은 이 기기에 저장돼요.</p>}
    {status === 'ready' && providers.length === 1 && <p className="plop-login-note">{providers[0] === 'google' ? '카카오' : 'Google'} 로그인은 준비 중이에요.</p>}
  </>;
}
