import { expect, it, vi } from "vitest";
import { createServerRefreshQueue } from "./serverRefreshQueue";

function fixture() {
  const reads: Array<{ resolve: (value: string) => void; reject: (error: unknown) => void }> = [];
  const read = vi.fn(() => new Promise<string>((resolve, reject) => reads.push({ resolve, reject })));
  const apply = vi.fn();
  const reportError = vi.fn();
  return { reads, read, apply, reportError, queue: createServerRefreshQueue(read, apply, reportError) };
}

it("skips overlapping polls and coalesces manual refreshes behind one read", async () => {
  const { reads, read, apply, queue } = fixture();
  const poll = queue.refresh(true);
  await Promise.resolve();
  expect(read).toHaveBeenCalledTimes(1);
  expect(queue.refresh(true)).toBe(poll);
  const manual = queue.refresh();
  expect(queue.refresh()).toBe(manual);
  reads[0].resolve("obsolete worker");
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(apply).not.toHaveBeenCalled();
  reads[1].resolve("latest workers");
  await manual;
  expect(apply.mock.calls).toEqual([["latest workers"]]);
  expect(read).toHaveBeenCalledTimes(2);
});

it("discards a sample invalidated by a server event or confirmed stop", async () => {
  const { reads, apply, queue } = fixture();
  const first = queue.refresh(true);
  await Promise.resolve();
  queue.invalidate();
  reads[0].resolve("stale ready worker");
  await first;
  expect(apply).not.toHaveBeenCalled();
  const next = queue.refresh(true);
  await Promise.resolve();
  reads[1].resolve("no running workers");
  await next;
  expect(apply.mock.calls).toEqual([["no running workers"]]);
});

it("ignores obsolete errors and reports failures from the latest read", async () => {
  const { reads, reportError, queue } = fixture();
  const first = queue.refresh(true);
  await Promise.resolve();
  const next = queue.refresh();
  reads[0].reject("old failure");
  await vi.waitFor(() => expect(reads).toHaveLength(2));
  reads[1].reject("current failure");
  await Promise.all([first, next]);
  expect(reportError.mock.calls).toEqual([["current failure"]]);
});
