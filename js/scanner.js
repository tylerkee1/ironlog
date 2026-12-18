/**
 * Barcode scanning with the phone camera.
 * Uses the browser's own BarcodeDetector where it exists (Android Chrome); everywhere else
 * (iPhone Safari) a bundled copy of the open-source zxing reader, served from this app.
 */
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
let detectorPromise = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the barcode reader'));
    document.head.appendChild(s);
  });
}

async function makeDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const ok = await window.BarcodeDetector.getSupportedFormats();
      const f = FORMATS.filter((x) => ok.includes(x));
      if (f.includes('ean_13')) return new window.BarcodeDetector({ formats: f });
    } catch { /* fall through to zxing */ }
  }
  if (!window.BarcodeDetectionAPI) await loadScript(new URL('./vendor/barcode-detector.js', import.meta.url).href);
  const api = window.BarcodeDetectionAPI;
  const wasm = new URL('./vendor/zxing_reader.wasm', import.meta.url).href;
  await api.prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasm : prefix + path) },
    fireImmediately: true,
  });
  return new api.BarcodeDetector({ formats: FORMATS });
}

/** Load the reader ahead of time (call when the food picker opens). */
export function getDetector() {
  detectorPromise ||= makeDetector().catch((e) => { detectorPromise = null; throw e; });
  return detectorPromise;
}

export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera'), { name: 'NotSupportedError' });
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', ''); video.muted = true;
  await video.play().catch(() => {});
  return stream;
}

export function stopCamera(stream) { stream?.getTracks().forEach((t) => t.stop()); }

export async function setTorch(stream, on) {
  const track = stream?.getVideoTracks()[0];
  if (!track?.getCapabilities?.().torch) return false;
  await track.applyConstraints({ advanced: [{ torch: on }] });
  return true;
}

export const hasTorch = (stream) => !!stream?.getVideoTracks()[0]?.getCapabilities?.().torch;

/** Run the detector on the video until it finds a product barcode. Returns a stop() function. */
export function scanLoop(video, detector, onCode) {
  let alive = true; let t = 0;
  const tick = async () => {
    if (!alive) return;
    if (video.readyState >= 2 && video.videoWidth) {
      try {
        const found = await detector.detect(video);
        const hit = found.find((b) => /^\d{8,14}$/.test(b.rawValue));
        if (hit && alive) { alive = false; onCode(hit.rawValue); return; }
      } catch { /* a bad frame; keep going */ }
    }
    t = setTimeout(tick, 90);
  };
  tick();
  return () => { alive = false; clearTimeout(t); };
}

/** The same product can be printed as UPC-A (12 digits) or EAN-13 (13 digits with a leading 0). */
export function codeVariants(code) {
  const c = String(code).replace(/\D/g, '');
  const v = new Set([c]);
  if (c.length === 12) v.add(`0${c}`);
  if (c.length === 13 && c.startsWith('0')) v.add(c.slice(1));
  if (c.length < 13) v.add(c.padStart(13, '0'));
  return [...v];
}
