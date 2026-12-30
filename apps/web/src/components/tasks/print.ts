/**
 * Prints one element in a hidden frame that carries the page's styles, so the rest of the app
 * (sidebar, header) never ends up on paper. Waits for images (the QR code, reference photos) first.
 */
export function printElement(id: string, title: string): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  document.getElementById('print-frame')?.remove();
  const frame = document.createElement('iframe');
  frame.id = 'print-frame';
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join('');
  const safeTitle = title.replace(/[<>&"]/g, '');
  doc.open();
  doc.write(`<!doctype html><html><head><title>${safeTitle}</title>${styles}<style>body{margin:0;padding:12px;background:#fff}@media print{body{padding:0}}</style></head><body>${el.outerHTML}</body></html>`);
  doc.close();
  const images = Array.from(doc.images);
  Promise.all(images.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(null); })))).then(() => {
    setTimeout(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    }, 300);
  });
  return true;
}
