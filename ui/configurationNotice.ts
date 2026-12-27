export const SUCCESS_NOTICE_MS = 3_000

type NoticeState = 'loading' | 'saving' | 'saved' | 'error'

export function createConfigurationNotice(channel: 'preferences' | 'documents') {
  const banner = document.createElement('div')
  const side = channel === 'preferences' ? 'right' : 'left'
  const zIndex = channel === 'preferences' ? 2147483647 : 2147483646
  const maxWidth = channel === 'preferences' ? 'min(460px,90vw)' : '48vw'
  const statusAttribute = channel === 'preferences' ? 'data-saio-save-status' : 'data-saio-document-status'
  banner.style.cssText = `position:fixed;bottom:8px;${side}:8px;z-index:${zIndex};max-width:${maxWidth};padding:8px 12px;border:1px solid currentColor;border-radius:6px;background:var(--surface,#202124);color:var(--text,#fff);font:12px system-ui;overflow-wrap:anywhere`
  let dismissTimer: ReturnType<typeof setTimeout> | undefined

  return (state: NoticeState, message: string, retry?: () => void) => {
    clearTimeout(dismissTimer)
    banner.hidden = false
    banner.setAttribute(statusAttribute, state)
    banner.setAttribute('role', state === 'error' ? 'alert' : 'status')
    banner.replaceChildren(document.createTextNode(message))
    if (retry) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = '重试 / Retry'
      button.style.marginLeft = '8px'
      button.onclick = retry
      banner.append(button)
    }
    if (!banner.isConnected) document.body.append(banner)
    dismissTimer = state === 'saved'
      ? setTimeout(() => { banner.hidden = true }, SUCCESS_NOTICE_MS)
      : undefined
  }
}
