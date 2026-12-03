// pdfjs-dist ships the legacy Node worker as a plain .mjs file with no
// accompanying type declarations. We only ever pass `WorkerMessageHandler`
// through to pdfjs-dist itself (via `globalThis.pdfjsWorker`), so a minimal
// `unknown`-typed declaration is sufficient — see lib/resume-parse.ts for
// why this import exists.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
