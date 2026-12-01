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
    else document.getElementById('file-error').textContent = 'Could not open the GIF from GIF Editor. Please choose the file again.';
  });
  return true;
}
