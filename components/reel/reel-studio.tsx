"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clapperboard,
  Copy,
  Download,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useContentBundle } from "@/hooks/use-content"
import { useConnectExtension, versionAtLeast } from "@/hooks/use-connect-extension"
import { apiFetch, errorMessage } from "@/lib/api/client"
import { copyText } from "@/lib/clipboard"
import type { ReelScene, ReelScript } from "@/lib/ai/schemas"
import { encodeReelVideo, canEncodeVideo } from "@/lib/reel/encode"
import {
  CLIP_CATEGORIES,
  CLIP_MAX_HASHTAGS,
  REEL_CTA_SEC,
  REEL_HOOK_SEC,
  REEL_MAX_SEC,
  REEL_MIN_SEC,
  cleanClipCaption,
  normalizeClipHashtags,
  reelImageList,
} from "@/lib/reel/images"
import { MUSIC_STYLES, renderMusic } from "@/lib/reel/music"
import {
  REEL_FPS,
  REEL_HEIGHT,
  REEL_LAYOUTS,
  REEL_THEMES,
  REEL_WIDTH,
  buildTimeline,
  drawReelFrame,
  ensureFonts,
  type ReelLayoutId,
  type RenderInput,
} from "@/lib/reel/render"

const SCENE_KINDS: { value: ReelScene["kind"]; label: string }[] = [
  { value: "problem", label: "공감(문제)" },
  { value: "benefit", label: "이점" },
  { value: "detail", label: "걱정 해소" },
  { value: "price", label: "가격" },
  { value: "recommend", label: "추천 대상" },
]

interface Settings {
  themeId: string
  layoutId: ReelLayoutId
  musicOn: boolean
  musicId: string
}

/** 콘텐츠마다 다른 색·구성·음악으로 시작한다 (같은 콘텐츠는 항상 같은 값) */
function defaultSettings(contentId: string): Settings {
  let hash = 0
  for (const ch of contentId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  const pick = <T,>(items: readonly T[], divisor: number) => items[Math.floor(hash / divisor) % items.length]
  return {
    themeId: pick(REEL_THEMES, 1).id,
    layoutId: pick(REEL_LAYOUTS, REEL_THEMES.length).id,
    musicOn: true,
    musicId: pick(MUSIC_STYLES, REEL_THEMES.length * REEL_LAYOUTS.length).id,
  }
}

const storageKey = (contentId: string) => `connectnote:reel:${contentId}`

function loadSaved(contentId: string): { script: ReelScript | null; settings: Settings | null } {
  try {
    const raw = localStorage.getItem(storageKey(contentId))
    return raw ? JSON.parse(raw) : { script: null, settings: null }
  } catch {
    return { script: null, settings: null }
  }
}

async function loadBitmap(url: string): Promise<ImageBitmap | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    return await createImageBitmap(await response.blob())
  } catch {
    return null
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("파일 변환 실패"))
    reader.readAsDataURL(blob)
  })
}

