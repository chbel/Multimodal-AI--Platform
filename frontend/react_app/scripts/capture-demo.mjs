// Regenerates docs/demo/screenshots/*.png, docs/demo/cover.png and docs/demo/demo/demo-tour.webm.
// Starts the FastAPI backend and the Vite dev server, then drives every view.
// For real AI output, put OPENROUTER_API_KEY in backend/.env first (free models can take a while).
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const appDir = path.join(root, 'frontend/react_app')
const outDir = path.join(root, 'docs/demo')
const screenshotDir = path.join(outDir, 'screenshots')
const videoDir = path.join(outDir, 'demo')
const isWin = process.platform === 'win32'
// Prefer the project's virtualenv (it has the backend's packages); PYTHON overrides it.
const venvPython = path.join(root, '.venv', isWin ? 'Scripts/python.exe' : 'bin/python')
const python = process.env.PYTHON || (existsSync(venvPython) ? venvPython : isWin ? 'python' : 'python3')

// Capture into a staging folder; the published files are replaced only after every step succeeds.
const stageDir = path.join(outDir, '.capture')
const screenshotStage = path.join(stageDir, 'screenshots')
const videoStage = path.join(stageDir, 'demo')
await fs.rm(stageDir, { recursive: true, force: true })
await fs.mkdir(screenshotStage, { recursive: true })
await fs.mkdir(videoStage, { recursive: true })

const backend = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000'], { cwd: path.join(root, 'backend'), stdio: ['ignore', 'ignore', 'inherit'] })
const frontend = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '4177'], { cwd: appDir, stdio: 'ignore', shell: isWin })

let backendExit = null
backend.on('exit', (code) => (backendExit = code))

async function waitFor(url, timeoutMs = 40000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (backendExit !== null && url.includes(':8000')) throw new Error(`The backend stopped (exit code ${backendExit}); see its error above. Python used: ${python}`)
    try {
      if ((await fetch(url)).ok) return
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

const browser = await chromium.launch()
try {
  await waitFor('http://127.0.0.1:8000/api/v1/health/')
  await waitFor('http://127.0.0.1:4177/')
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, recordVideo: { dir: path.join(stageDir, 'raw-video'), size: { width: 1440, height: 960 } } })
  const page = await context.newPage()
  const idle = async () => {
    await page.waitForFunction(() => !document.querySelector('.animate-spin'), null, { timeout: 180000 })
    await page.waitForTimeout(400)
  }
  const open = async (label) => {
    await page.getByRole('navigation').getByRole('button', { name: new RegExp(`^${label}`) }).click()
    await page.waitForTimeout(500)
  }
  const shot = (file) => page.screenshot({ path: path.join(screenshotStage, file), fullPage: true })

  await page.goto('http://127.0.0.1:4177/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Bar chart' }).click()
  await page.getByRole('heading', { name: 'Analysis' }).waitFor({ timeout: 180000 })
  await idle()
  await page.getByPlaceholder('Ask about the image').fill('Which region had the highest revenue in Q4, and how much did it grow since Q1?')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await idle()
  await shot('01-vision-studio.png')

  await open('Chat')
  await page.getByPlaceholder(/Message VisionQuest/).fill('How does VisionQuest choose which AI model answers?')
  await page.keyboard.press('Enter')
  await idle()
  await shot('02-chat.png')

  await open('Knowledge')
  await page.getByPlaceholder('Title (optional)').fill('Q4 sales review')
  await page.getByPlaceholder(/Paste notes/).fill('North closed the year at 210k in Q4. West grew fastest after the spring product launch. South dipped in Q3 because a supplier was late, then recovered in Q4. The target for next year is 10% growth in every region.')
  await page.getByRole('button', { name: 'Add note' }).click()
  await page.getByPlaceholder(/How do I deploy/).fill('Why did South dip in Q3, and what is the target for next year?')
  await page.getByRole('button', { name: 'Answer', exact: true }).click()
  await idle()
  await shot('03-knowledge-base.png')

  await open('Agent')
  await page.getByRole('button', { name: 'Run agent' }).click()
  await idle()
  await shot('04-agent.png')

  await open('Pipeline')
  await page.getByRole('button', { name: 'Run full pipeline' }).click()
  await idle()
  await shot('05-pipeline.png')

  await open('Adventure')
  await page.getByRole('button', { name: 'Begin the adventure' }).click()
  await idle()
  await page.locator('[data-choice]').first().click()
  await idle()
  await shot('06-adventure.png')

  await open('Requests')
  await shot('07-api-inspector.png')
  await open('Settings')
  await page.waitForTimeout(1500)
  await shot('08-system.png')

  const video = page.video()
  await context.close()
  // saveAs waits until the recording is fully written
  await video.saveAs(path.join(videoStage, 'demo-tour.webm'))
  await video.delete()
  for (const [from, to] of [[screenshotStage, screenshotDir], [videoStage, videoDir]]) {
    await fs.rm(to, { recursive: true, force: true })
    await fs.cp(from, to, { recursive: true })
  }
  await fs.copyFile(path.join(screenshotDir, '01-vision-studio.png'), path.join(outDir, 'cover.png'))
  console.log(`Saved screenshots to ${screenshotDir}`)
} finally {
  await browser.close()
  await fs.rm(stageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
  for (const child of [frontend, backend]) {
    if (isWin) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    else child.kill('SIGTERM')
  }
}
