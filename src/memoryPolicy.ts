/** Personal context only. Operational instructions belong in reply settings or records. */
export type MemoryInput = string | {text: string; kind?: 'personal' | 'commitment'; topic?: string; until?: string};
export function isWorkingInstruction(text: string) {
  return /(?:으로|로)\s*(?:분류|수정|변경)|(?:분류|카테고리).*(?:원함|원해|바꿔|변경|수정|지정)|(?:답변|응답|대답).*(?:줄|문장|길이|말투|짧|간결)|(?:추가|삭제|수정|옮겨|이동|완료\s*처리)\s*(?:해|하|줘|주|해주|해 주|요청)/.test(text);
}
export function memoryInput(raw: unknown): Exclude<MemoryInput, string> | undefined {
  const value = typeof raw === 'string' ? {text:raw} : raw;
  if (!value || typeof value !== 'object' || !('text' in value) || typeof value.text !== 'string') return;
  const text = value.text.trim().slice(0,300);
  if (!text || isWorkingInstruction(text)) return;
  const v = value as Record<string,unknown>;
  const commitment = v.kind === 'commitment' || /매주|정기적으로|참여 중|참여한다|참여함/.test(text);
  const topic = typeof v.topic === 'string' ? v.topic.trim().slice(0,80) : '';
  const until = typeof v.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.until) && !Number.isNaN(Date.parse(v.until)) ? v.until : undefined;
  return {text, kind: commitment ? 'commitment' : 'personal', ...(topic ? {topic} : {}), ...(until ? {until} : {})};
}
