// 네이버 클립 크리에이터(clipcreators.naver.com) 화면에서 실행 (격리된 world).
// 커넥트노트가 만든 MP4 를 업로드 칸(input[type=file])에 넣고, 이어서 나오는 입력 화면에
// 제목·설명(구매 링크 포함)·해시태그(최대 5개)·카테고리를 채운다.
// 업로드(게시) 버튼은 누르지 않는다 — 사용자가 확인하고 직접 누른다.
// 화면 구조가 공개되어 있지 않아 "라벨 글자"로 칸을 찾는다. 안 맞으면 아래 LABELS / SELECTORS 를 고치면 된다.
;(() => {
  if (window.__connectNoteClipUploader) return
  window.__connectNoteClipUploader = true
  if (window.top !== window) return

  const MAX_HASHTAGS = 5

  const SELECTORS = {
    fileInput: 'input[type="file"][accept*="video"], input[type="file"][accept*="mp4"], input[type="file"]',
    textField: 'textarea, input[type="text"], input:not([type]), [contenteditable="true"], [contenteditable=""]',
    choiceTrigger: 'select, button, [role="combobox"], [role="button"], [aria-haspopup], [class*="select" i], [class*="dropdown" i]',
    option: '[role="option"], [role="menuitem"], [role="radio"], li, button, label, [class*="option" i], [class*="item" i]',
  }

  const LABELS = {
    uploadButton: /^\s*\+?\s*(업로드|클립\s*업로드|동영상\s*업로드|올리기|새\s*클립|만들기)\s*$/,
    title: /제목|title/i,
    description: /설명|내용|소개|본문|description|caption/i,
    hashtag: /해시\s*태그|태그|hashtag|#/i,
    category: /카테고리|분류|주제|category/i,
  }

  // 카테고리 이름이 화면과 다를 때 쓸 비슷한 말
  const CATEGORY_SYNONYMS = {
    쇼핑: ["쇼핑", "커머스", "상품", "리뷰", "구매", "추천템"],
    리빙: ["리빙", "생활", "인테리어", "살림", "홈", "가구"],
    인테리어: ["인테리어", "리빙", "홈", "집꾸미기"],
    뷰티: ["뷰티", "메이크업", "화장품", "스킨케어"],
    패션: ["패션", "의류", "스타일", "코디"],
    푸드: ["푸드", "음식", "요리", "맛집", "레시피", "먹방"],
    요리: ["요리", "레시피", "푸드", "음식"],
    육아: ["육아", "키즈", "아기", "출산", "엄마"],
    키즈: ["키즈", "육아", "아이", "어린이"],
    반려동물: ["반려동물", "펫", "동물", "강아지", "고양이"],
    IT: ["IT", "테크", "전자", "디지털", "가전", "과학"],
    테크: ["테크", "IT", "디지털", "가전"],
    건강: ["건강", "운동", "헬스", "스포츠", "피트니스"],
    운동: ["운동", "스포츠", "헬스", "피트니스"],
    여행: ["여행", "캠핑", "아웃도어"],
    자동차: ["자동차", "차량", "모빌리티"],
    취미: ["취미", "DIY", "만들기", "공예"],
    일상: ["일상", "라이프", "브이로그", "생활"],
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
    if (!el || !el.isConnected) return false
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return false
    const style = getComputedStyle(el)
    return style.visibility !== "hidden" && style.display !== "none"
  }

  const norm = (text) => (text || "").replace(/[\s·・/,&>]+/g, "").toLowerCase()

  /** 요소에 직접 붙은 글자 (자식 요소 글자 제외) */
  function ownText(el) {
    let text = ""
    for (const node of el.childNodes) if (node.nodeType === Node.TEXT_NODE) text += node.textContent
    return text.trim()
  }

  function attrLabel(el) {
    const parts = [el.getAttribute("placeholder"), el.getAttribute("aria-label"), el.getAttribute("name"), el.id, el.getAttribute("data-placeholder")]
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
      if (label) parts.push(label.textContent)
    }
    const labelledBy = el.getAttribute("aria-labelledby")
    if (labelledBy) parts.push(...labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent))
    return parts.filter(Boolean).join(" ")
  }

  /**
   * 라벨 글자로 입력칸을 찾는다.
   * ① 칸 자체의 placeholder / aria-label / label[for] ② 화면에 쓰인 짧은 라벨 글자 근처(조상 5단계 안)의 칸
   */
  function fieldByLabel(labelRe, selector, used = new Set()) {
    const ok = (el) => visible(el) && !used.has(el) && !el.disabled && !el.readOnly
    const direct = [...document.querySelectorAll(selector)].find((el) => ok(el) && labelRe.test(attrLabel(el)))
    if (direct) return direct

    const labels = [...document.querySelectorAll("label, span, strong, em, p, div, dt, th, h2, h3, h4, legend")].filter((el) => {
      const text = ownText(el)
      return text && text.length <= 20 && labelRe.test(text) && visible(el)
    })
    for (const label of labels) {
      let node = label
      for (let depth = 0; depth < 5 && node; depth += 1) {
        const found = [...node.querySelectorAll(selector)].find(ok)
        if (found) return found
        node = node.parentElement
      }
    }
    return null
  }

  function findUploadButton() {
    const candidates = [...document.querySelectorAll('button, a, [role="button"]')]
    return candidates.find((el) => visible(el) && LABELS.uploadButton.test(el.textContent || "")) ?? null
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
      [...document.querySelectorAll("[class*='drop' i], [class*='upload' i]")].find(visible) ?? document.body
    const transfer = new DataTransfer()
    transfer.items.add(file)
    for (const type of ["dragenter", "dragover", "drop"]) {
      zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }))
    }
  }

  function currentText(el) {
    return (el.isContentEditable ? el.innerText : el.value) || ""
  }

  /** React 등 프레임워크가 값을 인식하도록 네이티브 setter / 입력 명령 / 붙여넣기 순으로 넣는다 */
  function setText(el, text) {
    const value = el.maxLength > 0 ? text.slice(0, el.maxLength) : text
    el.focus()
    if (el.isContentEditable) {
      const selection = window.getSelection()
      selection.selectAllChildren(el)
      document.execCommand("insertText", false, value)
      if (!norm(el.innerText).includes(norm(value).slice(0, 10))) {
        const transfer = new DataTransfer()
        transfer.setData("text/plain", value)
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }))
      }
      el.dispatchEvent(new InputEvent("input", { bubbles: true }))
    } else {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value)
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }))
      el.dispatchEvent(new Event("change", { bubbles: true }))
    }
    return norm(currentText(el)).includes(norm(value).slice(0, 10))
  }

  function pressEnter(el) {
    const opts = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }
    el.dispatchEvent(new KeyboardEvent("keydown", opts))
    el.dispatchEvent(new KeyboardEvent("keypress", opts))
    el.dispatchEvent(new KeyboardEvent("keyup", opts))
  }

  // -------------------------------------------------------------------------
  // 입력 항목별 채우기
  // -------------------------------------------------------------------------
  function fillTitle(title, used) {
    const input = fieldByLabel(LABELS.title, 'input[type="text"], input:not([type]), textarea', used)
    if (!input || !title) return false
    used.add(input)
    if (currentText(input).trim()) return true // 이미 들어가 있으면 (예: 파일 이름) 그대로 둔다
    return setText(input, title.slice(0, 50))
  }

  function fillDescription(caption, used) {
    const field = fieldByLabel(LABELS.description, 'textarea, [contenteditable="true"], [contenteditable=""]', used)
    if (!field || !caption) return false
    used.add(field)
    return setText(field, caption)
  }

  async function fillHashtags(tags, used) {
    const list = tags.slice(0, MAX_HASHTAGS)
    if (!list.length) return false
    const field = fieldByLabel(LABELS.hashtag, SELECTORS.textField, used)
    if (!field) return false
    used.add(field)

    // 여러 줄 칸이면 한 번에 "#a #b ..." 로 넣는다
    if (field instanceof HTMLTextAreaElement || field.isContentEditable) return setText(field, list.map((t) => `#${t}`).join(" "))

    // 한 줄 칸: 태그 하나 입력 → Enter → 칸이 비워지면(칩으로 바뀌면) 다음 태그
    for (let i = 0; i < list.length; i += 1) {
      setText(field, list[i])
      pressEnter(field)
      await sleep(250)
      if (i === 0 && currentText(field).trim()) {
        // Enter 로 칩이 안 만들어지는 칸 → 띄어쓰기로 구분해 한 번에 넣는다
        return setText(field, list.map((t) => `#${t}`).join(" "))
      }
    }
    field.blur()
    return true
  }

  function categoryTerms(category) {
    const tokens = category.split(/[·・/,\s]+/).filter(Boolean)
    const terms = new Set([category, ...tokens])
    for (const token of tokens) for (const s of CATEGORY_SYNONYMS[token] ?? []) terms.add(s)
    return [...terms]
  }

  /** 후보 글자들 중 카테고리와 가장 잘 맞는 것 */
  function bestMatch(items, getText, category) {
    const target = norm(category)
    const terms = categoryTerms(category).map(norm)
    let best = null
    let bestScore = 0
    for (const item of items) {
      const text = norm(getText(item))
      if (!text || text.length > 20) continue
      let score = text === target ? 100 : 0
      terms.forEach((term, rank) => {
        if (term && (text.includes(term) || term.includes(text))) score = Math.max(score, 50 - rank)
      })
      if (score > bestScore) {
        best = item
        bestScore = score
      }
    }
    return best
  }

  async function fillCategory(category, used) {
    if (!category) return false
    // ① 기본 select
    const select = fieldByLabel(LABELS.category, "select", used)
    if (select) {
      const option = bestMatch([...select.options], (o) => o.textContent, category)
      if (!option) return false
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, option.value)
      select.dispatchEvent(new Event("change", { bubbles: true }))
      return true
    }

    // ② 라벨 근처에 선택지(칩/라디오)가 이미 펼쳐져 있는 경우
    const label = [...document.querySelectorAll("label, span, strong, p, div, dt, th, h3, h4, legend")].find(
      (el) => visible(el) && ownText(el).length <= 20 && LABELS.category.test(ownText(el)),
    )
    if (label) {
      let node = label.parentElement
      for (let depth = 0; depth < 4 && node; depth += 1) {
        const chips = [...node.querySelectorAll('[role="radio"], input[type="radio"] + label, label, button')].filter(
          (el) => visible(el) && el !== label,
        )
        const chip = bestMatch(chips, (el) => el.textContent, category)
        if (chip) {
          chip.click()
          return true
        }
        node = node.parentElement
      }
    }

    // ③ 드롭다운: 열고 → 펼쳐진 목록에서 고른다
    const trigger = fieldByLabel(LABELS.category, SELECTORS.choiceTrigger, used)
    if (!trigger) return false
    const before = new Set(document.querySelectorAll(SELECTORS.option))
    trigger.click()
    await sleep(500)
    const opened = [...document.querySelectorAll(SELECTORS.option)].filter((el) => visible(el) && !trigger.contains(el))
    // 새로 나타난 항목을 우선
    const fresh = opened.filter((el) => !before.has(el))
    const option = bestMatch(fresh.length ? fresh : opened, (el) => el.textContent, category)
    if (!option) {
      trigger.click() // 닫기
      return false
    }
    option.click()
    return true
  }

  // -------------------------------------------------------------------------
  // 전체 흐름
  // -------------------------------------------------------------------------
  async function fillDetails(payload) {
    // 영상이 올라가면 입력 화면이 나온다 → 설명칸이 보일 때까지 기다린다 (업로드 처리 시간 고려)
    await waitFor(
      () => fieldByLabel(LABELS.description, 'textarea, [contenteditable="true"], [contenteditable=""]') ?? fieldByLabel(LABELS.title, SELECTORS.textField),
      180_000,
      1000,
    )
    await sleep(800) // 화면이 다 그려질 시간

    const used = new Set()
    const filled = []
    if (fillTitle(payload.title || "", used)) filled.push("제목")
    if (fillDescription(payload.caption || "", used)) filled.push("설명")
    await sleep(200)
    if (await fillHashtags(Array.isArray(payload.hashtags) ? payload.hashtags : [], used)) filled.push("해시태그")
    await sleep(200)
    if (await fillCategory(typeof payload.category === "string" ? payload.category : "", used)) filled.push("카테고리")

    // 설명이 아직 안 들어갔으면 화면이 늦게 바뀐 것일 수 있어 한 번 더
    if (!filled.includes("설명")) {
      await sleep(2000)
      if (fillDescription(payload.caption || "", new Set(used))) filled.push("설명")
    }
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

    const filled = await fillDetails(payload)
    if (!input && filled.length === 0) {
      return {
        ok: false,
        message: "클립 업로드 칸을 찾지 못했어요. 열린 화면에서 MP4를 직접 올려 주세요 (설명·해시태그는 앱에서 복사할 수 있어요).",
      }
    }
    const wanted = ["설명", "해시태그", "카테고리"]
    const missing = wanted.filter((f) => !filled.includes(f))
    return {
      ok: true,
      filled,
      message: missing.length ? `${missing.join("·")}은(는) 자동으로 채우지 못했어요. 앱의 복사 버튼으로 붙여넣거나 직접 선택해 주세요.` : null,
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
