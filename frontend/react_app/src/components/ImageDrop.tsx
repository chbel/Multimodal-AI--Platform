import clsx from 'clsx'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { loadSample, prepareImage, type WorkingImage } from '../lib/image'

export const SAMPLES = [
  { path: '/samples/archive-sign.png', label: 'Warning sign' },
  { path: '/samples/revenue-chart.png', label: 'Bar chart' },
  { path: '/samples/mountain-cabin.png', label: 'Landscape' },
]

/** Drop, click, or paste (Ctrl+V) an image; or pick a sample. */
export function ImageDrop({ image, onImage, onError, compact }: { image: WorkingImage | null; onImage: (image: WorkingImage | null) => void; onError: (message: string) => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const accept = async (file: File | Blob | null | undefined) => {
    if (!file) return
    try {
      onImage(await prepareImage(file))
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error))
    }
  }

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'))
      if (file) void accept(file)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          void accept(event.dataTransfer.files[0])
        }}
        className={clsx(
          'group relative flex cursor-pointer items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition-colors',
          compact ? 'min-h-[160px]' : 'min-h-[260px]',
          dragging ? 'border-brand-400 bg-brand-900/20' : 'border-gray-700 bg-gray-950/40 hover:border-gray-500',
        )}
      >
        {image ? (
          <img src={image.url} alt={image.name} className={clsx('w-full object-contain', compact ? 'max-h-[220px]' : 'max-h-[420px]')} />
        ) : (
          <div className="flex flex-col items-center gap-2 p-6 text-center text-gray-400">
            <ImagePlus size={36} className="text-gray-500 group-hover:text-brand-400" />
            <p className="font-medium text-gray-200">Drop an image, click to browse, or paste with Ctrl+V</p>
            <p className="text-xs">PNG, JPEG, WEBP, GIF or BMP: resized to 1600px before upload</p>
          </div>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            void accept(event.target.files?.[0])
            event.target.value = ''
          }}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-400">
        <span>Samples:</span>
        {SAMPLES.map((sample) => (
          <button
            key={sample.path}
            className="rounded-md border border-gray-700 px-2 py-1 text-gray-300 hover:border-brand-500 hover:text-white"
            onClick={async () => {
              try {
                onImage(await loadSample(sample.path))
              } catch (error) {
                onError(String(error))
              }
            }}
          >
            {sample.label}
          </button>
        ))}
        {image && (
          <button className="ml-auto inline-flex items-center gap-1 text-gray-400 hover:text-red-300" onClick={() => onImage(null)}>
            <Trash2 size={14} /> Remove
          </button>
        )}
      </div>
    </div>
  )
}
