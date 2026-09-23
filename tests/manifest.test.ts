import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildManifest,
  cacheBustedUrl,
  collectImages,
  diffManifest,
  isEmptyDiff,
  parseManifest,
  serializeManifest,
  shortDigest,
  splitExtension,
} from "../src/manifest.ts";

async function makeFixture(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "imgmanifest-"));
  await mkdir(path.join(root, "nested"), { recursive: true });
  await writeFile(path.join(root, "logo.png"), Buffer.from("logo-bytes"));
  await writeFile(path.join(root, "nested", "hero.JPG"), Buffer.from("hero-bytes"));
  await writeFile(path.join(root, "notes.txt"), Buffer.from("skip me"));
  await writeFile(path.join(root, ".hidden.png"), Buffer.from("hidden"));
  return root;
}

test("collects only image files and skips dot entries", async () => {
  const root = await makeFixture();
  try {
    const files = await collectImages(root);
    const relative = files.map((file) => path.relative(root, file));
    assert.deepEqual(relative, ["logo.png", path.join("nested", "hero.JPG")]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("manifest digests match a raw sha256", async () => {
  const root = await makeFixture();
  try {
    const manifest = await buildManifest(root);
    assert.equal(manifest.version, 1);
    assert.equal(manifest.count, 2);
    const logo = manifest.entries.find((entry) => entry.path === "logo.png");
    assert.ok(logo);
    const expected = createHash("sha256").update(Buffer.from("logo-bytes")).digest("hex");
    assert.equal(logo.sha256, expected);
    assert.equal(logo.url, `logo.${expected.slice(0, 8)}.png`);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("base url is prefixed before the digest is spliced in", async () => {
  const root = await makeFixture();
  try {
    const manifest = await buildManifest(root, { baseUrl: "https://cdn.test/img/" });
    for (const entry of manifest.entries) {
      assert.ok(entry.url.startsWith("https://cdn.test/img/"));
      assert.ok(entry.url.includes(`.${entry.sha256.slice(0, 8)}.`));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("serialize and parse round trip", async () => {
  const root = await makeFixture();
  try {
    const manifest = await buildManifest(root);
    const restored = parseManifest(serializeManifest(manifest));
    assert.equal(restored.count, manifest.count);
    assert.ok(isEmptyDiff(diffManifest(manifest, restored)));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("diff reports changed and added files", async () => {
  const root = await makeFixture();
  try {
    const before = await buildManifest(root);
    await writeFile(path.join(root, "logo.png"), Buffer.from("logo-bytes-v2"));
    await writeFile(path.join(root, "icon.webp"), Buffer.from("icon-bytes"));
    const after = await buildManifest(root);
    const diff = diffManifest(before, after);
    assert.deepEqual(diff.changed, ["logo.png"]);
    assert.deepEqual(diff.added, ["icon.webp"]);
    assert.deepEqual(diff.removed, []);
    assert.equal(isEmptyDiff(diff), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("digest helpers reject bad input", () => {
  assert.deepEqual(splitExtension("img/logo"), ["img/logo", ""]);
  assert.equal(cacheBustedUrl("img/logo.png", "abcdef1234567890"), "img/logo.abcdef12.png");
  assert.throws(() => shortDigest("abcdef", 2), RangeError);
});
