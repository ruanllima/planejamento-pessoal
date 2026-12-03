export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getContrastInkColor(hexColor) {
  const raw = String(hexColor ?? '').trim().replace('#', '');
  const full = raw.length === 3
    ? raw.split('').map((c) => c + c).join('')
    : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return '#FFFFFF';
  const toLin = (byte) => {
    const v = byte / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const r = toLin(parseInt(full.slice(0, 2), 16));
  const g = toLin(parseInt(full.slice(2, 4), 16));
  const b = toLin(parseInt(full.slice(4, 6), 16));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.179 ? '#0B1220' : '#FFFFFF';
}

const emojiScaleCache = new Map();

/**
 * Mede a caixa visual real (pixels não transparentes) de cada emoji em relação à estrela (⭐)
 * para compensar emojis naturalmente superdimensionados na fonte do sistema (ex.: ❤️).
 */
export function getEmojiOpticalScale(emoji) {
  if (!emoji) return 1;
  if (emojiScaleCache.has(emoji)) return emojiScaleCache.get(emoji);

  let scale = 1;
  try {
    const canvas = document.createElement('canvas');
    const size = 36;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      const measureVisualSize = (ch) => {
        ctx.clearRect(0, 0, size, size);
        ctx.font = '24px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ch, size / 2, size / 2);
        const { data } = ctx.getImageData(0, 0, size, size);
        let minX = size;
        let minY = size;
        let maxX = -1;
        let maxY = -1;
        let inkCount = 0;
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            if (data[(y * size + x) * 4 + 3] > 28) {
              inkCount += 1;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX < minX || maxY < minY || inkCount === 0) return 0;
        const boxDim = Math.max(maxX - minX + 1, maxY - minY + 1);
        const areaDim = Math.sqrt(inkCount);
        return boxDim * 0.4 + areaDim * 0.6;
      };

      const refSize = measureVisualSize('⭐');
      const targetSize = measureVisualSize(emoji);
      if (refSize > 0 && targetSize > 0) {
        scale = Math.max(0.72, Math.min(1.06, refSize / targetSize));
      }
    }
  } catch (_) {
    scale = 1;
  }

  emojiScaleCache.set(emoji, scale);
  return scale;
}

export function renderNormalizedEmoji(emoji, className = '', extraAttrs = '') {
  const scale = getEmojiOpticalScale(emoji);
  const styleAttr = Math.abs(scale - 1) > 0.02
    ? ` style="--emoji-scale:${scale.toFixed(3)};"`
    : '';
  const cls = className ? `emoji-glyph ${className}` : 'emoji-glyph';
  const attrs = extraAttrs ? ` ${extraAttrs}` : '';
  return `<span class="${cls}"${styleAttr}${attrs}>${escapeHtml(emoji)}</span>`;
}
