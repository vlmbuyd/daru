import {createPortal} from 'react-dom';
import {useFloatingMenu} from '../useFloatingMenu';
import React, {useEffect, useId, useRef, useState} from 'react';
import type {Option} from '../agent';
import {optionKey, type ModelGroup} from '../modelChoice';
import {Icon} from './Icon';

type Props = {
  groups: ModelGroup[];
  value: Option;
  onChange: (o: Option) => void;
  label?: string;
  /** Where the menu opens: under the button (chat header) or under it, left aligned (settings). */
  align?: 'left' | 'right';
  compact?: boolean;
  disabled?: boolean;
};

const mark: Record<ModelGroup['id'], string> = {local: 'local', claude: 'claude', chatgpt: 'chatgpt', cloud:'local'};

/** A glass dropdown of models grouped by provider, used in the chat and in settings. */
export function ModelPicker({groups, value, onChange, label = '대화 모델', align = 'left', compact, disabled}: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuStyle = useFloatingMenu(open, button, menuRef, align);
  const listId = useId();
  const all = groups.flatMap(g => g.options);
  const selected = all.findIndex(o => optionKey(o) === optionKey(value));

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, selected));
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({block: 'nearest'});
  }, [active, open]);

  const pick = (o: Option,keyboard=false) => { onChange(o); setOpen(false); if(keyboard)button.current?.focus({preventScroll:true}); };

  function onKey(e: React.KeyboardEvent) {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); setOpen(true); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(all.length - 1, i + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(0, i - 1)); }
    if ((e.key === 'Enter' || e.key === ' ') && all[active]) { e.preventDefault(); pick(all[active],true); }
    if (e.key === 'Tab') setOpen(false);
  }

  let index = -1;
  return (
    <div className={`mp${compact ? ' is-compact' : ''}${open ? ' is-open' : ''}`} ref={wrap} onKeyDown={onKey}>
      <button type="button" ref={button} className="mp-button" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-label={`${label}: ${value.label}`} disabled={disabled} onClick={() => setOpen(x => !x)}>
        <span className={`mp-dot is-${value.provider}`} aria-hidden="true" />
        <span className="mp-value">{value.label}</span>
        <svg className="mp-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 3.8 5 6.3l2.5-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && createPortal(
        <div ref={menuRef} tabIndex={-1} style={menuStyle} className={`mp-menu align-${align}`} role="listbox" id={listId} aria-label={label}
          aria-activedescendant={all[active] ? `${listId}-${active}` : undefined}>
          {groups.map(g => (
            <div className="mp-group" key={g.id} role="group" aria-label={g.label}>
              <div className="mp-group-label"><span className={`mp-dot is-${mark[g.id]}`} aria-hidden="true" />{g.label}</div>
              {g.options.map(o => {
                index += 1;
                const i = index;
                const isOn = optionKey(o) === optionKey(value);
                return (
                  <div key={optionKey(o)} id={`${listId}-${i}`} data-index={i} role="option" aria-selected={isOn}
                    className={`mp-option${i === active ? ' is-active' : ''}${isOn ? ' is-on' : ''}`}
                    onPointerEnter={() => setActive(i)} onClick={() => pick(o)}>
                    <span>{o.provider === 'local' ? '플롭 기본 (이 Mac에서 처리)' : o.label}</span>
                    {isOn && <Icon name="check" size={14} />}
                  </div>
                );
              })}
              {!g.options.length && g.note && <div className="mp-note">{g.note}</div>}
            </div>
          ))}
        </div>, document.body
      )}
    </div>
  );
}
