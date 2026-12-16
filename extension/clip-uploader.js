// 네이버 클립 크리에이터(clipcreators.naver.com) 화면에서 실행 (격리된 world).
// 커넥트노트가 만든 MP4 를 업로드 칸(input[type=file])에 넣고, 설명란이 보이면 문구를 채운다.
// 업로드(게시) 버튼은 누르지 않는다 — 사용자가 확인하고 직접 누른다.
// 화면 구조가 공개되어 있지 않아 글자·속성으로 찾는다. 안 맞으면 아래 SELECTORS / 문구를 고치면 된다.
;(() => {
  if (window.__connectNoteClipUploader) return
  window.__connectNoteClipUploader = true
  if (window.top !== window) return

  const SELECTORS = {
    fileInput: 'input[type="file"][accept*="video"], input[type="file"][accept*="mp4"], input[type="file"]',
    // 업로드 화면을 여는 버튼 (대시보드 우측 상단 "+ 업로드" 등)
    uploadButtonText: /^\s*\+?\s*(업로드|클립\s*업로드|동영상\s*업로드|올리기|새\s*클립)\s*$/,
    // 설명/제목 입력칸 후보
    captionField: 'textarea, [contenteditable="true"]',
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const alive = () => Boolean(chrome.runtime?.id)

  async function waitFor(fn, timeoutMs, intervalMs = 400) {
    const end = Date.now() + timeoutMs
    while (Date.now() < end) {
      const value = fn()
      if (value) return value
      await sleep(intervalMs)
    }
    return null
  }

  function visible(el) {
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }

  function findUploadButton() {
    const candidates = [...document.querySelectorAll('button, a, [role="button"]')]
    return candidates.find((el) => visible(el) && SELECTORS.uploadButtonText.test(el.textContent || "")) ?? null
  }

  function findFileInput() {
    const inputs = [...document.querySelectorAll(SELECTORS.fileInput)]
    return inputs.find((i) => /video|mp4/i.test(i.accept || "")) ?? inputs[0] ?? null
  }

  async function dataUrlToFile(dataUrl, fileName) {
    const blob = await (await fetch(dataUrl)).blob()
    return new File([blob], fileName, { type: "video/mp4", lastModified: Date.now() })
  }

  function setFiles(input, file) {
    const transfer = new DataTransfer()
    transfer.items.add(file)
    input.files = transfer.files
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  }

  /** 드래그 앤 드롭 영역만 있고 file input 이 숨겨진 경우를 위한 대안 */
  function dropFile(file) {
    const zone =
      [...document.querySelectorAll("[class*='drop'], [class*='Drop'], [class*='upload'], [class*='Upload']")].find(visible) ??
      document.body
    const transfer = new DataTransfer()
    transfer.items.add(file)
    for (const type of ["dragenter", "dragover", "drop"]) {
      zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }))
    }
  }

  /** React 등이 값을 인식하도록 네이티브 setter 로 넣는다 */
  function fillField(el, text) {
    if (el.isContentEditable) {
      el.focus()
      document.execCommand("selectAll", false)
      document.execCommand("insertText", false, text)
      return true
    }
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
    if (!setter) return false
    el.focus()
    setter.call(el, text)
    el.dispatchEvent(new Event("input", { bubbles: true }))
    el.dispatchEvent(new Event("change", { bubbles: true }))
    return true
  }

  function labelOf(el) {
    const parts = [el.getAttribute("placeholder"), el.getAttribute("aria-label"), el.getAttribute("name"), el.id]
    const label = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null
    if (label) parts.push(label.textContent)
    parts.push(el.closest("div")?.previousElementSibling?.textContent)
    return parts.filter(Boolean).join(" ")
  }

  async function fillCaption(title, caption) {
    const filled = []
    const fields = await waitFor(() => {
      const list = [...document.querySelectorAll(SELECTORS.captionField)].filter(visible)
      return list.length ? list : null
    }, 60_000, 800)
    if (!fields) return filled

    const titleInput = [...document.querySelectorAll('input[type="text"], input:not([type])')]
      .filter(visible)
      .find((el) => /제목|title/i.test(labelOf(el)))
    if (titleInput && !titleInput.value && fillField(titleInput, title.slice(0, 50))) filled.push("제목")

    const desc =
      fields.find((el) => /설명|내용|소개|description|caption/i.test(labelOf(el))) ??
      fields.find((el) => el instanceof HTMLTextAreaElement) ??
      null
    if (desc && !(desc.value || desc.textContent || "").trim() && fillField(desc, caption)) filled.push("설명")
    return filled
  }

  async function upload(payload) {
    let input = findFileInput()
    if (!input) {
      const button = await waitFor(findUploadButton, 15_000)
      if (button) {
        button.click()
        input = await waitFor(findFileInput, 15_000)
      }
    }

    const file = await dataUrlToFile(payload.dataUrl, payload.fileName)
    if (input) setFiles(input, file)
    else dropFile(file)

    // 업로드가 시작되면 설명 입력 화면이 나온다 → 채워 본다
    const filled = await fillCaption(payload.title || "", payload.caption || "")
    if (!input && filled.length === 0) {
      return {
        ok: false,
        message: "클립 업로드 칸을 찾지 못했어요. 열린 화면에서 MP4를 직접 올려 주세요 (설명란 문구는 앱에서 복사할 수 있어요).",
      }
    }
    const missing = ["설명"].filter((f) => !filled.includes(f))
    return {
      ok: true,
      filled,
      message: missing.length ? "설명란은 자동으로 채우지 못했어요. 앱의 '설명란 문구 복사'로 붙여넣어 주세요." : null,
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "cn-upload-clip") return false
    upload(message.payload)
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, message: String(e?.message || e) }))
    return true
  })

  if (alive()) {
    try {
      chrome.runtime.sendMessage({ type: "clip-ready" }).catch(() => {})
    } catch {
      // 확장 프로그램이 새로고침된 뒤 남은 스크립트
    }
  }
})()
