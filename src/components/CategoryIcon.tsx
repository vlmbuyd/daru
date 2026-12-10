import React, {createContext, useContext} from 'react';
import {categories, categoryKey, type CategoryColors, type CategoryIcons, type Item} from '../domain';

/** Category icons for every title in the window, without passing them through each list. */
export const CategoryIconsContext = createContext<{icons: CategoryIcons; palette: CategoryColors}>({icons: {}, palette: categories});

export function useCategoryIcon(key: string) {
  return useContext(CategoryIconsContext).icons[key];
}

export function CategoryIcon({item, categoryKey: key}: {item?: Item; categoryKey?: string}) {
  const {icons, palette} = useContext(CategoryIconsContext);
  const icon = icons[key ?? categoryKey(item?.category, palette)];
  return icon ? <span className="cat-icon" aria-hidden="true">{icon}</span> : null;
}
