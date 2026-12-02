import { getSession } from './api'
import { uploadAsset } from './asset-upload'

/** HQ/template promo images still use this purpose: png/jpeg, 10MB. Do not reuse for video. */
export const PROMO_MATERIAL_IMAGE_PURPOSE = 'promo-material'
export const PROMO_MATERIAL_IMAGE_MAX_BYTES = 10 * 1024 * 1024

/** Partner/API promo video uploads must use this purpose: video/mp4, 30MB. */
export const PROMO_MATERIAL_VIDEO_PURPOSE = 'promo-material-video'
export const PROMO_MATERIAL_VIDEO_MIME = 'video/mp4'
export const PROMO_MATERIAL_VIDEO_MAX_BYTES = 30 * 1024 * 1024

function fileExt(file) {
  const raw = String(file?.name || file?.path || file?.tempFilePath || '')
  const path = raw.split(/[?#]/)[0]
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  const name = slash >= 0 ? path.slice(slash + 1) : path
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function fileMime(file) {
  return String(file?.type || file?.mimeType || '').trim().toLowerCase()
}

export function isPromoMaterialVideoFile(file = {}) {
  const mime = fileMime(file)
  if (mime && mime !== PROMO_MATERIAL_VIDEO_MIME) return false
  return fileExt(file) === 'mp4' || mime === PROMO_MATERIAL_VIDEO_MIME
}

export function assertPromoMaterialVideoFile(file) {
  if (!file?.path || !Number.isFinite(file.size) || file.size <= 0 || file.size > PROMO_MATERIAL_VIDEO_MAX_BYTES || !isPromoMaterialVideoFile(file)) {
    throw new Error('宣传视频仅支持 30MB 以内的 MP4 文件')
  }
}

/**
 * Reserved partner upload for promo videos.
 * POST /assets with purpose=promo-material-video; use only the complete URL returned by the API.
 * There is no partner-side promo-video upload desk yet; do not invent OSS paths.
 */
export async function uploadPromoMaterialVideo(file) {
  const session = getSession()
  if (!session?.user?.id) throw new Error('请先登录')
  assertPromoMaterialVideoFile(file)
  const ready = await uploadAsset(file, {
    purpose: PROMO_MATERIAL_VIDEO_PURPOSE,
    fileName: file.name || 'promo.mp4',
  })
  if (getSession()?.token !== session.token || getSession()?.user?.id !== session.user.id) {
    throw new Error('账号已变化')
  }
  const url = ready.url || ready.previewUrl || ''
  return {
    assetId: ready.assetId,
    fileId: ready.fileId || ready.assetId,
    url,
    previewUrl: url,
  }
}
