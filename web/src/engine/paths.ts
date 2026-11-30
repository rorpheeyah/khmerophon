/** Same-origin URLs of the files the engine needs. */

/** Folder with encoder/decoder/tokenizer/abbreviations: web/public/models/akkhara-mini/ (filled by `npm run model`). */
export function defaultModelUrl(): string {
  return new URL(`${import.meta.env.BASE_URL}models/akkhara-mini/`, self.location.href).href;
}

/** docs/eval/<name>, served by the Vite plugin at <base>eval/<name>. */
export function evalFileUrl(name: string): string {
  return new URL(`${import.meta.env.BASE_URL}eval/${name}`, self.location.href).href;
}
