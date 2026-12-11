/**
 * JayDocs 단축키 표 — 한 곳에서 관리한다.
 * 앱(명령 팔레트 · 도움말 · 전역 키 처리)과 `SHORTCUTS.md`(`npm run shortcuts` 로 생성)가 같이 읽는다.
 * 순수 데이터라 .mjs 다 (Vite 와 Node 스크립트 둘 다 그대로 import 할 수 있게).
 *
 * keys 표기: `Ctrl+Shift+P`, `Alt+]`, `F1`, `Ctrl+Alt+=` … Mac 에서는 Ctrl 을 ⌘ 로 읽는다.
 * command 가 있으면 전역 키 처리기가 그 명령을 실행한다. 없으면 그 창(그리드·에디터·트리)이 직접 처리하는 키로, 문서용이다.
 * palette 는 그 창이 직접 받는 키의 팔레트 명령 id — 팔레트 · 단추 툴팁에 키를 보이기만 하고 전역 키로는 쓰지 않는다 (lib/paneCommands.ts).
 *
 * hint 는 단축키 안내 창(`Shift+F1`, lib/keyHints.ts · DESIGN §46)에 올릴 때만 — at: 보일 자리(HintPlace), label: 짧은 이름,
 * keys: 안내 창에 보일 키 (없으면 keys 에서 끝의 "(…)" 를 뺀 것), when: 자리의 조건 (markdown · hybrid · mermaid · writable · vim —
 * 여럿이면 공백으로 띄어 모두 맞아야. vim 은 Vim 모드가 켜져 있을 때, 그 줄은 자리의 맨 앞에 온다).
 *
 * @typedef {{ at: string | string[]; label: string; keys?: string; when?: string }} Hint
 * @typedef {{ keys: string; label: string; command?: string; palette?: string; note?: string; hint?: Hint }} Shortcut
 * @typedef {{ scope: string; intro?: string; items: Shortcut[] }} ShortcutGroup
 */

