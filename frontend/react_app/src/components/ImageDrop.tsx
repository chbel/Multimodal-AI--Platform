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
        aria-label={image ? 'Replace image' : 'Add an image'}
        className={clsx(
          // The light table: a backlit, gridded surface. The image lies on it like a slide, framed by crop marks.
          'light-table group relative flex cursor-pointer items-center justify-center overflow-hidden rounded-control border transition-colors',
          compact ? 'min-h-[180px] p-6' : 'min-h-[300px] p-10',
          dragging ? 'border-ink' : 'border-rule hover:border-rule-strong',
        )}
      >
        {image ? (
          <div className="crop-marks">
            <img src={image.url} alt={image.name} className={clsx('block max-w-full bg-sheet object-contain shadow-slide', compact ? 'max-h-[200px]' : 'max-h-[400px]')} />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            <ImagePlus size={30} strokeWidth={1.5} className="text-pencil group-hover:text-ink" />
            <p className="font-medium text-ink">{dragging ? 'Drop to add the image' : 'Drop an image here, or click to choose one'}</p>
            <p className="text-sm text-pencil">You can also paste from the clipboard. Large photos are reduced to 1600 px.</p>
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
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-pencil">
        <span>Try a sample:</span>
        {SAMPLES.map((sample) => (
          <button
            key={sample.path}
            className="text-ink underline decoration-rule-strong underline-offset-[3px] hover:decoration-marker"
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
          <button className="ml-auto inline-flex items-center gap-1 text-pencil hover:text-bad" onClick={() => onImage(null)}>
            <Trash2 size={14} /> Remove
          </button>
        )}
      </div>
    </div>
  )
}
