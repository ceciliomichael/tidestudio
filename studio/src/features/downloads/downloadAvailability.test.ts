import { describe, expect, it } from "vitest";
import { markDownloadedFile } from "./downloadAvailability";
import type { HuggingFaceRepoDetails } from "./types";

function repository(source: "huggingface" | "modelscope" = "huggingface"): HuggingFaceRepoDetails {
  return {
    source, repoId: "author/model", author: "author", downloads: 0, likes: 0,
    lastModified: null, pipelineTag: null, tags: [], visionCapable: false, readme: null,
    files: ["model.gguf", "MTP/assistant.gguf", "mmproj.gguf"].map((filename) => ({
      filename, sizeBytes: 100, quantization: null, isMmproj: filename === "mmproj.gguf", downloaded: false,
    })),
  };
}

describe("download availability", () => {
  for (const source of ["huggingface", "modelscope"] as const) {
    it(`updates only the completed file for ${source}`, () => {
      const repo = repository(source);
      const updated = markDownloadedFile(repo, { source, repoId: repo.repoId, filename: "MTP/assistant.gguf" });
      expect(updated?.files.map((file) => file.downloaded)).toEqual([false, true, false]);
      expect(repo.files.every((file) => !file.downloaded)).toBe(true);
    });
  }

  it("does not apply completion to another provider or repository", () => {
    const repo = repository();
    expect(markDownloadedFile(repo, { source: "modelscope", repoId: repo.repoId, filename: "model.gguf" })).toBe(repo);
    expect(markDownloadedFile(repo, { source: repo.source, repoId: "other/model", filename: "model.gguf" })).toBe(repo);
    expect(markDownloadedFile(null, { source: repo.source, repoId: repo.repoId, filename: "model.gguf" })).toBeNull();
  });

  it("allows a freshly fetched missing file to become downloaded again", () => {
    const completion = { source: "huggingface" as const, repoId: "author/model", filename: "model.gguf" };
    const downloaded = markDownloadedFile(repository(), completion);
    expect(downloaded?.files[0].downloaded).toBe(true);
    const refreshedAfterDeletion = repository();
    expect(refreshedAfterDeletion.files[0].downloaded).toBe(false);
    expect(markDownloadedFile(refreshedAfterDeletion, completion)?.files[0].downloaded).toBe(true);
  });
});
