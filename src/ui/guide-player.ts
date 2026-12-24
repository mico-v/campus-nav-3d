import type { GuideStep } from '../navigation/guide'

const glyphs = {
  start:'M12 21V4m-7 7 7-7 7 7',
  left:'M19 21v-8q0-5-5-5H4m6-6L4 8l6 6',
  right:'M5 21v-8q0-5 5-5h10m-6-6 6 6-6 6',
  via:'M12 3 21 12 12 21 3 12Z',
  'turn-around':'M19 21V10a7 7 0 0 0-14 0v7m-3-4 3 4 4-4',
  finish:'M5 22V3h14l-4 5 4 5H5',
}

export function turnIcon(step: GuideStep) {
  return `<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" style="vertical-align:middle;margin-right:5px" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"><path d="${glyphs[step.type]}"/></svg>`
}

// User-initiated rehearsal only. Never advance from GPS or simulate a location fix.
export function guidePlayer(host: HTMLElement, steps: GuideStep[], index: () => number, go: (n:number) => void) {
  const button = (label: string) => {
    const el = document.createElement('button')
    el.type = 'button'
    el.textContent = label
    el.setAttribute('aria-pressed','false')
    host.append(el)
    return el
  }
  const play = button('自动预览')
  const voice = button('语音关闭')
  const synth = window.speechSynthesis
  voice.hidden = !synth || !window.SpeechSynthesisUtterance
  let enabled = false
  let timer: number | undefined
  function speak() {
    if (!enabled) return
    synth.cancel()
    const step = steps[index()]
    if (!step) return
    const utterance = new SpeechSynthesisUtterance(step.text)
    utterance.lang = 'zh-CN'
    utterance.onerror = e => {
      if (['canceled','interrupted'].includes(e.error)) return
      enabled = false
      voice.textContent = '语音不可用'
      voice.setAttribute('aria-pressed','false')
    }
    synth.speak(utterance)
  }
  function pause() {
    window.clearInterval(timer)
    timer = undefined
    play.textContent = '自动预览'
    play.setAttribute('aria-pressed','false')
    if (enabled) synth.cancel()
  }
  function sync() {
    if (index() === steps.length-1 || index() < 0) pause()
    speak()
  }
  voice.onclick = () => {
    enabled = !enabled
    voice.textContent = enabled ? '语音开启' : '语音关闭'
    voice.setAttribute('aria-pressed',String(enabled))
    if (!enabled) synth.cancel()
    else if (index() < 0) go(0)
    else speak()
  }
  play.onclick = () => {
    if (timer !== undefined) return pause()
    timer = window.setInterval(() => {
      if (!host.isConnected || document.hidden) return pause()
      if (!enabled || !synth.speaking) go(index()+1)
    }, 4300)
    play.textContent = '暂停预览'
    play.setAttribute('aria-pressed','true')
    go(index() < 0 || index() === steps.length-1 ? 0 : index())
  }
  const visibility = () => { if (document.hidden) pause() }
  document.addEventListener('visibilitychange',visibility)
  return { pause, sync, dispose() {
    pause()
    document.removeEventListener('visibilitychange',visibility)
  } }
}
