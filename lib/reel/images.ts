/**
 * 숏폼 영상에 쓸 이미지 목록.
 * 서버(대본 생성 시 AI 에게 번호로 알려 줌)와 브라우저(렌더링)가 같은 순서를 써야 하므로 한곳에서 만든다.
 */
export interface ReelImage {
  url: string
  label: string
}

export function reelImageList(
  product: { name: string; image_url: string | null },
  sections: { heading: string; image_url: string | null; sort_order?: number }[],
): ReelImage[] {
  const list: ReelImage[] = []
  if (product.image_url) list.push({ url: product.image_url, label: `상품 대표 사진 (${product.name})` })
  const ordered = [...sections].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  for (const section of ordered) {
    if (section.image_url) list.push({ url: section.image_url, label: `블로그 이미지 — ${section.heading}` })
  }
  return list
}

/** 영상 길이 기준 (네이버 클립 권장 숏폼 길이 안에서 20~30초) */
export const REEL_MIN_SEC = 20
export const REEL_MAX_SEC = 30
export const REEL_HOOK_SEC = 3
export const REEL_CTA_SEC = 4.5
