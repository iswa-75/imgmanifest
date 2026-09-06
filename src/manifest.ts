import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

export type ManifestEntry = {
  path: string;
  bytes: number;
  sha256: string;
  url: string;
};

export type Manifest = {
  version: number;
  generatedFrom: string;
  count: number;
  totalBytes: number;
  entries: ManifestEntry[];
};

export type ManifestDiff = {
  added: string[];
  removed: string[];
  changed: string[];
};

export const MANIFEST_VERSION = 1;

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".svg",
]);

export function isImage(name: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase());
}

export function hashBuffer(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function shortDigest(digest: string, length = 8): string {
  if (length < 4 || length > 64) {
    throw new RangeError(`digest length out of bounds: ${length}`);
  }
  return digest.slice(0, length);
}

export function splitExtension(file: string): [string, string] {
  const ext = path.extname(file);
  if (!ext) {
    return [file, ""];
  }
  return [file.slice(0, file.length - ext.length), ext];
}

export function cacheBustedUrl(baseUrl: string, digest: string, length = 8): string {
  const [stem, ext] = splitExtension(baseUrl);
  return `${stem}.${shortDigest(digest, length)}${ext}`;
}

export function toPosix(file: string): string {
  return file.split(path.sep).join("/");
}

export async function collectImages(root: string): Promise<string[]> {
  const found: string[] = [];

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && isImage(entry.name)) {
        found.push(full);
      }
    }
  }

  await walk(root);
  return found.sort((a, b) => a.localeCompare(b));
}

export async function buildManifest(
  root: string,
  options: { baseUrl?: string } = {},
): Promise<Manifest> {
  const files = await collectImages(root);
  const prefix = options.baseUrl ? options.baseUrl.replace(/\/+$/, "") : "";
  const entries: ManifestEntry[] = [];
  let totalBytes = 0;

  for (const file of files) {
    const relative = toPosix(path.relative(root, file));
    const buffer = await readFile(file);
    const info = await stat(file);
    const sha256 = hashBuffer(buffer);
    const source = prefix ? `${prefix}/${relative}` : relative;
    entries.push({
      path: relative,
      bytes: info.size,
      sha256,
      url: cacheBustedUrl(source, sha256),
    });
    totalBytes += info.size;
  }

  return {
    version: MANIFEST_VERSION,
    generatedFrom: toPosix(root),
    count: entries.length,
    totalBytes,
    entries,
  };
}

export function diffManifest(previous: Manifest, next: Manifest): ManifestDiff {
  const before = new Map(previous.entries.map((entry) => [entry.path, entry.sha256]));
  const after = new Map(next.entries.map((entry) => [entry.path, entry.sha256]));
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  for (const [file, digest] of after) {
    if (!before.has(file)) {
      added.push(file);
    } else if (before.get(file) !== digest) {
      changed.push(file);
    }
  }

  for (const file of before.keys()) {
    if (!after.has(file)) {
      removed.push(file);
    }
  }

  return {
    added: added.sort(),
    removed: removed.sort(),
    changed: changed.sort(),
  };
}

export function isEmptyDiff(diff: ManifestDiff): boolean {
  return diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
}

export function serializeManifest(manifest: Manifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function parseManifest(text: string): Manifest {
  const raw = JSON.parse(text) as Partial<Manifest>;
  if (raw.version !== MANIFEST_VERSION) {
    throw new Error(`unsupported manifest version: ${String(raw.version)}`);
  }
  if (!Array.isArray(raw.entries)) {
    throw new Error("manifest is missing entries");
  }
  return {
    version: MANIFEST_VERSION,
    generatedFrom: String(raw.generatedFrom ?? ""),
    count: raw.entries.length,
    totalBytes: Number(raw.totalBytes ?? 0),
    entries: raw.entries,
  };
}
