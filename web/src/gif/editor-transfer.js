const storeName = 'files';
const lifetime = 60_000;
const transferHash = /^#gif-transfer=([0-9a-f-]{36})$/;

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('gif-editor-transfer', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(storeName);
      store.createIndex('expires', 'expires');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function editStore(edit) {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite');
      let result;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error);
      const store = transaction.objectStore(storeName);
      const expired = store.index('expires').openCursor(IDBKeyRange.upperBound(Date.now()));
      expired.onsuccess = () => {
        const cursor = expired.result;
        if (!cursor) return;
        cursor.delete();
        cursor.continue();
      };
      edit(store, value => { result = value; });
    });
  } finally {
    db.close();
  }
}

export async function prepareEditorGIF(file, path) {
  const id = crypto.randomUUID();
  await editStore(store => store.put({ file, path, expires: Date.now() + lifetime }, id));
  return `${path}#gif-transfer=${id}`;
}

export function receiveEditorGIF(openFile) {
  const id = location.hash.match(transferHash)?.[1];
  if (!id) return false;
  const editor = document.getElementById('editor');
  editor.inert = true;
  editStore((store, finish) => {
    const request = store.get(id);
    request.onsuccess = () => {
      const transfer = request.result;
      if (transfer?.path !== location.pathname) return;
      store.delete(id);
      if (transfer.expires > Date.now()) finish(transfer.file);
    };
  }).catch(() => undefined).then(file => {
    editor.inert = false;
    history.replaceState(history.state, '', location.pathname + location.search);
    if (file) openFile(file);
    else document.getElementById('file-error').textContent = 'Could not open the transferred GIF. Please choose the file again.';
  });
  return true;
}


// Only links in the finished GIF panel should carry the current download.
export function bindResultGIF(download, getBlob) {
  const panel = download.closest('.result-filled');
  let pending = false;
  for (const link of panel.querySelectorAll('.result-helper a[href^="/"]')) {
    if (link.origin !== location.origin) continue;
    link.addEventListener('click', async event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const blob = getBlob();
      if (!blob || panel.hidden) return;
      event.preventDefault();
      if (pending) return;
      pending = true;
      const error = panel.querySelector('.transfer-error');
      if (error) error.remove();
      try {
        const file = new File([blob], download.download, { type: 'image/gif' });
        const destination = await prepareEditorGIF(file, link.pathname);
        if (getBlob() === blob && !panel.hidden) location.assign(destination);
      } catch {
        if (getBlob() !== blob || panel.hidden) return;
        const message = document.createElement('p');
        message.className = 'transfer-error';
        message.setAttribute('role', 'alert');
        message.textContent = 'Could not transfer this GIF. Download it, then open it in the other tool.';
        link.closest('.result-helper').after(message);
      } finally {
        pending = false;
      }
    });
  }
}
