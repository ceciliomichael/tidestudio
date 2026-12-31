import {
  closeSync,
  createWriteStream,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RELEASE_API =
  "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=30";
const DOWNLOAD_ROOT = "https://github.com/ggml-org/llama.cpp/releases/download";
const PINNED_CUDA_VERSION = "13.4";
const PINNED_TAG = "b11429";
const RUNTIME_RECEIPT = ".tidestudio-bootstrap.json";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const studioDir = resolve(scriptDir, "..");
const runtimeDir = join(studioDir, "runtime", "llama.cpp");

const REQUIRED_RUNTIME_FILES = [
  "llama-server.exe",
  "llama-server-impl.dll",
  "llama.dll",
  "ggml.dll",
  "ggml-base.dll",
  "ggml-cuda.dll",
  "cudart64_13.dll",
  "cublas64_13.dll",
  "cublasLt64_13.dll",
];

function archiveNames(tag, cudaVersion) {
  return [
    `llama-${tag}-bin-win-cuda-${cudaVersion}-x64.zip`,
    `cudart-llama-bin-win-cuda-${cudaVersion}-x64.zip`,
  ];
}

function pinnedRelease() {
  const names = archiveNames(PINNED_TAG, PINNED_CUDA_VERSION);
  return {
    tag: PINNED_TAG,
    build: PINNED_TAG.slice(1),
    cudaVersion: PINNED_CUDA_VERSION,
    assets: names.map((name) => ({
      name,
      url: `${DOWNLOAD_ROOT}/${PINNED_TAG}/${name}`,
    })),
  };
}

function compareCuda(a, b) {
  const [majorA, minorA] = a.split(".").map(Number);
  const [majorB, minorB] = b.split(".").map(Number);
  return majorA - majorB || minorA - minorB;
}

export function parseDriverCudaVersion(output) {
  return /\bCUDA(?: UMD)? Version\s*:\s*(\d+\.\d+)\b/i.exec(output)?.[1] ?? null;
}

function compatibleReleases(release, maxCuda) {
  if (!release || release.draft || !/^b[0-9]+$/.test(release.tag_name) || !Array.isArray(release.assets)) {
    return [];
  }
  const versions = new Set();
  // The bundled application's DLL inventory targets CUDA 13. Discover
  // evolving minor versions instead of freezing a single archive name.
  const pattern = new RegExp(`^llama-${release.tag_name}-bin-win-cuda-(13\\.\\d+)-x64\\.zip$`);
  for (const asset of release.assets) {
    const version = pattern.exec(asset?.name ?? "")?.[1];
    if (version && (!maxCuda || compareCuda(version, maxCuda) <= 0)) versions.add(version);
  }
  return [...versions].flatMap((cudaVersion) => {
    const assets = archiveNames(release.tag_name, cudaVersion).map((name) => {
      const url = `${DOWNLOAD_ROOT}/${release.tag_name}/${name}`;
      const asset = release.assets.find((entry) => entry?.name === name && entry.browser_download_url === url);
      const digest = /^sha256:([a-f0-9]{64})$/i.exec(asset?.digest ?? "")?.[1];
      return asset && digest && Number.isSafeInteger(asset.size) && asset.size > 0
        ? { name, url, sha256: digest.toLowerCase(), size: asset.size }
        : null;
    });
    if (assets.some((asset) => !asset)) return [];
    return [{
      tag: release.tag_name,
      build: release.tag_name.slice(1),
      cudaVersion,
      assets,
    }];
  });
}

export function selectLatestCompatibleRelease(releases, maxCuda = null) {
  if (!Array.isArray(releases)) {
    throw new Error("GitHub returned an invalid llama.cpp releases response.");
  }

  const candidates = releases
    .flatMap((release) => compatibleReleases(release, maxCuda))
    .sort((a, b) => Number(b.build) - Number(a.build) || compareCuda(b.cudaVersion, a.cudaVersion));

  if (candidates.length === 0) {
    throw new Error(
      `No llama.cpp release contains both required Windows x64 CUDA 13.x archives with verified asset digests${maxCuda ? ` compatible with driver CUDA ${maxCuda}` : ""}. Update the NVIDIA driver if needed; the existing runtime has not been changed.`,
    );
  }

  return candidates[0];
}

async function latestRelease() {
  const response = await fetch(RELEASE_API, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "TideStudio-runtime-bootstrap",
    },
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    throw new Error(
      `Could not retrieve llama.cpp releases: HTTP ${response.status}`,
    );
  }

  const nvidiaSmi = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "nvidia-smi.exe");
  const driver = spawnSync(nvidiaSmi, ["-q"], {
    encoding: "utf8", windowsHide: true, timeout: 5000,
  });
  const maxCuda = driver.status === 0 ? parseDriverCudaVersion(driver.stdout ?? "") : null;
  const releases = await response.json();
  const selected = selectLatestCompatibleRelease(releases, maxCuda);
  console.log(`Selected llama.cpp ${selected.tag}, CUDA ${selected.cudaVersion}${maxCuda ? ` (driver CUDA ${maxCuda})` : " (no driver CUDA limit detected)"}.`);
  return selected;
}

function isRealPeFile(path) {
  if (!existsSync(path) || statSync(path).size < 1024) {
    return false;
  }

  const fd = openSync(path, "r");
  try {
    const signature = Buffer.allocUnsafe(2);
    return (
      readSync(fd, signature, 0, 2, 0) === 2 &&
      signature[0] === 0x4d &&
      signature[1] === 0x5a
    );
  } finally {
    closeSync(fd);
  }
}

export function versionMatches(versionText, build) {
  return new RegExp(`\\bbuild\\s+${build}\\b`).test(versionText);
}

