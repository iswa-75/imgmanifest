import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  buildManifest,
  diffManifest,
  isEmptyDiff,
  parseManifest,
  serializeManifest,
  type Manifest,
} from "./manifest.ts";

export type Options = {
  dir: string;
  out: string;
  baseUrl: string | null;
  check: boolean;
  quiet: boolean;
};

export class UsageError extends Error {
  code: number;

  constructor(message: string, code: number) {
    super(message);
    this.name = "UsageError";
    this.code = code;
  }
}

export const USAGE = `usage: imgmanifest <dir> [options]

options:
  --out <file>       manifest path (default manifest.json)
  --base-url <url>   prefix applied to every url
  --check            compare against the existing manifest
  --quiet            suppress the summary line
  -h, --help         show this message`;

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (value === undefined || value.startsWith("--")) {
    throw new UsageError(`missing value for ${flag}`, 2);
  }
  return value;
}

export function parseArgs(argv: string[]): Options {
  const options: Options = {
    dir: "",
    out: "manifest.json",
    baseUrl: null,
    check: false,
    quiet: false,
  };
  const positional: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--out") {
      options.out = requireValue(argv, index + 1, "--out");
      index += 1;
    } else if (arg === "--base-url") {
      options.baseUrl = requireValue(argv, index + 1, "--base-url");
      index += 1;
    } else if (arg === "--check") {
      options.check = true;
    } else if (arg === "--quiet") {
      options.quiet = true;
    } else if (arg === "-h" || arg === "--help") {
      throw new UsageError(USAGE, 0);
    } else if (arg.startsWith("-")) {
      throw new UsageError(`unknown flag: ${arg}`, 2);
    } else {
      positional.push(arg);
    }
  }

  if (positional.length > 1) {
    throw new UsageError(`expected one directory, got ${positional.length}`, 2);
  }
  options.dir = positional[0] ?? "";
  return options;
}

async function loadManifest(file: string): Promise<Manifest> {
  const text = await readFile(file, "utf8");
  return parseManifest(text);
}

export async function run(argv: string[]): Promise<number> {
  try {
    const options = parseArgs(argv);
    if (!options.dir) {
      throw new UsageError(`missing image directory\n\n${USAGE}`, 2);
    }

    const manifest = await buildManifest(options.dir, {
      baseUrl: options.baseUrl ?? undefined,
    });

    if (options.check) {
      const previous = await loadManifest(options.out);
      const diff = diffManifest(previous, manifest);
      if (!options.quiet) {
        const state = isEmptyDiff(diff) ? "clean" : "stale";
        process.stdout.write(`${state} ${options.out}\n`);
        for (const file of diff.added) {
          process.stdout.write(`  + ${file}\n`);
        }
        for (const file of diff.changed) {
          process.stdout.write(`  ~ ${file}\n`);
        }
        for (const file of diff.removed) {
          process.stdout.write(`  - ${file}\n`);
        }
      }
      return isEmptyDiff(diff) ? 0 : 1;
    }

    await writeFile(options.out, serializeManifest(manifest), "utf8");
    if (!options.quiet) {
      process.stdout.write(
        `${manifest.count} assets ${manifest.totalBytes} bytes -> ${path.basename(options.out)}\n`,
      );
    }
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`${error.message}\n`);
      return error.code;
    }
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`imgmanifest: ${message}\n`);
    return 2;
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  run(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
