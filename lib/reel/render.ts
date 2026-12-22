/**
 * 숏폼(9:16) 모션그래픽 렌더러.
 * 시간 t(초)를 넣으면 그 순간의 한 프레임을 캔버스에 그린다 — 미리보기(requestAnimationFrame)와
 * MP4 인코딩(프레임 단위)이 같은 함수를 쓰므로, 보이는 그대로 파일이 만들어진다.
 */
import type { ReelScene, ReelScript } from "@/lib/ai/schemas"
import { REEL_CTA_SEC, REEL_HOOK_SEC, REEL_MAX_SEC, REEL_MIN_SEC } from "@/lib/reel/images"

export const REEL_WIDTH = 1080
export const REEL_HEIGHT = 1920
export const REEL_FPS = 30

export interface ReelTheme {
  id: string
  name: string
  bgTop: string
  bgBottom: string
  accent: string
  accentText: string
}

export const REEL_THEMES: ReelTheme[] = [
  { id: "sunset", name: "선셋", bgTop: "#1a1033", bgBottom: "#3b0d2e", accent: "#ff5c7a", accentText: "#ffffff" },
  { id: "lime", name: "라임", bgTop: "#0b1a14", bgBottom: "#0f2e22", accent: "#c6ff3d", accentText: "#0b1a14" },
  { id: "ocean", name: "오션", bgTop: "#06142b", bgBottom: "#0b2f5b", accent: "#38bdf8", accentText: "#06142b" },
  { id: "butter", name: "버터", bgTop: "#1c1608", bgBottom: "#3a2a07", accent: "#ffd23f", accentText: "#1c1608" },
  { id: "clean", name: "화이트", bgTop: "#f7f5f0", bgBottom: "#ece6da", accent: "#111111", accentText: "#ffffff" },
]

/** 화면 구성. 모든 클립이 같은 모양이 되지 않게 콘텐츠마다 다른 기본값을 준다 */
export const REEL_LAYOUTS = [
  { id: "full", name: "꽉 찬 사진" },
  { id: "card", name: "사진 카드" },
] as const
export type ReelLayoutId = (typeof REEL_LAYOUTS)[number]["id"]

export type Segment =
  | { type: "hook"; start: number; end: number }
  | { type: "scene"; start: number; end: number; scene: ReelScene; index: number }
  | { type: "cta"; start: number; end: number }

export interface Timeline {
  segments: Segment[]
  total: number
}

/** 장면 길이를 정리해 전체가 REEL_MIN_SEC~REEL_MAX_SEC 가 되게 맞춘다 */
export function buildTimeline(script: ReelScript): Timeline {
  const scenes = script.scenes.filter((s) => s.headline.trim())
  const raw = scenes.map((s) => Math.min(4.5, Math.max(2.2, Number(s.durationSec) || 3)))
  const sum = raw.reduce((a, b) => a + b, 0)
  const fixed = REEL_HOOK_SEC + REEL_CTA_SEC
  const target = Math.min(REEL_MAX_SEC, Math.max(REEL_MIN_SEC, fixed + sum))
  const scale = sum > 0 ? (target - fixed) / sum : 1

  const segments: Segment[] = [{ type: "hook", start: 0, end: REEL_HOOK_SEC }]
  let cursor = REEL_HOOK_SEC
  scenes.forEach((scene, index) => {
    const d = raw[index] * scale
    segments.push({ type: "scene", start: cursor, end: cursor + d, scene, index })
    cursor += d
  })
  // 장면이 하나도 없으면 훅 뒤에 바로 CTA 를 늘려 최소 길이를 채운다
  const ctaEnd = Math.max(cursor + REEL_CTA_SEC, REEL_MIN_SEC)
  segments.push({ type: "cta", start: cursor, end: ctaEnd })
  return { segments, total: ctaEnd }
}

export interface RenderInput {
  script: ReelScript
  timeline: Timeline
  images: (ImageBitmap | HTMLImageElement | null)[]
  theme: ReelTheme
  layout: ReelLayoutId
  productName: string
  price: number | null
  /** 구매 링크가 있을 때만 '설명란 링크' 안내를 띄운다 */
  hasLink: boolean
  fontFamily: string
}

