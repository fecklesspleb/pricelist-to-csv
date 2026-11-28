// Points pdf.js at the worker served from this site (replaced by an inlined worker in the offline build).
export function setupWorker(pdfjs) {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.js", import.meta.url).href;
}
