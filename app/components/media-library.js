'use client';
import { sessionFetch, readSessionViewState } from '../../lib/session-api-cache.js';
import { useSessionViewState, useSessionScroll } from './use-session-view-state.js';
import { useSessionReadRefresh } from './use-session-read-refresh.js';
import { ActionLoading, LoadingScreen } from './loading-feedback.js';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SiteNavbar from './site-navbar';
import { canPreviewMediaFile, canPreviewDocumentFile } from '../../lib/oge-vault-media-validation.js';
import { previewDocxText } from '../../lib/oge-vault-docx-preview.js';

async function readResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

const TEXT_PREVIEW_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'js', 'jsx', 'ts', 'tsx', 'json', 'css', 'html',
  'htm', 'py', 'java', 'c', 'cpp', 'h', 'sh', 'yaml', 'yml', 'xml', 'csv', 'log',
]);
const MAX_TEXT_PREVIEW_BYTES = 1024 * 1024; // Keep browser text previews lightweight.
const canPreviewTextFile = file => Boolean(file && file.size <= MAX_TEXT_PREVIEW_BYTES &&
  TEXT_PREVIEW_EXTENSIONS.has(file.name.split('.').pop()?.toLowerCase()));
const canViewFile = file => canPreviewMediaFile(file) || canPreviewDocumentFile(file) || canPreviewTextFile(file);
const sortFileList = (items, sortBy) => [...items].sort((a, b) => {
  if (sortBy === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true });
  if (sortBy === 'size') return b.size - a.size || a.name.localeCompare(b.name);
  return new Date(b.updatedAt || b.createdAt || 0).getTime() -
    new Date(a.updatedAt || a.createdAt || 0).getTime() || a.name.localeCompare(b.name);
});

