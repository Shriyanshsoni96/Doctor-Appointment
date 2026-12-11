/** Uploaded demo files. They stay in this browser (IndexedDB) and are never sent anywhere. */
const memory = new Map<string, Blob>();

function store(mode: IDBTransactionMode): Promise<IDBObjectStore | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const open = indexedDB.open('careloop-demo-files', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onsuccess = () => resolve(open.result.transaction('files', mode).objectStore('files'));
    open.onerror = () => resolve(null);
  });
}

export async function putDemoFile(key: string, file: Blob): Promise<void> {
  memory.set(key, file);
  (await store('readwrite'))?.put(file, key);
}

export async function getDemoFile(key: string): Promise<Blob | null> {
  const cached = memory.get(key);
  if (cached) return cached;
  const files = await store('readonly');
  if (!files) return null;
  return new Promise((resolve) => {
    const request = files.get(key);
    request.onsuccess = () => resolve((request.result as Blob | undefined) ?? null);
    request.onerror = () => resolve(null);
  });
}

export async function deleteDemoFile(key: string): Promise<void> {
  memory.delete(key);
  (await store('readwrite'))?.delete(key);
}

export async function clearDemoFiles(): Promise<void> {
  memory.clear();
  (await store('readwrite'))?.clear();
}

/** One-page PDF standing in for the files behind the sample reports. */
export function samplePdf(title: string): Blob {
  const safe = title.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&');
  const text = `BT /F1 20 Tf 60 760 Td (${safe}) Tj /F1 12 Tf 0 -30 Td (CareLoop demo file - invented sample data, not a medical record.) Tj ET`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${text.length}>>\nstream\n${text}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: 'application/pdf' });
}
