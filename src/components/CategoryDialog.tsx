import React, {useEffect, useRef} from 'react';
import type {CategoryColors, CategoryIcons, CategoryLabels, Item} from '../domain';
import {CategorySettings} from './CategorySettings';
import {Icon} from './Icon';

type Props = {
  items: Item[]; palette: CategoryColors; labels: CategoryLabels; icons: CategoryIcons; busy: boolean;
  onSave: (palette: CategoryColors, labels: CategoryLabels, icons: CategoryIcons) => void;
  onItems: (next: Item[]) => Promise<boolean>;
  onClose: () => void;
};

/** The category manager, opened from the task panel without leaving the schedule. */
export function CategoryDialog({onClose, ...props}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    if (el.showModal) el.showModal(); else el.open = true;
    return () => el.close?.();
  }, []);
  return <dialog ref={dialog} className="category-dialog birthdays" aria-labelledby="category-dialog-title" aria-modal="true"
    onClick={e => {
      if (e.target !== e.currentTarget) return;
      const box = e.currentTarget.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX >= box.right || e.clientY < box.top || e.clientY >= box.bottom) onClose();
    }}
    onCancel={e => { e.preventDefault(); onClose(); }}>
    <header><h2 id="category-dialog-title">분류 관리</h2>
      <button type="button" className="icon-button" onClick={onClose} aria-label="분류 관리 닫기"><Icon name="close" size={16} /></button></header>
    <CategorySettings {...props} heading={false} />
  </dialog>;
}
