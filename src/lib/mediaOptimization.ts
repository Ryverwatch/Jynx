interface ImageOptimizationOptions {
  maxWidth: number
  maxHeight: number
  quality?: number
}

export async function optimizeImageFile(
  file: File,
  { maxWidth, maxHeight, quality = 0.8 }: ImageOptimizationOptions,
): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file

  try {
    const image = await createImageBitmap(file)
    const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height)
    const width = Math.max(1, Math.round(image.width * scale))
    const height = Math.max(1, Math.round(image.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { alpha: true })
    if (!context) return file
    context.drawImage(image, 0, 0, width, height)
    image.close()

    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality))
    if (!blob || blob.size >= file.size) return file
    const name = `${file.name.replace(/\.[^.]+$/, '') || 'image'}.webp`
    return new File([blob], name, { type: 'image/webp', lastModified: Date.now() })
  } catch {
    return file
  }
}

export const IMMUTABLE_CACHE_SECONDS = '31536000'
