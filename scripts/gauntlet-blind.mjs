// Blind A/B packager for the Gauntlet Loop adversarial judge.
// Normalizes resolution, codec, pixel format, and strips ALL metadata/filenames,
// randomly shuffling Sample A vs Sample B and storing the ground-truth key
// strictly outside the judge-visible directory.
import { spawnSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { randomInt } from 'node:crypto'

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      out[argv[i].slice(2)] = argv[i + 1]
      i++
    }
  }
  return out
}

const opts = parseArgs(process.argv.slice(2))
const oursPath = resolve(opts.ours || '')
const refPath = resolve(opts.ref || '')
const blindDir = resolve(opts.out || '.cache/gauntlet/blind')
const keyDir = resolve(opts.keyDir || '.cache/gauntlet/orchestrator_keys')
const pairId = opts.id || `pair_${Date.now()}`
const maxDuration = opts.duration || '19'
const isVideo = /\.(mp4|webm|mov|mkv)$/i.test(oursPath)

await mkdir(blindDir, { recursive: true })
await mkdir(keyDir, { recursive: true })

// True random coin flip so the judge can never guess positionally
const oursIsA = opts.force ? opts.force === 'A' : randomInt(0, 2) === 0
const mapping = oursIsA
  ? { A: { role: 'ours', src: oursPath }, B: { role: 'reference', src: refPath } }
  : { A: { role: 'reference', src: refPath }, B: { role: 'ours', src: oursPath } }

const ext = isVideo ? '.mp4' : '.png'
const outA = join(blindDir, `${pairId}_sample_A${ext}`)
const outB = join(blindDir, `${pairId}_sample_B${ext}`)

function normalize(src, dst) {
  if (isVideo) {
    const r = spawnSync(
      'ffmpeg',
      [
        '-y', '-loglevel', 'error',
        '-i', src,
        '-t', maxDuration,
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:black,fps=30,format=yuv420p',
        '-map_metadata', '-1',
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '19',
        '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '128k',
        '-movflags', '+faststart',
        dst,
      ],
      { stdio: 'inherit' }
    )
    if (r.status !== 0) throw new Error(`ffmpeg failed normalizing video ${src}`)
  } else {
    const r = spawnSync(
      'ffmpeg',
      [
        '-y', '-loglevel', 'error',
        '-i', src,
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:black',
        '-map_metadata', '-1',
        dst,
      ],
      { stdio: 'inherit' }
    )
    if (r.status !== 0) throw new Error(`ffmpeg failed normalizing image ${src}`)
  }
}

normalize(mapping.A.src, outA)
normalize(mapping.B.src, outB)

const keyPath = join(keyDir, `${pairId}.key.json`)
await writeFile(
  keyPath,
  JSON.stringify(
    {
      pairId,
      createdAt: new Date().toISOString(),
      oursSample: oursIsA ? 'A' : 'B',
      referenceSample: oursIsA ? 'B' : 'A',
      sampleA: { path: outA, ...mapping.A },
      sampleB: { path: outB, ...mapping.B },
    },
    null,
    2
  ) + '\n'
)

console.log(JSON.stringify({ pairId, sampleA: outA, sampleB: outB, keyPath }, null, 2))
