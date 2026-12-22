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

/** 영상 길이 기준 — 자막만으로 보는 영상이라 끝까지 볼 수 있게 짧게 잡는다 */
export const REEL_MIN_SEC = 15
export const REEL_MAX_SEC = 22
export const REEL_HOOK_SEC = 2
export const REEL_CTA_SEC = 3.5

/** 네이버 클립 해시태그 최대 개수 */
export const CLIP_MAX_HASHTAGS = 5

/** 클립 카테고리 후보 — 업로드 화면의 실제 선택지와 글자로 맞춰 고른다 */
export const CLIP_CATEGORIES = [
  "쇼핑",
  "리빙·인테리어",
  "뷰티",
  "패션",
  "푸드·요리",
  "육아·키즈",
  "반려동물",
  "IT·테크",
  "건강·운동",
  "여행",
  "자동차",
  "취미·DIY",
  "일상",
] as const

/** 해시태그 정리: # 제거, 공백 제거, 중복 제거, 최대 5개 */
export function normalizeClipHashtags(tags: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags) {
    const tag = raw.replace(/^#+/, "").replace(/\s+/g, "").trim()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    result.push(tag)
    if (result.length >= CLIP_MAX_HASHTAGS) break
  }
  return result
}

/** 설명란 정리: [광고] 머리말과 본문 속 #해시태그를 뺀다 (해시태그는 따로 입력) */
export function cleanClipCaption(caption: string): string {
  return caption
    .replace(/\[\s*광고\s*\]\s*/g, "")
    .replace(/(^|\s)#[^\s#]+/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}
