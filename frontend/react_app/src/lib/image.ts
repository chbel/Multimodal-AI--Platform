export interface WorkingImage {
  blob: Blob
  url: string
  dataUrl: string
  name: string
  width: number
  height: number
}

const MAX_SIDE = 1600

/** Decode, downscale to MAX_SIDE and re-encode as JPEG so uploads stay well under Vercel's 4.5 MB body limit. */
export async function prepareImage(file: File | Blob, name = 'image.jpg'): Promise<WorkingImage> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file (PNG, JPEG, WEBP, GIF or BMP).')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This image could not be decoded.')
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), 'image/jpeg', 0.88))
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8)
  const baseName = (file instanceof File ? file.name : name).replace(/\.[^.]+$/, '') || 'image'
  return { blob, url: URL.createObjectURL(blob), dataUrl, name: `${baseName}.jpg`, width: canvas.width, height: canvas.height }
}

export async function loadSample(path: string): Promise<WorkingImage> {
  const response = await fetch(path)
  const blob = await response.blob()
  return prepareImage(blob, path.split('/').pop())
}
