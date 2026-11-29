'use client';
import { sessionFetch, invalidateSessionCache } from '../../lib/session-api-cache.js';
import { ActionLoading } from './loading-feedback.js';

import { useEffect, useRef, useState } from 'react';
import { markdownHtml } from '../../lib/markdown.js';
import { cameraBlocks, replaceCameraSlot, attachmentImageUrl } from '../../lib/oge-note-attachments.js';
import { attachmentResponse, attachmentLibrary, isAttachmentImage, compressNoteImage, uploadNoteImage } from '../../lib/oge-note-attachment-client.js';

export default function NoteAttachments({ note, notesApi, onSaved, disabled = false }) {
  const [selected,setSelected] = useState(null);
  const [photo,setPhoto] = useState(null);
  const [preview,setPreview] = useState('');
  const previewRef = useRef('');
  const [busy,setBusy] = useState(false);
  const [uploadStarted,setUploadStarted] = useState(false);
  const [crop,setCrop] = useState(null);
  const [error,setError] = useState('');
  const [progress,setProgress] = useState('');
  const [library,setLibrary] = useState(null);
  const [broken,setBroken] = useState({});
  const cameraRef = useRef(null), galleryRef = useRef(null);
  const pending = useRef(null);
  const lock = useRef(false);
  useEffect(() => () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
  }, []);
  function showPhoto(blob) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const url = blob ? URL.createObjectURL(blob) : '';
    previewRef.current = url;
    setPhoto(blob);
    setPreview(url);
    setCrop(null);
    setUploadStarted(false);
  }

  function open(slot) {
    if (disabled || lock.current) return;
    setSelected(slot); showPhoto(null); setLibrary(null); setError(''); setProgress('');
    pending.current = null;
  }
  function close() {
    if (lock.current) return;
    setSelected(null); showPhoto(null); setLibrary(null); setError(''); setProgress('');
    pending.current = null;
  }
  async function prepare(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const blob = await compressNoteImage(file);
      pending.current = { id:crypto.randomUUID(), parts:[], folderId:null, uploaded:false };
      showPhoto(blob); setLibrary(null);
    } catch (err) { setError(err.message || 'Choose a supported photo.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function rotatePhoto() {
    if (!photo || lock.current || pending.current?.parts.length || pending.current?.uploaded) return;
    lock.current = true; setBusy(true); setError('');
    try {
      showPhoto(await compressNoteImage(photo, 90));
      pending.current = { id:crypto.randomUUID(), parts:[], folderId:null, uploaded:false };
    } catch (err) { setError(err.message || 'Could not rotate photo.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function applyCrop() {
    if (!photo || !crop || lock.current || uploadStarted) return;
    lock.current = true; setBusy(true); setError('');
    try {
      showPhoto(await compressNoteImage(photo, 0, crop));
      pending.current = { id:crypto.randomUUID(), parts:[], folderId:null, uploaded:false };
    } catch (err) { setError(err.message || 'Could not crop photo.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function browse(folderId = null) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { setLibrary(await attachmentLibrary(folderId)); showPhoto(null); }
    catch (err) { setError(err.message); }
    finally { lock.current = false; setBusy(false); }
  }
  async function link(fileId) {
    const answer = replaceCameraSlot(note.answer, selected, fileId);
    const saved = await attachmentResponse(await sessionFetch(notesApi, {
      method:'PUT', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ id:note.id, sha:note.sha, subjectSlug:note.subjectSlug,
        heading:note.heading, tags:note.tags || [], answer }),
    }));
    invalidateSessionCache('/api/vault/media');
    onSaved(saved);
    setSelected(null); showPhoto(null); setLibrary(null);
    pending.current = null;
  }
  async function save(fileId = null, upload = false) {
    if (!selected || disabled || lock.current) return;
    lock.current = true; setBusy(true); setError(''); setProgress('');
    try {
      // Verify the revision before uploading to avoid wasting storage when PC
      // edits are already newer. PUT also rechecks the expected SHA.
      const latest = await attachmentResponse(await sessionFetch(notesApi + '?id=' + encodeURIComponent(note.id), {cache:'no-store'}));
      if (latest.sha !== note.sha) {
        // A lost PUT response can still mean success. Recognize the exact
        // intended answer; never overwrite a newer revision.
        const intended = replaceCameraSlot(note.answer, selected, upload ? pending.current?.id : fileId);
        if (latest.answer === intended) { onSaved(latest); setSelected(null); return; }
        throw new Error('This note changed on another device. Close and reopen it before linking an image.');
      }
      if (upload) {
        if (!photo || !pending.current) throw new Error('Choose a photo first.');
        setUploadStarted(true);
        if (!pending.current.uploaded) {
          try { await uploadNoteImage(photo, pending.current, percent => setProgress('Uploading ' + percent + '%')); }
          finally { invalidateSessionCache('/api/vault/media'); }
          pending.current.uploaded = true;
        }
        fileId = pending.current.id;
      }
      setProgress('Linking image to note…');
      await link(fileId);
    } catch (err) {
      setError((err.message || 'Attachment failed.') + (pending.current?.uploaded ? ' Your image is already in My Files; you can retry or select it later.' : ''));
    } finally { lock.current = false; setBusy(false); setProgress(''); }
  }

  return <div className="oge-note-attachments">
    <ActionLoading active={busy} label={progress || 'Preparing image…'}/>
    {cameraBlocks(note.answer).map((block,index) => block.kind === 'text' ?
      <div key={index} dangerouslySetInnerHTML={{__html:markdownHtml(block.text)}} /> :
      <figure className="oge-note-attachment" key={block.slot.start}>
        {block.slot.fileId && !broken[block.slot.fileId] ?
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={attachmentImageUrl(block.slot.fileId)} alt={block.slot.caption || 'Note attachment'} loading="lazy"
            onError={() => setBroken(previous => ({...previous,[block.slot.fileId]:true}))} /> :
          <button type="button" className="oge-attachment-placeholder" disabled={disabled} onClick={() => open(block.slot)}>
            <span aria-hidden="true">📷</span><strong>{block.slot.fileId ? 'Image unavailable — replace' : 'Add image'}</strong>
            <small>{block.slot.caption || (block.slot.fileId ? 'File may have been removed' : 'Camera, gallery or My Files')}</small>
          </button>}
        {block.slot.caption && block.slot.fileId && <figcaption>{block.slot.caption}</figcaption>}
        {block.slot.fileId && <div className="oge-attachment-actions">
          <button type="button" disabled={disabled} onClick={() => open(block.slot)}>Replace / remove</button>
          <a href={attachmentImageUrl(block.slot.fileId) + '&disposition=attachment'}>Download</a>
        </div>}
      </figure>)}
    {selected && <section className="oge-attachment-picker" aria-label="Add note image">
      <div className="oge-attachment-picker-title"><strong>{selected.fileId ? 'Manage image' : 'Add image'}</strong>
        <button type="button" disabled={busy} onClick={close} aria-label="Close image options">×</button></div>
      <p>{selected.caption || 'Choose a photo to insert at this placeholder.'}</p>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={prepare} hidden />
      <input ref={galleryRef} type="file" accept="image/*" onChange={prepare} hidden />
      <div className="oge-attachment-actions">
        <button type="button" disabled={busy} onClick={() => cameraRef.current?.click()}>Take photo</button>
        <button type="button" disabled={busy} onClick={() => galleryRef.current?.click()}>Choose photo</button>
        <button type="button" disabled={busy} onClick={() => browse()}>My Files</button>
      </div>
      {preview && <div className="oge-attachment-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={preview} alt="Selected photo preview" />
        <div className="oge-attachment-actions">
          <button type="button" disabled={busy || uploadStarted || Boolean(crop)} onClick={rotatePhoto}>↻ Rotate 90°</button>
          <button type="button" disabled={busy || uploadStarted} onClick={() => setCrop(crop ? null : {top:0,right:0,bottom:0,left:0})}>{crop ? 'Cancel crop' : 'Crop photo'}</button>
        </div>
        {crop && <div className="oge-attachment-library">
          <p>Trim unwanted edges (percent of photo).</p>
          <div style={{height:28,background:'#dfe6df',position:'relative',borderRadius:4}}>
            <div style={{position:'absolute',top:crop.top+'%',right:crop.right+'%',bottom:crop.bottom+'%',left:crop.left+'%',border:'2px solid #316b50',background:'#faf3e7'}} />
          </div>
          {['top','right','bottom','left'].map(edge => <label key={edge}>
            {edge}: {crop[edge]}% <input type="range" min="0" max="40" value={crop[edge]} disabled={busy}
              onChange={event => setCrop(current => ({...current,[edge]:Number(event.target.value)}))} />
          </label>)}
          <button type="button" disabled={busy} onClick={applyCrop}>Apply crop</button>
        </div>}
        <button type="button" disabled={busy || Boolean(crop)} onClick={() => save(null,true)}>{busy ? 'Saving…' : 'Save image to note'}</button>
      </div>}
      {library && <div className="oge-attachment-library">
        <label>Folder <select value={library.currentFolderId || ''} disabled={busy} onChange={event => browse(event.target.value || null)}>
          <option value="">My Files</option>{(library.folders || []).map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        </select></label>
        {(library.files || []).filter(isAttachmentImage).map(file => <button type="button" disabled={busy} key={file.id} onClick={() => save(file.id)}>{file.name}</button>)}
        {!(library.files || []).some(isAttachmentImage) && <p>No supported images in this folder.</p>}
      </div>}
      {selected.fileId && <button type="button" disabled={busy} onClick={() => {
        if (window.confirm('Remove the image from this note? The original file stays in My Files.')) void save(null);
      }}>Remove image from note</button>}
      {progress && <p role="status">{progress}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </section>}
  </div>;
}
