import { getApiBaseUrl } from '../../config/apiTarget.js'

const MAX_CAROUSEL = 12
const HTTPS_URL = /^https:\/\/[^\s<>"'\\]+$/i
const RELATIVE_MEDIA = /^\/(static|assets)(?:\/|$)/i

function apiOrigin(apiBase) {
  return String(apiBase ?? getApiBaseUrl() ?? '').replace(/\/+$/, '')
}

/** Resolve a product/catalog media URL onto the API origin. */
export function productMediaUrl(value, apiBase) {
  const path = String(value || '').trim()
  if (!path) return ''
  if (HTTPS_URL.test(path)) return path
  if (!RELATIVE_MEDIA.test(path)) return ''
  const origin = apiOrigin(apiBase)
  if (!origin || origin.startsWith('/')) return ''
  return `${origin}${path}`
}

function collectCarouselUrls(product, apiBase) {
  const source = Array.isArray(product?.carouselUrls) ? product.carouselUrls : []
  const urls = []
  const seen = new Set()
  for (const item of source) {
    const url = productMediaUrl(item, apiBase)
    if (!url || seen.has(url)) continue
    seen.add(url)
    urls.push(url)
    if (urls.length >= MAX_CAROUSEL) break
  }
  return urls
}

/** Visible hero slides: carouselUrls first, otherwise coverUrl. */
export function productCoverSlides(product, apiBase) {
  const slides = collectCarouselUrls(product, apiBase)
  if (slides.length) return slides
  const cover = productMediaUrl(product?.coverUrl, apiBase)
  return cover ? [cover] : []
}

/** Attach resolved coverUrl / carouselUrls for catalog and detail payloads. */
export function normalizeProductMedia(product, apiBase) {
  if (!product || typeof product !== 'object') return product
  const carouselUrls = collectCarouselUrls(product, apiBase)
  const coverUrl = productMediaUrl(product.coverUrl, apiBase) || carouselUrls[0] || ''
  return { ...product, coverUrl, carouselUrls }
}
