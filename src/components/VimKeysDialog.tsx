import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { VIM_KEYS, keyLabel, resetVimKeys, setVimKeySide, toggleVimKeySide, useVimKeysVersion, vimKeySide, vimKeysChanged, type VimKeySide } from '../lib/vimKeys'
import './VimKeysDialog.css'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const SIDE_LABEL: Record<VimKeySide, string> = { app: '앱', vim: 'Vim' }
const FOCUSABLE = 'table[tabindex], button:not([disabled]):not([tabindex="-1"])'

/**
 * Vim 키 충돌 고르기 (DESIGN §71) — 팔레트 "Vim: 키 충돌 고르기" · 상단 Vim 단추와 편집기의 맥락 메뉴(`Alt+Enter`)로 연다.
 * 표(`lib/vimKeys.ts`)의 키마다 앱 / Vim 중 받을 쪽을 고른다. 고르면 바로 적용되고 이 브라우저에 남는다.
 *
 * 키: ↑ / ↓ 줄 · ← 앱 · → Vim · Space 바꾸기 · Enter · Esc 닫기 · Tab 은 창 안에서만 돈다(DESIGN §24.6 N4).
 * 닫으면 연 자리로 포커스가 돌아간다(부르는 쪽 `onClose`).
 */
export function VimKeysDialog({ onClose }: { onClose: () => void }) {
  useVimKeysVersion()
  const [cur, setCur] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const titleId = useId()
  const rowId = (i: number) => `${titleId}-row${i}`

  useLayoutEffect(() => { table.current?.focus() }, [])

  // 떠 있는 동안 포커스가 창 밖으로 나가면(바깥 클릭 · 늦게 도는 포커스 이동) 표로 도로 가져온다
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target)) table.current?.focus()
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [])

  // 고른 줄이 보이게 (창이 낮을 때)
  useEffect(() => { document.getElementById(rowId(cur))?.scrollIntoView({ block: 'nearest' }) })

  const onBoxKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return }
    if (e.key === 'Tab') {
      const items = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
      e.preventDefault()
      if (!items.length) return
      const i = items.indexOf(document.activeElement as HTMLElement)
      items[e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i < 0 || i === items.length - 1 ? 0 : i + 1)].focus()
    }
  }

  const onTableKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return
    const code = VIM_KEYS[cur].code
    let handled = true
    switch (e.key) {
      case 'ArrowUp': setCur((i) => Math.max(0, i - 1)); break
      case 'ArrowDown': setCur((i) => Math.min(VIM_KEYS.length - 1, i + 1)); break
      case 'Home': setCur(0); break
      case 'End': setCur(VIM_KEYS.length - 1); break
      case 'ArrowLeft': setVimKeySide(code, 'app'); break
      case 'ArrowRight': setVimKeySide(code, 'vim'); break
      case ' ': toggleVimKeySide(code); break
      case 'Enter': onClose(); break
      default: handled = false
    }
    if (handled) { e.preventDefault(); e.stopPropagation() }
  }

  const pick = (i: number, side: VimKeySide) => {
    setCur(i)
    setVimKeySide(VIM_KEYS[i].code, side)
    table.current?.focus()
  }

  return (
    <div className="overlay is-dialog" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose() } }}>
      <div ref={box} className="palette dialog vimkeys" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onBoxKey}>
        <div className="dialog-title" id={titleId}>Vim 키 충돌 고르기</div>
        <div className="dialog-hint">
          앱과 Vim 이 둘 다 쓰는 키를 어느 쪽이 받을지 고릅니다. ↑ ↓ 줄 · ← 앱 · → Vim · Space 바꾸기 · Esc 닫기 — 바로 적용되고 이 브라우저에 기억합니다.
        </div>
        <table
          ref={table}
          className="vimkeys-table"
          role="grid"
          tabIndex={0}
          aria-labelledby={titleId}
          aria-activedescendant={rowId(cur)}
          onKeyDown={onTableKey}
        >
          <thead>
            <tr><th>키</th><th>앱 동작</th><th>Vim 동작 (Normal)</th><th>받는 쪽</th></tr>
          </thead>
          <tbody>
            {VIM_KEYS.map((r, i) => {
              const side = vimKeySide(r.code)
              return (
                <tr key={r.code} id={rowId(i)} className={i === cur ? 'is-hl' : undefined} aria-selected={i === cur} onMouseDown={() => setCur(i)}>
                  <td className="vimkeys-key">{keyLabel(r)}</td>
                  <td className={side === 'app' ? 'is-on' : undefined}>{r.app}</td>
                  <td className={side === 'vim' ? 'is-on' : undefined}>{r.vim}{r.vimInsert && <span className="muted"> · Insert: {r.vimInsert}</span>}</td>
                  <td>
                    <span className="vimkeys-side" role="group" aria-label={`${keyLabel(r)} 받는 쪽`}>
                      {(['app', 'vim'] as const).map((s) => (
                        <button key={s} tabIndex={-1} aria-pressed={side === s} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i, s)}>{SIDE_LABEL[s]}</button>
                      ))}
                    </span>
                    {/* 기본과 다를 때만 보인다 — 자리는 늘 두어 표 폭이 흔들리지 않게 */}
                    <span className={'vimkeys-def' + (side === r.def ? ' is-same' : '')} aria-hidden={side === r.def}>기본 {SIDE_LABEL[r.def]}</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="dialog-hint">
          Insert 모드에서 Vim 이 받는 것은 {keyLabel({ key: 'D' })}(내어쓰기) 하나 — 나머지는 Insert 에서 늘 앱입니다. {keyLabel({ key: 'S' })} 저장 · {keyLabel({ key: 'H' })} 바꾸기는 늘 앱.
          {isMac && ' Mac: Vim 은 ⌘ 를 받지 않아 ⌘ 키는 고른 쪽과 상관없이 앱이고, Vim 의 뜻은 Ctrl 키로 됩니다 — 이 표가 갈리는 것은 Windows 입니다.'}
        </div>
        <div className="info-actions">
          <button onClick={() => { resetVimKeys(); table.current?.focus() }} disabled={!vimKeysChanged()}>기본값으로</button>
          <button className="is-primary" onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  )
}
