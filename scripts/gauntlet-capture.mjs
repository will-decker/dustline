// Fast, deterministic Gauntlet Loop visual+audio capture script.
// Drives the live game via Playwright with real WebGL2 Metal GPU rendering,
// captures high-res showcase stations + a continuous 720p30 MP4 with stereo
// Web Audio mixdown, and verifies zero console/page errors.
import { strict as check } from 'node:assert'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { browserSession } from './browser.mjs'

const args = process.argv.slice(2)
const base = args[0] || 'http://127.0.0.1:5188/'
const outDir = args[1] || '.cache/gauntlet/latest'
const quickOnly = args.includes('--stills-only')
const includeCockpitVideo = args.includes('--cockpit-video')
const showcaseBoost = args.includes('--boost-showcase')
const actionOpen = args.includes('--action-open')
const cleanHud = args.includes('--clean')

const width = 1280
const height = 720
const fps = 30
const step = 120 / fps // 4 physics steps per video frame

await mkdir(outDir, { recursive: true })
const { browser, page, errors, gpu } = await browserSession(width, height)
const client = await page.context().newCDPSession(page)

const report = {
  base,
  gpu,
  width,
  height,
  fps,
  stills: {},
  videos: [],
  telemetry: {},
  errors: [],
}

async function waitReady(url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => typeof window.loop === 'function' && document.querySelector('#boot')?.hidden === true,
    null,
    { timeout: 45000 }
  )
  await page.evaluate(() => document.fonts.ready)
}

async function captureStill(name) {
  const path = join(outDir, `${name}.png`)
  await page.screenshot({ path })
  report.stills[name] = path
  return path
}

