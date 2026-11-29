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
