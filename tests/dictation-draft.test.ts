import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDictationDraft, selectionAfterChange} from '../src/dictationDraft';

test('typing and live recognition coexist, including revisions before typed text', () => {
  const d = createDictationDraft('준비:');
  assert.equal(d.update('내일 회의'), '준비: 내일 회의');
  d.edit('준비: 내일 회의 (자료 첨부)');
  assert.equal(d.update('내일 회의 준비'), '준비: 내일 회의 (자료 첨부) 준비');
  assert.equal(d.update('내일 회의 준비해 줘'), '준비: 내일 회의 (자료 첨부) 준비해 줘');
});
test('manual corrections and deletions survive final transcription and polishing', () => {
  const d = createDictationDraft();
  d.update('내일 두 시 회의');
  d.edit('내일 세 시 회의');
  assert.equal(d.update('내일 2시 회의 준비'), '내일 세 시 회의 준비');
  d.edit('내일 세 시 준비');
  assert.equal(d.update('내일 2시 회의 준비와 자료 보내기'), '내일 세 시 준비와 자료 보내기');
});
test('inserting into a word protects it, without dropping later speech', () => {
  const d = createDictationDraft();
  d.update('개발'); d.edit('앱 개발');
  assert.equal(d.update('개발 회의'), '앱 개발 회의');
  d.edit('앱 개발자 회의');
  assert.equal(d.update('개발팀 회의 안건'), '앱 개발자 회의 안건');
});
test('cursor stays in edited text while new speech arrives at the end', () => {
  assert.deepEqual(selectionAfterChange('오늘 회의', '오늘 회의 준비', [2, 2]), [2, 2]);
  assert.deepEqual(selectionAfterChange('내일 회의 메모', '내일 3시 회의 메모', [6, 9]), [9, 12]);
});