async function recordClip(clipName, mode, { cockpit = false, startS = 0, durationSec = 14, shoot = true, route = 0 } = {}) {
  const rawVideo = join(outDir, `_tmp_${clipName}.mp4`)
  const rawPcm = join(outDir, `_tmp_${clipName}.pcm`)
  const finalVideo = join(outDir, `${clipName}.mp4`)

  await waitReady(`${base}?test&mode=${mode}${cleanHud ? '&clean' : ''}`)
  const totalFrames = Math.round(durationSec * fps)
  const introFrames = startS > 0 ? 0 : Math.round(fps * (actionOpen ? 0.15 : 1.2))

  const ff = spawn(
    'ffmpeg',
    [
      '-v', 'error', '-y',
      '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0',
      '-an',
      '-vf', 'scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_trc', 'bt709', '-color_primaries', 'bt709',
      rawVideo,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] }
  )
  const ffDone = once(ff, 'close')

  const writeFrame = async () => {
    const { data } = await client.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 92,
      fromSurface: true,
      optimizeForSpeed: true,
    })
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) {
      await once(ff.stdin, 'drain')
    }
  }

  // Title intro frames if starting from 0
  for (let i = 0; i < introFrames; i++) {
    await page.evaluate((n) => window.loop(n, -1), step)
    if (clipName === 'gameplay' && i === Math.round(introFrames * 0.5)) {
      await captureStill('01_title')
    }
    await writeFrame()
  }

  if (startS > 0) {
    await page.evaluate(({ s, r }) => {
      window.snap(s, r)
      // Reset recorded audio score right at snap point so mid-course clips have 100% synced audio
      window.score.length = 0
      window._audioOrigin = window.game.elapsed + window.game.outro
    }, { s: startS, r: route })
    // Let the 250ms CSS title scrim transition finish before frame 0
    await page.waitForTimeout(350)
  } else {
    await page.evaluate(() => { window._audioOrigin = 0 })
    // Launch directly from title with W key for authentic camera launch transition
    await page.keyboard.down('w')
  }

  if (cockpit) {
    await page.keyboard.press('v')
  }

  const stillsTaken = new Set()
  let lastDesc = null
  let recordedDrivingFrames = 0

  for (let f = 0; f < totalFrames; f++) {
    // Fire periodically when rival is visible and in range or airborne
    const desc = await page.evaluate(
      ({ n, r, allowShoot, useBoost }) => {
        const d0 = window.describe(r)
        const targetOnScreen =
          Array.isArray(d0.target) &&
          d0.target[0] > 70 &&
          d0.target[0] < 1210 &&
          d0.target[1] > 40 &&
          d0.target[1] < 690
        const wantFire =
          allowShoot &&
          d0.visible &&
          d0.active &&
          targetOnScreen &&
          d0.s > 95 &&
          (d0.air > 0.12 || d0.warning > 0.1 || (d0.s > 720 && d0.s < 810))
        const wantBoost =
          useBoost &&
          d0.ground > 0 &&
          ((d0.s > 135 && d0.s < 210) || (d0.s > 670 && d0.s < 735))
        if (wantBoost) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }))
        else if (useBoost) window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' }))
        window.loop(n, r, wantFire)
        return window.describe(r)
      },
      { n: step, r: route, allowShoot: shoot, useBoost: showcaseBoost }
    )
    lastDesc = desc
    recordedDrivingFrames++
    await writeFrame()

    if (clipName === 'gameplay') {
      if (!stillsTaken.has('approach') && desc.s > 110 && desc.active) {
        stillsTaken.add('approach')
        await captureStill('02_chase_approach')
      }
      if (!stillsTaken.has('airborne') && desc.air > 0.55) {
        stillsTaken.add('airborne')
        await captureStill('03_chase_airborne')
      }
    }
    if (clipName === 'cockpit' && !stillsTaken.has('cockpit_air') && desc.air > 0.55) {
      stillsTaken.add('cockpit_air')
      await captureStill('06_cockpit_airborne')
    }
    if (desc.screen !== 'driving' && f > fps * 2) break
  }

  await page.keyboard.up('w').catch(() => {})
  ff.stdin.end()
  const [ffCode] = await ffDone
  check.equal(ffCode, 0, `ffmpeg video encode failed for ${clipName}`)

  // Mix matching Web Audio track via OfflineAudioContext (rebasing timestamps for mid-course snaps!)
  const driveSec = Math.max(0.5, recordedDrivingFrames / fps)
  try {
    const b64 = await page.evaluate((d) => {
      const origin = window._audioOrigin || 0
      if (origin > 0 && Array.isArray(window.score)) {
        for (const ev of window.score) {
          if (typeof ev.t === 'number') ev.t = Math.max(0, ev.t - origin)
        }
      }
      return window.mixAudio(d)
    }, driveSec)
    const audioBuf = Buffer.concat([
      Buffer.alloc(Math.round((introFrames / fps) * 48000) * 4),
      Buffer.from(b64, 'base64'),
    ])
    await writeFile(rawPcm, audioBuf)
    const mux = spawnSync(
      'ffmpeg',
      [
        '-loglevel', 'error', '-y',
        '-i', rawVideo,
        '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', rawPcm,
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
        finalVideo,
      ],
      { stdio: 'inherit' }
    )
    check.equal(mux.status, 0, `ffmpeg audio mux failed for ${clipName}`)
    await rm(rawPcm, { force: true })
    await rm(rawVideo, { force: true })
  } catch (err) {
    console.warn('Audio mixdown fallback (video only):', err?.message || err)
    spawnSync('mv', [rawVideo, finalVideo])
  }

  report.videos.push({ name: clipName, path: finalVideo, frames: introFrames + recordedDrivingFrames, lastDesc })
  return finalVideo
}