function formatBytes(value) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Recently added' : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function MediaLibrary() {
  const [folders, setFolders] = useState([]);
  const [files, setFiles] = useState([]);
  const [folderId, setFolderId] = useSessionViewState('files:folder', null);
  const [query, setQuery] = useSessionViewState('files:query', '');
  const [typeFilter, setTypeFilter] = useSessionViewState('files:type', 'all');
  const [sortBy, setSortBy] = useSessionViewState('files:sort', 'date');
  const [dragging, setDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [retryFiles, setRetryFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  useSessionScroll('files', !loading);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const uploadRef = useRef(null);
  const pendingUploadsRef = useRef(new Map());
  const dragDepthRef = useRef(0);

  const readEpoch = useRef(0);
  const loadLibrary = useCallback(async (selectedFolder = null) => {
    const epoch = ++readEpoch.current;
    setLoading(true);
    setError('');
    try {
      let data = await readResponse(await sessionFetch('/api/vault/media' + (selectedFolder ? '?folderId=' + encodeURIComponent(selectedFolder) : ''), { cache: 'no-store' }, { stale: true }));
      if (selectedFolder && !data.folders?.some(folder => folder.id === selectedFolder)) {
        data = await readResponse(await sessionFetch('/api/vault/media', { cache: 'no-store' }));
      }
      if (epoch !== readEpoch.current) return;
      setFolders(data.folders || []);
      setFiles(data.files || []);
      setFolderId(data.currentFolderId || null);
    } catch (err) {
      if (epoch === readEpoch.current) setError(err.message || 'Could not load the file library.');
    } finally {
      if (epoch === readEpoch.current) setLoading(false);
    }
  }, [setFolderId]);

  useEffect(() => { Promise.resolve().then(() => { void loadLibrary(readSessionViewState('files:folder') || null); }); }, [loadLibrary]);
  const refreshLibrary = useCallback(async () => {
    if (loading || busy || preview || previewLoading) return;
    const epoch = readEpoch.current;
    const path = '/api/vault/media' + (folderId ? '?folderId=' + encodeURIComponent(folderId) : '');
    const data = await readResponse(await sessionFetch(path, { cache: 'no-store' }, { force: true }));
    if (epoch !== readEpoch.current) return;
    setFolders(data.folders || []);
    setFiles(data.files || []);
    setFolderId(data.currentFolderId || null);
  }, [loading, busy, preview, previewLoading, folderId, setFolderId]);
  useSessionReadRefresh(refreshLibrary, '/api/vault/media' + (folderId ? '?folderId=' + encodeURIComponent(folderId) : ''), !loading && !busy && !preview && !previewLoading);
  // Revoke private, tab-local preview URLs when the dialog closes or changes.
  useEffect(() => () => {
    if (preview?.url?.startsWith('blob:')) URL.revokeObjectURL(preview.url);
  }, [preview]);

  const currentFolder = folders.find((folder) => folder.id === folderId);
  const visibleFolders = useMemo(() => folders.filter((folder) => folder.name.toLowerCase().includes(query.trim().toLowerCase())), [folders, query]);
  const visibleFiles = useMemo(() => sortFileList(files.filter((file) => {
    const matchesQuery = file.name.toLowerCase().includes(query.trim().toLowerCase());
    const category = file.type === 'application/pdf' ? 'pdf'
      : file.type === 'application/zip' ? 'zip'
        : file.type.startsWith('image/') ? 'images' : 'other';
    const matchesType = typeFilter === 'all' || typeFilter === category;
    return matchesQuery && matchesType;
  }), sortBy), [files, query, typeFilter, sortBy]);

  async function createFolder() {
    const name = window.prompt('Folder name');
    if (name === null) return;
    readEpoch.current++;
    setBusy(true); setError(''); setMessage('');
    try {
      const folder = await readResponse(await sessionFetch('/api/vault/media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create-folder', name }) }));
      setFolders((current) => [...current, folder].sort((a, b) => a.name.localeCompare(b.name)));
      setMessage('Folder created.');
    } catch (err) { setError(err.message || 'Could not create the folder.'); }
    finally { setBusy(false); }
  }

  async function renameFolder(folder) {
    const name = window.prompt('New folder name', folder.name);
    if (name === null) return;
    readEpoch.current++;
    setBusy(true); setError(''); setMessage('');
    try {
      const updated = await readResponse(await sessionFetch('/api/vault/media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'rename-folder', id: folder.id, name }) }));
      setFolders((current) => current.map((item) => item.id === folder.id ? updated : item));
      setMessage('Folder renamed.');
    } catch (err) { setError(err.message || 'Could not rename the folder.'); }
    finally { setBusy(false); }
  }

  async function deleteFolder(folder) {
    if (!window.confirm(`Remove folder “${folder.name}” and its files from your current library? Earlier versions may remain in GitHub history.`)) return;
    readEpoch.current++;
    setBusy(true); setError(''); setMessage('');
    try {
      await readResponse(await sessionFetch('/api/vault/media?id=' + encodeURIComponent(folder.id) + '&type=folder', { method: 'DELETE' }));
      setFolders((current) => current.filter((item) => item.id !== folder.id));
      setMessage('Folder deleted.');
    } catch (err) { setError(err.message || 'Could not delete the folder.'); }
    finally { setBusy(false); }
  }

  async function uploadFiles(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    await uploadSelectedFiles(selected);
  }

  function onDragEnter(event) {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current++;
    setDragging(true);
  }
  function onDragOver(event) {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
  }
  function onDragLeave(event) {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragging(false);
  }
  function onDrop(event) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    if (!busy) void uploadSelectedFiles(Array.from(event.dataTransfer?.files || []));
  }

  async function uploadSelectedFiles(selected) {
    if (!selected.length || busy) return;
    readEpoch.current++;
    setBusy(true); setError(''); setMessage(''); setRetryFiles([]);
    let uploaded = 0;
    try {
      for (const [index, file] of selected.entries()) {
        setUploadProgress({ name: file.name, current: index + 1, total: selected.length, percent: 0 });
        const type = file.name.toLowerCase().endsWith('.zip')
          ? 'application/zip' : (file.type || 'application/octet-stream');
        const size = file.size;
        if (!size || size > 20 * 1024 * 1024)
          throw new Error('Choose a file between 1 byte and 20 MB.');
        // A lost final HTTP response must not cause a second file ID. Keep
        // completed chunk SHAs until this exact upload is confirmed.
        const fingerprint = [folderId || '', file.name, type, size, file.lastModified].join('|');
        const pending = pendingUploadsRef.current.get(fingerprint) ||
          { id: crypto.randomUUID(), chunks: [] };
        pendingUploadsRef.current.set(fingerprint, pending);
        const id = pending.id;
        const chunks = pending.chunks;
        const chunkSize = 2 * 1024 * 1024;
        const count = Math.ceil(size / chunkSize);
        if (chunks.length) setUploadProgress({ name: file.name, current: index + 1,
          total: selected.length, percent: Math.round(chunks.length / count * 100) });
        for (let part = chunks.length; part < count; part++) {
          const piece = file.slice(part * chunkSize, Math.min(size, (part + 1) * chunkSize));
          const result = await readResponse(await sessionFetch('/api/vault/media?action=upload-chunk&id=' +
            encodeURIComponent(id) + '&part=' + part, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: piece,
          }));
          chunks.push({ sha: result.sha, size: result.size });
          setUploadProgress({ name: file.name, current: index + 1,
            total: selected.length, percent: Math.round((part + 1) / count * 100) });
        }
        setUploadProgress({ name: file.name, current: index + 1, total: selected.length, percent: 100, finalizing: true });
        await readResponse(await sessionFetch('/api/vault/media', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'upload-file', id, name: file.name, type, size, folderId, parts: chunks,
          }),
        }));
        pendingUploadsRef.current.delete(fingerprint);
        uploaded++;
      }
      setMessage(uploaded + ' file' + (uploaded === 1 ? '' : 's') + ' uploaded.');
      await loadLibrary(folderId);
    } catch (err) {
      setRetryFiles(selected.slice(uploaded));
      await loadLibrary(folderId);
      setError((err.message || 'Upload failed.') + ' Retry to resume unfinished files.');
    } finally { setBusy(false); setUploadProgress(null); }
  }

  async function openPreview(file) {
    if (!canViewFile(file)) {
      await downloadFile(file);
      return;
    }
    setError('');
    setPreviewLoading(true);
    try {
      // Retrieve the authenticated bytes directly; never send private Vault
      // links or file content to an external document preview service.
      const response = await fetch('/api/vault/media?action=content&id=' +
        encodeURIComponent(file.id), { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Could not retrieve this Vault file.');
      }
      const bytes = await response.arrayBuffer();
      if (canPreviewDocumentFile(file)) {
        const text = await previewDocxText(bytes);
        setPreview({ ...file, kind: 'docx', text });
      } else if (canPreviewTextFile(file)) {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        setPreview({ ...file, kind: 'text', text });
      } else {
        // Browser PDF/image viewers need the correct MIME on the local blob.
        // This also avoids embedding an authenticated API response subject to
        // the app-wide X-Frame-Options: DENY header.
        const url = URL.createObjectURL(new Blob([bytes], { type: file.type }));
        setPreview({ ...file, kind: file.type === 'application/pdf' ? 'pdf' : 'image', url });
      }
    } catch (err) {
      setError(err.message || 'Could not open this file. Download it to view locally.');
    } finally { setPreviewLoading(false); }
  }

  async function downloadFile(file) {
    readEpoch.current++;
    setBusy(true); setError('');
    try {
      const result = await readResponse(await fetch('/api/vault/media?action=download&disposition=attachment&id=' + encodeURIComponent(file.id), { cache: 'no-store' }));
      const link = document.createElement('a');
      link.href = result.url;
      link.download = file.name;
      link.rel = 'noopener';
      document.body.appendChild(link); link.click(); link.remove();
      setMessage('Download started through the protected file route.');
    } catch (err) { setError(err.message || 'Could not download this file.'); }
    finally { setBusy(false); }
  }

  async function renameFile(file) {
    const name = window.prompt('New file name (keep the same extension)', file.name);
    if (name === null || name.trim() === file.name) return;
    readEpoch.current++;
    setBusy(true); setError(''); setMessage('');
    try {
      const updated = await readResponse(await sessionFetch('/api/vault/media', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rename-file', id: file.id, name: name.trim() }),
      }));
      setFiles((current) => current.map((item) => item.id === file.id ? updated : item));
      setPreview((current) => current?.id === file.id ? { ...current, ...updated } : current);
      setMessage('File renamed.');
    } catch (err) { setError(err.message || 'Could not rename the file.'); }
    finally { setBusy(false); }
  }

  async function shareFile(file) {
    setError(''); setMessage('');
    try {
      const result = await readResponse(await fetch('/api/vault/media?action=download&id=' + encodeURIComponent(file.id), { cache: 'no-store' }));
      const url = new URL(result.url, window.location.origin).href;
      if (navigator.share && navigator.canShare) {
        const response = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw new Error('Could not prepare this file for sharing.');
        const blob = await response.blob();
        const sharedFile = new File([blob], file.name, { type: file.type });
        if (navigator.canShare({ files: [sharedFile] })) {
          await navigator.share({ title: file.name, files: [sharedFile] });
          setMessage('Share sheet opened.');
          return;
        }
      }
      // An authenticated Vault URL is not a public sharing link.
      // When native file sharing is unavailable, download the real file
      // so the owner can attach it to a message themselves.
      await downloadFile(file);
      setMessage('File downloaded. Attach the downloaded file to share it with someone.');
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setError(err.message || 'Could not share this file.');
    }
  }

  async function moveFile(file) {
    const choices = [{ id: '', name: 'Library root' }, ...folders.filter((folder) => folder.id !== folderId)];
    const promptText = 'Move to:\n' + choices.map((choice, index) => `${index + 1}. ${choice.name}`).join('\n') + '\nEnter a number';
    const answer = window.prompt(promptText, '1');
    if (answer === null) return;
    const index = Number(answer) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= choices.length) { setError('Choose a valid destination number.'); return; }
    readEpoch.current++;
    setBusy(true); setError(''); setMessage('');
    try {
      await readResponse(await sessionFetch('/api/vault/media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'move-file', id: file.id, folderId: choices[index].id || null }) }));
      setFiles((current) => current.filter((item) => item.id !== file.id));
      setMessage('File moved to ' + choices[index].name + '.');
    } catch (err) { setError(err.message || 'Could not move the file.'); }
    finally { setBusy(false); }
  }

  async function deleteFile(file) {
    if (!window.confirm(`Remove “${file.name}” from your current library? Earlier versions may remain in GitHub history.`)) return;
    readEpoch.current++;
    setBusy(true); setError(''); setMessage('');
    try {
      await readResponse(await sessionFetch('/api/vault/media?id=' + encodeURIComponent(file.id), { method: 'DELETE' }));
      setFiles((current) => current.filter((item) => item.id !== file.id));
      if (preview?.id === file.id) setPreview(null);
      setMessage('File deleted.');
    } catch (err) { setError(err.message || 'Could not delete the file.'); }
    finally { setBusy(false); }
  }

  return (
    <>
      <SiteNavbar showFiles notesHref="/vault/notes" />
      <ActionLoading active={busy || previewLoading} label={uploadProgress ? 'Uploading files…' : previewLoading ? 'Opening file…' : 'Updating My Files…'} detail={uploadProgress ? (uploadProgress.finalizing ? 'Saving to GitHub…' : uploadProgress.percent + '%') : ''} />
      <section className="media-hero">
        <p className="eyebrow">PRIVATE RESOURCE SPACE</p>
        <div className="media-title-row"><div><h1>My Files<span className="period">.</span></h1><p className="hub-lead">Keep files of any type organized in private folders.</p></div><span className="media-private-pill">♢ Private storage</span></div>
      </section>

      <section className={"media-workspace" + (dragging ? " media-drop-active" : "")} aria-label="Private file library"
        onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
        <div className="media-toolbar">
          <div className="media-search"><span aria-hidden="true">⌕</span><input aria-label="Search files and folders" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search this folder…" /></div>
          <div className="media-toolbar-actions">
            <button className="study-button" type="button" disabled={busy} onClick={createFolder}>＋ Folder</button>
            <button className="add-button" type="button" disabled={busy} onClick={() => uploadRef.current?.click()}>↑ Upload files</button>
            <input ref={uploadRef} className="media-hidden-input" type="file" multiple onChange={uploadFiles} />
          </div>
        </div>
        <p className="media-drop-hint">Drop files here to upload into {currentFolder?.name || "My Files"}.</p>
        <div className="media-breadcrumbs"><button type="button" disabled={busy} onClick={() => loadLibrary(null)}>My Files</button>{currentFolder && <><span>/</span><strong>{currentFolder.name}</strong></>}</div>
        <div className="media-filter-row"><span>{currentFolder ? 'CURRENT FOLDER' : 'ALL FILES'}</span><div className="media-type-filters">{[['all','All'],['pdf','PDFs'],['zip','ZIPs'],['images','Images'],['other','Other']].map(([value,label]) => <button key={value} className={typeFilter === value ? 'active' : ''} type="button" onClick={() => setTypeFilter(value)}>{label}</button>)}</div><label className="media-sort-label" htmlFor="media-sort">Sort by <select id="media-sort" value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="date">Newest</option><option value="name">Name</option><option value="size">Largest</option></select></label></div>
        {error && <p className="media-feedback is-error" role="alert">{error}</p>}
        {message && <p className="media-feedback" role="status">{message}</p>}
        {uploadProgress && <div className="media-upload-progress" role="status"><span>File {uploadProgress.current} of {uploadProgress.total}: {uploadProgress.name} · {uploadProgress.finalizing ? "Saving to GitHub…" : uploadProgress.percent + "%"}</span><progress value={uploadProgress.percent} max={100} aria-label="Upload progress" /></div>}
        {retryFiles.length > 0 && !busy && <button className="study-button" type="button" onClick={() => void uploadSelectedFiles(retryFiles)}>Retry {retryFiles.length} unfinished file{retryFiles.length === 1 ? "" : "s"}</button>}
        {busy && !uploadProgress && <p className="media-inline-status" role="status">Working… Keep this page open until the operation finishes.</p>}
        {loading ? <LoadingScreen label="Loading your private library…"/> : (
          <>
            {!query && visibleFolders.length > 0 && <div className="media-folder-grid">{visibleFolders.map((folder) => <article className="media-folder-card" key={folder.id}><button className="media-folder-open" type="button" onClick={() => loadLibrary(folder.id)}><span className="media-folder-icon">▰</span><strong>{folder.name}</strong><small>Folder</small></button><div className="media-folder-actions"><button type="button" onClick={() => renameFolder(folder)} disabled={busy} aria-label={`Rename ${folder.name}`}>Rename</button><button type="button" onClick={() => deleteFolder(folder)} disabled={busy} aria-label={`Delete ${folder.name}`}>Delete</button></div></article>)}</div>}
            {visibleFiles.length > 0 ? <div className="media-file-grid">{visibleFiles.map((file) => <article className="media-file-card" key={file.id}><button className="media-file-preview" type="button" onClick={() => openPreview(file)} aria-label={(canViewFile(file) ? 'Preview ' : 'Download ') + file.name}>{canViewFile(file) && file.type.startsWith('image/') ? <span className="media-file-image">▧</span> : <span className="media-file-pdf">{file.type === 'application/pdf' ? 'PDF' : file.type === 'application/zip' ? 'ZIP' : (file.name.split('.').at(-1) || 'FILE').slice(0, 5).toUpperCase()}</span>}</button><div className="media-file-info"><strong title={file.name}>{file.name}</strong><span>{formatBytes(file.size)} · {formatDate(file.updatedAt || file.createdAt)}</span><div className="media-file-actions">{canViewFile(file) && <button type="button" onClick={() => openPreview(file)}>Preview</button>}<button type="button" onClick={() => downloadFile(file)} disabled={busy}>Download</button><button type="button" onClick={() => renameFile(file)} disabled={busy}>Rename</button><button type="button" onClick={() => shareFile(file)} disabled={busy}>Share</button><button type="button" onClick={() => moveFile(file)} disabled={busy}>Move</button><button type="button" onClick={() => deleteFile(file)} disabled={busy}>Delete</button></div></div></article>)}</div> : <div className="media-empty"><span className="media-empty-icon">▧</span><h2>{query ? 'No matches found' : 'Nothing here yet'}</h2><p>{query ? 'Try another filename or clear your search.' : 'Upload any file, or create a folder to get started.'}</p></div>}
          </>
        )}
      </section>
      <footer><span>Keep useful files close at hand.</span><span>OGENOTES · PRIVATE FILE LIBRARY</span></footer>
      {previewLoading && <p className="media-inline-status" role="status">Opening your private file preview…</p>}
      {preview && <div className="media-preview-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreview(null); }}><section className="media-preview-dialog" role="dialog" aria-modal="true" aria-label={`Preview ${preview.name}`}><div className="media-preview-header"><div><strong>{preview.name}</strong><span>{formatBytes(preview.size)}</span></div><div><button type="button" onClick={() => downloadFile(preview)} disabled={busy}>Download</button><button type="button" onClick={() => renameFile(preview)} disabled={busy}>Rename</button><button type="button" onClick={() => shareFile(preview)} disabled={busy}>Share</button><button className="media-preview-close" type="button" onClick={() => setPreview(null)} aria-label="Close preview">×</button></div></div>{preview.kind === 'pdf' ? <>
        <iframe title={preview.name} src={preview.url} className="media-pdf-frame" />
        <p className="media-inline-status">If your browser disables PDF viewing, select Download to open the original file.</p>
      </> : preview.kind === 'image' ? <img src={preview.url} alt={preview.name} className="media-image-preview" /> :
      preview.kind === 'text' ? <div className="media-docx-preview" role="document"><pre className="media-text-preview">{preview.text}</pre></div> :
      preview.kind === 'docx' ? <div className="media-docx-preview" role="document">
        <p className="media-inline-status">Word document text preview · complex layout, drawings and embedded pictures may differ from Word.</p>
        <div className="media-docx-page" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{preview.text}</div>
      </div> : <div className="media-empty"><p>Download this file to open it.</p></div>}</section></div>}
    </>
  );
}