/** @type {ShortcutGroup[]} */
export const SHORTCUTS = [
  {
    scope: '전역',
    intro: '어느 창에 포커스가 있든 동작한다. 브라우저가 가로채는 조합(Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+Tab, Ctrl+숫자)은 피했다.',
    items: [
      { hint: { at: 'app', label: '명령 팔레트 — 모든 명령' }, keys: 'Ctrl+Shift+P', label: '명령 팔레트 — 모든 명령을 글자로 찾아 실행', command: 'palette' },
      { hint: { at: 'app', label: '파일 이름으로 찾아 열기' }, keys: 'Ctrl+P', label: '파일 검색 — 파일 이름으로 찾아 열기 (파일 트리 위 🔍 버튼). 이름:12 는 그 줄로, #제목 은 지금 문서의 제목으로, Ctrl+Enter 는 오른쪽 창에. 목록 맨 아래 "본문에서 … 찾기" 는 전체 검색으로', command: 'fileSearch' },
      { hint: { at: 'app', label: '전체 검색 (파일 내용)' }, keys: 'Ctrl+Alt+F', label: '전체 검색 — 연 폴더(가져온 폴더 포함)의 문서 본문에서 글자를 찾는다. 대소문자는 가리지 않고, 결과는 파일마다 줄로. 저장 안 한 편집도 찾는다', command: 'searchContent' },
      { keys: 'Ctrl+F / Ctrl+H', label: '찾기 / 바꾸기 — 포커스가 있는 창(편집기 · 표 · 트리)이 받는다. 그 밖의 자리(미리보기 전용 창 · 경로 막대 · 빈 창 · 표 칸 편집)에서는 활성 문서의 찾기 · 바꾸기로 간다. 보낼 문서가 없으면 Ctrl+H 는 아무 일도 하지 않는다 (브라우저의 방문 기록이 열리지 않게)' },
      { keys: 'Alt+Enter', label: '맥락 메뉴 — 포커스가 있는 자리(그리드 셀 · 열 · 파일 트리 항목 · 마크다운 커서의 표 · 링크 · tsv-view · 탭)에서 쓸 수 있는 명령만 작은 목록으로 띄운다. 치면 거르고, 항목 옆에 단축키, Enter 실행, Esc 닫기(포커스는 연 자리로). 오른쪽 클릭 · 키보드의 메뉴 키도 같다 (Shift+오른쪽 클릭은 브라우저 메뉴). 메뉴의 항목은 모두 팔레트에도 있다. 그리드 셀 편집 중에는 칸 안 줄바꿈(CSV) · 확정(TSV)', command: 'contextMenu' },
      { keys: 'Shift+F10', label: '맥락 메뉴 (Alt+Enter 와 같다)', command: 'contextMenu' },
      { keys: 'F1', label: '단축키 도움말 — 열리면 검색 칸에 포커스, 글자를 치면 키 · 설명으로 거른다', command: 'help' },
      { keys: '(키 없음) 팔레트 "새로운 것 — 패치 노트"', label: '새로운 것 — 이번 버전에서 바뀐 것과 지난 버전들의 패치 노트(PATCHNOTES.md 와 같다). 업데이트가 적용된 뒤 처음 뜰 때 알림의 "바뀐 것 보기" 로도, 시작 화면의 "새로운 것" 으로도 연다. Esc 로 닫기' },
      { keys: 'Shift+F1', label: '단축키 안내 창 켜기 / 끄기 — 화면 오른쪽 아래의 작은 창에 지금 자리(트리 · 표 · 셀 편집 · 마크다운 · 표 칸 · 미리보기 · 목차 · 경로 막대 · 훑어보기 창 · 탭)에서 자주 쓰는 키를 보인다. 포커스가 다른 자리로 옮겨 가면 바뀐다. 처음엔 켜짐, 끄면 기억한다. 창 머리의 ▾ 로 접고, F1 도움말 위쪽 단추 · 팔레트로도 켜고 끈다. 단축키가 있는 단추를 마우스로 누르면 그 키를 잠깐 보인다', command: 'toggleKeyHints' },
      { keys: 'Ctrl+S', label: '저장', command: 'save' },
      { keys: 'Ctrl+Shift+S', label: '모두 저장', command: 'saveAll' },
      { hint: { at: ['app', 'tree'], label: '새 문서 (끝에 / 면 폴더)' }, keys: 'Ctrl+Alt+N', label: '새 문서 창 — 빈 문서 · 예시 · 내 템플릿(_templates/)에서 골라 이름을 넣어 만든다 (트리에서 고른 폴더 아래). 이름 끝에 / 를 치면 새 폴더', command: 'newFile' },
      { hint: { at: 'app', label: '가져오기 (폴더 · 파일)' }, keys: 'Ctrl+Shift+O', label: '가져오기 창 — 창 안의 "폴더 고르기…" · "파일 고르기…" 로 다른 폴더나 파일 하나를 원래 자리에서 @별칭 으로 연다 (파일 하나면 그 파일을 고치는 것만 된다. 해제·읽기 전용은 트리 오른쪽 클릭 또는 팔레트). 파일 탐색기에서 폴더 · 파일을 파일 트리에 끌어다 놓아도 된다', command: 'importFolder' },
      { keys: 'Ctrl+Alt+D', label: '다크 / 라이트 전환', command: 'toggleTheme' },
      { keys: 'Esc', label: '팔레트 · 도움말 · 대화상자 · 메뉴 · 드롭다운 닫기, 셀 편집 취소' },
      { keys: '상단 "Vim" 단추 · Alt+Enter · 팔레트 "Vim 모드 켜기 / 끄기"', label: 'Vim 모드 — 모든 텍스트 편집기(.md 소스 · 하이브리드 · 분할, .txt, .json)에 Vim 키. 처음엔 꺼짐, 이 브라우저에 기억한다. 켜면 상태 줄에 VIM: NORMAL / INSERT / VISUAL. Ctrl+S · :w 저장, Ctrl+H 바꾸기, Ctrl+Shift+P 팔레트는 늘 앱이다. 앱과 Vim 이 둘 다 쓰는 여덟 키(Ctrl+P · F · B · D · V · A · X · Y)는 키마다 어느 쪽이 받을지 고를 수 있다(아래 "Vim: 키 충돌 고르기") — 처음엔 Ctrl+P 파일 검색 · Ctrl+F 찾기가 앱이고 나머지(Ctrl+D · Ctrl+V …)는 Normal 모드에서 Vim 의 뜻. Ctrl+U · Ctrl+R 같은 다른 Ctrl 키는 Vim. 그리드 · 하이브리드 표 칸 · 대화상자 칸은 아니다' },
      { keys: '(키 없음) 팔레트 "Vim: 키 충돌 고르기" · Vim 단추의 오른쪽 클릭 · Alt+Enter', label: 'Vim 키 충돌 고르기 — Ctrl+P(파일 검색 / 한 줄 위) · Ctrl+F(찾기 / 한 쪽 아래) · Ctrl+B(트리 접기 / 한 쪽 위) · Ctrl+D(같은 단어 더 / 반 쪽 아래) · Ctrl+V(붙여넣기 / 블록 선택) · Ctrl+A(모두 선택 / 숫자 +1) · Ctrl+X(잘라내기 / 숫자 −1) · Ctrl+Y(다시 실행 / 한 줄 스크롤)를 키마다 앱 또는 Vim 으로. 창에서 ↑ / ↓ 줄, ← 앱 · → Vim · Space 바꾸기, Esc 닫기. 바로 적용되고 이 브라우저에 기억한다. Insert 모드에서 Vim 이 받는 것은 Ctrl+D(내어쓰기) 하나라 나머지는 Insert 에서 늘 앱. Vim 이 켜져 있을 때만 — 편집기의 Alt+Enter 메뉴에도 있다' },
    ],
  },
  {
    scope: '대화상자 · 알림',
    intro: '이름 입력(새 파일 · 새 폴더 · 이름 바꾸기)과 확인(지우기 · 저장 안 한 탭 닫기 · UTF-8 로 바꿔 저장)은 앱 대화상자로 뜬다. 떠 있는 동안 전역 단축키는 동작하지 않고, 닫히면 포커스가 열기 전 자리로 돌아간다. 방금 한 동작의 결과와 실패는 오른쪽 아래 알림 줄에 뜬다 — 실패는 닫을 때까지 남는다.',
    items: [
      { keys: 'Enter', label: '확인 — 입력 칸에서는 그대로 확인, 버튼에서는 그 버튼. 지우기 · 버리기처럼 되돌릴 수 없는 확인은 처음 포커스가 취소에 있다' },
      { keys: 'Esc', label: '취소' },
      { keys: 'Tab / Shift+Tab', label: '입력 칸 · 버튼 사이 이동 (대화상자 밖으로 나가지 않는다)' },
      { keys: '← / →', label: '버튼 사이 이동' },
      { keys: 'Ctrl+Alt+X', label: '알림 모두 닫기', command: 'dismissNotices' },
    ],
  },
  {
    scope: '새 문서 창',
    intro: 'Ctrl+Alt+N · 트리의 ＋파일 · 빈 화면의 "새 파일" 로 연다. 포커스는 늘 이름 칸에 있고(기본 이름 "새 문서" 가 선택되어 있다) 처음 선택은 빈 마크다운이라, 이름을 치고 Enter 면 빈 .md 가 생긴다. 확장자는 고른 템플릿을 따르고, 이름 끝에 .txt 처럼 치면 그 형식의 빈 문서로 옮겨 간다. 이름 끝에 / 를 치면(자료/) 문서 대신 폴더를 만든다 — 새 폴더는 이 창 · 트리의 ＋폴더 · 오른쪽 클릭 · 팔레트 "새 폴더" 로. 주 폴더의 _templates/ 바로 아래 파일은 "내 템플릿" 줄에 뜬다 (팔레트의 "현재 문서를 템플릿으로 저장" 으로 넣는다). 떠 있는 동안 전역 단축키는 동작하지 않는다.',
    items: [
      { keys: '↑ / ↓', label: '템플릿 고르기 — 빈 문서 → 예시 → 내 템플릿 줄을 넘어 이어진다 (카드 클릭도 같고, 두 번 누르면 만든다)' },
      { keys: 'Enter', label: '만들기 — 틀린 이름 · 이미 있는 이름이면 닫지 않고 칸 아래에 이유. 한글 조합 중의 Enter 는 조합 확정' },
      { keys: 'Esc', label: '닫기' },
      { keys: 'Ctrl+Alt+N (창이 떠 있을 때)', label: '닫기 — 연 키를 다시 누르면 닫는다' },
    ],
  },
  {
    scope: '탭 · 패널',
    items: [
      { hint: { at: 'tab', label: '오른쪽 창에도 열기' }, keys: 'Ctrl+\\', label: '현재 문서를 오른쪽 창에도 연다 (분할)', command: 'split' },
      { hint: { at: 'tab', keys: 'Alt+] / [', label: '다음 · 이전 탭' }, keys: 'Alt+]', label: '다음 탭', command: 'nextTab' },
      { keys: 'Alt+[', label: '이전 탭', command: 'prevTab' },
      { keys: 'Alt+1 … Alt+9', label: 'n번째 탭', command: 'tabN' },
      { hint: { at: ['app', 'tab'], keys: 'Alt+, / .', label: '뒤로 · 앞으로 (문서 · 제목 자리)' }, keys: 'Alt+,', label: '뒤로 — 앞에 있던 문서 · 자리로. 파일 열기 · 탭 · 창 전환과 문서 안의 제목 이동(목차 · 경로 막대의 제목 · Ctrl+P 의 #제목 · 이름:12 · 전체 검색 결과)을 적어 두고 되짚는다. 글 문서는 그 줄로, 표는 그 탭으로(활성 셀은 탭이 지닌다). 없어진 문서는 건너뛴다', command: 'navBack' },
      { keys: 'Alt+.', label: '앞으로 — 뒤로 오기 전의 문서 · 자리로. 뒤로 간 뒤 새로 뛰면 앞쪽은 지워진다', command: 'navForward' },
      { hint: { at: 'tab', label: '탭 닫기' }, keys: 'Alt+W', label: '탭 닫기', command: 'closeTab' },
      { hint: { at: 'app', label: '파일 트리 접기 / 펴기' }, keys: 'Ctrl+B', label: '파일 트리 접기 / 펴기', command: 'toggleTree' },
      { hint: { at: 'app', label: '파일 트리로' }, keys: 'Ctrl+Shift+E', label: '파일 트리로 포커스 — 트리 커서를 지금 문서로 옮기고 보이게 (F6 · 창 옮기기는 커서를 그대로 둔다)', command: 'focusTree' },
      { hint: { at: ['tree', 'tab'], label: '문서 창으로' }, keys: 'Ctrl+Shift+M', label: '문서 창(편집기 · 그리드 · 미리보기 전용 모드면 미리보기)으로 포커스 — 열린 문서가 없으면 파일 트리로', command: 'focusEditor' },
      { keys: 'Ctrl+Shift+.', label: '경로 막대로 포커스 — 문서 창 막대의 `루트 › 폴더 › 파일 › 제목` 줄. 마지막 단계(마크다운은 커서가 든 절의 제목, 표는 활성 셀의 열, _Field 는 블록)에서 시작한다. 단계를 마우스로 눌러도 목록이 뜬다', command: 'focusPathBar' },
      { hint: { at: 'pathBar', keys: '← / →', label: '단계 옮기기' }, keys: '← / → · Home / End (경로 막대)', label: '단계 옮기기' },
      { hint: { at: 'pathBar', label: '그 단계의 목록' }, keys: 'Enter · ↓ (경로 막대)', label: '그 단계의 목록 — 폴더 · 파일은 같은 폴더의 항목, 마지막 단계는 제목 · 열 · 블록. 글자를 치면 거른다' },
      { keys: 'Enter (경로 막대 목록)', label: '파일은 열고 그 창으로, 폴더는 안으로 들어간다 (→ 도 같다). 제목 · 열 · 블록은 그 자리로 가서 편집기 · 그리드로' },
      { hint: { at: 'pathBar', label: '목록에서 상위 폴더' }, keys: '← · Backspace (경로 막대 목록)', label: '상위 폴더 — 거르는 글자가 없을 때. 루트 위는 주 폴더와 가져온 폴더 목록' },
      { hint: { at: 'pathBar', label: '목록 닫기 · 문서로 돌아가기' }, keys: 'Esc (경로 막대)', label: '목록을 닫는다. 목록이 없으면 편집기 · 그리드로 돌아간다' },
      { hint: { at: ['tab', 'mdPreview'], label: '다음 영역 (트리 → 창들)' }, keys: 'F6', label: '다음 영역으로 포커스 — 파일 트리 → 탭 묶음들 (분할한 창 사이를 옮긴다)', command: 'nextPane' },
      { keys: 'Shift+F6', label: '이전 영역으로 포커스', command: 'prevPane' },
      { keys: 'Ctrl+Alt+Enter', label: '집중 모드 들어가기 / 나오기 — 위 막대 · 파일 트리 · 탭 줄 · 창 막대 · 목차 · 훑어보기 패널을 숨기고, 분할 중이면 포커스가 있는 창만 남긴다. 같은 키(또는 오른쪽 위 "집중 모드 나가기")로 그대로 돌아온다. 트리를 펴면(Ctrl+B · Ctrl+Shift+E) 나온다', command: 'toggleFocusMode' },
      { keys: 'Ctrl+Alt+O', label: '다른 창으로 포커스 — 직전에 쓰던 문서 창으로. 다시 누르면 돌아온다(시트 창 ↔ 문서 창). 트리에 있으면 마지막으로 쓰던 문서 창으로. 창마다 커서 · 선택 · 스크롤은 그대로', command: 'focusOtherPane' },
      { hint: { at: ['md', 'mdPreview'], when: 'markdown', label: '보기 모드 바꾸기' }, keys: 'Ctrl+Shift+V', label: '마크다운 보기 모드 순환: 소스 → 하이브리드 → 분할 → 미리보기', command: 'cycleMdMode' },
      { hint: { at: 'md', label: '훑어보기 패널' }, keys: 'Ctrl+Alt+M', label: '훑어보기 패널 켜기 / 끄기 — .md · .txt 창의 오른쪽에 문서 전체를 축소해 띄운다 (문서 창이 하나일 때만 보인다). 누르면 그 자리로 커서, 상자는 편집기가 보여 주는 범위 — 끌면 스크롤. 다시 그리는 데 오래 걸리는 큰 문서는 자동으로 다시 그리지 않는다 — 패널의 "새로 고침" 또는 팔레트의 "훑어보기 패널 새로 고침"', command: 'toggleSkim' },
      { hint: { at: 'md', when: 'hybrid', label: '목차로' }, keys: 'Ctrl+Alt+T', label: '목차로 포커스 — 마크다운 창이 하이브리드 모드일 때 왼쪽에 뜨는 제목 목록(꺼져 있으면 켠다, 목차에서 다시 누르면 편집기로). 지금 보이는 절의 제목이 칠해지고, 누르면 그 제목으로 간다. 보이기 / 숨기기는 창 막대의 "목차" 버튼 또는 팔레트의 "목차 보이기 / 숨기기". 창이 좁으면 숨는다', command: 'focusOutline' },
      { hint: { at: 'outline', keys: '↑ / ↓', label: '제목 고르기' }, keys: '↑ / ↓ · Home / End · PageUp / PageDown (목차)', label: '제목 고르기' },
      { hint: { at: 'outline', label: '그 제목으로 가서 편집기로' }, keys: 'Enter (목차)', label: '고른 제목으로 가서 편집기로 — 제목이 편집기 맨 위에 오고 커서는 제목 글 앞' },
      { hint: { at: 'outline', label: '그 제목으로 가고 목차에 남기' }, keys: 'Space (목차)', label: '고른 제목으로 가고 목차에 남기' },
      { hint: { at: 'outline', label: '편집기로 돌아가기' }, keys: 'Esc (목차)', label: '편집기로 돌아가기' },
      { hint: { at: 'outline', keys: 'Alt+↑ / ↓', label: '절 옮기기' }, keys: 'Alt+↑ / Alt+↓ (목차)', label: '고른 제목의 절(하위 절 · 코드 펜스까지 통째로)을 같은 단계의 앞 · 뒤 절과 자리 바꾸기 — 편집기의 줄 옮기기와 같은 키. Ctrl+Z 한 번으로 되돌린다. 목차 커서는 옮긴 제목을 따라간다. 편집기에서는 팔레트 "마크다운: 현재 절을 위로 / 아래로"' },
      { hint: { at: 'outline', keys: 'Tab / Shift+Tab', label: '단계 내리기 · 올리기' }, keys: 'Tab / Shift+Tab (목차)', label: '고른 제목의 단계 내리기(# 하나 더) · 올리기(# 하나 빼기) — 하위 제목까지 함께. 1 ~ 6 을 넘으면 · 밑줄 제목(===)이 들면 하지 않는다. 목차에서 나가는 길은 Esc · F6 · Ctrl+Alt+T' },
      { hint: { at: 'outline', keys: '← / →', label: '절 접기 · 펴기' }, keys: '← / → (목차)', label: '고른 제목의 절 접기 · 펴기 (트리의 ← / → 와 같다). 접힌 제목은 ▸ 로 보인다. 이미 접혀 있으면 ← 는 위 단계 제목으로' },
      { keys: '← / → (훑어보기 패널 너비 손잡이)', label: '패널 넓히기 / 좁히기 — 손잡이는 패널 왼쪽 가장자리, Shift 를 누르면 크게, Home / End 는 가장 넓게 / 좁게. 팔레트의 "훑어보기 패널 넓히기 / 좁히기" 도 같다' },
    ],
  },
  {
    scope: '파일 트리',
    intro: '트리에 포커스가 있을 때 (Ctrl+Shift+E 또는 클릭).',
    items: [
      { keys: '↑ / ↓', label: '위 / 아래 항목' },
      { keys: '→', label: '폴더 펼치기 (파일이면 열기)' },
      { keys: '←', label: '폴더 접기 (접혀 있으면 상위 폴더로)' },
      { hint: { at: ['tree', 'quickLook'], label: '열기 · 폴더 펼치기' }, keys: 'Enter', label: '열기 / 폴더 펼치기·접기' },
      { hint: { at: ['tree', 'quickLook', 'folderGrid'], label: '오른쪽 창에 열기' }, keys: 'Ctrl+Enter', label: '오른쪽 창에 열기 — 분할한 옆 창에(없으면 오른쪽으로 나눈다), 포커스는 그 창. 훑어보기 창 · 폴더 격자의 문서 카드에서도 같고, 훑어보기 창 머리의 "열기" · "오른쪽에 열기" 단추도 같다. 팔레트 "파일 트리 커서의 파일을 오른쪽 창에 열기"', palette: 'openTreeCursorSide' },
      { keys: 'Home / End', label: '처음 / 끝' },
      { hint: { at: 'tree', label: '이름 바꾸기 · 옮기기' }, keys: 'F2', label: '파일 이름 바꾸기 / 옮기기', palette: 'treeRename' },
      { hint: { at: 'tree', label: '삭제' }, keys: 'Delete', label: '삭제', palette: 'treeDelete' },
      { hint: { at: 'tree', label: '복제' }, keys: 'Ctrl+D', label: '파일 복제 — 같은 폴더에 "이름 복사본" (있으면 "복사본 2" …). 묻지 않고, 트리 커서는 복제본으로 간다(열지 않는다 — F2 로 바로 이름 바꾸기). 바이트 그대로 복사한다(인코딩 · 줄바꿈 · BOM). 폴더 · 가져온 폴더의 루트 · 읽기 전용 · 파일 하나만 가져온 곳은 안 된다', palette: 'treeDuplicate' },
      { hint: { at: 'tree', label: '이름으로 거르기' }, keys: 'Ctrl+F', palette: 'treeFilter', label: '트리 필터 — 트리 위 칸에 치면 이름에 그 글자가 든 항목만 남기고, 그 상위 폴더는 펼쳐 보인다 (대소문자 무시, / 가 있으면 경로에서). 이름이 맞은 폴더는 안을 다 보인다. 연 폴더와 가져온 폴더 모두. 칸 옆의 ● 는 "저장 안 한 것만"(팔레트 "파일 트리: 저장 안 한 것만 보기"). 트리 막대의 ⌕ · 팔레트 "파일 트리: 이름으로 거르기" 도 같다' },
      { keys: '↓ · Enter (필터 칸)', label: '걸러진 트리로 — 커서는 첫 맞은 항목. 필터는 트리를 돌아다니고 파일을 여는 동안 그대로다' },
      { keys: 'Esc (필터 칸 · 트리)', label: '필터를 지우고 트리로 — 커서의 항목은 그 자리에 보인다 (훑어보기 창이 떠 있으면 창을 먼저 닫는다)' },
      { keys: 'Alt+Enter · Shift+F10 (트리)', label: '맥락 메뉴 — 커서 항목의 명령(열기 · 오른쪽 창에 열기 · 훑어보기 · 새 파일 · 이름 바꾸기 · 경로 복사 · 삭제, 가져온 폴더의 루트는 상세 경로 · 읽기 전용 · 해제). 오른쪽 클릭은 누른 항목으로 커서를 옮기고 연다. Esc 로 닫으면 트리로' },
      { hint: { at: 'tree', label: '훑어보기 — 열지 않고 크게' }, keys: 'Space', palette: 'quickLook', label: '훑어보기 — 커서의 파일을 열지 않고 트리 오른쪽에 크게 본다 (폴더면 바로 아래 항목의 썸네일 격자). 포커스는 트리에 남아 ↑ / ↓ 로 넘겨 보고, Space · Esc 로 닫는다. Enter 로 파일을 열면 닫히고, 트리 밖으로 포커스가 가도 닫힌다. 팔레트 "훑어보기" 도 같다' },
      { hint: { at: 'quickLook', label: '훑어보기 창 안 스크롤' }, keys: 'Ctrl+↑ / Ctrl+↓', label: '훑어보기 창 안을 조금씩 위 / 아래로 — 커서는 그대로, 누르고 있으면 이어서 스크롤한다 (창이 없을 때는 ↑ / ↓ 와 같다)' },
      { hint: { at: 'quickLook', label: '한 화면 위 / 아래' }, keys: 'PageUp / PageDown', label: '훑어보기 창 안을 한 화면 위 / 아래로 (마우스 휠도 된다)' },
      { hint: { at: ['quickLook', 'folderGrid'], keys: 'Ctrl+= / -', label: '확대 / 축소' }, keys: 'Ctrl+= / Ctrl+- (훑어보기 창)', label: '확대 / 축소 — 문서는 글자 크기, 폴더 격자는 카드 크기 (따로 기억한다). Ctrl+휠 · 창 머리의 − ＋ 도 같고, 가운데 숫자를 누르면 100% 로. 창이 없을 때는 브라우저의 페이지 확대 그대로' },
      { hint: { at: 'quickLook', label: '창 크기' }, keys: 'Shift+방향키 (훑어보기 창)', label: '창 크기 — → / ← 는 너비, ↓ / ↑ 는 높이. 오른쪽 · 아래 가장자리와 모서리를 끌어도 되고, 두 번 누르면 처음 크기. 크기와 배율은 이 브라우저에 남는다 (팔레트 "훑어보기 창 크기 · 배율 처음으로")' },
      { hint: { at: 'quickLook', label: '폴더면 카드 격자로' }, keys: 'Tab (훑어보기 창이 폴더일 때)', label: '폴더 훑어보기 — 폴더의 바로 아래 항목이 썸네일 격자로 뜬다. Tab 으로 격자의 첫 카드에 들어간다 (카드 클릭도 된다). 팔레트 "폴더 훑어보기" 는 트리에서 고른 폴더(루트 포함)로 열고 바로 격자에 들어간다' },
      { hint: { at: 'folderGrid', keys: '방향키', label: '카드 고르기' }, keys: '방향키 · Home / End · PageUp / PageDown (폴더 격자)', label: '카드 고르기 — ↑ / ↓ 는 한 줄, Home / End 는 처음 / 끝, PageUp / PageDown 은 한 화면' },
      { hint: { at: 'folderGrid', label: '문서는 열기 · 폴더는 들어가기' }, keys: 'Enter (폴더 격자)', label: '문서 카드는 열고 창을 닫는다 (편집기로). 폴더 카드는 그 폴더로 들어간다 — 트리 커서도 따라간다. 더블클릭도 같다. 빈 폴더에서는 그 폴더에 새 문서 (읽기 전용으로 가져온 폴더는 이유를 보인다)' },
      { hint: { at: 'folderGrid', label: '격자 ↔ 목록' }, keys: 'Ctrl+Shift+V (폴더 격자)', palette: 'folderViewToggle', label: '격자 ↔ 목록 보기 — 목록은 이름 · 수정 시각 · 크기 (폴더는 안의 수). 정렬은 창 머리의 "이름 · 수정 시각" 단추 · 팔레트 "폴더 격자: 수정 시각 순서로" — 새것부터 오늘 · 어제 · 지난 7일 · 그 전으로 묶는다. 보기 · 정렬은 이 브라우저에 남는다' },
      { hint: { at: 'folderGrid', label: '상위 폴더' }, keys: 'Backspace (폴더 격자)', label: '상위 폴더로 (맨 위 단계의 폴더에서는 루트로)' },
      { hint: { at: 'folderGrid', label: '트리로 돌아가기' }, keys: 'Esc / Shift+Tab (폴더 격자)', label: '트리로 돌아간다 — 창은 열린 채' },
    ],
  },
  {
    scope: '마크다운 (CodeMirror)',
    intro: '표준 편집 키 외에 자주 쓰는 것만. 전체는 CodeMirror 기본 키맵. 보기 모드는 소스 → 하이브리드(커서 줄만 원문) → 분할 → 미리보기 순으로 Ctrl+Shift+V.',
    items: [
      { hint: { at: ['md', 'mdPreview'], keys: 'Ctrl+Enter', label: 'tsv-view 표를 그리드로' }, keys: 'Ctrl+Enter (tsv-view 셀)', palette: 'openTsvViewGrid', label: '미리보기·하이브리드의 tsv-view 에서 선택한 셀을 그리드로 연다. 셀은 더블클릭·Enter·F2 로 그 자리에서 편집, Tab/Enter 로 이동, Delete 로 비움' },
      { hint: { at: 'mdPreview', keys: '↑ / ↓ · PageUp / PageDown', label: '미리보기 스크롤' }, keys: '↑ / ↓ · PageUp / PageDown · Home / End · Space (미리보기 전용 모드)', label: '미리보기 스크롤 — 미리보기 전용 모드에서는 미리보기가 포커스를 받는다 (F6 · 탭 이동 · Ctrl+Shift+M 도 미리보기로). Ctrl+Shift+V 로 소스로 돌면 편집기로 돌아온다' },
      { hint: { at: ['md', 'mdPreview'], keys: 'Ctrl+= / -', when: 'mermaid', label: '다이어그램 확대 / 축소' }, keys: 'Ctrl+= / Ctrl+- · 방향키 · Home · Esc (다이어그램)', label: 'Mermaid 다이어그램 — 미리보기에서 Tab 으로, 하이브리드에서 클릭으로 고른 뒤 확대 / 축소 · 옮기기(Shift 면 크게) · 맞춤 · 나가기. Ctrl+휠은 다이어그램에 포커스가 있을 때만 확대 · 축소, 확대한 동안은 끌어서 옮긴다. 오른쪽 위의 − 100% ＋ 도 같다 (가운데 숫자는 맞춤)' },
      { keys: '|||', label: '빈 줄에 치면 빈 표(2열 · 본문 1행)가 된다 — 하이브리드는 머리글 첫 칸, 소스는 그 칸에 커서. 코드 블록 · 표 안은 그대로, Ctrl+Z 한 번이면 친 글자로 돌아간다' },
      { hint: { at: 'mdTable', keys: 'Tab / Shift+Tab', label: '다음 · 이전 칸' }, keys: 'Tab / Shift+Tab · Enter / Shift+Enter · ↑ / ↓ (하이브리드 표 칸)', label: '다음 / 이전 칸 (마지막 칸에서 Tab 은 새 행) · 아래 / 위 칸 (마지막 행에서 아래는 표를 떠난다). 칸 글자는 칸 너비에서 줄을 바꾼다. Esc 는 편집기로' },
      { hint: { at: 'mdTable', keys: 'Ctrl+Alt+=', when: 'writable', label: '아래에 행 넣기' }, keys: 'Ctrl+Alt+= (표)', label: '아래에 행 넣기 — 하이브리드 표 칸 또는 표 안의 커서 기준 (머리글에서는 본문 첫 행). 그리드와 같은 키, 팔레트 "마크다운 표: …" 도 같다. 위젯 머리의 ＋ 행 · ＋ 열 은 끝에 붙인다' },
      { hint: { at: 'mdTable', keys: 'Ctrl+Alt+-', when: 'writable', label: '행 지우기' }, keys: 'Ctrl+Alt+- (표)', label: '행 지우기 (머리글 행은 못 지운다). 열 넣기 · 지우기는 키 없이 팔레트 "마크다운 표: 오른쪽에 열 넣기" · "마크다운 표: 열 지우기" (하나 남은 열은 못 지운다)' },
      { keys: 'Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z', label: '되돌리기 / 다시 실행 (다시 실행은 둘 중 아무거나)' },
      { hint: { at: 'md', when: 'markdown', keys: 'Ctrl+Alt+[ / ]', label: '절 접기 · 펴기' }, keys: 'Ctrl+Alt+[', palette: 'mdFold', label: '제목 접기 — 커서가 든 절(제목 아래 ~ 같거나 높은 단계의 다음 제목 앞)을 접는다. 거듭 누르면 바깥 절. 화면에서만 접고 파일은 그대로, 문서마다 이 브라우저에 남아 다시 열면 접힌 채로. 접힌 자리의 … 를 누르면 편다. 모두 접기 · 모두 펴기는 팔레트 (Mac ⌘⌥[)' },
      { keys: 'Ctrl+Alt+]', palette: 'mdUnfold', label: '제목 펴기 — 커서가 든 절을 편다. 그 절이 접혀 있지 않으면 안의 접힌 절을 모두 편다 (Mac ⌘⌥])' },
      { hint: { at: 'md', label: '찾기' }, keys: 'Ctrl+F', label: '찾기 — 편집기 위에 찾기 패널 (선택한 글로 채운다). .txt · .json 편집기도 같다', palette: 'editorFind' },
      { hint: { at: 'md', label: '바꾸기' }, keys: 'Ctrl+H', label: '찾기 / 바꾸기 — 찾기 패널의 바꾸기 칸으로 (그리드의 Ctrl+H 와 같다). 하이브리드 · 소스 · 분할, .txt · .json 도 같다', palette: 'editorReplace' },
      { hint: { at: 'md', label: '같은 단어 하나 더 선택' }, keys: 'Ctrl+D', label: '같은 단어를 하나 더 선택 (여러 커서)' },
      { keys: 'Alt+드래그', label: '사각형 선택' },
      { keys: 'Ctrl+클릭', label: '커서 추가' },
      { hint: { at: 'md', keys: 'Alt+↑ / ↓', when: 'writable', label: '줄 옮기기 (Shift 면 복제)' }, keys: 'Alt+↑ / Alt+↓', label: '줄 옮기기' },
      { keys: 'Shift+Alt+↓', label: '줄 복제' },
      { keys: 'Ctrl+/', label: '주석 토글' },
      { keys: 'Tab / Shift+Tab', label: '들여쓰기 / 내어쓰기' },
      { keys: 'Ctrl+V (그림)', palette: 'editorPasteImage', label: '그림 붙여넣기 — 클립보드에 그림만 있으면(캡처 도구 등) 문서와 같은 폴더의 assets/ 에 "문서 이름-날짜-시각.png" 로 저장하고 커서에 ![](assets/…) 를 넣는다. 여러 장이면 줄마다. 글이 함께 있으면(Excel · Word) 글을 붙인다. 그림 URL(.png .jpg .gif .webp .svg 로 끝나는 http 주소) 하나를 붙이면 ![](주소). 읽기 전용 · 파일 하나만 가져온 곳에서는 저장하지 않는다' },
      { keys: 'Alt+Enter (그림 링크 줄)', label: '그림을 찾지 못하면 맥락 메뉴의 "이 그림을 예전 경로에서 가져오기" — 이 문서의 예전 경로(앱에서 한 이름 바꾸기 · 옮기기)와 연 폴더의 assets/ 에서 같은 이름을 찾아 링크 자리로 옮긴다. 문서를 F2 로 다른 폴더로 옮기면 상대 경로 그림은 저절로 함께 옮겨진다' },
      { keys: 'Alt+Enter (링크) · 팔레트 "커서의 링크 열기"', label: '커서의 링크 따라가기 — 문서 링크는 열고, #제목 은 이 문서의 그 제목으로, 문서.md#제목 은 열고 그 제목으로, http(s):// 주소는 새 브라우저 탭. 제목 앵커는 GitHub 식(소문자, 공백은 -, 한글 그대로). 따라간 것은 Alt+, 로 되돌아온다. 미리보기의 링크를 눌러도 같다' },
      { keys: '(키 없음) 팔레트 "줄 번호 보이기 바꾸기"', label: '줄 번호 — 끔 → 번호 → 번호 + 커서 줄과의 거리(커서 줄이 0, Vim 의 5j 처럼 센다). 모든 텍스트 편집기(.md · .txt · .json), 처음엔 끔, 이 브라우저에 기억한다. Vim 에서는 :set nu · :set rnu 도 같다' },
    ],
  },
  {
    scope: 'Vim (켰을 때)',
    intro: 'Vim 모드를 켰을 때만 — 앱이 더하거나 바꾼 키만 적는다. 모션 · 오퍼레이터 · 레지스터 · : 명령은 Vim 그대로. Ctrl+W 창 키는 설치한 앱 창에서만 된다(브라우저 탭에서는 브라우저가 Ctrl+W 로 탭을 닫는다) — 같은 일은 어디서나 : 명령 · gt · 팔레트로. Ctrl+W 다음 글자는 Ctrl 을 누른 채 쳐도 같다(Ctrl+W Ctrl+W · Ctrl+W Ctrl+H …, c 만 빼고). 앱의 전역 단축키(Alt+1 · F6 · Ctrl+Shift+P …)는 Vim 이 글자를 기다리는 중(m · f · r · " 다음)에도 앱이 받는다.',
    items: [
      { hint: { at: 'md', when: 'vim', keys: ':vs / :sp', label: '오른쪽 · 아래에 분할' }, keys: ':vs · :vsplit', label: '이 문서를 오른쪽 창에도 연다 (Ctrl+\\ 와 같다)' },
      { keys: ':sp · :split', label: '이 문서를 아래 창에도 연다 (팔레트 "아래에 분할" 과 같다)' },
      { keys: ':q · :quit', label: '탭 닫기 — 저장 안 한 변경이 있으면 묻는다 (Alt+W 와 같다). :q! 도 같다(묻지 않고 버리지는 않는다)' },
      { keys: ':wq · :x', label: '저장하고 탭 닫기 — 저장하지 못하면(충돌 · 읽기 전용) 닫지 않는다' },
      { keys: ':e · :e 이름', label: '파일 검색 (Ctrl+P). 이름을 주면 검색 칸을 그 글자로 채워 연다' },
      { hint: { at: 'md', when: 'vim', keys: 'gt / gT', label: '다음 · 이전 탭' }, keys: 'gt / gT / {n}gt', label: '다음 · 이전 · n번째 탭 (Alt+] · Alt+[ · Alt+n 과 같다 — 지금 탭 묶음 안에서)' },
      { hint: { at: 'md', when: 'vim markdown', keys: 'za', label: '절 접기 · 펴기' }, keys: 'zc / zo / za', label: '제목 절 접기 (거듭 누르면 바깥 절, Ctrl+Alt+[ 와 같다) · 펴기 (Ctrl+Alt+] 와 같다) · 접혀 있으면 펴고 아니면 접기. .md 편집기만' },
      { keys: 'zM / zR', label: '모든 절 접기 · 모두 펴기 (팔레트와 같다). .md 편집기만' },
      { keys: 'Ctrl+W h / j / k / l (설치한 앱 창)', label: '왼쪽 · 아래 · 위 · 오른쪽 창으로 — 왼쪽 끝에서 h 는 파일 트리. 팔레트 "포커스: 왼쪽 창 / 오른쪽 창 / 위 창 / 아래 창" 은 어디서나 된다' },
      { keys: 'Ctrl+W v / s (설치한 앱 창)', label: '오른쪽 · 아래에 분할 (:vs · :sp 와 같다)' },
      { keys: 'Ctrl+W w / W / p (설치한 앱 창)', label: '다음 · 이전 창 (F6 · Shift+F6) · 직전 창 (Ctrl+Alt+O)' },
      { keys: 'Ctrl+W c / q (설치한 앱 창)', label: '탭 닫기 (:q 와 같다)' },
      { keys: 'gf / gd / Ctrl+] (Normal)', label: '커서의 링크 따라가기 (문서 · #제목 · 웹 주소). 링크가 아니면 아무 일도 하지 않는다' },
      { keys: 'Ctrl+O / Ctrl+I · Tab (Normal)', label: '점프 목록의 앞 · 뒤 자리 (Normal 의 Tab 은 Ctrl+I 와 같다 — 들여쓰기는 Insert · Visual 에서). 문서 안의 점프(gg · G · / · 마크)는 Vim 그대로이고, 목록의 처음 · 끝에서는 앱의 뒤로 · 앞으로(Alt+, / Alt+.)로 — gf 로 연 문서에서 Ctrl+O 면 링크가 있던 문서로 돌아온다' },
      { keys: ':set nu / :set nonu', label: '줄 번호 켜기 / 끄기 — 팔레트 "줄 번호 보이기 바꾸기" 와 같은 설정' },
      { keys: ':set rnu / :set nornu', label: '커서 줄과의 거리 켜기 / 끄기 — 번호 옆에 커서 줄이 0 인 거리를 적는다 (5j · 3k 로 뛸 때). 끄면 번호만 남는다' },
      { keys: 'ma · mA (a–z · A–Z)', label: '마크를 찍으면 줄 번호 왼쪽 칸에 글자가 보인다(한 줄에 둘이면 ab). 줄 번호를 꺼도 보인다. 마크로 가기 \'a, 지우기 :delm a — 편집기를 닫으면 사라진다' },
      { keys: '한글 상태의 Normal · Visual 키', label: '자판 위치로 읽는다 — ㅓ 는 j, Shift+ㅎ 는 G, ㅇㅇ 는 dd. 한 / 영을 바꾸지 않아도 된다. Insert 는 입력기 그대로. . 반복 · 매크로도 한글은 조합된 글자만 되풀이한다' },
      { keys: ':ㅈ · :ㅂ · :ㅈㅂ …', label: '명령 이름을 한글 자판으로 쳐도 된다 (:w · :q · :wq). 이름 자리만 바꾸고 인자 · 검색 글은 그대로' },
      { keys: 'Esc (한글 조합 중)', label: '한 번에 Normal 로 — 조합하던 글자는 남는다' },
    ],
  },
  {
    scope: 'TSV 그리드',
    intro: 'Google Sheets · Excel 의 기본 키를 따른다. 수식은 없다.',
    items: [
      { keys: '방향키', label: '셀 이동' },
      { keys: 'Ctrl+방향키', label: '표 끝으로' },
      { hint: { at: 'gridEdit', label: '확정하고 오른쪽 / 왼쪽' }, keys: 'Tab / Shift+Tab', label: '오른쪽 / 왼쪽 (편집 중이면 확정 후 이동)' },
      { hint: { at: 'gridEdit', label: '확정하고 아래 / 위' }, keys: 'Enter / Shift+Enter', label: '편집 시작, 편집 중엔 확정 후 아래 / 위' },
      { hint: { at: 'grid', keys: 'Enter · F2', when: 'writable', label: '셀 편집' }, keys: 'F2', label: '기존 값 이어서 편집' },
      { keys: '글자 입력', label: '덮어쓰며 편집 시작 (한글 조합 포함)' },
      { hint: { at: 'gridEdit', label: '편집 취소' }, keys: 'Esc', label: '편집 취소 · 범위 선택 해제' },
      { hint: { at: 'gridEdit', keys: 'Alt+Enter', label: '칸 안 줄바꿈 (CSV) · 확정 (TSV)' }, keys: 'Alt+Enter (셀 편집 중)', label: '셀 편집 중에는 맥락 메뉴가 아니라 칸 안 줄바꿈(CSV) · 확정(TSV)' },
      { keys: 'Home / End', label: '행의 처음 / 끝 열' },
      { keys: 'Ctrl+Home / Ctrl+End', label: '표의 처음 / 끝' },
      { keys: 'PageUp / PageDown', label: '한 화면 위 / 아래' },
      { keys: 'Shift+방향키', label: '범위 선택 넓히기' },
      { keys: 'Ctrl+Shift+방향키', label: '표 끝까지 범위 선택' },
      { keys: 'Shift+클릭 · 드래그', label: '범위 선택' },
      { keys: 'Ctrl+A', label: '전체 선택' },
      { keys: 'Shift+Space', label: '행 전체 선택' },
      { keys: 'Ctrl+Space', label: '열 전체 선택' },
      { keys: '행 번호 / 열 글자 클릭', label: '행 / 열 선택 (Shift 로 넓히기), 왼쪽 위 모서리는 전체' },
      { keys: '열 글자 드래그', label: '열 옮기기 — 놓을 자리에 세로선. 고른 여러 열 안에서 끌면 함께 옮긴다 (묻지 않고 옮기고, 알림의 되돌리기나 Ctrl+Z 로 되돌린다)' },
      { keys: '열 글자의 ▾', label: '열 머리 메뉴 — 그 열을 고르고 맥락 메뉴를 연다. 위쪽에 오름차순 · 내림차순 정렬, 값으로 거르기(체크 목록), 열 숨기기, 폭을 내용에 맞추기. 모두 보기만 바꾼다 — 파일의 행 순서 · 내용은 그대로이고 고친 셀의 행만 바뀐다. 키보드는 Ctrl+Space 로 열을 고르고 Alt+Enter, 또는 팔레트의 "표: …". 정렬 · 필터 중에는 행 넣기 · 복제 · 옮기기 · 채우기를 막고, 상태 줄에 상태와 "정렬 해제" · "필터 해제" · "모두 보이기"' },
      { keys: '열 경계 두 번 누르기', label: '열 폭을 내용에 맞추기 — 고른 여러 열 안의 경계면 그 열 모두 (팔레트 "표: 열 폭을 내용에 맞추기")' },
      { keys: 'Ctrl+C / Ctrl+X / Ctrl+V', label: '복사 / 잘라내기 / 붙여넣기 — 범위는 TSV 블록으로, Sheets·Excel 과 호환. 한 셀을 복사해 범위에 붙이면 범위가 그 값으로 채워진다. 마크다운 표·미리보기 표를 붙이면 머리글은 머리글 행으로, 모자라는 열·행은 늘린다' },
      { keys: 'Delete / Backspace', label: '선택한 셀 비우기' },
      { hint: { at: 'grid', label: '아래로 채우기' }, keys: 'Ctrl+D', label: '아래로 채우기 (범위의 첫 행을 아래로, 한 행이면 위 행에서)', palette: 'gridFillDown' },
      { keys: 'Ctrl+R', label: '오른쪽으로 채우기', palette: 'gridFillRight' },
      { keys: '채우기 핸들 드래그', label: '범위 오른쪽 아래 네모를 끌어 채우기 — 값 무늬를 되풀이, 끄는 방향으로 숫자 2칸 이상이 등차면 수열을 잇는다' },
      { hint: { at: 'grid', label: '찾기' }, keys: 'Ctrl+F', label: '찾기 — 그리드 위에 찾기 막대 (활성 셀 값이 짧으면 미리 채운다)', palette: 'gridFind' },
      { hint: { at: 'grid', label: '바꾸기' }, keys: 'Ctrl+H', label: '찾기 / 바꾸기 — 막대의 바꾸기 칸으로', palette: 'gridReplace' },
      { keys: 'F3 / Shift+F3', label: '다음 / 이전 찾기' },
      { keys: 'Enter / Shift+Enter (찾기 막대)', label: '다음 / 이전 찾기, Esc 로 막대를 닫고 그리드로' },
      { keys: 'Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z', label: '되돌리기 / 다시 실행 (문서 단위, 다시 실행은 둘 중 아무거나)' },
      { keys: 'Space', label: 'bool 셀 켜기 / 끄기' },
      { hint: { at: 'grid', label: '아래에 행 넣기' }, keys: 'Ctrl+Alt+=', label: '아래에 행 삽입 (선택한 행 수만큼)', palette: 'gridRowBelow' },
      { hint: { at: 'grid', label: '행 지우기' }, keys: 'Ctrl+Alt+-', label: '선택한 행 삭제', palette: 'gridRowDel' },
      { hint: { at: 'gridCols', keys: 'Ctrl+Alt+=', label: '오른쪽에 열 넣기' }, keys: '열 전체 선택 + Ctrl+Alt+=', label: '열 전체를 골랐으면(Ctrl+Space · 열 글자) 오른쪽에 열 삽입 — 고른 열 수만큼, 넣은 열이 골라진 채로 남는다 (묻지 않는다 — 알림의 되돌리기나 Ctrl+Z)', palette: 'gridColRight' },
      { hint: { at: 'gridCols', keys: 'Ctrl+Alt+-', label: '열 지우기' }, keys: '열 전체 선택 + Ctrl+Alt+-', label: '열 전체를 골랐으면 그 열 삭제 — 그 자리의 열이 골라진 채로 남는다 (묻지 않는다 — 알림의 되돌리기나 Ctrl+Z)', palette: 'gridColDel' },
      { hint: { at: 'grid', keys: 'Alt+↑ / ↓', label: '행 옮기기' }, keys: 'Alt+↑', label: '고른 행을 한 칸 위로 옮기기 — 선택이 따라간다. 옮긴 행과 자리를 바꾼 행만 git diff 에 나온다. 머리글 · 타입 행 위로는 가지 않고, _Field 시트는 블록 안에서만 (마크다운의 줄 옮기기와 같은 키)', palette: 'gridRowUp' },
      { keys: 'Alt+↓', label: '고른 행을 한 칸 아래로 옮기기', palette: 'gridRowDown' },
      { hint: { at: 'grid', label: '행 복제' }, keys: 'Shift+Alt+↓', label: '행 복제 — 고른 행 아래에 붙이고 복제본을 고른다 (마크다운의 줄 복제와 같은 키). Shift+Alt+↑ 는 복제하고 선택을 그대로', palette: 'gridRowDup' },
      { keys: '↓ / ↑ (enum 드롭다운)', label: '후보 고르기, Enter 로 확정' },
      { keys: 'F9', label: '계산식 적용 — 같은 폴더 `X_Calc.tsv` 의 식을 평가해 값 열에 써 넣는다 (바뀔 셀은 미리 노란 밑줄)', command: 'calc' },
      { keys: 'Ctrl+Alt+E', label: 'C# DTO 내보내기 — 표의 머리글로 DTO 클래스(.cs)를 만든다. 정수 열은 int, 실수 열은 float, 나머지는 string. 처음에만 경로를 묻고(파일 이름이 클래스 이름) 그 뒤로는 묻지 않고 덮어쓴다 — 경로를 바꾸려면 팔레트의 "C# DTO 내보내기 — 경로 · 클래스 이름 바꾸기"', command: 'exportDto' },
    ],
  },
  {
    scope: '팔레트 · 파일 검색',
    intro: '검색어가 없으면 최근에 팔레트로 실행한 명령 · 최근에 연 파일이 위에 온다("최근" 표시). 팔레트 · 파일 검색 · 도움말 · 폴더 가져오기 같은 창이 떠 있는 동안에는 대화상자와 같이 전역 단축키(저장 · 창 이동 · 탭 닫기 …)가 동작하지 않는다.',
    items: [
      { keys: '글자 입력', label: '필터 (띄어쓰기 없이 글자 순서만 맞아도 찾는다). 순위가 같으면 최근 것이 먼저' },
      { keys: '↑ / ↓', label: '항목 이동' },
      { keys: 'Enter', label: '실행 / 열기' },
      { keys: 'Esc', label: '닫기' },
      { keys: 'Ctrl+Enter (파일 검색)', label: '오른쪽 창에 열기 — 분할한 옆 창에(없으면 오른쪽으로 나눈다). 마우스는 Ctrl+클릭' },
      { keys: '이름:12 (파일 검색)', label: '그 파일의 12번째 줄로 — 표는 그 행. 이름은 글자 순서만 맞으면 된다' },
      { keys: '#제목 (파일 검색)', label: '지금 문서(.md)의 제목으로 — # 만 치면 제목이 전부 나오고, 글자를 더 치면 거른다' },
      { keys: 'Ctrl+Shift+P / Ctrl+P / F1 (창이 떠 있을 때)', label: '그 창을 연 키를 다시 누르면 닫는다. 팔레트 · 파일 검색 · 도움말끼리는 서로의 키로 바로 넘어간다 (가져오기 창은 Ctrl+Shift+O 로 닫는다)' },
    ],
  },
  {
    scope: '전체 검색',
    intro: 'Ctrl+Alt+F 또는 파일 검색 목록 맨 아래의 "본문에서 … 찾기" 로 연다. 다시 열면 앞의 찾을 글자가 그대로다. 큰 폴더는 나눠 읽으며 "n / m개 읽음" 을 보이고, 결과가 1000줄을 넘으면 멈춘다.',
    items: [
      { keys: '글자 입력', label: '찾기 — 치기를 멈추면 찾는다. 대소문자는 가리지 않고 정규식은 아니다' },
      { keys: '↑ / ↓ · PageUp / PageDown', label: '결과 고르기 — 파일 머리와 줄' },
      { keys: 'Enter', label: '그 줄로 (맞은 글자를 고른 채로). 표는 그 셀, 파일 머리는 파일만 연다' },
      { keys: 'Ctrl+Enter', label: '오른쪽 창에 열고 그 줄로' },
      { keys: 'Tab → 범위 단추', label: '범위 바꾸기 — 전체 / 현재 폴더(지금 문서의 폴더와 그 아래)' },
      { keys: 'Esc · Ctrl+Alt+F', label: '닫기' },
    ],
  },
]

/** SHORTCUTS.md 본문. 생성 스크립트와 테스트가 같이 쓴다 */
export function renderShortcutsMarkdown() {
  const lines = [
    '# JayDocs 단축키',
    '',
    '이 파일은 `src/lib/shortcuts-table.mjs` 에서 `npm run shortcuts` 로 만든다. **직접 고치지 말고 표를 고친 뒤 다시 생성**한다.',
    '앱 안에서는 `F1` 로 같은 내용을 본다. Mac 에서는 `Ctrl` 을 `⌘` 로 읽는다.',
    '',
  ]
  for (const g of SHORTCUTS) {
    lines.push(`## ${g.scope}`, '')
    if (g.intro) lines.push(g.intro, '')
    lines.push('| 키 | 동작 |', '|---|---|')
    for (const s of g.items) {
      const note = s.note ? ` _(${s.note})_` : ''
      lines.push(`| \`${s.keys.replace(/\|/g, '\\|')}\` | ${s.label}${note} |`)
    }
    lines.push('')
  }
  return lines.join('\n')
}
