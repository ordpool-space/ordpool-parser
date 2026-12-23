/**
 * Detects the MIME type from raw file bytes by checking magic numbers, or
 * null when none matches. A general-purpose sniffer for consumers (the
 * inscribe form types a picked file with it); stamps are typed by
 * `stampFileType` (stamp-file-type.ts), which follows stampchain.
 */
export function detectMimeType(data: Uint8Array): string | null {
  if (data.length < 4) {
    return null;
  }

  // PNG: 89 50 4e 47 0d 0a 1a 0a
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return 'image/png';
  }

  // GIF87a or GIF89a: 47 49 46 38 (37|39) 61
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x38) {
    return 'image/gif';
  }

  // WebP: 52 49 46 46 ... 57 45 42 50 (RIFF....WEBP)
  if (data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46 &&
      data.length >= 12 && data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50) {
    return 'image/webp';
  }

  // JPEG: ff d8 ff
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }

  // BMP: 42 4d (BM) + file size at bytes 2-5 (LE) + reserved zeros at 6-9
  // Stricter than just "BM" to avoid false positives (e.g., BMN audio format)
  if (data[0] === 0x42 && data[1] === 0x4d && data.length >= 14 &&
      data[6] === 0x00 && data[7] === 0x00 && data[8] === 0x00 && data[9] === 0x00) {
    return 'image/bmp';
  }

  // Gzip: 1f 8b (used for compressed SVG stamps)
  if (data[0] === 0x1f && data[1] === 0x8b) {
    return 'application/gzip';
  }

  // PDF: 25 50 44 46 (%PDF)
  if (data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46) {
    return 'application/pdf';
  }

  // Text-based formats: check as UTF-8
  try {
    const head = new TextDecoder().decode(data.subarray(0, Math.min(data.length, 256)));
    const trimmed = head.trimStart();

    // SVG: starts with '<svg' or '<?xml'
    if (trimmed.startsWith('<svg') || trimmed.startsWith('<?xml')) {
      return 'image/svg+xml';
    }

    // HTML: starts with '<!doctype html', '<html', '<head', '<body'
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('<!doctype html') || lower.startsWith('<html') ||
        lower.startsWith('<head') || lower.startsWith('<body')) {
      return 'text/html';
    }

    // JSON: starts with '{' or '['
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return 'application/json';
    }
  } catch {
    // not valid UTF-8
  }

  return null;
}
