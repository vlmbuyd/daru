/** Response preferences are data for the current turn. They cannot edit records or agent rules. */
export type ReplyGuidance = {text: string; enabled: boolean};
export const GUIDANCE_LIMIT = 1500;
export function cleanGuidance(value: unknown): ReplyGuidance | undefined {
  if (!value || typeof value !== 'object') return;
  const {text, enabled} = value as Partial<ReplyGuidance>;
  if (typeof text !== 'string' || !text.trim() || text.trim().length > GUIDANCE_LIMIT || typeof enabled !== 'boolean') return;
  return {text: text.trim(), enabled};
}

type GuidanceReply = {text: string; guidance?: ReplyGuidance | null};
const none = '저장한 답변 지침이 없어요.';
const help = '원하는 답변 방식을 구체적으로 알려 주세요. 예를 들어 “앞으로 답변은 세 줄로 요약해 줘”처럼요.';
const setting = /^(?:(?:내|현재|저장한|저장된|설정한)\s*)?(?:플롭\s*)?(?:(?:답변|대답|대화|응답|사용자\s*지정|맞춤)\s*지침|플롭\s*지침|내\s*지침)(?:을|를|은|는|이|가|에)?\s*/;
const future = /^(?:(?:다루야?|플롭(?:아|야)?|[가-힣A-Za-z0-9]{1,16}[아야])[, ]*)?(?:앞으로(?:는|도)?|이제부터(?:는)?|다음부터(?:는)?|항상|매번)\s*[,，]?\s*/;
const style = /^(?:답변|대답|응답)|답(?:변)?해\s*(?:줘|주세요)|답변할\s*때|말투|존댓말|반말|해요체|문체|이모지|이모티콘|말해\s*(?:줘|주세요)|요약해\s*(?:줘|주세요)|표로\s*정리해\s*줘/;
const ask = /(?:줘요?|주세요|주면\s*좋겠어(?:요)?|해요?|하기|써|말아\s*줘|부탁해요?|부탁드려요|하지\s*마(?:세요)?|대로|으로|로|만)$/;

/** Intercept explicit settings requests before any model, calendar parser or deletion command. */
export function guidanceRequest(input: string, current?: ReplyGuidance): GuidanceReply | undefined {
  const raw = input.trim().replace(/[.!。！]+$/, '').trim();
  const name = raw.match(setting);
  let body: string, replace = false;
  if (name) {
    const rest = raw.slice(name[0].length).trim();
    const command = rest.replace(/\s+/g, '').replace(/[?？]$/, '');
    if (!command || /^(?:확인|조회|목록|뭐|어떻게|보여|읽어|알려|기억하고|어떤)/.test(command)) {
      return {text: current ? `답변 지침을 ${current.enabled ? '사용 중이에요' : '꺼 두었어요'}.\n${current.text}\n\n설정 → 플롭에서 수정할 수 있어요.` : none};
    }
    if (/^(?:모두|전부|다)?(?:삭제|초기화|지워|없애)(?:해)?(?:줘요?|주세요)?$/.test(command))
      return current ? {text: '저장한 답변 지침을 삭제했어요.', guidance: null} : {text: none};
    const off = /^(?:잠시|잠깐)?(?:해제|중지|비활성화|끄기|꺼|사용하지마|적용하지마)(?:해)?(?:줘요?|주세요)?$/.test(command);
    if (off || /^(?:다시)?(?:사용|적용|활성화|켜기|켜)(?:해)?(?:줘요?|주세요)?$/.test(command)) {
      if (!current) return {text:none};
      return {text: off ? '답변 지침을 껐어요. 내용은 설정 → 플롭에 남아 있어요.' : '답변 지침을 켰어요.',
        guidance: {...current, enabled:!off}};
    }
    const explicit = rest.match(/^(추가|수정|변경|교체|저장)?\s*[:：]\s*(.+)$/s);
    const change = rest.match(/^(.+?)(?:으?로)?\s*(바꿔|바꾸어|수정해|변경해|교체해|추가해|저장해)\s*(?:줘요?|주세요)$/s);
    if (!explicit && !change) return {text: help};
    body = (explicit?.[2] ?? change![1]).trim();
    replace = !/추가/.test(explicit?.[1] ?? change?.[2] ?? '');
  } else {
    const prefix = raw.match(future);
    if (!prefix) return;
    body = raw.slice(prefix[0].length).trim();
    if (!style.test(body) || /(?:일정|할\s*일|루틴)\s*(?:추가|등록|수정|삭제|취소)(?:해)?\s*(?:줘요?|주세요)?$/.test(body)) return;
    const example = body.match(/^(?:답변|대답|응답)(?:은|는|을|를)?\s*(?:이렇게\s*해\s*줘)?\s*[:：]\s*(.+)$/s);
    if (example) body = example[1].trim();
    else if (!ask.test(body) || /^(?:답변|대답|응답)(?:은|는|을|를)?\s*(?:이렇게|그렇게|저렇게)?\s*해\s*(?:줘요?|주세요)$/.test(body)) return {text: help};
  }
  if (!body) return {text: help};
  const lines = current?.text.split('\n') ?? [];
  const text = replace || !current ? body : lines.includes(body) ? current.text : current.text + '\n' + body;
  if (text.length > GUIDANCE_LIMIT) return {text: '답변 지침은 1,500자까지 저장할 수 있어요. 설정 → 플롭에서 내용을 줄여 주세요.'};
  return {text: `답변 지침을 저장했어요.\n${body}\n\n설정 → 플롭에서 수정하거나 끌 수 있어요.`, guidance: {text, enabled:true}};
}