try {
  if (!quickOnly) {
    // 1. Primary 21s Chase gameplay clip (Title -> Launch -> Solar Canyon/Gantry -> Approach -> Ridge Jump & Air Hit -> Full 40m Touchdown!)
    await recordClip('gameplay', 'chase', { cockpit: false, startS: 0, durationSec: 21, shoot: true, route: 0 })

    // 2. Dish Crater action clip (Approaching collapsed DS-04 Dish -> Dish Jump -> Full Touchdown & Shadow Passage)
    await recordClip('dish_crater', 'chase', { cockpit: false, startS: 650, durationSec: 12, shoot: true, route: 0 })
  } else {
    await waitReady(`${base}?test&mode=chase`)
    await page.evaluate(() => window.loop(4, -1))
    await captureStill('01_title')
    await page.evaluate(() => { window.snap(120, 0); window.loop(4, 0, false) })
    await captureStill('02_chase_approach')
    await page.evaluate(() => { window.snap(228, 0); window.loop(4, 0, true) })
    await captureStill('03_chase_airborne')
  }

  // 3. Dedicated high-value stills at iconic stations
  await waitReady(`${base}?test&mode=chase`)
  await page.evaluate(() => { window.snap(685, 0); window.loop(4, 0, false) })
  await page.waitForTimeout(350)
  await captureStill('04_chase_dish')

  await page.evaluate(() => { window.snap(755, 0); window.loop(4, 0, true) })
  await captureStill('05_chase_shadow')

  // Cockpit view airborne
  if (includeCockpitVideo && !quickOnly) {
    await recordClip('cockpit', 'quick', { cockpit: true, startS: 170, durationSec: 9, shoot: true, route: 0 })
  } else {
    await waitReady(`${base}?test&mode=quick`)
    await page.evaluate(() => { window.snap(226, 0) })
    await page.waitForTimeout(350)
    await page.keyboard.press('v')
    await page.evaluate(() => window.loop(4, 0, true))
    await captureStill('06_cockpit_airborne')
  }

  // 1v1 Duel Arena action still
  await waitReady(`${base}?test&mode=duel`)
  await page.evaluate(() => {
    window.snap(0, 0)
    for (let i = 0; i < 45; i++) window.loop(4, 0, i % 10 === 0)
  })
  await page.waitForTimeout(350)
  await captureStill('07_duel_arena')

  // Build 2x3 contact sheet for instant visual inspection
  const sheetInputs = [
    report.stills['01_title'],
    report.stills['02_chase_approach'],
    report.stills['03_chase_airborne'],
    report.stills['04_chase_dish'],
    report.stills['05_chase_shadow'],
    report.stills['06_cockpit_airborne'],
  ].filter(Boolean)

  if (sheetInputs.length >= 4) {
    const sheetPath = join(outDir, 'contact_sheet.png')
    const ffArgs = ['-y', '-loglevel', 'error']
    for (const p of sheetInputs.slice(0, 6)) ffArgs.push('-i', p)
    const n = Math.min(6, sheetInputs.length)
    const filters = []
    for (let i = 0; i < n; i++) filters.push(`[${i}:v]scale=640:360[v${i}]`)
    const row1 = n >= 3 ? '[v0][v1][v2]hstack=inputs=3[r1]' : '[v0][v1]hstack=inputs=2[r1]'
    const row2 = n === 6 ? '[v3][v4][v5]hstack=inputs=3[r2]' : n >= 4 ? '[v2][v3]hstack=inputs=2[r2]' : ''
    if (row2) {
      filters.push(row1, row2, '[r1][r2]vstack=inputs=2[out]')
      ffArgs.push('-filter_complex', filters.join(';'), '-map', '[out]', sheetPath)
      spawnSync('ffmpeg', ffArgs, { stdio: 'inherit' })
      report.contactSheet = sheetPath
    }
  }

  report.errors = errors
  await writeFile(join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  console.log('GAUNTLET CAPTURE OK:', outDir, 'stills:', Object.keys(report.stills).length, 'videos:', report.videos.length, 'errors:', errors.length)
  check.deepEqual(errors, [], `Browser console/page errors: ${errors.join('; ')}`)
} finally {
  await browser.close()
}