function receiptFor(release) {
  return {
    tag: release.tag,
    cudaVersion: release.cudaVersion,
    assets: release.assets.map(({ name, sha256 }) => ({ name, sha256 })),
  };
}

export function receiptMatches(receipt, release) {
  // A server's build number alone doesn't distinguish CUDA variants.
  return JSON.stringify(receipt) === JSON.stringify(receiptFor(release));
}

function runtimeMatches(directory, release, requireReceipt = false) {
  if (
    !REQUIRED_RUNTIME_FILES.every((name) =>
      isRealPeFile(join(directory, name)),
    )
  ) {
    return false;
  }

  if (requireReceipt) {
    try {
      const receipt = JSON.parse(readFileSync(join(directory, RUNTIME_RECEIPT), "utf8"));
      if (!receiptMatches(receipt, release)) return false;
    } catch {
      return false;
    }
  }

  const result = spawnSync(join(directory, "llama-server.exe"), ["--version"], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 10000,
  });
  const versionText = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  return result.status === 0 && versionMatches(versionText, release.build);
}

export async function download(asset, destination, fetchAsset = fetch) {
  const response = await fetchAsset(asset.url, {
    headers: {
      "User-Agent": "TideStudio-runtime-bootstrap",
    },
    redirect: "follow",
  });

  if (!response.ok || !response.body) {
    throw new Error(`Failed to download ${asset.url}: HTTP ${response.status}`);
  }

  const hash = createHash("sha256");
  let downloaded = 0;
  const verifyStream = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      downloaded += chunk.length;
      if (asset.size && downloaded > asset.size) {
        callback(new Error(`Archive exceeds published size: ${asset.name}`));
      } else {
        callback(null, chunk);
      }
    },
  });
  await pipeline(Readable.fromWeb(response.body), verifyStream, createWriteStream(destination));
  const actualHash = hash.digest("hex");
  if ((asset.size && downloaded !== asset.size) || (asset.sha256 && actualHash !== asset.sha256)) {
    throw new Error(`Downloaded archive failed size/SHA-256 verification: ${asset.name}`);
  }
}

export function hasRunningWorker(output) {
  return /(^|\r?\n)"llama-server\.exe","[0-9]+",/i.test(output);
}

function assertNoRunningWorker() {
  const tasklist = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tasklist.exe");
  const result = spawnSync(tasklist, ["/FI", "IMAGENAME eq llama-server.exe", "/FO", "CSV", "/NH"], {
    encoding: "utf8", windowsHide: true, timeout: 10000,
  });
  if (result.status !== 0) throw new Error("Could not check for active llama.cpp workers. Runtime unchanged.");
  if (hasRunningWorker(result.stdout ?? "")) {
    throw new Error("A llama.cpp worker is running. Stop loaded models before preparing or replacing the bundled runtime.");
  }
}

export function expandArchive(archive, destination) {
  // Windows ships libarchive-based tar with native ZIP support. Avoid loading
  // a PowerShell archive module that may require a different .NET version.
  const executable = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  const result = spawnSync(executable, ["-xf", archive, "-C", destination], {
    stdio: "inherit",
    windowsHide: true,
  });

  if (result.error || result.status !== 0) {
    throw new Error(`Failed to extract ${archive}`, { cause: result.error });
  }
}

export async function installRuntime(stagedDir, targetDir = runtimeDir) {
  const backupDir = join(
    dirname(targetDir),
    `.llama.cpp-backup-${randomUUID()}`,
  );
  const hadExistingRuntime = existsSync(targetDir);

  if (hadExistingRuntime) {
    await rename(targetDir, backupDir);
  }

  try {
    await rename(stagedDir, targetDir);
  } catch (error) {
    if (hadExistingRuntime) {
      try {
        await rename(backupDir, targetDir);
      } catch (restoreError) {
        throw new AggregateError(
          [error, restoreError],
          `Failed to install llama.cpp and restore the prior runtime from ${backupDir}`,
        );
      }
    }
    throw error;
  }

  if (hadExistingRuntime) {
    await rm(backupDir, { recursive: true, force: true });
  }
}

async function main() {
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw new Error(
      "The TideStudio llama.cpp runtime bootstrap supports Windows x64 only.",
    );
  }

  assertNoRunningWorker();
  const latest = process.argv.includes("--latest");
  const release = latest
    ? await latestRelease()
    : pinnedRelease();

  if (runtimeMatches(runtimeDir, release, latest)) {
    console.log(`llama.cpp ${release.tag} runtime is already installed.`);
    return;
  }

  await mkdir(dirname(runtimeDir), { recursive: true });
  const stagedDir = await mkdtemp(
    join(dirname(runtimeDir), ".llama.cpp-stage-"),
  );
  const downloadDir = await mkdtemp(join(tmpdir(), "tidestudio-llama-"));

  try {
    console.log(`Preparing llama.cpp ${release.tag} for Windows x64...`);
    for (const asset of release.assets) {
      const archive = join(downloadDir, asset.name);
      console.log(`Downloading ${asset.name}...`);
      await download(asset, archive);
      console.log(`Extracting ${asset.name}...`);
      expandArchive(archive, stagedDir);
    }

    if (!runtimeMatches(stagedDir, release)) {
      throw new Error(
        `Downloaded llama.cpp runtime ${release.tag} is incomplete or invalid.`,
      );
    }

    await writeFile(join(stagedDir, RUNTIME_RECEIPT), JSON.stringify(receiptFor(release), null, 2), "utf8");
    // Recheck after the slow download and extraction, before touching the
    // working runtime, in case a model was loaded in another app meanwhile.
    assertNoRunningWorker();
    await installRuntime(stagedDir);
    console.log(`Prepared llama.cpp ${release.tag} in ${runtimeDir}`);
  } finally {
    await rm(stagedDir, { recursive: true, force: true });
    await rm(downloadDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
