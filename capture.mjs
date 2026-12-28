import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { join, resolve, relative, isAbsolute } from 'node:path'

const runtime = join(process.env.HOME, '.local/share/omgithub-playwright')
const require = createRequire(join(runtime, 'package.json'))
const { chromium } = require('playwright')
const captureUrl = process.env.CAPTURE_URL
const outputDir = resolve(process.env.CAPTURE_DIR || '')
const projectDir = resolve(process.env.PROJECT_DIR || process.cwd())
if (!captureUrl) throw new Error('CAPTURE_URL is required.')
if (!process.env.CAPTURE_DIR) throw new Error('CAPTURE_DIR is required.')
if (!isAbsolute(process.env.CAPTURE_DIR)) throw new Error('CAPTURE_DIR must be absolute.')
const outputRelativeToProject = relative(projectDir, outputDir)
if (outputRelativeToProject === '' || (!outputRelativeToProject.startsWith('..') && !isAbsolute(outputRelativeToProject))) {
  throw new Error('CAPTURE_DIR must be outside the project source tree.')
}
mkdirSync(outputDir, { recursive: true })
const config = await import('node:fs/promises').then(fs => fs.readFile(join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json'), 'utf8')).then(JSON.parse)
if (process.platform === 'linux') {
  const { readFileSync } = await import('node:fs')
  process.env.DISPLAY ||= ':' + readFileSync(join(runtime, 'display'), 'utf8').trim()
}
const transient = error => Object.assign(error, { exitCode: 75 })
let browser
let exitCode = 0
try {
  browser = await chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }).catch(error => { throw transient(error) })
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 }).catch(error => { throw transient(error) })
    const appErrors = []
    page.on('pageerror', error => appErrors.push(error.message))
    page.on('response', response => {
      try {
        if (response.status() >= 400 && new URL(response.url()).origin === new URL(captureUrl).origin) {
          appErrors.push(`HTTP ${response.status()}: ${response.url()}`)
        }
      } catch {}
    })
    let response
    try {
      response = await page.goto(captureUrl, { waitUntil: 'domcontentloaded', timeout: 45000 })
    } catch (error) {
      if (error.name === 'TimeoutError' || !browser.isConnected()) throw transient(error)
      throw error
    }
    if (!response?.ok()) {
      const status = response?.status()
      const error = new Error(`Preview navigation failed: HTTP ${status ?? 'no response'} (${captureUrl})`)
      error.exitCode = !status || status === 408 || status === 429 || status >= 500 ? 75 : 1
      throw error
    }
    try {
      await page.waitForFunction(() => {
        const canvas = document.querySelector('#game')
        const title = document.querySelector('#panel h1')
        const brand = document.querySelector('#hud .brand')
        return document.visibilityState === 'visible' && canvas instanceof HTMLCanvasElement &&
          canvas.width > 0 && canvas.height > 0 && title?.textContent?.trim() && brand?.textContent?.trim()
      }, { timeout: 20000 })
      await page.waitForFunction(() => document.fonts.status === 'loaded', { timeout: 10000 })
    } catch (error) {
      if (error.name === 'TimeoutError') throw new Error(`Game did not render on ${name}: ${error.message}`)
      throw error
    }
    const startButton = page.getByRole('button', { name: /^start flow$/i })
    if (await startButton.isVisible().catch(() => false)) await startButton.click({ timeout: 3000 })
    await page.waitForTimeout(1000)
    await page.screenshot({ path: join(outputDir, `final-${name}.png`), timeout: 30000 }).catch(error => {
      if (error.name === 'TimeoutError' || !browser.isConnected()) throw transient(error)
      throw error
    })
    await page.close()
    if (appErrors.length) throw new Error(`Application errors on ${name}: ${appErrors.join('; ')}`)
    console.log(`Captured ${name} (${width}x${height}) from ${captureUrl}`)
  }
} catch (error) {
  console.error(error)
  exitCode = error.exitCode || 1
} finally {
  try { await browser?.close() } catch (error) { console.error(error); exitCode ||= 75 }
}
process.exitCode = exitCode
