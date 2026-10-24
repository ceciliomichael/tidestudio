import type { DownloadedModel, HuggingFaceRepoDetails } from "./types";

export function markDownloadedFile(
  repo: HuggingFaceRepoDetails | null,
  downloaded: Pick<DownloadedModel, "source" | "repoId" | "filename">,
): HuggingFaceRepoDetails | null {
  if (!repo || repo.source !== downloaded.source || repo.repoId !== downloaded.repoId) {
    return repo;
  }
  return {
    ...repo,
    files: repo.files.map((file) =>
      file.filename === downloaded.filename ? { ...file, downloaded: true } : file,
    ),
  };
}
