/**
 * 저작권 걱정 없는 배경음악을 브라우저에서 바로 합성한다 (OfflineAudioContext).
 * 밝은 4코드 진행 + 킥/하이햇 + 플럭 아르페지오. 장면 전환 시점에 짧은 '휙' 효과음을 넣는다.
 */
export const MUSIC_SAMPLE_RATE = 48_000

export interface MusicStyle {
  id: string
  name: string
  bpm: number
  /** 코드 진행 (각 코드의 MIDI 노트) */
  chords: number[][]
}

export const MUSIC_STYLES: MusicStyle[] = [
  { id: "bright", name: "밝은 팝", bpm: 112, chords: [[60, 64, 67], [67, 71, 74], [69, 72, 76], [65, 69, 72]] },
  { id: "chill", name: "칠 로파이", bpm: 86, chords: [[62, 65, 69, 72], [67, 71, 74, 77], [60, 64, 67, 71], [57, 60, 64, 67]] },
  { id: "drive", name: "신나는 비트", bpm: 124, chords: [[57, 60, 64], [65, 69, 72], [60, 64, 67], [67, 71, 74]] },
]

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12)

export async function renderMusic(durationSec: number, styleId: string, transitions: number[]): Promise<AudioBuffer> {
  const style = MUSIC_STYLES.find((s) => s.id === styleId) ?? MUSIC_STYLES[0]
  const sr = MUSIC_SAMPLE_RATE
  const ctx = new OfflineAudioContext(2, Math.ceil(durationSec * sr), sr)

  const master = ctx.createGain()
  master.gain.setValueAtTime(0, 0)
  master.gain.linearRampToValueAtTime(0.55, 0.25)
  master.gain.setValueAtTime(0.55, Math.max(0.3, durationSec - 1.6))
  master.gain.linearRampToValueAtTime(0, durationSec)
  master.connect(ctx.destination)

  const beat = 60 / style.bpm
  const bar = beat * 4

  // 노이즈 버퍼 (하이햇·휙 소리용)
  const noise = ctx.createBuffer(1, sr, sr)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1

  // 패드 (부드러운 화음)
  const padFilter = ctx.createBiquadFilter()
  padFilter.type = "lowpass"
  padFilter.frequency.value = 1400
  const padGain = ctx.createGain()
  padGain.gain.value = 0.12
  padFilter.connect(padGain).connect(master)

  for (let t = 0, i = 0; t < durationSec; t += bar, i += 1) {
    const chord = style.chords[i % style.chords.length]
    for (const note of chord) {
      for (const detune of [-6, 6]) {
        const osc = ctx.createOscillator()
        osc.type = "sawtooth"
        osc.frequency.value = midi(note)
        osc.detune.value = detune
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(0.18, t + 0.25)
        g.gain.setValueAtTime(0.18, t + bar - 0.2)
        g.gain.linearRampToValueAtTime(0, t + bar + 0.05)
        osc.connect(g).connect(padFilter)
        osc.start(t)
        osc.stop(t + bar + 0.1)
      }
    }
    // 베이스
    const bass = ctx.createOscillator()
    bass.type = "triangle"
    bass.frequency.value = midi(chord[0] - 24)
    const bg = ctx.createGain()
    bg.gain.setValueAtTime(0.0001, t)
    for (let b = 0; b < 4; b += 1) {
      const bt = t + b * beat
      bg.gain.setValueAtTime(0.32, bt)
      bg.gain.exponentialRampToValueAtTime(0.05, bt + beat * 0.9)
    }
    bass.connect(bg).connect(master)
    bass.start(t)
    bass.stop(t + bar)

    // 플럭 아르페지오 (8분음표)
    for (let s = 0; s < 8; s += 1) {
      const st = t + s * (beat / 2)
      if (st >= durationSec) break
      const note = chord[[0, 1, 2, 1, 2, chord.length - 1, 1, 2][s] % chord.length] + 12
      const osc = ctx.createOscillator()
      osc.type = "triangle"
      osc.frequency.value = midi(note)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, st)
      g.gain.exponentialRampToValueAtTime(0.13, st + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, st + beat * 0.45)
      osc.connect(g).connect(master)
      osc.start(st)
      osc.stop(st + beat * 0.5)
    }
  }

  // 드럼: 킥(정박) + 하이햇(엇박)
  for (let t = 0; t < durationSec; t += beat) {
    const kick = ctx.createOscillator()
    kick.type = "sine"
    kick.frequency.setValueAtTime(150, t)
    kick.frequency.exponentialRampToValueAtTime(45, t + 0.12)
    const kg = ctx.createGain()
    kg.gain.setValueAtTime(0.7, t)
    kg.gain.exponentialRampToValueAtTime(0.001, t + 0.18)
    kick.connect(kg).connect(master)
    kick.start(t)
    kick.stop(t + 0.2)

    const ht = t + beat / 2
    if (ht < durationSec) {
      const hat = ctx.createBufferSource()
      hat.buffer = noise
      const hf = ctx.createBiquadFilter()
      hf.type = "highpass"
      hf.frequency.value = 7000
      const hg = ctx.createGain()
      hg.gain.setValueAtTime(0.12, ht)
      hg.gain.exponentialRampToValueAtTime(0.001, ht + 0.05)
      hat.connect(hf).connect(hg).connect(master)
      hat.start(ht, Math.random() * 0.5, 0.06)
    }
  }

  // 장면 전환 '휙'
  for (const at of transitions) {
    const start = Math.max(0, at - 0.25)
    const src = ctx.createBufferSource()
    src.buffer = noise
    const bp = ctx.createBiquadFilter()
    bp.type = "bandpass"
    bp.Q.value = 1.2
    bp.frequency.setValueAtTime(600, start)
    bp.frequency.exponentialRampToValueAtTime(5000, at)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(0.35, at - 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.08)
    src.connect(bp).connect(g).connect(master)
    src.start(start, 0, 0.4)
  }

  return ctx.startRendering()
}