// ---------------------------------------------------------------------------
// 이징·도우미
// ---------------------------------------------------------------------------
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3)
const easeInCubic = (t: number) => Math.pow(clamp01(t), 3)
const easeOutBack = (t: number) => {
  const c1 = 1.70158
  const c3 = c1 + 1
  const x = clamp01(t)
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}
/** a~b 구간에서 0→1 진행률 */
const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a))

const EMOJI_FONT = `"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`

function isLight(hex: string): boolean {
  const n = parseInt(hex.replace("#", ""), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return r * 0.299 + g * 0.587 + b * 0.114 > 160
}

function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.replace("#", ""), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** 한국어는 공백 우선, 너무 긴 단어는 글자 단위로 줄바꿈 */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/)
  const lines: string[] = []
  let line = ""
  const push = (value: string) => {
    if (value) lines.push(value)
  }
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate
      continue
    }
    push(line)
    line = ""
    if (ctx.measureText(word).width <= maxWidth) {
      line = word
      continue
    }
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > maxWidth) {
        push(line)
        line = ch
      } else line += ch
    }
  }
  push(line)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/.$/, "")}…`
    return kept
  }
  return lines
}

/** 글자 크기를 줄여 가며 maxLines 안에 들어가게 맞춘다 */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: (size: number) => string,
  maxWidth: number,
  maxLines: number,
  startSize: number,
  minSize: number,
): { lines: string[]; size: number } {
  for (let size = startSize; size >= minSize; size -= 4) {
    ctx.font = font(size)
    const lines = wrapText(ctx, text, maxWidth, 99)
    if (lines.length <= maxLines) return { lines, size }
  }
  ctx.font = font(minSize)
  return { lines: wrapText(ctx, text, maxWidth, maxLines), size: minSize }
}

/** 이미지를 상자에 꽉 채워(cover) 그린다. zoom 으로 켄번스 효과 */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: ImageBitmap | HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom = 1,
  panX = 0,
  panY = 0,
) {
  const iw = img.width
  const ih = img.height
  const scale = Math.max(w / iw, h / ih) * zoom
  const dw = iw * scale
  const dh = ih * scale
  const dx = x + (w - dw) / 2 + panX * (dw - w) * 0.5
  const dy = y + (h - dh) / 2 + panY * (dh - h) * 0.5
  ctx.drawImage(img, dx, dy, dw, dh)
}

// ---------------------------------------------------------------------------
// 공통 레이어
// ---------------------------------------------------------------------------
function drawBackground(ctx: CanvasRenderingContext2D, t: number, theme: ReelTheme, ctaBoost: number) {
  const W = REEL_WIDTH
  const H = REEL_HEIGHT
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, theme.bgTop)
  g.addColorStop(1, theme.bgBottom)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)

  // 천천히 떠다니는 빛 번짐 3개
  const blobs = [
    { x: 0.2, y: 0.25, r: 620, sx: 0.31, sy: 0.23, a: 0.32 },
    { x: 0.85, y: 0.55, r: 720, sx: 0.19, sy: 0.27, a: 0.24 },
    { x: 0.4, y: 0.9, r: 560, sx: 0.23, sy: 0.17, a: 0.22 },
  ]
  for (const b of blobs) {
    const cx = W * (b.x + Math.sin(t * b.sx * 2) * 0.08)
    const cy = H * (b.y + Math.cos(t * b.sy * 2) * 0.05)
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, b.r)
    rg.addColorStop(0, withAlpha(theme.accent, b.a + ctaBoost * 0.18))
    rg.addColorStop(1, withAlpha(theme.accent, 0))
    ctx.fillStyle = rg
    ctx.fillRect(0, 0, W, H)
  }

  // 은은한 사선 그리드 (모션감)
  ctx.save()
  ctx.globalAlpha = isLight(theme.bgTop) ? 0.05 : 0.06
  ctx.strokeStyle = isLight(theme.bgTop) ? "#000" : "#fff"
  ctx.lineWidth = 2
  const offset = (t * 40) % 120
  for (let x = -H; x < W + H; x += 120) {
    ctx.beginPath()
    ctx.moveTo(x + offset, 0)
    ctx.lineTo(x + offset - H * 0.35, H)
    ctx.stroke()
  }
  ctx.restore()
}

function textColors(theme: ReelTheme) {
  const light = isLight(theme.bgTop)
  return { main: light ? "#111111" : "#ffffff", sub: light ? "rgba(17,17,17,0.72)" : "rgba(255,255,255,0.82)" }
}

/** onPhoto: 상단이 사진 위에 겹칠 때 — 밝은 테마에서도 읽히게 흰 글자를 쓴다 */
function drawChrome(ctx: CanvasRenderingContext2D, t: number, input: RenderInput, onPhoto: boolean) {
  const { timeline, theme, fontFamily } = input
  const colors = onPhoto ? { main: "#ffffff" } : textColors(theme)
  // 상단 진행 막대 (스토리처럼 장면 수만큼)
  const n = timeline.segments.length
  const gap = 10
  const barW = (REEL_WIDTH - 96 - gap * (n - 1)) / n
  timeline.segments.forEach((seg, i) => {
    const x = 48 + i * (barW + gap)
    const p = span(t, seg.start, seg.end)
    ctx.fillStyle = withAlpha(colors.main === "#ffffff" ? "#ffffff" : "#000000", 0.22)
    roundRect(ctx, x, 56, barW, 8, 4)
    ctx.fill()
    if (p > 0) {
      ctx.fillStyle = colors.main
      roundRect(ctx, x, 56, barW * p, 8, 4)
      ctx.fill()
    }
  })

  // 광고 표시 (경제적 이해관계 — 항상 보이게)
  ctx.font = `700 34px ${fontFamily}`
  const label = "광고"
  const lw = ctx.measureText(label).width + 36
  ctx.fillStyle = "rgba(0,0,0,0.45)"
  roundRect(ctx, 48, 92, lw, 56, 14)
  ctx.fill()
  ctx.fillStyle = "#ffffff"
  ctx.textBaseline = "middle"
  ctx.textAlign = "left"
  ctx.fillText(label, 66, 121)

  // 상품명 칩
  ctx.font = `600 32px ${fontFamily}`
  const maxName = REEL_WIDTH - 48 - lw - 24 - 48
  let name = input.productName
  while (ctx.measureText(name).width > maxName - 36 && name.length > 2) name = name.slice(0, -1)
  if (name !== input.productName) name = `${name.slice(0, -1)}…`
  const nw = Math.min(maxName, ctx.measureText(name).width + 36)
  ctx.fillStyle = onPhoto ? "rgba(0,0,0,0.45)" : withAlpha(colors.main === "#ffffff" ? "#ffffff" : "#000000", 0.14)
  roundRect(ctx, 48 + lw + 16, 92, nw, 56, 14)
  ctx.fill()
  ctx.fillStyle = colors.main
  ctx.fillText(name, 48 + lw + 34, 121)
}

/** 아래에서 올라오며 나타나는 여러 줄 텍스트 */
function drawRisingLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  size: number,
  font: string,
  centerX: number,
  topY: number,
  local: number,
  delay: number,
  color: string,
  lineGap = 1.18,
): number {
  ctx.font = font
  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  lines.forEach((line, i) => {
    const p = easeOutCubic(span(local, delay + i * 0.08, delay + i * 0.08 + 0.45))
    if (p <= 0) return
    const y = topY + i * size * lineGap
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, y - size * 0.15, REEL_WIDTH, size * 1.35)
    ctx.clip()
    ctx.globalAlpha *= p
    ctx.fillStyle = color
    ctx.fillText(line, centerX, y + (1 - p) * size * 1.1)
    ctx.restore()
  })
  return topY + lines.length * size * lineGap
}

const KIND_LABEL: Record<ReelScene["kind"], string> = {
  problem: "이런 고민",
  benefit: "POINT",
  detail: "체크 포인트",
  price: "가격",
  recommend: "추천 대상",
}

// ---------------------------------------------------------------------------
// 구간별 그리기
// ---------------------------------------------------------------------------
/** 훅에 깔 이미지: 대본이 고른 것 → 없으면(예전 대본 포함) 첫 이미지 */
function hookImage({ script, images }: RenderInput) {
  const chosen = script.hookImageIndex != null ? images[script.hookImageIndex] : null
  return chosen ?? images.find(Boolean) ?? null
}

function drawHook(ctx: CanvasRenderingContext2D, local: number, dur: number, input: RenderInput) {
  const { script, theme, fontFamily, layout } = input
  const colors = textColors(theme)
  const img = hookImage(input)
  // 문구 세로 위치: 구성마다 달라 첫 화면(썸네일)이 서로 닮지 않는다
  const centerY = layout === "full" ? 0.58 : 0.42
  const out = easeInCubic(span(local, dur - 0.25, dur))

  ctx.save()
  ctx.globalAlpha = 1 - out
  if (img) {
    // 전체 화면 이미지 + 펀치 줌
    const punch = 1.25 - 0.17 * easeOutCubic(span(local, 0, 0.6)) + local * 0.02
    ctx.save()
    drawCover(ctx, img, 0, 0, REEL_WIDTH, REEL_HEIGHT, punch)
    ctx.restore()
    // 글자 뒤만 어둡게 해서 상품 사진은 밝게 남긴다
    const shade = ctx.createLinearGradient(0, 0, 0, REEL_HEIGHT)
    shade.addColorStop(0, "rgba(0,0,0,0.35)")
    shade.addColorStop(centerY - 0.24, "rgba(0,0,0,0.15)")
    shade.addColorStop(centerY - 0.08, "rgba(0,0,0,0.6)")
    shade.addColorStop(centerY + 0.15, "rgba(0,0,0,0.6)")
    shade.addColorStop(1, "rgba(0,0,0,0.7)")
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, REEL_WIDTH, REEL_HEIGHT)
  }
  const mainColor = img ? "#ffffff" : colors.main
  const subColor = img ? "rgba(255,255,255,0.85)" : colors.sub

  // 큰 훅 문구: 첫 프레임(썸네일)부터 보이게 하고, 살짝 커지며 강조한다
  const fit = fitText(ctx, script.hook, (s) => `700 ${s}px ${fontFamily}`, REEL_WIDTH - 140, 3, 132, 84)
  const pop = 0.9 + 0.1 * easeOutBack(span(local, 0, 0.35))
  const shake = local < 0.9 ? Math.sin(local * 60) * (1 - span(local, 0.4, 0.9)) * 6 : 0
  const blockH = fit.lines.length * fit.size * 1.15
  const top = REEL_HEIGHT * centerY - blockH / 2

  // 형광펜 바
  const barP = easeOutCubic(span(local, 0.1, 0.45))
  ctx.fillStyle = withAlpha(theme.accent, 0.9)
  const lastLine = fit.lines[fit.lines.length - 1] ?? ""
  ctx.font = `700 ${fit.size}px ${fontFamily}`
  const lastW = ctx.measureText(lastLine).width
  const barY = top + (fit.lines.length - 1) * fit.size * 1.15 + fit.size * 0.62
  roundRect(ctx, REEL_WIDTH / 2 - lastW / 2 - 16, barY, (lastW + 32) * barP, fit.size * 0.42, 10)
  ctx.fill()

  ctx.save()
  ctx.translate(REEL_WIDTH / 2 + shake, top + blockH / 2)
  ctx.scale(pop, pop)
  ctx.font = `700 ${fit.size}px ${fontFamily}`
  ctx.textAlign = "center"
  ctx.textBaseline = "top"
  ctx.fillStyle = mainColor
  ctx.shadowColor = "rgba(0,0,0,0.35)"
  ctx.shadowBlur = 24
  fit.lines.forEach((line, i) => ctx.fillText(line, 0, -blockH / 2 + i * fit.size * 1.15))
  ctx.restore()

  if (script.hookSub.trim()) {
    const sub = fitText(ctx, script.hookSub, (s) => `500 ${s}px ${fontFamily}`, REEL_WIDTH - 180, 2, 58, 44)
    drawRisingLines(ctx, sub.lines, sub.size, `500 ${sub.size}px ${fontFamily}`, REEL_WIDTH / 2, top + blockH + 60, local, 0.25, subColor)
  }
  ctx.restore()
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  local: number,
  dur: number,
  seg: Extract<Segment, { type: "scene" }>,
  input: RenderInput,
) {
  const { scene } = seg
  const { images, theme, fontFamily, price, layout } = input
  const full = layout === "full"
  const colors = textColors(theme)
  const img = scene.imageIndex != null ? (images[scene.imageIndex] ?? null) : null
  const enter = easeOutCubic(span(local, 0, 0.45))
  const out = easeInCubic(span(local, dur - 0.28, dur))
  const dir = seg.index % 2 === 0 ? 1 : -1

  ctx.save()
  ctx.globalAlpha = 1 - out

  // 사진 영역 — full: 화면 위쪽을 끝까지 채움 / card: 둥근 카드가 옆에서 들어옴
  const cardW = full ? REEL_WIDTH : 820
  const cardH = full ? 1120 : 820
  const cardX = full ? 0 : (REEL_WIDTH - cardW) / 2 + (1 - enter) * 220 * dir - out * 120 * dir
  const cardY = full ? 0 : 190 + (1 - enter) * 60
  const radius = full ? 0 : 56
  const tilt = full ? 0 : (1 - enter) * 0.06 * dir
  ctx.save()
  ctx.translate(cardX + cardW / 2, cardY + cardH / 2)
  ctx.rotate(tilt)
  if (!full) ctx.scale(1 - out * 0.06, 1 - out * 0.06)
  ctx.translate(-cardW / 2, -cardH / 2)
  if (!full) {
    ctx.shadowColor = "rgba(0,0,0,0.45)"
    ctx.shadowBlur = 60
    ctx.shadowOffsetY = 24
  }
  roundRect(ctx, 0, 0, cardW, cardH, radius)
  ctx.fillStyle = withAlpha(theme.accent, 0.25)
  ctx.fill()
  ctx.shadowColor = "transparent"
  ctx.save()
  roundRect(ctx, 0, 0, cardW, cardH, radius)
  ctx.clip()
  if (img) {
    // 장면마다 확대·축소를 번갈아 써서 정지 사진도 움직이는 영상처럼 보이게 한다
    const progress = local / dur
    const zoom = full ? 1.05 + (dir > 0 ? progress : 1 - progress) * 0.14 + (1 - enter) * 0.12 : 1.04 + progress * 0.1
    drawCover(ctx, img, 0, 0, cardW, cardH, zoom, dir * 0.5 * (progress - 0.5), 0)
  } else {
    const g = ctx.createLinearGradient(0, 0, cardW, cardH)
    g.addColorStop(0, withAlpha(theme.accent, 0.9))
    g.addColorStop(1, withAlpha(theme.accent, 0.35))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, cardW, cardH)
    ctx.font = `360px ${EMOJI_FONT}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(scene.emoji, cardW / 2, cardH / 2 + 20)
  }
  if (full) {
    // 위: 광고 표시·상품명이 읽히게 / 아래: 글자 영역으로 자연스럽게 이어지게
    const topShade = ctx.createLinearGradient(0, 0, 0, 260)
    topShade.addColorStop(0, "rgba(0,0,0,0.5)")
    topShade.addColorStop(1, "rgba(0,0,0,0)")
    ctx.fillStyle = topShade
    ctx.fillRect(0, 0, cardW, 260)
    const fade = ctx.createLinearGradient(0, cardH - 240, 0, cardH)
    fade.addColorStop(0, withAlpha(theme.bgBottom, 0))
    fade.addColorStop(1, withAlpha(theme.bgBottom, 1))
    ctx.fillStyle = fade
    ctx.fillRect(0, cardH - 240, cardW, 240)
  }
  ctx.restore()
  if (!full) {
    // 테두리 하이라이트
    ctx.lineWidth = 6
    ctx.strokeStyle = withAlpha(theme.accent, 0.9)
    roundRect(ctx, 3, 3, cardW - 6, cardH - 6, 54)
    ctx.stroke()
  }
  ctx.restore()

  // 이모지 스티커 (이미지가 있을 때만, 카드 모서리에 팝)
  if (img && scene.emoji) {
    const pop = easeOutBack(span(local, 0.3, 0.7))
    const wobble = Math.sin(local * 4) * 0.08
    ctx.save()
    if (full) ctx.translate(dir > 0 ? REEL_WIDTH - 150 : 150, 880)
    else ctx.translate(cardX + (dir > 0 ? cardW - 40 : 40), cardY + 40)
    ctx.rotate(wobble)
    ctx.scale(pop, pop)
    ctx.beginPath()
    ctx.arc(0, 0, 92, 0, Math.PI * 2)
    ctx.fillStyle = theme.accent
    ctx.fill()
    ctx.font = `100px ${EMOJI_FONT}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(scene.emoji, 0, 8)
    ctx.restore()
  }

  // 장면 라벨 칩
  const benefitNo = input.timeline.segments
    .filter((s): s is Extract<Segment, { type: "scene" }> => s.type === "scene" && s.scene.kind === "benefit")
    .findIndex((s) => s.index === seg.index)
  const label = scene.kind === "benefit" ? `POINT ${benefitNo + 1}` : KIND_LABEL[scene.kind]
  const chipP = easeOutCubic(span(local, 0.15, 0.5))
  ctx.font = `700 38px ${fontFamily}`
  const chipW = ctx.measureText(label).width + 48
  // 클립 화면 아래쪽은 제목·버튼이 덮으므로 글자를 되도록 위로 올린다
  const chipY = 1060
  ctx.save()
  ctx.globalAlpha *= chipP
  ctx.fillStyle = theme.accent
  roundRect(ctx, REEL_WIDTH / 2 - chipW / 2, chipY + (1 - chipP) * 20, chipW, 64, 32)
  ctx.fill()
  ctx.fillStyle = theme.accentText
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(label, REEL_WIDTH / 2, chipY + 33 + (1 - chipP) * 20)
  ctx.restore()

  // 헤드라인 + 보조 문구
  const head = fitText(ctx, scene.headline, (s) => `700 ${s}px ${fontFamily}`, REEL_WIDTH - 120, 2, 108, 72)
  const afterHead = drawRisingLines(
    ctx,
    head.lines,
    head.size,
    `700 ${head.size}px ${fontFamily}`,
    REEL_WIDTH / 2,
    1150,
    local,
    0.2,
    colors.main,
    1.12,
  )

  let afterPrice = afterHead
  if (scene.kind === "price" && price) {
    // 가격 카운트업
    const p = easeOutCubic(span(local, 0.35, 1.3))
    const value = Math.round((price * p) / 10) * 10
    ctx.save()
    ctx.globalAlpha *= span(local, 0.3, 0.5)
    ctx.font = `700 120px ${fontFamily}`
    ctx.textAlign = "center"
    ctx.textBaseline = "top"
    ctx.fillStyle = theme.accent
    ctx.fillText(`${value.toLocaleString("ko-KR")}원`, REEL_WIDTH / 2, afterHead + 16)
    ctx.restore()
    afterPrice = afterHead + 150
  }

  if (scene.subline.trim()) {
    const sub = fitText(ctx, scene.subline, (s) => `500 ${s}px ${fontFamily}`, REEL_WIDTH - 160, 2, 56, 42)
    drawRisingLines(ctx, sub.lines, sub.size, `500 ${sub.size}px ${fontFamily}`, REEL_WIDTH / 2, afterPrice + 28, local, 0.45, colors.sub)
  }
  ctx.restore()
}

function drawCta(ctx: CanvasRenderingContext2D, local: number, input: RenderInput) {
  const { script, images, theme, fontFamily } = input
  const colors = textColors(theme)
  const img = images.find(Boolean) ?? null

  // 상품 사진 원형 썸네일 + 회전하는 링
  const enter = easeOutBack(span(local, 0, 0.5))
  const cx = REEL_WIDTH / 2
  const cy = 500
  const r = 270
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(enter, enter)
  ctx.save()
  ctx.rotate(local * 1.2)
  ctx.setLineDash([28, 22])
  ctx.lineWidth = 10
  ctx.strokeStyle = theme.accent
  ctx.beginPath()
  ctx.arc(0, 0, r + 34, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.save()
  ctx.clip()
  if (img) drawCover(ctx, img, -r, -r, r * 2, r * 2, 1.05 + local * 0.02)
  else {
    ctx.fillStyle = theme.accent
    ctx.fillRect(-r, -r, r * 2, r * 2)
    ctx.font = `220px ${EMOJI_FONT}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText("🛍️", 0, 10)
  }
  ctx.restore()
  ctx.restore()

  const head = fitText(ctx, script.cta.headline, (s) => `700 ${s}px ${fontFamily}`, REEL_WIDTH - 120, 2, 116, 80)
  const afterHead = drawRisingLines(ctx, head.lines, head.size, `700 ${head.size}px ${fontFamily}`, cx, 850, local, 0.25, colors.main, 1.12)
  const sub = fitText(ctx, script.cta.subline, (s) => `500 ${s}px ${fontFamily}`, REEL_WIDTH - 160, 2, 54, 42)
  const afterSub = drawRisingLines(ctx, sub.lines, sub.size, `500 ${sub.size}px ${fontFamily}`, cx, afterHead + 24, local, 0.45, colors.sub)

  // 버튼: 맥박처럼 커졌다 작아짐 + 탭 물결
  const btnP = easeOutBack(span(local, 0.6, 1.0))
  const pulse = 1 + Math.sin(local * 5.5) * 0.035 * span(local, 1.0, 1.3)
  const btnW = 760
  const btnH = 150
  const btnY = Math.max(afterSub + 60, 1200)
  ctx.save()
  ctx.translate(cx, btnY + btnH / 2)
  ctx.scale(btnP * pulse, btnP * pulse)
  ctx.shadowColor = withAlpha(theme.accent, 0.6)
  ctx.shadowBlur = 50
  roundRect(ctx, -btnW / 2, -btnH / 2, btnW, btnH, btnH / 2)
  ctx.fillStyle = theme.accent
  ctx.fill()
  ctx.shadowColor = "transparent"
  ctx.font = `700 58px ${fontFamily}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillStyle = theme.accentText
  ctx.fillText(`${script.cta.button}  →`, 0, 4)
  ctx.restore()

  // 탭 물결
  const ripplePhase = (local - 1.2) % 1.4
  if (local > 1.2 && ripplePhase < 0.9) {
    const rp = ripplePhase / 0.9
    ctx.save()
    ctx.globalAlpha = (1 - rp) * 0.7
    ctx.strokeStyle = theme.accent
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.arc(cx + 220, btnY + btnH / 2 + 20, 30 + rp * 90, 0, Math.PI * 2)
    ctx.stroke()
    ctx.font = `90px ${EMOJI_FONT}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.globalAlpha = 1
    ctx.fillText("👆", cx + 240, btnY + btnH / 2 + 70 - Math.sin(rp * Math.PI) * 14)
    ctx.restore()
  }

  // 설명란 링크 안내 + 튀는 화살표
  const arrowP = input.hasLink ? span(local, 0.9, 1.2) : 0
  if (arrowP > 0) {
    const bounce = Math.abs(Math.sin(local * 4)) * 26
    ctx.save()
    ctx.globalAlpha = arrowP
    ctx.font = `600 44px ${fontFamily}`
    ctx.textAlign = "center"
    ctx.textBaseline = "top"
    ctx.fillStyle = colors.main
    ctx.fillText("구매 링크는 설명란에 있어요", cx, btnY + btnH + 50)
    ctx.font = `700 90px ${fontFamily}`
    ctx.fillStyle = theme.accent
    ctx.fillText("↓", cx, btnY + btnH + 110 + bounce)
    ctx.restore()
  }
}

