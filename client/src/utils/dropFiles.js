const droppedFolders = new WeakMap();

export function appendUploadFiles(formData, files) {
  const folders = files.map(file =>
    droppedFolders.get(file) || (file.webkitRelativePath || '').split('/').slice(0, -1).join('/')
  );
  if (folders.some(Boolean)) formData.append('sourceFolders', JSON.stringify(folders));
  for (const file of files) formData.append('files', file);
}

// Capture entries during the drop event; browsers may clear DataTransfer later.
export async function readDroppedFiles(dataTransfer) {
  const fallback = Array.from(dataTransfer.files || []);
  const entries = Array.from(dataTransfer.items || [])
    .filter(item => item.kind === 'file')
    .map(item => item.webkitGetAsEntry?.());
  if (!entries.some(Boolean)) return fallback;

  const files = [];
  async function visit(entry, folder = '') {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      droppedFolders.set(file, folder);
      files.push(file);
    } else if (entry.isDirectory) {
      const path = folder ? folder + '/' + entry.name : entry.name;
      const reader = entry.createReader();
      // readEntries returns batches (often at most 100 entries).
      while (true) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const child of batch) await visit(child, path);
      }
    }
  }
  for (let index = 0; index < entries.length; index++) {
    if (entries[index]) await visit(entries[index]);
    else if (fallback[index]) files.push(fallback[index]);
  }
  return files.filter(file => /\.(stl|3mf|gcode|bgcode|zip|png|jpe?g|webp)$/i.test(file.name));
}
