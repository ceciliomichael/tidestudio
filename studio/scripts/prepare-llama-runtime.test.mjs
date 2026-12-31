import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  download,
  expandArchive,
  hasRunningWorker,
  installRuntime,
  parseDriverCudaVersion,
  receiptMatches,
  selectLatestCompatibleRelease,
  versionMatches,
} from "./prepare-llama-runtime.mjs";

const DOWNLOAD_ROOT = "https://github.com/ggml-org/llama.cpp/releases/download";
const CUDA_RUNTIME = "cudart-llama-bin-win-cuda-13.4-x64.zip";
const SHA256 = "a".repeat(64);

function buildRelease(tag, includedAssets, extra = {}) {
  return {
    tag_name: tag,
    draft: false,
    assets: includedAssets.map((name) => ({
      name,
      browser_download_url: `${DOWNLOAD_ROOT}/${tag}/${name}`,
      digest: `sha256:${SHA256}`,
      size: 1024,
    })),
    ...extra,
  };
}

function completeRelease(tag, extra = {}) {
  return buildRelease(tag, [
    `llama-${tag}-bin-win-cuda-13.4-x64.zip`,
    CUDA_RUNTIME,
  ], extra);
}

test("selects the newest complete Windows CUDA release, not GitHub's latest semantic tag", () => {
  const result = selectLatestCompatibleRelease([
    buildRelease("v0.7.0", []),
    completeRelease("b11662"),
    completeRelease("b11669"),
  ]);

  assert.equal(result.tag, "b11669");
  assert.equal(result.build, "11669");
  assert.deepEqual(
    result.assets.map((asset) => asset.name),
    [
      "llama-b11669-bin-win-cuda-13.4-x64.zip",
      CUDA_RUNTIME,
    ],
  );
});

test("skips incomplete newer builds and draft releases", () => {
  const result = selectLatestCompatibleRelease([
    buildRelease("b11680", [
      "llama-b11680-bin-win-cuda-13.4-x64.zip",
    ]),
    completeRelease("b11675", { draft: true }),
    completeRelease("b11669"),
  ]);

  assert.equal(result.tag, "b11669");
});

test("does not select mismatched architecture or CUDA assets", () => {
  const result = selectLatestCompatibleRelease([
    buildRelease("b11680", [
      "llama-b11680-bin-win-cuda-13.4-arm64.zip",
      "cudart-llama-bin-win-cuda-13.4-arm64.zip",
    ]),
    buildRelease("b11679", [
      "llama-b11679-bin-win-cuda-12.4-x64.zip",
      "cudart-llama-bin-win-cuda-12.4-x64.zip",
    ]),
    completeRelease("b11669"),
  ]);

  assert.equal(result.tag, "b11669");
});

test("matches evolving CUDA minor pairs on the newest build, without mixing versions", () => {
  const selected = selectLatestCompatibleRelease([
    completeRelease("b13843"),
    buildRelease("b13844", [
      "llama-b13844-bin-win-cuda-13.5-x64.zip",
      "cudart-llama-bin-win-cuda-13.5-x64.zip",
      "llama-b13844-bin-win-cuda-13.6-x64.zip",
      "cudart-llama-bin-win-cuda-13.4-x64.zip",
    ]),
  ], "13.5");
  assert.equal(selected.tag, "b13844");
  assert.equal(selected.cudaVersion, "13.5");
  assert.equal(selected.assets[0].sha256, SHA256);
  assert.deepEqual(selected.assets.map((asset) => asset.name), [
    "llama-b13844-bin-win-cuda-13.5-x64.zip",
    "cudart-llama-bin-win-cuda-13.5-x64.zip",
  ]);
});

test("honors a known driver cap and chooses latest compatible CUDA13 when driver is unknown", () => {
  const builds = [
    completeRelease("b13843"),
    buildRelease("b13844", [
      "llama-b13844-bin-win-cuda-13.5-x64.zip",
      "cudart-llama-bin-win-cuda-13.5-x64.zip",
    ]),
  ];
  assert.equal(selectLatestCompatibleRelease(builds, "13.4").tag, "b13843");
  assert.equal(selectLatestCompatibleRelease(builds).tag, "b13844");
  assert.throws(() => selectLatestCompatibleRelease(builds, "12.4"), /compatible with driver CUDA 12\.4/);
  assert.equal(parseDriverCudaVersion("Driver Version : 621.47\nCUDA Version : 13.5"), "13.5");
  assert.equal(parseDriverCudaVersion("CUDA UMD Version : 13.6"), "13.6");
  assert.equal(parseDriverCudaVersion("No NVIDIA devices were found"), null);
});

