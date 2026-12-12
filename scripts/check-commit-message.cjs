const fs = require('node:fs');
const title = fs.readFileSync(process.argv[2], 'utf8').split('\n')[0];
if (/^(Merge |Revert |fixup! |squash! )/.test(title)) process.exit(0);
if (!/^(feat|fix|docs|style|refactor|test|chore|perf|build|ci)(\([a-z0-9-]+\))?!?: .*[가-힣]/.test(title)) {
  console.error('커밋 제목은 영어 종류와 한국어 설명으로 작성해 주세요. 예: fix: 받아쓰기 중복 입력 수정');
  process.exit(1);
}
