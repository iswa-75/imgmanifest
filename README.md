# imgmanifest

Hash every image under a directory and write a manifest with cache-busted
URLs. Entries are sorted by path so the file stays diff-friendly.

    node --experimental-strip-types src/cli.ts public/img --out manifest.json

Each entry holds the relative path, byte size, sha256 digest, and a URL with
an eight character digest spliced in before the extension. `--base-url`
prefixes the URL first.

`--check` re-hashes the tree and compares against the existing manifest,
exiting 1 when a file was added, removed, or changed.

Tests: `npm test`