// ---------------------------------------------------------------------------
// 진입점
// ---------------------------------------------------------------------------
export function drawReelFrame(ctx: CanvasRenderingContext2D, t: number, input: RenderInput) {
  const { timeline } = input
  const time = Math.min(Math.max(t, 0), timeline.total - 1e-4)
  const seg = timeline.segments.find((s) => time >= s.start && time < s.end) ?? timeline.segments[timeline.segments.length - 1]
  const local = time - seg.start
  const dur = seg.end - seg.start

  ctx.save()
  ctx.clearRect(0, 0, REEL_WIDTH, REEL_HEIGHT)
  drawBackground(ctx, time, input.theme, seg.type === "cta" ? easeOutCubic(span(local, 0, 0.6)) : 0)

  if (seg.type === "hook") drawHook(ctx, local, dur, input)
  else if (seg.type === "scene") drawScene(ctx, local, dur, seg, input)
  else drawCta(ctx, local, input)

  // 장면 전환 순간 짧은 섬광
  const sinceStart = local
  if (seg.type !== "hook" && sinceStart < 0.12) {
    ctx.fillStyle = `rgba(255,255,255,${(1 - sinceStart / 0.12) * 0.35})`
    ctx.fillRect(0, 0, REEL_WIDTH, REEL_HEIGHT)
  }

  const onPhoto = seg.type === "hook" ? hookImage(input) != null : seg.type === "scene" && input.layout === "full"
  drawChrome(ctx, time, input, onPhoto)
  ctx.restore()
}

/** 렌더링 전에 쓸 글꼴을 미리 불러온다 (캔버스는 글꼴이 로드되지 않으면 기본 글꼴로 그린다) */
export async function ensureFonts(fontFamily: string) {
  if (typeof document === "undefined" || !document.fonts) return
  await Promise.all(
    ["500", "600", "700"].map((w) => document.fonts.load(`${w} 64px ${fontFamily}`, "가나다ABC123").catch(() => [])),
  )
}

