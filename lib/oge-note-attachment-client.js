// Browser-side image processing and existing authenticated My Files API.
export async function attachmentResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not complete the attachment operation.');
  return data;
}
const media = '/api/vault/media';
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const isAttachmentImage = file => ['image/jpeg','image/png','image/webp','image/gif'].includes(file?.type) &&
  /\.(jpe?g|png|webp|gif)$/i.test(file?.name || '');

export async function compressNoteImage(file) {
  if (!file || !file.size || file.size > 30 * 1024 * 1024) throw new Error('Choose a photo up to 30 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing unavailable.');
    context.fillStyle = '#fff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(img,0,0,canvas.width,canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',0.88));
    if (!blob || !blob.size) throw new Error('Could not prepare this image.');
    return blob;
  } finally { URL.revokeObjectURL(url); }
}
export async function attachmentLibrary(folderId = null) {
  return attachmentResponse(await fetch(media + (folderId ? '?folderId=' + encodeURIComponent(folderId) : ''), { cache: 'no-store' }));
}
async function attachmentFolder() {
  const find = data => (data.folders || []).find(folder => folder.name.toLowerCase() === 'note attachments');
  const existing = find(await attachmentLibrary());
  if (existing) return existing.id;
  try { return (await attachmentResponse(await fetch(media, json({ action:'create-folder', name:'Note Attachments' })))).id; }
  catch (error) {
    const raced = find(await attachmentLibrary());
    if (raced) return raced.id;
    throw error;
  }
}
export async function uploadNoteImage(blob, pending, onProgress = () => {}) {
  if (!pending.folderId) pending.folderId = await attachmentFolder();
  const chunkSize = 2 * 1024 * 1024;
  const total = Math.ceil(blob.size / chunkSize);
  for (let index = pending.parts.length; index < total; index++) {
    const part = await attachmentResponse(await fetch(media + '?action=upload-chunk&id=' + encodeURIComponent(pending.id) + '&part=' + index, {
      method:'POST', headers:{'Content-Type':'application/octet-stream'},
      body:blob.slice(index * chunkSize, Math.min(blob.size,(index + 1) * chunkSize))
    }));
    pending.parts.push({ sha:part.sha, size:part.size });
    onProgress(Math.round(100 * pending.parts.length / total));
  }
  return attachmentResponse(await fetch(media, json({ action:'upload-file', id:pending.id,
    name:'note-image-' + pending.id + '.jpg', type:'image/jpeg', size:blob.size,
    folderId:pending.folderId, parts:pending.parts })));
}