export function ReelStudio({ contentId }: { contentId: string }) {
  const { data: bundle, isLoading, error } = useContentBundle(contentId)
  const extension = useConnectExtension()
  const canUpload = versionAtLeast(extension.version, "0.8.0")

  const [script, setScript] = useState<ReelScript | null>(null)
  const [settings, setSettings] = useState<Settings>(() => defaultSettings(contentId))
  const [hydrated, setHydrated] = useState(false)
  const [instruction, setInstruction] = useState("")
  const [generating, setGenerating] = useState(false)
  const [bitmaps, setBitmaps] = useState<(ImageBitmap | null)[]>([])
  const [fontFamily, setFontFamily] = useState("sans-serif")
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [rendering, setRendering] = useState<number | null>(null)
  const [video, setVideo] = useState<{ url: string; blob: Blob; hasAudio: boolean } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [copied, setCopied] = useState<"caption" | "tags" | null>(null)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const audioRef = useRef<{ ctx: AudioContext; source: AudioBufferSourceNode } | null>(null)
  const musicCache = useRef<{ key: string; buffer: AudioBuffer } | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // 저장된 대본·설정 불러오기 (브라우저에 보관)
  useEffect(() => {
    const saved = loadSaved(contentId)
    // 예전에 저장된 대본도 지금 규칙(카테고리, 해시태그 5개, [광고] 없는 설명)에 맞춘다
    if (saved.script)
      setScript({
        ...saved.script,
        hookImageIndex: saved.script.hookImageIndex ?? null,
        category: saved.script.category || "쇼핑",
        hashtags: normalizeClipHashtags(saved.script.hashtags ?? []),
        caption: cleanClipCaption(saved.script.caption ?? ""),
      })
    if (saved.settings) setSettings((s) => ({ ...s, ...saved.settings }))
    setHydrated(true)
  }, [contentId])

  useEffect(() => {
    if (!hydrated) return
    localStorage.setItem(storageKey(contentId), JSON.stringify({ script, settings }))
  }, [contentId, script, settings, hydrated])

  // 글꼴: 앱 본문 글꼴(Noto Sans KR)을 캔버스에도 쓴다
  useEffect(() => {
    const family = getComputedStyle(document.body).fontFamily || "sans-serif"
    ensureFonts(family).then(() => setFontFamily(family))
  }, [])

  const images = useMemo(() => (bundle ? reelImageList(bundle.product, bundle.sections) : []), [bundle])
  useEffect(() => {
    let cancelled = false
    Promise.all(images.map((img) => loadBitmap(img.url))).then((list) => {
      if (!cancelled) setBitmaps(list)
    })
    return () => {
      cancelled = true
    }
  }, [images])

  const timeline = useMemo(() => (script ? buildTimeline(script) : null), [script])
  const theme = REEL_THEMES.find((t) => t.id === settings.themeId) ?? REEL_THEMES[0]

  const renderInput = useMemo<RenderInput | null>(() => {
    if (!script || !timeline || !bundle) return null
    return {
      script,
      timeline,
      images: bitmaps,
      theme,
      layout: settings.layoutId,
      productName: bundle.product.name,
      price: bundle.product.price,
      hasLink: Boolean(bundle.product.affiliate_url?.trim()),
      fontFamily,
    }
  }, [script, timeline, bundle, bitmaps, theme, settings.layoutId, fontFamily])

  // 대본이 바뀌면 이전에 만든 영상은 낡은 것이 된다
  useEffect(() => {
    setVideo((v) => {
      if (v) URL.revokeObjectURL(v.url)
      return null
    })
  }, [renderInput, settings.musicOn, settings.musicId])

  const draw = useCallback(
    (t: number) => {
      const ctx = canvasRef.current?.getContext("2d")
      if (ctx && renderInput) drawReelFrame(ctx, t, renderInput)
    },
    [renderInput],
  )

  // 정지 상태에서는 현재 시점 한 장만 그린다
  useEffect(() => {
    if (!playing) draw(time)
  }, [draw, time, playing])

  const getMusic = useCallback(async () => {
    if (!timeline) return null
    const transitions = timeline.segments.slice(1).map((s) => s.start)
    const key = `${settings.musicId}:${timeline.total.toFixed(2)}:${transitions.map((t) => t.toFixed(2)).join(",")}`
    if (musicCache.current?.key === key) return musicCache.current.buffer
    const buffer = await renderMusic(timeline.total, settings.musicId, transitions)
    musicCache.current = { key, buffer }
    return buffer
  }, [timeline, settings.musicId])

  const stopAudio = useCallback(() => {
    if (!audioRef.current) return
    audioRef.current.source.stop()
    void audioRef.current.ctx.close()
    audioRef.current = null
  }, [])

  // 재생 루프
  useEffect(() => {
    if (!playing || !timeline) return
    let raf = 0
    let cancelled = false
    const startFrom = time >= timeline.total - 0.05 ? 0 : time
    let startedAt = performance.now() - startFrom * 1000

    async function startAudio() {
      if (!settings.musicOn) return
      const buffer = await getMusic()
      if (!buffer || cancelled) return
      const ctx = new AudioContext()
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      const now = (performance.now() - startedAt) / 1000
      source.start(0, Math.min(now, buffer.duration))
      audioRef.current = { ctx, source }
      startedAt = performance.now() - now * 1000
    }
    void startAudio()

    const loop = () => {
      const t = (performance.now() - startedAt) / 1000
      if (t >= timeline.total) {
        draw(timeline.total)
        setTime(timeline.total)
        setPlaying(false)
        return
      }
      draw(t)
      setTime(t)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      stopAudio()
    }
    // time 은 시작 시점만 필요하다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, timeline, draw, settings.musicOn, getMusic, stopAudio])

  async function generate() {
    setGenerating(true)
    try {
      const result = await apiFetch<ReelScript>("/api/ai/reel-script", {
        body: { contentId, instruction: instruction.trim() || null },
      })
      setScript(result)
      setTime(0)
      setPlaying(true)
      toast.success("숏폼 대본을 만들었어요. 문구를 다듬고 MP4로 만들어 보세요.")
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setGenerating(false)
    }
  }

  async function renderVideo() {
    if (!renderInput || !timeline) return
    setPlaying(false)
    setRendering(0)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const audio = settings.musicOn ? await getMusic() : null
      const result = await encodeReelVideo({
        width: REEL_WIDTH,
        height: REEL_HEIGHT,
        fps: REEL_FPS,
        duration: timeline.total,
        draw: (ctx, t) => drawReelFrame(ctx, t, renderInput),
        audio,
        onProgress: (p) => setRendering(p),
        signal: controller.signal,
      })
      const url = URL.createObjectURL(result.blob)
      setVideo((v) => {
        if (v) URL.revokeObjectURL(v.url)
        return { url, blob: result.blob, hasAudio: result.hasAudio }
      })
      if (audio && !result.hasAudio) toast.warning("이 브라우저는 AAC 오디오 인코딩을 지원하지 않아 음악 없이 만들었어요.")
      toast.success(`MP4를 만들었어요 (${(result.blob.size / 1024 / 1024).toFixed(1)}MB, ${timeline.total.toFixed(1)}초)`)
    } catch (e) {
      if ((e as Error)?.name === "AbortError") toast.info("영상 만들기를 취소했어요.")
      else toast.error(`영상 만들기 실패: ${errorMessage(e)}`)
    } finally {
      abortRef.current = null
      setRendering(null)
    }
  }

  const fileName = useMemo(() => {
    const base = (bundle?.product.name ?? "clip").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40)
    return `${base}_clip.mp4`
  }, [bundle])

  /** 설명란: 설명 + 구매 링크 (해시태그는 클립의 해시태그 칸에 따로 넣는다) */
  const captionText = useMemo(() => {
    if (!script || !bundle) return ""
    const link = bundle.product.affiliate_url?.trim()
    return [cleanClipCaption(script.caption), link ? `\n🛒 구매 링크 👉 ${link}` : ""].join("\n").trim()
  }, [script, bundle])
  const hashtags = useMemo(() => normalizeClipHashtags(script?.hashtags ?? []), [script])

  function downloadVideo() {
    if (!video) return
    const a = document.createElement("a")
    a.href = video.url
    a.download = fileName
    a.click()
  }

  async function copyCaption(kind: "caption" | "tags") {
    try {
      await copyText(kind === "caption" ? captionText : hashtags.map((t) => `#${t}`).join(" "))
      setCopied(kind)
      toast.success(kind === "caption" ? "설명란 문구(구매 링크 포함)를 복사했어요." : "해시태그를 복사했어요.")
      setTimeout(() => setCopied(null), 2000)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function uploadToClip() {
    if (!video || !script) return
    setUploading(true)
    try {
      toast.info("네이버 클립 크리에이터 업로드 화면을 열고 있어요…")
      const result = await extension.uploadClip({
        contentId,
        dataUrl: await blobToDataUrl(video.blob),
        fileName,
        title: script.hook,
        caption: captionText,
        hashtags,
        category: script.category || "쇼핑",
      })
      if (!result.ok) {
        toast.error(`클립 업로드 준비 실패: ${result.message ?? "알 수 없는 오류"}`)
        return
      }
      if (result.message) toast.warning(result.message)
      const filled = result.filled?.length ? ` (${result.filled.join("·")} 입력 완료)` : ""
      toast.success(`영상을 올려 두었어요${filled}. 클립 탭에서 확인하고 '업로드'를 직접 눌러 주세요.`)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setUploading(false)
    }
  }

  function updateScene(index: number, patch: Partial<ReelScene>) {
    setScript((s) => (s ? { ...s, scenes: s.scenes.map((scene, i) => (i === index ? { ...scene, ...patch } : scene)) } : s))
  }

  function removeScene(index: number) {
    setScript((s) => (s ? { ...s, scenes: s.scenes.filter((_, i) => i !== index) } : s))
  }

  function addScene() {
    setScript((s) =>
      s
        ? {
            ...s,
            scenes: [
              ...s.scenes,
              { kind: "benefit", headline: "새 장면", subline: "보조 문구를 입력하세요", emoji: "✨", imageIndex: null, durationSec: 3 },
            ],
          }
        : s,
    )
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>콘텐츠를 불러오지 못했습니다</AlertTitle>
        <AlertDescription>{errorMessage(error)}</AlertDescription>
      </Alert>
    )
  }
  if (isLoading || !bundle) {
    return (
      <div className="grid gap-6 lg:grid-cols-[400px_1fr]">
        <Skeleton className="aspect-[9/16]" />
        <Skeleton className="h-96" />
      </div>
    )
  }

  const total = timeline?.total ?? 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/content/${contentId}/preview`}>
            <ArrowLeft /> 미리보기로
          </Link>
        </Button>
        <p className="text-sm text-muted-foreground">{bundle.product.name}</p>
      </div>

      {!canEncodeVideo() && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>이 브라우저에서는 MP4를 만들 수 없어요</AlertTitle>
          <AlertDescription>PC 크롬(최신 버전)에서 열어 주세요.</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[400px_1fr]">
        {/* 미리보기 */}
        <div className="space-y-3 lg:sticky lg:top-6 lg:h-fit">
          <div className="relative overflow-hidden rounded-2xl bg-black shadow-lg">
            <canvas ref={canvasRef} width={REEL_WIDTH} height={REEL_HEIGHT} className="block aspect-[9/16] w-full" />
            {!script && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-muted p-6 text-center">
                <Clapperboard className="size-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  AI 가 상품 정보와 블로그 이미지로 {REEL_MIN_SEC}~{REEL_MAX_SEC}초 숏폼 대본을 짜고, 모션그래픽 영상으로 만들어요.
                </p>
              </div>
            )}
          </div>
          {script && (
            <div className="flex items-center gap-2">
              <Button size="icon" variant="outline" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "일시정지" : "재생"}>
                {playing ? <Pause /> : <Play />}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="처음으로"
                onClick={() => {
                  setPlaying(false)
                  setTime(0)
                }}
              >
                <RotateCcw />
              </Button>
              <input
                type="range"
                min={0}
                max={total}
                step={0.01}
                value={Math.min(time, total)}
                onChange={(e) => {
                  setPlaying(false)
                  setTime(Number(e.target.value))
                }}
                className="flex-1 accent-primary"
                aria-label="재생 위치"
              />
              <span className="w-20 text-right text-xs tabular-nums text-muted-foreground">
                {time.toFixed(1)} / {total.toFixed(1)}초
              </span>
            </div>
          )}
        </div>

        {/* 편집 패널 */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-4" /> 1. 숏폼 대본 만들기
              </CardTitle>
              <CardDescription>
                훅({REEL_HOOK_SEC}초) → 이점·사용 장면·걱정 해소 → 구매 유도(CTA) 순서로 {REEL_MIN_SEC}~{REEL_MAX_SEC}초 대본을 만듭니다. 사용 후기처럼 지어내지 않고 소개·검토
                톤으로 씁니다.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="(선택) 요청사항 — 예: 자취생 타깃으로, 가격 장면 넣어줘, 더 유쾌하게"
                rows={2}
              />
              <Button onClick={generate} disabled={generating}>
                {generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {script ? "대본 다시 만들기" : "AI 대본 만들기"}
              </Button>
              <p className="text-xs text-muted-foreground">
                사용 가능한 이미지 {images.length}장 (상품 대표 사진 + 블로그 이미지). 이미지가 많을수록 영상이 풍성해져요.
              </p>
            </CardContent>
          </Card>

          {script && (
            <Card>
              <CardHeader>
                <CardTitle>2. 문구·디자인 다듬기</CardTitle>
                <CardDescription>고친 내용은 미리보기에 바로 반영되고, 이 브라우저에 자동 저장돼요.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">색상 테마</Label>
                    <div className="flex gap-1.5">
                      {REEL_THEMES.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          title={t.name}
                          aria-label={t.name}
                          onClick={() => setSettings((s) => ({ ...s, themeId: t.id }))}
                          className="size-8 rounded-full border-2 transition"
                          style={{
                            background: `linear-gradient(135deg, ${t.bgBottom} 50%, ${t.accent} 50%)`,
                            borderColor: settings.themeId === t.id ? "var(--primary)" : "transparent",
                          }}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">화면 구성</Label>
                    <Select
                      value={settings.layoutId}
                      onValueChange={(v) => setSettings((s) => ({ ...s, layoutId: v as ReelLayoutId }))}
                    >
                      <SelectTrigger className="h-8 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REEL_LAYOUTS.map((l) => (
                          <SelectItem key={l.id} value={l.id}>
                            {l.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1 text-xs">
                      <Music className="size-3" /> 배경음악
                    </Label>
                    <div className="flex items-center gap-2">
                      <Switch checked={settings.musicOn} onCheckedChange={(v) => setSettings((s) => ({ ...s, musicOn: v }))} />
                      <Select
                        value={settings.musicId}
                        onValueChange={(v) => setSettings((s) => ({ ...s, musicId: v }))}
                        disabled={!settings.musicOn}
                      >
                        <SelectTrigger className="h-8 flex-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MUSIC_STYLES.map((m) => (
                            <SelectItem key={m.id} value={m.id}>
                              {m.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">길이</Label>
                    <p className="pt-1.5 text-sm font-medium tabular-nums">{total.toFixed(1)}초</p>
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border p-3">
                  <p className="text-xs font-semibold text-muted-foreground">훅 (0~{REEL_HOOK_SEC}초) — 첫 화면이 썸네일처럼 보여요</p>
                  <Input value={script.hook} onChange={(e) => setScript({ ...script, hook: e.target.value })} placeholder="훅" />
                  <Input
                    value={script.hookSub}
                    onChange={(e) => setScript({ ...script, hookSub: e.target.value })}
                    placeholder="훅 보조 문구"
                  />
                  {images.length > 0 && (
                    <Select
                      value={script.hookImageIndex == null ? "auto" : String(script.hookImageIndex)}
                      onValueChange={(v) => setScript({ ...script, hookImageIndex: v === "auto" ? null : Number(v) })}
                    >
                      <SelectTrigger className="h-8 w-full" aria-label="훅 배경 이미지">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">배경 이미지 자동 (첫 번째)</SelectItem>
                        {images.map((img, i) => (
                          <SelectItem key={img.url} value={String(i)}>
                            {i + 1}. {img.label.slice(0, 30)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {script.scenes.map((scene, index) => (
                  <div key={index} className="space-y-2 rounded-lg border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">장면 {index + 1}</span>
                      <Select value={scene.kind} onValueChange={(v) => updateScene(index, { kind: v as ReelScene["kind"] })}>
                        <SelectTrigger className="h-8 w-32">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {SCENE_KINDS.map((k) => (
                            <SelectItem key={k.value} value={k.value}>
                              {k.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={scene.imageIndex == null ? "none" : String(scene.imageIndex)}
                        onValueChange={(v) => updateScene(index, { imageIndex: v === "none" ? null : Number(v) })}
                      >
                        <SelectTrigger className="h-8 w-40">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">이미지 없음 (이모지)</SelectItem>
                          {images.map((img, i) => (
                            <SelectItem key={img.url} value={String(i)}>
                              {i + 1}. {img.label.slice(0, 22)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        className="h-8 w-16 text-center"
                        value={scene.emoji}
                        onChange={(e) => updateScene(index, { emoji: e.target.value })}
                        aria-label="이모지"
                      />
                      <Input
                        type="number"
                        min={2}
                        max={4.5}
                        step={0.5}
                        className="h-8 w-20"
                        value={scene.durationSec}
                        onChange={(e) => updateScene(index, { durationSec: Number(e.target.value) })}
                        aria-label="길이(초)"
                      />
                      <span className="text-xs text-muted-foreground">초</span>
                      <Button size="icon-sm" variant="ghost" className="ml-auto" onClick={() => removeScene(index)} aria-label="장면 삭제">
                        <Trash2 />
                      </Button>
                    </div>
                    <Input
                      value={scene.headline}
                      onChange={(e) => updateScene(index, { headline: e.target.value })}
                      placeholder="큰 글자 (14자 이내 권장)"
                    />
                    <Input
                      value={scene.subline}
                      onChange={(e) => updateScene(index, { subline: e.target.value })}
                      placeholder="보조 문구"
                    />
                  </div>
                ))}
                {script.scenes.length < 7 && (
                  <Button variant="outline" size="sm" onClick={addScene}>
                    <Plus /> 장면 추가
                  </Button>
                )}

                <div className="space-y-2 rounded-lg border border-primary/40 p-3">
                  <p className="text-xs font-semibold text-muted-foreground">구매 유도 (마지막 {REEL_CTA_SEC}초)</p>
                  <Input
                    value={script.cta.headline}
                    onChange={(e) => setScript({ ...script, cta: { ...script.cta, headline: e.target.value } })}
                    placeholder="CTA 헤드라인"
                  />
                  <Input
                    value={script.cta.subline}
                    onChange={(e) => setScript({ ...script, cta: { ...script.cta, subline: e.target.value } })}
                    placeholder="CTA 보조 문구"
                  />
                  <Input
                    value={script.cta.button}
                    onChange={(e) => setScript({ ...script, cta: { ...script.cta, button: e.target.value } })}
                    placeholder="버튼 문구"
                  />
                </div>
              </CardContent>
            </Card>
          )}

          {script && (
            <Card>
              <CardHeader>
                <CardTitle>3. MP4 만들기 · 네이버 클립에 올리기</CardTitle>
                <CardDescription>1080×1920 세로 MP4(H.264{settings.musicOn ? " + AAC 음악" : ""})로 만들어요. 보통 10~30초 걸려요.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {rendering !== null ? (
                  <div className="space-y-2">
                    <Progress value={rendering * 100} />
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>영상 만드는 중… {Math.round(rendering * 100)}%</span>
                      <Button size="sm" variant="ghost" onClick={() => abortRef.current?.abort()}>
                        취소
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button onClick={renderVideo} disabled={!canEncodeVideo()}>
                    <Clapperboard /> {video ? "MP4 다시 만들기" : "MP4 만들기"}
                  </Button>
                )}

                {video && (
                  <div className="space-y-3">
                    <video src={video.url} controls playsInline className="aspect-[9/16] w-48 rounded-lg bg-black" />
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={uploadToClip} disabled={!canUpload || uploading}>
                        {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
                        {uploading ? "클립에 올리는 중…" : "네이버 클립에 올리기"}
                      </Button>
                      <Button variant="outline" onClick={downloadVideo}>
                        <Download /> MP4 다운로드
                      </Button>
                    </div>
                    {!canUpload && (
                      <p className="text-xs text-muted-foreground">
                        자동 업로드는 크롬 확장 프로그램 0.8.0 이상이 필요해요. chrome://extensions 에서 새로고침한 뒤 이 페이지를 새로 고쳐
                        주세요. 지금은 MP4를 내려받아 클립 크리에이터(clipcreators.naver.com) 또는 네이버 앱 + 버튼으로 올릴 수 있어요.
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="text-xs">클립 설명 (구매 링크는 자동으로 붙어요)</Label>
                  <Textarea
                    value={script.caption}
                    onChange={(e) => setScript({ ...script, caption: e.target.value })}
                    rows={5}
                  />
                  {!bundle.product.affiliate_url && (
                    <p className="text-xs text-amber-600">상품에 쇼핑 커넥트 링크가 없어요. 상품 관리에서 링크를 넣으면 설명란에 자동으로 붙어요.</p>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
                  <div className="space-y-1.5">
                    <Label className="text-xs">
                      해시태그 ({hashtags.length}/{CLIP_MAX_HASHTAGS})
                    </Label>
                    <Input
                      value={script.hashtags.join(" ")}
                      onChange={(e) => {
                        const tags = e.target.value.split(/[\s,]+/).map((t) => t.replace(/^#+/, ""))
                        // 마지막 칸(입력 중인 태그)은 비어 있어도 남겨 띄어쓰기를 칠 수 있게 한다
                        const done = tags.slice(0, -1).filter(Boolean)
                        const last = tags[tags.length - 1] ?? ""
                        const next = done.length >= CLIP_MAX_HASHTAGS ? done.slice(0, CLIP_MAX_HASHTAGS) : [...done, last]
                        setScript({ ...script, hashtags: next })
                      }}
                      placeholder="해시태그 (공백으로 구분, 최대 5개)"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">카테고리</Label>
                    <Select value={script.category || "쇼핑"} onValueChange={(v) => setScript({ ...script, category: v })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CLIP_CATEGORIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => copyCaption("caption")}>
                    {copied === "caption" ? <Check /> : <Copy />} 설명 복사
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => copyCaption("tags")}>
                    {copied === "tags" ? <Check /> : <Copy />} 해시태그 복사
                  </Button>
                </div>

                <Alert>
                  <AlertCircle />
                  <AlertTitle>올리기 전에 확인하세요</AlertTitle>
                  <AlertDescription className="space-y-1 text-xs">
                    <p>· 영상 왼쪽 위에 &lsquo;광고&rsquo; 표시가 들어가 있어요. 클립 업로드 화면의 유료 광고 표시 옵션도 켜 주세요.</p>
                    <p>· AI로 만든 이미지가 들어갔다면 업로드 화면의 &lsquo;AI 활용 설정&rsquo;도 켜 주세요.</p>
                    <p>· 색·구성·음악과 문구가 영상마다 비슷하면 양산형 콘텐츠로 분류될 수 있어요. 직접 찍은 사진을 넣으면 가장 좋아요.</p>
                    <p>· 클립에서 쇼핑 커넥트 상품 태그(상품 연결)를 지원하면 이 상품을 연결하면 클릭률이 가장 높아요.</p>
                    <p>· 업로드 버튼은 직접 눌러 주세요. 커넥트노트는 대신 게시하지 않아요.</p>
                  </AlertDescription>
                </Alert>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
