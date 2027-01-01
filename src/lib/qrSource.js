import QrScanner from "qr-scanner"

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
// base64 needs 4 characters for every 3 bytes
const MAX_TEXT_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 100

// first characters of the base64 form of each image format's signature
const BASE64_SIGNATURES = {
  "iVBORw0KGgo": "image/png",
  "/9j/": "image/jpeg",
  "R0lGOD": "image/gif",
  "UklGR": "image/webp",
  "Qk": "image/bmp",
  "PHN2Zy": "image/svg+xml",
  "PD94bWw": "image/svg+xml",
}

/**
 * Turns pasted or dropped text into an image data URL.
 * Accepts a data URL or bare base64, and returns null for anything else.
 * Web links are refused on purpose, so the app never fetches a remote address.
 */
export function toImageDataUrl(text) {
  if (!text || text.length > MAX_TEXT_LENGTH) return null

  // remove wrappers that come along when copying from CSS, HTML or JSON
  const value = text.trim()
    .replace(/^url\(\s*(.*?)\s*\)$/is, "$1")
    .replace(/^(["'`])(.*)\1$/s, "$2")
    .trim()

  if (/^data:image\/[\w.+-]+[;,]/i.test(value)) {
    // line breaks are only safe to strip from base64 payloads
    return /^data:[^,]*;base64,/i.test(value) ? value.replace(/\s+/g, "") : value
  }

  const base64 = value.replace(/\s+/g, "")
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null

  const signature = Object.keys(BASE64_SIGNATURES).find((prefix) => base64.startsWith(prefix))
  return signature ? `data:${BASE64_SIGNATURES[signature]};base64,${base64}` : null
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const url = source instanceof Blob ? URL.createObjectURL(source) : source
    const image = new Image()
    const release = () => source instanceof Blob && URL.revokeObjectURL(url)
    image.onload = () => {
      release()
      resolve(image)
    }
    image.onerror = () => {
      release()
      reject(new Error("invalid-image"))
    }
    image.src = url
  })
}

// white background plus a quiet zone around the picture
function flattenOnWhite(image) {
  const width = image.naturalWidth || 512
  const height = image.naturalHeight || 512
  // small pictures are enlarged and huge ones shrunk to a size that decodes well
  const longest = Math.max(width, height)
  const scale = Math.min(Math.max(longest, 512), 2048) / longest
  const padding = Math.round(Math.max(width, height) * scale * 0.1)

  const canvas = document.createElement("canvas")
  canvas.width = Math.round(width * scale) + padding * 2
  canvas.height = Math.round(height * scale) + padding * 2

  const context = canvas.getContext("2d")
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = false
  context.drawImage(image, padding, padding, canvas.width - padding * 2, canvas.height - padding * 2)
  return canvas
}

/**
 * Reads the QR code in a File, Blob or image data URL.
 * Throws Error("invalid-image") if the source is not a picture.
 */
export async function decodeQRImage(source) {
  const image = await loadImage(source)
  const options = { returnDetailedScanResult: true }

  try {
    return (await QrScanner.scanImage(image, options)).data
  } catch (_) {
    // transparent pictures and codes cropped to the edge fail as they are
    return (await QrScanner.scanImage(flattenOnWhite(image), options)).data
  }
}