test("rejects unverified assets and substituted download URLs", () => {
  const wrongUrl = completeRelease("b13845");
  wrongUrl.assets[0].browser_download_url += ".other";
  const missingDigest = completeRelease("b13846");
  delete missingDigest.assets[1].digest;
  assert.equal(selectLatestCompatibleRelease([
    completeRelease("b13844"), wrongUrl, missingDigest,
  ]).tag, "b13844");
});

test("same build number is insufficient to reuse a different CUDA variant", () => {
  const selected = selectLatestCompatibleRelease([completeRelease("b13844")]);
  const receipt = {
    tag: selected.tag,
    cudaVersion: selected.cudaVersion,
    assets: selected.assets.map(({ name, sha256 }) => ({ name, sha256 })),
  };
  assert.equal(receiptMatches(receipt, selected), true);
  assert.equal(receiptMatches({ ...receipt, cudaVersion: "13.5" }, selected), false);
  assert.equal(receiptMatches(null, selected), false);
});

test("checks downloaded bytes against the GitHub archive size and SHA-256", async () => {
  const root = mkdtempSync(join(tmpdir(), "tidestudio-download-"));
  try {
    const destination = join(root, "asset.zip");
    const data = Buffer.from("fixture contents");
    const asset = {
      name: "asset.zip",
      url: "https://example.invalid/asset.zip",
      size: data.length,
      sha256: createHash("sha256").update(data).digest("hex"),
    };
    const fetchFixture = async () => new Response(data);
    await download(asset, destination, fetchFixture);
    assert.deepEqual(readFileSync(destination), data);
    await assert.rejects(download({ ...asset, sha256: SHA256 }, destination, fetchFixture), /verification/);
    await assert.rejects(download({ ...asset, size: data.length + 1 }, destination, fetchFixture), /verification/);
    await assert.rejects(download({ ...asset, size: data.length - 1 }, destination, fetchFixture), /published size/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("detects live worker process names without killing or enumerating unrelated apps", () => {
  assert.equal(hasRunningWorker('"llama-server.exe","1234","Console","1","123 K"\r\n'), true);
  assert.equal(hasRunningWorker("INFO: No tasks are running which match the specified criteria."), false);
  assert.equal(hasRunningWorker('"llama-server-backup.exe","1234","Console","1","123 K"'), false);
});

test("atomically installs a staged runtime and restores an existing runtime on rename failure", async () => {
  const root = mkdtempSync(join(tmpdir(), "tidestudio-install-"));
  try {
    const existing = join(root, "runtime");
    const staged = join(root, "staged");
    mkdirSync(existing);
    writeFileSync(join(existing, "version"), "previous");
    await assert.rejects(installRuntime(staged, existing));
    assert.equal(readFileSync(join(existing, "version"), "utf8"), "previous");
    mkdirSync(staged);
    writeFileSync(join(staged, "version"), "latest");
    await installRuntime(staged, existing);
    assert.equal(readFileSync(join(existing, "version"), "utf8"), "latest");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails clearly rather than silently reusing a pinned build", () => {
  assert.throws(
    () => selectLatestCompatibleRelease([buildRelease("v0.7.0", [])]),
    /No llama.cpp release contains both required/,
  );
  assert.throws(
    () => selectLatestCompatibleRelease({ message: "API rate limit exceeded" }),
    /invalid llama.cpp releases response/,
  );
});

test("recognizes only the exact reported llama-server build", () => {
  const output = "version: 0.6.0-dev (build 11669, commit 123456789)";
  assert.equal(versionMatches(output, "11669"), true);
  assert.equal(versionMatches(output, "1166"), false);
  assert.equal(versionMatches(output, "116690"), false);
});

test("extracts ZIPs into a shared staging folder with spaces without PowerShell", { skip: process.platform !== "win32" }, () => {
  const root = mkdtempSync(join(tmpdir(), "tidestudio archive "));
  try {
    const source = join(root, "source");
    const destination = join(root, "staging");
    mkdirSync(source);
    mkdirSync(destination);
    const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
    for (const [index, contents] of [[1, "first"], [2, "second"]]) {
      const archive = join(root, "archive " + index + ".zip");
      writeFileSync(join(source, "test.dll"), contents);
      const created = spawnSync(tar, ["-a", "-cf", archive, "-C", source, "test.dll"]);
      assert.equal(created.status, 0, created.stderr?.toString());
      expandArchive(archive, destination);
      assert.equal(readFileSync(join(destination, "test.dll"), "utf8"), contents);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
