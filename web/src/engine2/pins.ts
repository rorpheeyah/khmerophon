/**
 * Khmerophon engine v2: the model files this build may load, with their size and SHA-256 (docs/ENGINE.md §5 S-1,
 * docs/SECURITY.md G4). Baked into the bundle by vite.config.ts from the repository's own pins:
 *
 *   akkhara-mini      scripts/get_model.sh (the upstream files at the pinned Hugging Face commit)
 *   akkhara-mini-kv   tools/model/kv.SHA256SUMS (our KV-cache export)
 *
 * never from model.json next to the files (same origin as the files, so it would prove nothing). A size is known
 * when the file was in web/public/models at build time with the pinned hash (`inBuild`); else null, and loading
 * that model fails closed (load.ts). A model folder without pins is refused.
 *
 * Our own code.
 */

export interface FilePin {
  name: string;
  sha256: string;
  bytes: number | null;
}

export interface ModelPins {
  /** folder name under <base>models/ */
  id: string;
  label: string;
  encoder: FilePin;
  decoder: FilePin;
  tokenizer: FilePin;
  abbreviations: FilePin;
  /** every file was in web/public/models/<id>/ with its pinned hash when this bundle was built */
  inBuild: boolean;
}

declare const __KHMEROPHON_MODEL_PINS__: Record<string, ModelPins>;

export const MODEL_PINS: Readonly<Record<string, ModelPins>> = __KHMEROPHON_MODEL_PINS__;

/** The original int8 model and the KV-cache export (the default whenever a build has it, vite.config.ts). */
export const ORIGINAL_MODEL = 'akkhara-mini';
export const KV_MODEL = 'akkhara-mini-kv';

/** The pins for a model folder URL (its last path segment), or null. */
export function pinsFor(folderUrl: string): ModelPins | null {
  const id = new URL(folderUrl).pathname.split('/').filter(Boolean).pop() ?? '';
  return Object.hasOwn(MODEL_PINS, id) ? MODEL_PINS[id]! : null;
}

/** Same-origin URL of a model folder (web/public/models/<id>/). */
export function modelFolderUrl(id: string): string {
  return new URL(`${import.meta.env.BASE_URL}models/${id}/`, self.location.href).href;
}
