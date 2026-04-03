/**
 * geotiff 的 LZW 解码在部分 TIFF 上会触发 console.warn（buffer/EOI_CODE），
 * 瓦片裁切时可能大量重复。并发安全地暂时屏蔽该条警告。
 */

let depth = 0;
let savedWarn = console.warn;

function filteringWarn(...args) {
  const s = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
  if (s.includes('EOI_CODE') && s.includes('buffer') && s.includes('ran off')) {
    return;
  }
  savedWarn.apply(console, args);
}

/**
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function runWithGeotiffLzwWarnSuppressed(fn) {
  if (depth === 0) {
    savedWarn = console.warn;
    console.warn = filteringWarn;
  }
  depth += 1;
  try {
    return await fn();
  } finally {
    depth -= 1;
    if (depth === 0) {
      console.warn = savedWarn;
    }
  }
}

module.exports = { runWithGeotiffLzwWarnSuppressed };
