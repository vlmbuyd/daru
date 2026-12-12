import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {JSDOM} from 'jsdom';
import {readLoginProviders} from '../src/cloud/providers';
import {CloudLogin} from '../src/components/CloudLogin';

test('provider availability requires an explicit true value from Auth settings', async () => {
  const request = (async (url, init) => {
    assert.equal(url, 'https://sample.supabase.co/auth/v1/settings');
    assert.equal(new Headers(init?.headers).get('apikey'), 'public-key');
    assert.equal(new Headers(init?.headers).get('Authorization'), null);
    assert.equal(init?.cache, 'no-store');
    return Response.json({external: {google: true, kakao: false, github: true}});
  }) as typeof fetch;
  assert.deepEqual(await readLoginProviders('https://sample.supabase.co', 'public-key', request), ['google']);
  assert.deepEqual(await readLoginProviders('https://sample.supabase.co', 'public-key', async () => Response.json({external: {google: 'true', kakao: true}})), ['kakao']);
  assert.deepEqual(await readLoginProviders('https://sample.supabase.co', 'public-key', async () => Response.json({external: {}})), []);
});

test('failed, malformed or untrusted provider settings never enable login', async () => {
  for (const response of [new Response('', {status: 503}), Response.json({}), Response.json({external: []}), new Response('invalid')]) {
    assert.equal(await readLoginProviders('https://sample.supabase.co', 'public-key', async () => response), null);
  }
  assert.equal(await readLoginProviders('https://sample.supabase.co', 'public-key', async () => {throw Error('offline');}), null);
  let calls = 0;
  const request = (async () => {calls++;return Response.json({external: {google: true}});}) as typeof fetch;
  assert.equal(await readLoginProviders('https://attacker.test', 'public-key', request), null);
  assert.equal(await readLoginProviders('https://sample.supabase.co', '', request), null);
  assert.equal(calls, 0);
});

test('login controls enable only available providers and allow retry without affecting local records', async () => {
  const dom = new JSDOM('', {url: 'https://plop.test'});
  Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement});
  const {render, fireEvent, cleanup} = await import('@testing-library/react');
  let provider = '', retries = 0;
  dom.window.localStorage.setItem('daru.preview.records.v1', 'existing-records');
  const props = {providers: [] as ('google'|'kakao')[], status: 'ready' as const, busy: false, onLogin: (p:string) => {provider=p;}, onRetry: () => {retries++;}};
  const ui = render(React.createElement(CloudLogin, props));
  assert.equal((ui.getByRole('button', {name:'Google로 로그인'}) as HTMLButtonElement).disabled, true);
  fireEvent.click(ui.getByRole('button', {name:'Google로 로그인'}));assert.equal(provider, '');
  ui.rerender(React.createElement(CloudLogin, {...props, providers:['google']}));
  fireEvent.click(ui.getByRole('button', {name:'Google로 로그인'}));assert.equal(provider, 'google');
  assert.equal((ui.getByRole('button', {name:'카카오로 로그인'}) as HTMLButtonElement).disabled, true);
  ui.rerender(React.createElement(CloudLogin, {...props, status:'unavailable'}));
  fireEvent.click(ui.getByRole('button', {name:'다시 확인'}));assert.equal(retries, 1);
  assert.equal(dom.window.localStorage.getItem('daru.preview.records.v1'), 'existing-records');
  cleanup();dom.window.close();
});
