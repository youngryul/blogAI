/**
 * 캔버스 프레임 + 배경음악 → MP4(H.264/AAC) 파일.
 * WebCodecs 로 프레임을 하나씩 인코딩하므로 실제 재생 시간보다 빠르게, 프레임 누락 없이 만들어진다.
 * 네이버 클립 업로드 권장 형식: 9:16 세로, MP4.
 */
import { ArrayBufferTarget, Muxer } from "mp4-muxer"

export interface EncodeOptions {
  width: number
  height: number
  fps: number
  duration: number
  draw: (ctx: CanvasRenderingContext2D, t: number) => void
  audio?: AudioBuffer | null
  videoBitrate?: number
  onProgress?: (ratio: number) => void
  signal?: AbortSignal
}

export interface EncodeResult {
  blob: Blob
  hasAudio: boolean
}

const VIDEO_CODECS = ["avc1.640028", "avc1.4d0028", "avc1.640032", "avc1.4d0032"]

export function canEncodeVideo(): boolean {
  return typeof window !== "undefined" && "VideoEncoder" in window && "VideoFrame" in window
}

async function pickVideoConfig(width: number, height: number, fps: number, bitrate: number): Promise<VideoEncoderConfig> {
  for (const codec of VIDEO_CODECS) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate, framerate: fps, avc: { format: "avc" } }
    const support = await VideoEncoder.isConfigSupported(config).catch(() => null)
    if (support?.supported) return config
  }
  throw new Error("이 브라우저는 H.264 동영상 인코딩을 지원하지 않아요. 최신 크롬(PC)에서 다시 시도하세요.")
}

async function pickAudioConfig(buffer: AudioBuffer): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === "undefined") return null
  const config: AudioEncoderConfig = {
    codec: "mp4a.40.2",
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels,
    bitrate: 128_000,
  }
  const support = await AudioEncoder.isConfigSupported(config).catch(() => null)
  return support?.supported ? config : null
}

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0))

export async function encodeReelVideo(options: EncodeOptions): Promise<EncodeResult> {
  if (!canEncodeVideo()) throw new Error("이 브라우저는 동영상 만들기를 지원하지 않아요. 최신 크롬(PC)에서 열어 주세요.")
  const { width, height, fps, duration, draw, audio, onProgress, signal } = options
  const videoConfig = await pickVideoConfig(width, height, fps, options.videoBitrate ?? 5_000_000)
  const audioConfig = audio ? await pickAudioConfig(audio) : null

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width, height, frameRate: fps },
    audio: audioConfig ? { codec: "aac", numberOfChannels: audioConfig.numberOfChannels, sampleRate: audioConfig.sampleRate } : undefined,
    fastStart: "in-memory",
  })

  let failure: Error | null = null
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      failure = e instanceof Error ? e : new Error(String(e))
    },
  })
  videoEncoder.configure(videoConfig)

  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d", { alpha: false })
  if (!ctx) throw new Error("캔버스를 만들 수 없어요.")

  const totalFrames = Math.round(duration * fps)
  const frameDuration = Math.round(1_000_000 / fps)
  try {
    for (let i = 0; i < totalFrames; i += 1) {
      if (signal?.aborted) throw new DOMException("취소했어요.", "AbortError")
      if (failure) throw failure
      draw(ctx, i / fps)
      const frame = new VideoFrame(canvas, { timestamp: i * frameDuration, duration: frameDuration })
      // 2초마다 키프레임 → 앱에서 앞뒤로 넘겨 볼 때 부드럽다
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 })
      frame.close()
      // 인코더가 밀리면 잠깐 기다린다 (메모리 폭주 방지)
      while (videoEncoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4))
      if (i % 10 === 0) {
        onProgress?.((i / totalFrames) * (audioConfig ? 0.92 : 0.98))
        await nextTick()
      }
    }
    await videoEncoder.flush()
    if (failure) throw failure

    if (audio && audioConfig) await encodeAudio(audio, audioConfig, duration, muxer)
    onProgress?.(1)
  } finally {
    if (videoEncoder.state !== "closed") videoEncoder.close()
  }

  muxer.finalize()
  return { blob: new Blob([muxer.target.buffer], { type: "video/mp4" }), hasAudio: Boolean(audioConfig) }
}

async function encodeAudio(
  buffer: AudioBuffer,
  config: AudioEncoderConfig,
  duration: number,
  muxer: Muxer<ArrayBufferTarget>,
) {
  let failure: Error | null = null
  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => {
      failure = e instanceof Error ? e : new Error(String(e))
    },
  })
  encoder.configure(config)

  const channels = buffer.numberOfChannels
  const sr = buffer.sampleRate
  const total = Math.min(buffer.length, Math.round(duration * sr))
  const planes = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c))
  const CHUNK = 4096
  try {
    for (let offset = 0; offset < total; offset += CHUNK) {
      if (failure) throw failure
      const frames = Math.min(CHUNK, total - offset)
      const data = new Float32Array(frames * channels)
      for (let c = 0; c < channels; c += 1) data.set(planes[c].subarray(offset, offset + frames), c * frames)
      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate: sr,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: Math.round((offset / sr) * 1_000_000),
        data,
      })
      encoder.encode(audioData)
      audioData.close()
    }
    await encoder.flush()
    if (failure) throw failure
  } finally {
    if (encoder.state !== "closed") encoder.close()
  }
}
