import {usePersona} from '../persona';
import React, {useLayoutEffect, useRef, useState} from 'react';
import type {UpdateStatus} from '../storage';
import type {RailPage} from '../prefs';
import {Icon, type IconName} from './Icon';
import {Mascot} from './Mascot';

const pages: Record<RailPage, {label: string; icon: IconName}> = {
  calendar: {label: '내 할 일', icon: 'calendar'},
  chat: {label: '플롭', icon: 'chat'},
  stats: {label: '통계', icon: 'stats'},
  routines: {label: '루틴', icon: 'clock'},
  settings: {label: '설정', icon: 'settings'},
};

type Props = {
  section: RailPage;
  order: RailPage[];
  onChoose: (page: RailPage) => void;
  onReorder: (order: RailPage[]) => void;
  updateReady: string;
  onInstall: () => void;
  updateStatus?: UpdateStatus;
  onCheck?: () => void;
};

export function NavigationRail({section, order, onChoose, onReorder, updateReady, updateStatus, onCheck, onInstall}: Props) {
  const persona = usePersona();
  const rail = useRef<HTMLElement>(null);
  const source = useRef<RailPage | null>(null);
  const focusAfterMove = useRef<RailPage | null>(null);
  const [gap, setGap] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const settingsAtBottom = order.at(-1) === 'settings';
  const buttonFor = (id: RailPage) => rail.current?.querySelector<HTMLButtonElement>(`[data-rail-id="${id}"]`);

  useLayoutEffect(() => {
    if (focusAfterMove.current) buttonFor(focusAfterMove.current)?.focus();
    focusAfterMove.current = null;
  }, [order]);

  function move(id: RailPage, to: number) {
    if (to < 0 || to >= order.length || order[to] === id) return;
    const next = order.filter(key => key !== id);
    next.splice(to, 0, id);
    focusAfterMove.current = id;
    onReorder(next);
    setAnnouncement(`${pages[id].label} 메뉴의 순서를 ${to + 1}번째로 바꿨어요.`);
  }

  function keys(e: React.KeyboardEvent, id: RailPage) {
    if (e.isDefaultPrevented() || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const index = order.indexOf(id);
    const delta = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!delta && (e.altKey || (e.key !== 'Home' && e.key !== 'End'))) return;
    e.preventDefault();
    if (e.altKey) move(id, index + delta);
    else {
      const to = delta ? (index + delta + order.length) % order.length : e.key === 'Home' ? 0 : order.length - 1;
      buttonFor(order[to])?.focus();
    }
  }

  function clearDrag() {
    source.current = null;
    setGap(null);
  }

  // Hit-test the original rows, including the space before a bottom-pinned Settings button.
  // The order stays fixed during the drag and is committed exactly once on drop.
  function insertion(e: React.DragEvent<HTMLElement>) {
    if (!source.current || (e.target as Element).closest('.rail-update')) return null;
    const from = order.indexOf(source.current);
    const target = (e.target as Element).closest<HTMLElement>('[data-rail-id]');
    for (const [i, id] of order.entries()) {
      const button = buttonFor(id);
      if (!button) continue;
      const rect = button.getBoundingClientRect();
      if (!rect.height || !Number.isFinite(e.clientY)) {
        if (button === target) return i + Number(i > from);
        continue;
      }
      const center = rect.top + rect.height / 2;
      if (e.clientY < center || (e.clientY === center && from > i)) return i;
    }
    return order.length;
  }

  const phase = updateStatus?.phase ?? (updateReady ? 'ready' : 'disabled');
  const updating = ['checking', 'downloading', 'installing'].includes(phase);
  const updateLabel = phase === 'installing' ? '설치 중' : phase === 'checking' ? '확인 중' : phase === 'downloading' ? '받는 중' : phase === 'current' ? '최신 버전' : '업데이트';
  const updateTitle = phase === 'installing' ? '업데이트를 설치하고 다시 여는 중이에요' : updateReady ? `새 버전 ${updateReady} 설치하고 다시 열기`
    : phase === 'checking' ? '새 버전 확인 중' : phase === 'downloading' ? '새 버전을 내려받는 중' : phase === 'error' ? '업데이트 다시 확인' : '업데이트 확인';
  const update = phase !== 'disabled' && (
    <button type="button" key="update" className="rail-update" data-phase={phase} aria-label={updateTitle}
      title={updateTitle} disabled={updating} aria-busy={updating || undefined} onClick={updateReady ? onInstall : onCheck}>
      <span className="rail-update-icon"><Icon name="update" />{phase === 'ready' && <i aria-hidden="true" />}</span><span>{updateLabel}</span>
    </button>
  );

  const buttons = order.map((id, index) => {
    const {icon} = pages[id];
    const label = id === 'chat' ? persona.name : pages[id].label;
    const bottom = settingsAtBottom && id === 'settings';
    const after = gap === order.length || (settingsAtBottom && gap === order.length - 1);
    const edge = gap === index + Number(after) ? (after ? 'after' : 'before') : undefined;
    return <button type="button" key={id} className={bottom ? 'rail-bottom' + (update ? ' after-update' : '') : undefined}
      aria-label={label} aria-current={section === id ? 'page' : undefined} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      aria-description={`${order.length}개 중 ${index + 1}번째. Alt와 위아래 방향키로 순서를 바꿀 수 있어요.`}
      title={`${label} · 드래그하거나 Option(Alt) + ↑↓로 순서 바꾸기`} data-rail-id={id} data-drop-edge={edge}
      draggable onDragStart={e => {
        source.current = id;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('application/x-daru-page', id);
        }
      }} onDragEnd={clearDrag} onKeyDown={e => keys(e, id)} onClick={() => onChoose(id)}>
      {id === 'chat' ? <Mascot size={19} /> : <Icon name={icon} />}<span>{label}</span>
    </button>;
  });
  if (update) buttons.splice(settingsAtBottom ? buttons.length - 1 : buttons.length, 0, update);

  return <nav className="rail" aria-label="주요 메뉴" ref={rail}
    onDragOver={e => {
      const position = insertion(e);
      if (position === null) { setGap(null); return; }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const from = order.indexOf(source.current!);
      setGap(position === from || position === from + 1 ? null : position);
    }}
    onDragLeave={e => {
      if (!(e.relatedTarget instanceof HTMLElement) || !e.currentTarget.contains(e.relatedTarget)) setGap(null);
    }}
    onDrop={e => {
      const id = source.current;
      const position = insertion(e);
      clearDrag();
      if (!id || position === null) return;
      e.preventDefault();
      move(id, position - Number(order.indexOf(id) < position));
    }}>
    {buttons}
    <button type="button" className="rail-account" aria-label="나의 plop" title="나의 plop" onClick={()=>window.dispatchEvent(new Event('plop-account'))}><Icon name="user"/><span>나의 plop</span></button>
    <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
  </nav>;
}
