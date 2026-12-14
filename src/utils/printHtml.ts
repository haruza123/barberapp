// Cetak HTML di web/desktop (Electron).
// expo-print di web mengabaikan opsi `html` dan memanggil window.print() untuk seluruh layar
// aplikasi, jadi dokumen dimuat ke iframe tersembunyi dan hanya iframe itu yang dicetak.
export function printHtmlOnWeb(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const doc = (globalThis as any).document;
    if (!doc) return reject(new Error('Dokumen tidak tersedia'));
    const frame = doc.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    frame.onload = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
        resolve();
      } catch (err) {
        reject(err);
      } finally {
        setTimeout(() => frame.remove(), 60000);
      }
    };
    frame.srcdoc = html;
    doc.body.appendChild(frame);
  });
}
