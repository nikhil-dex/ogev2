import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraSlots, pendingCameraCount, cameraTag, replaceCameraSlot, cameraBlocks, attachmentImageUrl } from '../lib/oge-note-attachments.js';
const id = '12345678-1234-4234-8234-123456789abc';
test('multiple camera slots preserve order and independently attach images', () => {
 const note = 'First\n<camera/>\nSecond\n<camera caption="Diagram"/>';
 const slots = cameraSlots(note);
 assert.equal(slots.length,2);
 const updated = replaceCameraSlot(note,slots[1],id);
 assert.equal(updated,'First\n<camera/>\nSecond\n<camera caption="Diagram" file="'+id+'"/>');
 assert.equal(pendingCameraCount(updated),1);
 assert.equal(cameraSlots(updated)[1].fileId,id);
 assert.equal(replaceCameraSlot(updated,cameraSlots(updated)[1],null),note);
 assert.equal(cameraBlocks(updated).filter(b=>b.kind==='camera').length,2);
});
test('camera syntax in code or invalid tags remains literal',()=>{
 const text = '\x60<camera/>\x60\n\x60\x60\x60html\n<camera/>\n\x60\x60\x60\n    <camera/>\n\\<camera/>\n<camera onclick="bad"/>\n<camera/>';
 assert.equal(cameraSlots(text).length,1);
 assert.throws(()=>cameraTag('', 'https://bad.example'));
 assert.throws(()=>attachmentImageUrl('bad'));
 assert.equal(attachmentImageUrl(id),'/api/vault/media?action=content&id='+id);
});
test('stale slot cannot overwrite changed text',()=>{
 const slot = cameraSlots('A <camera/>')[0];
 assert.throws(()=>replaceCameraSlot('Changed <camera/>',slot,id));
});

import { imageCropBounds } from '../lib/oge-note-attachment-client.js';
test('crop trims selected edges and rejects invalid values',()=>{
 assert.deepEqual(imageCropBounds(1000,500,{left:10,right:20,top:10,bottom:20}),{x:100,y:50,width:700,height:350});
 assert.deepEqual(imageCropBounds(1000,500),{x:0,y:0,width:1000,height:500});
 assert.throws(()=>imageCropBounds(1000,500,{left:99}));
});

import { markdownHtml } from '../lib/markdown.js';
import { notePdfBlocks } from '../lib/oge-note-pdf-layout.js';
import { vaultCaptureFields } from '../lib/oge-vault-quick-capture.js';

test('linked images keep the original URL and caption across capture, reader, and PDF layout', () => {
  const url = 'https://example.com/image?size=1&format=png';
  const tag = '<image src="' + url + '" caption="A & B"/>';
  const capture = vaultCaptureFields(tag + '\nExplanation', id);
  assert.equal(capture.heading, 'A & B');
  assert.equal(capture.answer, tag + '\nExplanation');
  assert.match(markdownHtml(capture.answer), /src="https:\/\/example.com\/image\?size=1&amp;format=png"/);
  assert.match(markdownHtml(capture.answer), /<figcaption>A &amp; B<\/figcaption>/);
  assert.deepEqual(notePdfBlocks(tag)[0], { kind: 'attachment', slot: {url, caption:'A & B'} });
  assert.equal(pendingCameraCount(tag), 0);
});

test('a quick capture starting with an image placeholder keeps it in the body', () => {
  const capture = vaultCaptureFields('<camera/>\nExplanation', id);
  assert.equal(capture.heading, 'Photo');
  assert.equal(capture.answer, '<camera/>\nExplanation');
  assert.equal(pendingCameraCount(capture.answer), 1);
});

test('invalid image tags and Markdown code examples remain text', () => {
  const tag = '<image src="https://example.com/image"/>';
  for (const literal of ['    ' + tag, '`' + tag + '`', '~~~\n' + tag + '\n~~~',
    '```html\n' + tag + '\n```', '\\' + tag, '<image src="javascript:alert(1)"/>',
    '<image src="https://user:password@example.com/x"/>', '<image src="https://example.com/x" onload="bad"/>']) {
    assert.doesNotMatch(markdownHtml(literal), /<img /);
    assert.ok(notePdfBlocks(literal).every(block => block.kind !== 'attachment'));
  }
});
