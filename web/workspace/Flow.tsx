import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft } from 'lucide-react'

// A subpage keeps its parent's React tree mounted, including pending uploads and unsaved fields.
const views: { back: () => void; element: HTMLElement }[] = []
export function leaveView(action: () => void) {
  if (document.querySelector('.decision')) return
  const v = views.at(-1)
  if (!v) return action()
  v.back()
  requestAnimationFrame(() => {
    if (!v.element.isConnected && !views.length) action()
  })
}
export function Flow({
  title,
  close,
  children,
  writer = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  writer?: boolean
}) {
  const el = useRef<HTMLElement>(null)
  const latest = useRef(close)
  latest.current = close
  useLayoutEffect(() => {
    const view = { back: () => latest.current(), element: el.current! }
    const previous = document.activeElement as HTMLElement | null
    const y = window.scrollY
    views.push(view)
    window.scrollTo(0, 0)
    view.element.focus({ preventScroll: true })
    function escape(e: KeyboardEvent) {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        views.at(-1) === view &&
        !document.querySelector('dialog[open],.decision')
      ) {
        e.preventDefault()
        view.back()
      }
    }
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('keydown', escape)
      const last = views.at(-1) === view
      views.splice(views.indexOf(view), 1)
      if (last)
        requestAnimationFrame(() => {
          if (previous?.isConnected) previous.focus({ preventScroll: true })
          window.scrollTo(0, y)
        })
    }
  }, [])
  const content = (
    <section
      className={'flow-page ' + (writer ? 'writer' : 'ws')}
      tabIndex={-1}
      ref={el}
      aria-label={title}
    >
      {!writer && (
        <div className="ws-top">
          <button aria-label="关闭" onClick={close}>
            <ArrowLeft size={17} />
            返回
          </button>
          <h2>{title}</h2>
        </div>
      )}
      {writer ? children : <div className="ws-stack ws-inner">{children}</div>}
    </section>
  )
  const host = document.getElementById('workflow')
  return host ? createPortal(content, host) : content
}

// These confirmations replace native confirm/prompt. Keep the precise message
// (including account, user copy and attachments) as text, never HTML.
function decision(message: string, initial?: string) {
  return new Promise<string | null>((resolve) => {
    if (document.querySelector('.decision')) return resolve(null)
    const prev = document.activeElement as HTMLElement | null
    const y = window.scrollY
    const parent =
      document.querySelector('.flow-page:last-child .ws-inner,.flow-page.writer:last-child') ||
      document.querySelector('main') ||
      document.body
    const box = document.createElement('section')
    box.className = 'decision card'
    box.setAttribute('aria-label', '操作核对')
    const text = document.createElement('p')
    text.textContent = message
    box.append(text)
    const input = document.createElement('input')
    if (initial !== undefined) {
      input.value = initial
      input.setAttribute('aria-label', message)
      box.append(input)
    }
    const yes = document.createElement('button'),
      no = document.createElement('button')
    yes.textContent = '确认继续'
    no.textContent = '取消'
    yes.className = 'primary ws-cta'
    no.className = 'secondary'
    box.append(no, yes)
    const siblings = Array.from([...parent.children, ...document.querySelectorAll('.ws-top')]).filter(
      (c): c is HTMLElement => c instanceof HTMLElement && !c.inert,
    )
    siblings.forEach((c) => (c.inert = true))
    parent.prepend(box)
    function finish(value: string | null) {
      window.removeEventListener('keydown', escape, true)
      box.remove()
      siblings.forEach((c) => (c.inert = false))
      prev?.focus({ preventScroll: true })
      window.scrollTo(0, y)
      resolve(value)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        finish(null)
      }
    }
    window.addEventListener('keydown', escape, true)
    no.onclick = () => finish(null)
    yes.onclick = () => finish(initial === undefined ? 'ok' : input.value)
    box.scrollIntoView({ block: 'center' })
    ;(initial === undefined ? no : input).focus({ preventScroll: true })
  })
}
export const approve = async (message: string) => (await decision(message)) === 'ok'
export const askText = (message: string, initial = '') => decision(message, initial)
