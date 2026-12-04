import React, {useRef} from 'react';
import {AMBIGUOUS_HALF, koreanTime, type Item} from '../domain';
import {openIssues, type Draft} from '../commands';
import {describeDraft} from '../modelActions';
import {Icon} from './Icon';

export type LogEntry = {input: string; reply: string; model?: boolean};

export type ModelState = {
  connected: boolean;
  on: boolean;
  name: string;
  share: boolean;
  shareLabel: string;
};

type Props = {
  open: boolean;
  text: string;
  status: string;
  log: LogEntry[];
  review: Draft[] | null;
  items: Item[];
  busy: boolean;
  ready: boolean;
  model: ModelState;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  onOpen: (open: boolean) => void;
  onText: (text: string) => void;
  onSubmit: () => void;
  onReview: (drafts: Draft[] | null) => void;
  onSaveReview: () => void;
  onToggleModel: () => void;
  onToggleShare: () => void;
  /** Single-key shortcuts while the input is closed and empty. Returns true when handled. */
  onShortcut: (key: string) => boolean;
};

/**
 * Quick input. The textarea stays mounted (visually hidden when closed) and
 * keeps focus while nothing else needs it, so the first Hangul jamo typed on
 * the canvas is composed in place instead of being lost.
 */
export function QuickChat(props: Props) {
  const {open, text, review, items, busy, ready, model, inputRef} = props;
  const composing = useRef(false);
  const composedAt = useRef(0);

  function keyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const native = e.nativeEvent;
    if (native.isComposing || composing.current || e.keyCode === 229) return;
    if (!open && !text && !e.metaKey && !e.ctrlKey && !e.altKey && props.onShortcut(e.key)) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (review) props.onReview(null);
      else props.onOpen(false);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      // Safari reports the Enter that confirms a syllable right after compositionend.
      if (Date.now() - composedAt.current < 60) return;
      if (review) props.onSaveReview();
      else props.onSubmit();
    }
  }

  const issues = review?.map(d => openIssues(d, items, review)) ?? [];
  const blocked = issues.some(i => i.blocking.length);
  const update = (key: string, patch: Partial<Draft>) =>
    props.onReview(review!.map(d => d.key === key ? {...d, ...patch} : d));
  const updateItem = (key: string, patch: Partial<Item>) =>
    props.onReview(review!.map(d => d.key === key ? {...d, item: {...d.item, ...patch}} : d));

  const rows = Math.min(6, Math.max(1, text.split('\n').length));
  const modeText = model.on
    ? `ChatGPT${model.name ? ' · ' + model.name : ''} · ${model.share ? `보내는 정보: 요청과 ${model.shareLabel}` : '보내는 정보: 요청 문장만'}`
    : '다루 규칙으로 바로 저장 · 여러 줄 입력 가능';

  return (
    <div className={`quick${open ? ' is-open' : ''}`}>
      <section className="quick-card" aria-label="빠른 입력">
        {open && props.log.length > 0 && (
          <ol className="quick-log" aria-label="이번 실행의 대화">
            {props.log.slice(-4).map((entry, i) => (
              <li key={i}>
                <span className="q-in">{entry.input}</span>
                <span className={`q-out${entry.model ? ' is-model' : ''}`}>{entry.reply}</span>
              </li>
            ))}
          </ol>
        )}

        {open && review && (
          <section className="review" aria-label="저장 전 확인">
            <p className="review-lead">
              {review.some(d => d.before) ? '아래 변경을 확인하고 적용하세요.' : '확인이 필요한 줄이 있어요. 고친 뒤 한 번에 저장해요.'}
            </p>
            <ul>
              {review.map((d, i) => (
                <li key={d.key} className="draft">
                  {d.before || d.line === '추가'
                    ? <p className="draft-desc">{describeDraft(d)}</p>
                    : <input className="draft-title" aria-label={`${i + 1}번째 제목`} value={d.item.title}
                        onChange={e => updateItem(d.key, {title: e.target.value})} />}
                  <div className="draft-when">
                    <input type="date" aria-label={`${i + 1}번째 날짜`} value={d.item.date}
                      onChange={e => updateItem(d.key, {date: e.target.value})} />
                    {d.timeChoices?.length ? (
                      <span className="choices" role="group" aria-label={`${i + 1}번째 시간 고르기`}>
                        {d.timeChoices.map(t => (
                          <button type="button" key={t} onClick={() => update(d.key, {
                            timeChoices: undefined, warnings: d.warnings.filter(w => w !== AMBIGUOUS_HALF), item: {...d.item, time: t},
                          })}>{koreanTime(t)}</button>
                        ))}
                        <button type="button" onClick={() => update(d.key, {
                          timeChoices: undefined, warnings: d.warnings.filter(w => w !== AMBIGUOUS_HALF), item: {...d.item, time: ''},
                        })}>시간 없이</button>
                      </span>
                    ) : (
                      <input type="time" step={900} aria-label={`${i + 1}번째 시간`} value={d.item.time} disabled={!d.item.date}
                        onChange={e => updateItem(d.key, {time: e.target.value})} />
                    )}
                  </div>
                  {[...issues[i].blocking, ...issues[i].notes, ...d.warnings.filter(w => w !== AMBIGUOUS_HALF && !issues[i].notes.includes(w))]
                    .filter((w, j, all) => all.indexOf(w) === j)
                    .map(w => <p key={w} className="draft-warn">{w}</p>)}
                  {!d.before && d.line !== '추가' && <p className="draft-source">원문 · {d.line}</p>}
                  {review.length > 1 && (
                    <button type="button" className="icon-button draft-remove" aria-label={`${i + 1}번째 줄 빼기`}
                      onClick={() => props.onReview(review.filter(x => x.key !== d.key))}>
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <footer>
              <button type="button" className="ghost small" onClick={() => props.onReview(null)}>취소</button>
              <button type="button" className="primary small" disabled={busy || blocked} onClick={props.onSaveReview}>
                {review.some(d => d.before) ? `${review.length}건 적용` : `${review.length}개 저장`}
              </button>
            </footer>
          </section>
        )}

        <form className="quick-form" onSubmit={e => { e.preventDefault(); props.onSubmit(); }}>
          <label className="sr-only" htmlFor="quick-input">빠른 입력</label>
          <textarea id="quick-input" ref={inputRef} rows={rows} value={text} autoComplete="off" spellCheck={false}
            placeholder="할 일이나 일정을 적어 주세요. 예) 내일 오후 3시 스터디"
            onCompositionStart={() => { composing.current = true; if (!open) props.onOpen(true); }}
            onCompositionEnd={() => { composing.current = false; composedAt.current = Date.now(); }}
            onChange={e => { props.onText(e.target.value); if (e.target.value && !open) props.onOpen(true); }}
            onKeyDown={keyDown} />
          {open && (
            <div className="quick-foot">
              <span className="quick-mode">{props.status || modeText}</span>
              {model.on && (
                <button type="button" className="ghost small" aria-pressed={model.share} onClick={props.onToggleShare}>
                  화면 일정 포함
                </button>
              )}
              {model.connected && (
                <button type="button" className="ghost small" aria-pressed={model.on} onClick={props.onToggleModel}>
                  {model.on ? 'ChatGPT' : '규칙'}
                </button>
              )}
              <button type="submit" className="primary small send" aria-label={model.on ? '보내기' : '할 일 저장'}
                disabled={!ready || busy || !text.trim()}>
                <Icon name="send" size={16} />
              </button>
            </div>
          )}
        </form>
      </section>
      <button type="button" className="quick-toggle" aria-expanded={open} aria-controls="quick-input"
        aria-label={open ? '빠른 입력 닫기' : '빠른 입력 열기'} title="빠른 입력"
        onClick={() => {
          const next = !open;
          props.onOpen(next);
          // Focus inside the click so the first keystroke lands in the input.
          if (next) inputRef.current?.focus({preventScroll: true});
        }}>
        <Icon name={open ? 'close' : 'chat'} size={19} />
      </button>
    </div>
  );
}
