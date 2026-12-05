import { linkedNoteImage } from './oge-note-attachments.js';

// Small Markdown-to-print layout adapter. This intentionally supports the
// common study-note constructs without a PDF rendering dependency.
export function cleanPdfInline(value) {
  return String(value || '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '[Image: $1]')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/_(.*?)_/g, '$1')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

export function notePdfBlocks(answer) {
  const rows = String(answer || '').replace(/\r/g, '').split('\n');
  const blocks = [];
  let fence = null;
  for (const line of rows) {
    const trimmed = line.trim();
    const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (marker && (!fence || (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()))) {
      fence = fence ? null : marker[1];
      blocks.push({ kind: 'space', text: '' });
      continue;
    }
    if (fence) {
      blocks.push({ kind: 'code', text: line.replace(/\t/g, '    ') });
      continue;
    }
    const image = linkedNoteImage(line);
    if (image) {
      blocks.push({ kind: 'attachment', slot: image });
      continue;
    }
    if (!trimmed) { blocks.push({ kind: 'space', text: '' }); continue; }
    if (/^([-*_]\s*){3,}$/.test(trimmed)) {
      blocks.push({ kind: 'divider', text: '' }); continue;
    }
    const heading = /^\s*(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length,
        text: cleanPdfInline(heading[2]) }); continue;
    }
    const list = /^\s*([-*+]\s+|\d+[.)]\s+)(.+)$/.exec(line);
    if (list) {
      blocks.push({ kind: 'list', text:
        (/\d/.test(list[1]) ? list[1].trim() : '•') + ' ' + cleanPdfInline(list[2]) });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      blocks.push({ kind: 'quote', text: cleanPdfInline(trimmed.replace(/^>\s?/, '')) });
      continue;
    }
    if (/\|/.test(trimmed) && /^\s*\|?\s*:?-{3,}/.test(trimmed)) continue;
    if (trimmed.includes('|') && (trimmed.startsWith('|') || trimmed.endsWith('|'))) {
      const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
      blocks.push({ kind: 'table', text: cells.map((c) => cleanPdfInline(c.trim())).join('    |    ') });
      continue;
    }
    blocks.push({ kind: 'paragraph', text: cleanPdfInline(trimmed) });
  }
  return blocks;
}
