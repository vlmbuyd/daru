import {createPortal} from 'react-dom';
import {useFloatingMenu} from '../useFloatingMenu';
import React, {useEffect, useId, useRef, useState} from 'react';
import {Icon} from './Icon';

type Option = {value: string; label: React.ReactNode; disabled?: boolean};

type Props = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> & {
  value?: string | number;
  /** Same shape as a native select's change, so call sites read `e.target.value`. */
  onChange?: (e: {target: {value: string}}) => void;
  align?: 'left' | 'right';
};

function text(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  if (React.isValidElement<{children?: React.ReactNode}>(node)) return text(node.props.children);
  return '';
}

function optionsOf(children: React.ReactNode): Option[] {
  return React.Children.toArray(children).flatMap(child => {
    if (!React.isValidElement<{value?: string | number; children?: React.ReactNode; disabled?: boolean}>(child)) return [];
    if (child.type === React.Fragment) return optionsOf(child.props.children);
    const label = child.props.children;
    return [{value: String(child.props.value ?? text(label)), label, disabled: child.props.disabled}];
  });
}

/**
 * The app's dropdown: a glass menu that matches the rest of 플롭 instead of the
 * system popup. A hidden native select keeps the value for forms, labels and tests.
 */
export function Select({value, onChange, children, className = '', title, disabled, align = 'left', 'aria-label': label, ...rest}: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuStyle = useFloatingMenu(open, button, menuRef, align);
  const listId = useId();
  const options = optionsOf(children);
  const current = String(value ?? '');
  const selected = Math.max(0, options.findIndex(o => o.value === current));
  const shown = options[selected];

  useEffect(() => {
    if (!open) return;
    setActive(selected);
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) setOpen(false); };
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', away);
    window.addEventListener('blur', close);
    return () => { document.removeEventListener('pointerdown', away); window.removeEventListener('blur', close); };
  }, [open]);

  // Scroll only the menu. scrollIntoView would also scroll clipped page containers and shift the schedule.
  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const row = menu?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!menu || !row) return;
    if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > menu.scrollTop + menu.clientHeight) menu.scrollTop = row.offsetTop + row.offsetHeight - menu.clientHeight;
  }, [active, open]);

  const pick = (o: Option, keyboard=false) => {
    if (o.disabled) return;
    setOpen(false);
    if(keyboard) button.current?.focus({preventScroll:true}); else button.current?.blur();
    if (o.value !== current) onChange?.({target: {value: o.value}});
  };

  const step = (from: number, by: number) => {
    for (let i = from + by; i >= 0 && i < options.length; i += by) if (!options[i].disabled) return i;
    return from;
  };

  function onKey(e: React.KeyboardEvent) {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); setOpen(true); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => step(i, 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => step(i, -1)); }
    if ((e.key === 'Enter' || e.key === ' ') && options[active]) { e.preventDefault(); pick(options[active],true); }
    if (e.key === 'Tab') setOpen(false);
  }

  return (
    <div className={`sel${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''} ${className}`} ref={wrap} onKeyDown={onKey}>
      <select {...rest} className="sel-native" aria-label={label} value={current} disabled={disabled} tabIndex={-1} aria-hidden="true"
        onFocus={() => button.current?.focus()} onChange={e => onChange?.({target: {value: e.target.value}})}>
        {children}
      </select>
      <button type="button" ref={button} className="sel-button" title={title} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-label={label ? `${label}: ${text(shown?.label)}` : undefined} onClick={() => setOpen(x => !x)}>
        <span className="sel-value">{shown?.label}</span>
        <svg className="sel-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 3.8 5 6.3l2.5-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && createPortal(
        <div ref={menuRef} tabIndex={-1} style={menuStyle} className={`sel-menu align-${align}`} role="listbox" id={listId} aria-label={label}
          aria-activedescendant={`${listId}-${active}`}>
          {options.map((o, i) => (
            <div key={o.value} id={`${listId}-${i}`} data-index={i} role="option" aria-selected={o.value === current} aria-disabled={o.disabled || undefined}
              className={`sel-option${i === active ? ' is-active' : ''}${o.value === current ? ' is-on' : ''}${o.disabled ? ' is-disabled' : ''}`}
              onPointerEnter={() => !o.disabled && setActive(i)} onClick={() => pick(o)}>
              <span>{o.label}</span>
              {o.value === current && <Icon name="check" size={14} />}
            </div>
          ))}
        </div>, document.body
      )}
    </div>
  );
}
