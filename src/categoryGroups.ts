import {categories, type CategoryColors, type CategoryLabels, type Item} from './domain';
export const groupPalette: CategoryColors = {공부: categories.공부, 프로젝트: categories.프로젝트, '개인 약속': categories['개인 약속'], '생활·식사': categories['생활·식사'], 미분류: categories.미분류};
export const groupLabels: CategoryLabels = {공부:'학습·성장', 프로젝트:'일·프로젝트', '개인 약속':'약속·이벤트', '생활·식사':'일상·휴식', 미분류:'미분류'};
export const groupIcons = {공부:'line:book', 프로젝트:'line:project', '개인 약속':'line:calendar', '생활·식사':'line:home'};
/** Group a legacy category; unrecognized custom categories remain unassigned, never guessed from a color. */
export function broadCategory(item: Pick<Item, 'title' | 'category'>, labels: CategoryLabels = {}) {
  const title = item.title, key = item.category || '미분류', label = labels[key] || key;
  if (/수료(?:식)?|졸업(?:식)?|디프리|회식|결혼식|돌잔치|생일|기념일|커피챗|여행/.test(title)) return '개인 약속';
  if (/스터디|학습|공부/.test(title)) return '공부';
  if (/영화|휴식|게임|취침|식사/.test(title)) return '생활·식사';
  if (/포트폴리오|이력서|채용|지원서|구현|배포|검수|편집|업로드/.test(title)) return '프로젝트';
  if (key === '취업' || key === '회의') return '프로젝트';
  if (Object.hasOwn(groupPalette, key)) return key;
  if (/학습|공부|독서|성장/.test(label)) return '공부';
  if (/일상|생활|휴식|영화|취미|운동/.test(label)) return '생활·식사';
  if (/이벤트|약속|행사|여행|기념/.test(label)) return '개인 약속';
  if (/일|업무|프로젝트|취업|개발/.test(label)) return '프로젝트';
  return '미분류';
}
export function regroup(items: Item[], labels: CategoryLabels) {
  const stamp = new Date().toISOString();
  return items.map(x => {
    if (x.google?.readOnly) return x;
    const category = broadCategory(x, labels);
    // A recorded ceremony is an event; preparation and submissions keep their deadline.
    const ceremony = /(?:수료|졸업)(?:식)?$/.test(x.title.trim());
    if (x.category === category && !ceremony) return x;
    return {...x, category, color: undefined, ...(ceremony ? {kind: 'event' as const, deadline:false, dueTime:undefined, monthly:true} : {}), updatedAt:stamp};
  });
}
