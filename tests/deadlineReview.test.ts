import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank, type Item} from '../src/domain';
import {deadlineCandidates} from '../src/deadlineReview';

const today = '2027-01-01', yesterday = '2026-12-31';
const due = (title: string, extra: Partial<Item> = {}): Item => ({...blank(today), title, deadline: true, ...extra});
const done = (title: string, extra: Partial<Item> = {}): Item => ({...blank(yesterday), title, done: true, ...extra});

test('a named part of a batch is evidence for review, never automatic completion', () => {
  const deadline = due('발표회 3편 업로드 마감 18:00 (구름·나무·바다)', {deadline: undefined});
  const cloud = done('구름 발표회 편집');
  const tree = done('발표회 - 나무 검수 완료', {date: today});
  const list = [deadline, cloud, tree, done('바다 인터뷰 편집'), done('산 발표회 편집'),
    done('발표회 편집'), done('구름 발표회 2편 편집'), done('구름'), done('구름 발표회 예고편 검수')];
  const snapshot = structuredClone(list);
  assert.deepEqual(deadlineCandidates(list, today), [{deadline, evidence: [cloud, tree]}]);
  assert.deepEqual(list, snapshot);
  assert.deepEqual(deadlineCandidates([deadline, cloud], today), [{deadline, evidence: [cloud]}]);
});

test('dates, tags, punctuation, spacing and helper verbs do not obscure a matching title', () => {
  const deadline = due('2027-01-01 [촬영팀] 겨울 축제 12편 업로드 마감 18:00');
  const previous = done('12/31 겨울축제 12편 편집 및 검수 완료 #촬영팀');
  const current = done('1월 1일 (금) 겨울·축제 １２편 최종 검수', {date: today, kind: 'event'});
  const list = [previous, current, deadline, done('겨울 축제 2편 편집'), done('겨울 축제 편집'),
    done('[다른팀] 겨울 축제 12편 편집'), done('겨울 축제 12편 자막 편집')];
  assert.deepEqual(deadlineCandidates(list, today), [{deadline, evidence: [previous, current]}]);
});

test('one number is only a batch size if a matching list of distinct members exists', () => {
  const batch = due('[홍보팀] 시연회 총 2편 업로드 마감 (새봄, 여름)');
  const item = done('[새봄] 시연회 검수');
  assert.deepEqual(deadlineCandidates([batch, item], today), [{deadline: batch, evidence: [item]}]);
  for (const title of ['시연회 3편 마감 (새봄, 여름)', '시연회 2편 마감 (새봄, 새봄)', '시연회 2편 마감', '시연회 제2편 마감 (새봄, 여름)']) {
    assert.deepEqual(deadlineCandidates([due(title), done('새봄 시연회 편집')], today), [], title);
  }
});

test('ignore loose project overlap, different deliverables, and ambiguous identical deadlines', () => {
  for (const [title, evidence] of [
    ['겨울 축제 본편 업로드 마감', '겨울 축제 포스터 편집'],
    ['[겨울 축제] 영상 업로드 마감', '[겨울 축제] 영상 검수'],
    ['[푸른섬] 보고서 제출 기한', '[붉은섬] 보고서 제출'],
    ['프로젝트 마감', '프로젝트 작업 완료'],
    ['발표회 마감', '발표회 편집'],
    ['로봇 실험 7번 제출', '로봇 실험 17번 편집'],
    ['[3화] 도시 기행 업로드 마감', '도시 기행 편집'],
    ['도시 기행 1-3편 업로드 마감', '도시 기행 1-4편 편집'],
    ['봄 캠페인 업로드 마감', '봄 캠페인 검수 보류'],
  ]) assert.deepEqual(deadlineCandidates([due(title), done(evidence)], today), [], title);
  const work = done('로봇 실험 7번 제출');
  assert.deepEqual(deadlineCandidates([due('로봇 실험 7번'), due('로봇실험 7번 제출 마감'), work], today), []);
  assert.deepEqual(deadlineCandidates([due('로봇 실험 7번', {tags:'동쪽'}), {...work, tags:'서쪽'}], today), []);
});

test('only open deadlines today and non-routine completions today or yesterday qualify', () => {
  const deadline = due('겨울 캠페인 소개 자료');
  const work = done('겨울캠페인 소개자료 제출');
  for (const extra of [{done:true}, {routine:true}, {kind:'note' as const}, {date:yesterday}, {date:'2027-01-02'}, {deadline:false}]) {
    assert.deepEqual(deadlineCandidates([{...deadline, ...extra}, work], today), []);
  }
  for (const extra of [{done:false}, {routine:true}, {kind:'note' as const}, {date:'2026-12-30'}, {date:'2027-01-02'},
    {date:''}, {deadline:true}, {title:'겨울 캠페인 소개 자료 제출 마감'}, {id:deadline.id}]) {
    assert.deepEqual(deadlineCandidates([deadline, {...work, ...extra}], today), []);
  }
  assert.deepEqual(deadlineCandidates([deadline, work], today), [{deadline, evidence:[work]}]);
  assert.deepEqual(deadlineCandidates([deadline, work], 'invalid'), []);
});
