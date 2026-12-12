import {loadChoice} from './agent';
import {readCategoryOps} from './categoryOps';
import {isCategoryIcon, today} from './domain';
import {isKnownIcon} from './lineIcons';

/** Asks the connected ChatGPT or Claude to draw one line icon for a category name. Nothing is saved here. */
export async function drawIcon(name: string): Promise<{icon: string} | {error: string}> {
  const desktop = typeof window === 'undefined' ? undefined : window.daru;
  const choice = loadChoice();
  if (!desktop || (choice.provider === 'local' || choice.provider === 'cloud')) return {error: '대화 모델을 ChatGPT나 Claude로 바꾸면 새 아이콘을 그릴 수 있어요.'};
  const request = `‘${name}’ 분류에 쓸 새 선 아이콘을 그려 줘. 일정과 분류는 바꾸지 말고 categories에 {"op":"update","name":${JSON.stringify(name)},"icon":"svg:..."} 하나만 담아 줘.`;
  try {
    const reply = await desktop.askAgent(choice.provider, [{role: 'user', content: JSON.stringify({request, now: today(), records: [], category_options: [name]})}], choice.model, crypto.randomUUID());
    const icon = readCategoryOps(reply)?.find(op => typeof op?.icon === 'string' && op.icon)?.icon;
    if (icon && isCategoryIcon(icon) && isKnownIcon(icon)) return {icon};
  } catch (error) { return {error: (error as Error).message || '아이콘을 그리지 못했어요.'}; }
  return {error: '아이콘을 그리지 못했어요. 다시 시도하거나 기본 아이콘에서 골라 주세요.'};
}
