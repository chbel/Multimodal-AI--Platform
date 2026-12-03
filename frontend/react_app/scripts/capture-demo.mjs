// Regenerates docs/demo/screenshots/*.png, docs/demo/cover.png and docs/demo/demo/demo-tour.webm.
// Starts the FastAPI backend and the Vite dev server, then drives every view.
// For real AI output, put OPENROUTER_API_KEY in backend/.env first (free models can take a while).
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const appDir = path.join(root, 'frontend/react_app')
const outDir = path.join(root, 'docs/demo')
const screenshotDir = path.join(outDir, 'screenshots')
const videoDir = path.join(outDir, 'demo')
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const isWin = process.platform === 'win32'

await fs.rm(screenshotDir, { recursive: true, force: true })
await fs.rm(videoDir, { recursive: true, force: true })
await fs.mkdir(screenshotDir, { recursive: true })
await fs.mkdir(videoDir, { recursive: true })

const backend = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000'], { cwd: path.join(root, 'backend'), stdio: 'ignore', shell: isWin })
const frontend = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '4177'], { cwd: appDir, stdio: 'ignore', shell: isWin })

async function waitFor(url, timeoutMs = 40000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, recordVideo: { dir: videoDir, size: { width: 1440, height: 960 } } })
  const page = await context.newPage()
  const idle = async () => {
    await page.waitForFunction(() => !document.querySelector('.animate-spin'), null, { timeout: 180000 })
    await page.waitForTimeout(400)
  }
  const open = async (label) => {
    await page.getByRole('navigation').getByRole('button', { name: label }).click()
    await page.waitForTimeout(500)
  }
  const shot = (file) => page.screenshot({ path: path.join(screenshotDir, file), fullPage: true })

  await page.goto('http://127.0.0.1:4177/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Warning sign' }).click()
  await page.getByText('Analysis').first().waitFor({ timeout: 180000 })
  await idle()
  await page.getByPlaceholder('Ask a question about the image…').fill('What is the maximum humidity allowed, and where?')
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
  await idle()
  await shot('01-vision-studio.png')

  await open('Chat')
  await page.getByPlaceholder(/Message VisionQuest/).fill('How does VisionQuest choose which AI model answers?')
  await page.keyboard.press('Enter')
  await idle()
  await shot('02-chat.png')

  await open('Knowledge Base')
  await page.getByPlaceholder('Title (optional)').fill('Archive handling rules')
  await page.getByPlaceholder(/Paste notes/).fill('Room B-12 holds paper artifacts. Humidity must stay below 45% RH. Handlers must log every humidity check and wear cotton gloves.')
  await page.getByRole('button', { name: 'Add note' }).click()
  await page.getByPlaceholder(/How do I deploy/).fill('What are the rules for handling artifacts in room B-12?')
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

  await open('API Inspector')
  await shot('07-api-inspector.png')
  await open('System')
  await page.waitForTimeout(1500)
  await shot('08-system.png')

  const video = page.video()
  await context.close()
  const videoPath = await video.path()
  await fs.copyFile(videoPath, path.join(videoDir, 'demo-tour.webm'))
  await fs.rm(videoPath, { force: true })
  await fs.copyFile(path.join(screenshotDir, '01-vision-studio.png'), path.join(outDir, 'cover.png'))
  console.log(`Saved screenshots to ${screenshotDir}`)
} finally {
  await browser.close()
  for (const child of [frontend, backend]) {
    if (isWin) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    else child.kill('SIGTERM')
  }
}
