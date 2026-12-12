import React, {createContext, useContext} from 'react';
import {categories, categoryKey, type CategoryColors, type CategoryIcons, type Item} from '../domain';
import {iconPath} from '../lineIcons';

/** Category icons for every title in the window, without passing them through each list. */
export const CategoryIconsContext = createContext<{icons: CategoryIcons; palette: CategoryColors}>({icons: {}, palette: categories});

export function useCategoryIcon(key: string) {
  return useContext(CategoryIconsContext).icons[key];
}

/** An emoji, a built-in line icon or a drawn one, sized to the text around it. */
export function IconGlyph({icon, className = 'cat-icon'}: {icon: string; className?: string}) {
  const d = iconPath(icon);
  if (!d) return <span className={className} aria-hidden="true">{icon}</span>;
  return <svg className={className + ' is-line'} aria-hidden="true" focusable="false" width="1em" height="1em" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

export function CategoryIcon({item, categoryKey: key}: {item?: Item; categoryKey?: string}) {
  const {icons, palette} = useContext(CategoryIconsContext);
  if (item) return null; // Category colors identify tasks; icons stay in category controls.
  const icon = icons[key ?? categoryKey(undefined, palette)];
  return icon ? <IconGlyph icon={icon} /> : null;
}
