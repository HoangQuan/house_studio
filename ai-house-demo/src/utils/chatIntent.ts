/**
 * Detects whether a user's Vietnamese chat prompt is requesting an AI architectural
 * composite / photorealistic rendered image (e.g., compositing the 3D house onto the land photo),
 * while strictly avoiding false positives on room-merging or wall-art decor edits.
 */
export function isChatCompositeImageIntent(text: string): boolean {
  const s = (text || '').trim().toLowerCase();
  if (!s) return false;

  // Exclude interior wall-art / frame requests (e.g., "thêm tranh ảnh treo tường")
  if (/(tranh\s+ảnh|khung\s+ảnh|treo\s+tranh)/i.test(s)) {
    return false;
  }

  // Exclude room-merging commands (e.g., "ghép phòng kho với WC1") unless user explicitly asks for a rendered photo/perspective
  const hasExplicitVisualOutput =
    /(ảnh\s*phối\s*cảnh|phối\s*cảnh|ảnh\s*ghép|ảnh\s*thật|ảnh\s*thực\s*tế|\brender\b)/i.test(s);
  if (
    !hasExplicitVisualOutput &&
    /ghép\s+(?:hai\s+|2\s+|3\s+)?(?:phòng|kho|wc|nhà\s*vệ\s*sinh|bếp|ngủ|khách)/i.test(s)
  ) {
    return false;
  }

  // 1. Explicit architectural perspective / composite photo phrases
  if (
    /(ảnh\s*phối\s*cảnh|phối\s*cảnh\s*(?:thật|thực\s*tế|trên\s*đất|ngoại\s*thất|mặt\s*tiền|ngôi\s*nhà|căn\s*nhà|3d)?|ảnh\s*ghép|ảnh\s*thực\s*tế|ảnh\s*nhà\s*thật|cập\s*nhật\s*ảnh\s*ghép)/i.test(
      s
    )
  ) {
    return true;
  }

  // 2. Action verbs followed by image / photo / perspective
  if (
    /(tạo|vẽ|sinh|dựng|render|ghép|cho\s*xem|xem|xuất|lên|chụp|làm)\s*(?:lại\s*)?(?:giúp\s*(?:anh|em|mình|tôi)\s*)?(?:1\s*|một\s*)?(?:tấm\s*|bức\s*)?(?:ảnh|hình|phối\s*cảnh)/i.test(
      s
    )
  ) {
    return true;
  }

  // 3. Explicit "render" request (e.g., "render nhà giúp tôi", "render ngoại thất ban đêm")
  if (/\brender\b/i.test(s)) {
    return true;
  }

  // 4. Compositing house / 3D model onto land / real plot (e.g., "ghép nhà trên đất giúp tôi", "ghép nhà trên đất thật giúp tôi", "ghép 3d vào đất")
  if (
    /(ghép|lồng|đặt|áp)\s+(?:ngôi\s*nhà|căn\s*nhà|nhà|mô\s*hình|khối\s*nhà|thiết\s*kế|3d|bản\s*vẽ)?\s*(?:lên|vào|trên)\s*(?:ảnh\s*)?(?:khu\s*đất|mảnh\s*đất|lô\s*đất|nền\s*đất|đất\s*thật|đất\b|ảnh\s*thật)/i.test(
      s
    )
  ) {
    return true;
  }

  // 5. Fallback "ghép ... (ảnh đất / mảnh đất / khu đất / lô đất / trên đất / lên đất / vào đất / đất thật)"
  if (
    /ghép.*(?:ảnh\s*đất|mảnh\s*đất|khu\s*đất|lô\s*đất|nền\s*đất|trên\s*đất|lên\s*đất|vào\s*đất|đất\s*thật)/i.test(
      s
    )
  ) {
    return true;
  }

  return false;
}
