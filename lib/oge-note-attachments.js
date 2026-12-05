// Camera tags are plain note text, not executable HTML. Only this narrow grammar
// is recognized outside Markdown code; existing notes and storage stay unchanged.
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
const TAG = new RegExp('<camera(?: caption="([^"<>\\r\\n]{0,120})")?(?: file="(' + UUID + ')")?\\s*/>', 'gi');
const ID = new RegExp('^' + UUID + '$', 'i');

export function cameraSlots(answer) {
  const text = String(answer ?? '');
  const slots = [];
  let offset = 0, fence = null;
  for (const line of text.split('\n')) {
    const marker = line.match(/^\s{0,3}(\x60{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
    } else if (!fence && !/^( {4}|\t)/.test(line)) {
      // Inline code spans must not become interactive controls.
      const code = [];
      const ticks = /(\x60+)(.*?)\1/g;
      for (const match of line.matchAll(ticks)) code.push([match.index, match.index + match[0].length]);
      for (const match of line.matchAll(TAG)) {
        if (code.some(([a,b]) => match.index >= a && match.index < b)) continue;
        if (match.index > 0 && line[match.index - 1] === '\\') continue;
        slots.push({ start: offset + match.index, end: offset + match.index + match[0].length,
          raw: match[0], caption: match[1] || '', fileId: match[2]?.toLowerCase() || null });
      }
    }
    offset += line.length + 1;
  }
  return slots;
}

export function pendingCameraCount(answer) {
  return cameraSlots(answer).filter(slot => !slot.fileId).length;
}

export function cameraTag(caption = '', fileId = null) {
  if (fileId !== null && !ID.test(fileId)) throw new TypeError('Invalid image file ID.');
  const safe = String(caption).replace(/["<>\r\n]/g, '').slice(0,120);
  return '<camera' + (safe ? ' caption="' + safe + '"' : '') +
    (fileId ? ' file="' + fileId.toLowerCase() + '"' : '') + '/>';
}

export function replaceCameraSlot(answer, slot, fileId) {
  const text = String(answer ?? '');
  const current = cameraSlots(text).find(item => item.start === slot.start && item.raw === slot.raw);
  if (!current) throw new Error('Image placeholder changed. Reopen the note and try again.');
  return text.slice(0, current.start) + cameraTag(current.caption, fileId) + text.slice(current.end);
}

export function cameraBlocks(answer) {
  const text = String(answer ?? '');
  let cursor = 0;
  const blocks = [];
  for (const slot of cameraSlots(text)) {
    if (slot.start > cursor) blocks.push({ kind: 'text', text: text.slice(cursor, slot.start) });
    blocks.push({ kind: 'camera', slot });
    cursor = slot.end;
  }
  if (cursor < text.length) blocks.push({ kind: 'text', text: text.slice(cursor) });
  return blocks;
}

export function attachmentImageUrl(id) {
  if (!ID.test(id || '')) throw new TypeError('Invalid image file ID.');
  return '/api/vault/media?action=content&id=' + encodeURIComponent(id);
}

// Linked images occupy one line, like a Markdown block. Never interpret raw HTML.
export function linkedNoteImage(line) {
  const match = /^ {0,3}<image src="(https:\/\/[^"<>\\\s]+)"(?: caption="([^"<>\r\n]{0,120})")?\s*\/>[ \t]*$/i.exec(line);
  if (!match) return null;
  try {
    const url = new URL(match[1]);
    if (!url.hostname || url.username || url.password) return null;
    return { url: url.href, caption: match[2] || '' };
  } catch { return null; }
}
