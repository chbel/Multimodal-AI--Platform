/** A downscaled JPEG ready to upload. */
export interface PreparedImage {
  blob: Blob
  name: string
  width: number
  height: number
}

/** The image currently selected in the app: a PreparedImage plus an object URL for previews (App.tsx revokes it). */
export interface WorkingImage extends PreparedImage {
  url: string
}

const MAX_SIDE = 1600

/** Decode, downscale to MAX_SIDE and encode once as JPEG so uploads stay well under Vercel's 4.5 MB body limit. */
export async function downscaleToJpeg(file: File | Blob, name = 'image.jpg'): Promise<PreparedImage> {
  // Some OS/drag sources report an empty MIME type for real images: let the decoder decide in that case.
  if (file.type && !file.type.startsWith('image/')) throw new Error('Please choose an image file (PNG, JPEG, WEBP, GIF or BMP).')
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
  try {
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  } finally {
    bitmap.close() // free the full-resolution decode right away instead of waiting for GC
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), 'image/jpeg', 0.88))
  const baseName = (file instanceof File ? file.name : name).replace(/\.[^.]+$/, '') || 'image'
  return { blob, name: `${baseName}.jpg`, width: canvas.width, height: canvas.height }
}

/** Prepare an image for display and use across the app (adds a preview URL). */
export async function prepareImage(file: File | Blob, name?: string): Promise<WorkingImage> {
  const prepared = await downscaleToJpeg(file, name)
  return { ...prepared, url: URL.createObjectURL(prepared.blob) }
}

/** data: URL of an already-encoded image, built only when a request needs to embed it (agent, pipeline). */
export function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the image.'))
    reader.readAsDataURL(blob)
  })
}

export async function loadSample(path: string): Promise<WorkingImage> {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`Sample image not found (${path}, HTTP ${response.status}).`)
  const blob = await response.blob()
  return prepareImage(blob, path.split('/').pop())
}
