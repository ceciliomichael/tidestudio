import assert from "node:assert/strict";
import test from "node:test";
import { requiredLlamaFiles, selectStagedLlamaFiles } from "./stage-release-runtime.mjs";

test("packages the version-matched no-allocation planner beside the server", () => {
  const input = [...requiredLlamaFiles, "llama-fit-params.exe", "llama-fit-params-impl.dll", "llama-bench.exe", "ggml-rpc-server.exe", "LICENSE"];
  const staged = selectStagedLlamaFiles(input);
  assert.ok(staged.includes("llama-fit-params.exe"));
  assert.ok(staged.includes("llama-fit-params-impl.dll"));
  assert.ok(requiredLlamaFiles.every((file) => staged.includes(file)));
  assert.ok(staged.includes("LICENSE"));
  assert.ok(!staged.includes("llama-bench.exe"));
  assert.ok(!staged.includes("ggml-rpc-server.exe"));
});

test("planner absence or incomplete helper does not block the runtime package", () => {
  assert.deepEqual(selectStagedLlamaFiles(requiredLlamaFiles), requiredLlamaFiles);
  assert.deepEqual(selectStagedLlamaFiles([...requiredLlamaFiles, "llama-fit-params-impl.dll"]), requiredLlamaFiles);
});
