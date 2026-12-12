import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useContextManager } from "./useContextManager";
import { apiFetch } from "../../config";
import { fetchRagStats, ingestContextPath, searchContext, uploadContextFile } from "../../lib/api/promptc";

vi.mock("../../config", async () => {
    const actual = await vi.importActual<typeof import("../../config")>("../../config");
    return {
        ...actual,
        apiFetch: vi.fn(),
    };
});

vi.mock("../../lib/api/promptc", async () => {
    const actual = await vi.importActual<typeof import("../../lib/api/promptc")>("../../lib/api/promptc");
    return {
        ...actual,
        fetchRagStats: vi.fn(),
        ingestContextPath: vi.fn(),
        searchContext: vi.fn(),
        uploadContextFile: vi.fn(),
    };
});

const apiFetchMock = vi.mocked(apiFetch);
const fetchRagStatsMock = vi.mocked(fetchRagStats);
const ingestContextPathMock = vi.mocked(ingestContextPath);
const searchContextMock = vi.mocked(searchContext);
const uploadContextFileMock = vi.mocked(uploadContextFile);

describe("useContextManager", () => {
    beforeEach(() => {
        apiFetchMock.mockReset();
        fetchRagStatsMock.mockReset();
        ingestContextPathMock.mockReset();
        searchContextMock.mockReset();
        uploadContextFileMock.mockReset();

        apiFetchMock.mockResolvedValue({ ok: true } as Response);
        fetchRagStatsMock.mockResolvedValue({ docs: 0, chunks: 0, total_bytes: 0 });
    });

    it("cancels initialization and skips the index after unmount", async () => {
        let resolveHealth!: (response: Response) => void;
        apiFetchMock.mockReturnValueOnce(
            new Promise<Response>((resolve) => {
                resolveHealth = resolve;
            }),
        );
        const { unmount } = renderHook(() => useContextManager());
        const signal = apiFetchMock.mock.calls[0][1]?.signal;
        unmount();
        expect(signal?.aborted).toBe(true);
        await act(async () => resolveHealth({ ok: true } as Response));
        expect(fetchRagStatsMock).not.toHaveBeenCalled();
    });

    it("clears a stale error status after a successful search", async () => {
        searchContextMock.mockResolvedValue([
            {
                path: "src/compiler.ts",
                snippet: "Compile request flow",
                score: 0.91,
            },
        ]);

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true);
        });

        act(() => {
            result.current.setStatus("Search failed: timeout");
            result.current.setQuery(" compiler ");
        });

        await act(async () => {
            await result.current.runSearch();
        });

        await waitFor(() => {
            expect(result.current.results).toHaveLength(1);
        });

        expect(result.current.status).toBe("");
        expect(searchContextMock).toHaveBeenCalledWith({ query: "compiler", limit: 5 });
    });

    it("surfaces a stats warning when health succeeds but stats loading fails", async () => {
        fetchRagStatsMock.mockRejectedValueOnce(new Error("stats offline"));

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true);
        });

        await waitFor(() => {
            expect(result.current.status).toBe("Stats unavailable: stats offline");
        });
    });

    it("skips searches for whitespace-only queries", async () => {
        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true);
        });

        act(() => {
            result.current.setQuery("   ");
        });

        await act(async () => {
            await result.current.runSearch();
        });

        expect(searchContextMock).not.toHaveBeenCalled();
        expect(result.current.searching).toBe(false);
    });

    it("tracks upload progress and refreshes stats after successful uploads", async () => {
        const file = new File(["hello world"], "notes.md", { type: "text/markdown" });

        let resolveUpload!: (value: {
            ingested_docs: number;
            total_chunks: number;
            elapsed_ms: number;
            filename: string;
            success: boolean;
            num_chunks: number;
            message: string;
        }) => void;

        uploadContextFileMock.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveUpload = resolve;
                }),
        );

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true);
        });

        fetchRagStatsMock.mockClear();

        let uploadPromise!: Promise<void>;
        act(() => {
            uploadPromise = result.current.uploadFiles([file]);
        });

        await waitFor(() => {
            expect(result.current.uploadProgress).toMatchObject({
                completed: 0,
                currentFile: "notes.md",
                total: 1,
            });
        });

        resolveUpload({
            ingested_docs: 1,
            total_chunks: 3,
            elapsed_ms: 12,
            filename: "notes.md",
            success: true,
            num_chunks: 3,
            message: "Indexed notes.md into the RAG index.",
        });

        await act(async () => {
            await uploadPromise;
        });

        await waitFor(() => {
            expect(result.current.uploadProgress).toBeNull();
        });

        expect(result.current.status).toBe("Indexed 1/1 files (3 chunks)");
        expect(fetchRagStatsMock).toHaveBeenCalledTimes(1);
    });

    it("shows a friendly error and skips the request for an empty file", async () => {
        const emptyFile = new File([], "empty.txt", { type: "text/plain" });

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true);
        });

        fetchRagStatsMock.mockClear();

        await act(async () => {
            await result.current.uploadFiles([emptyFile]);
        });

        // No request is sent for an empty file.
        expect(uploadContextFileMock).not.toHaveBeenCalled();
        // Friendly, actionable copy — not a raw "API Error: 422".
        expect(result.current.status).toContain("This file is empty. Please upload a file with content.");
        expect(result.current.status).not.toContain("422");
        // Progress is not stuck and stats are not refreshed after a failed empty upload.
        expect(result.current.ingesting).toBe(false);
        expect(result.current.uploadProgress).toBeNull();
        expect(fetchRagStatsMock).not.toHaveBeenCalled();
    });

    it("uploads valid files and skips empty ones in a mixed selection", async () => {
        const emptyFile = new File([], "empty.txt", { type: "text/plain" });
        const validFile = new File(["hello world"], "notes.md", { type: "text/markdown" });

        uploadContextFileMock.mockResolvedValueOnce({
            ingested_docs: 1,
            total_chunks: 2,
            elapsed_ms: 5,
            filename: "notes.md",
            success: true,
            num_chunks: 2,
            message: "Indexed notes.md into the RAG index.",
        });

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true);
        });

        fetchRagStatsMock.mockClear();

        await act(async () => {
            await result.current.uploadFiles([emptyFile, validFile]);
        });

        // Only the valid file is uploaded; the empty one is skipped.
        expect(uploadContextFileMock).toHaveBeenCalledTimes(1);
        expect(uploadContextFileMock).toHaveBeenCalledWith({
            filename: "notes.md",
            relative_path: "notes.md",
            content: "hello world",
        });
        expect(result.current.status).toBe("Indexed 1/1 files (2 chunks) — skipped 1 empty file(s)");
        expect(fetchRagStatsMock).toHaveBeenCalledTimes(1);
    });

    it("resets the indexed path after a successful manual ingest", async () => {
        ingestContextPathMock.mockResolvedValueOnce({
            ingested_docs: 2,
            total_chunks: 7,
            elapsed_ms: 15,
        });

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true);
        });

        fetchRagStatsMock.mockClear();

        act(() => {
            result.current.setFilePath("docs/architecture");
        });

        await act(async () => {
            await result.current.ingestPath("docs/architecture");
        });

        expect(ingestContextPathMock).toHaveBeenCalledWith({ paths: ["docs/architecture"] });
        expect(result.current.filePath).toBe("");
        expect(result.current.status).toBe("Indexed 2 files (7 chunks)");
        expect(result.current.contextAttached).toBe(true);
        expect(result.current.contextSource).toBe("session");
        expect(fetchRagStatsMock).toHaveBeenCalledTimes(1);
    });

    it("does not auto-attach persisted library docs on load", async () => {
        fetchRagStatsMock.mockResolvedValue({ docs: 2858, chunks: 6899, total_bytes: 1_000_000 });

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.indexStats?.docs).toBe(2858);
        });

        expect(result.current.contextAttached).toBe(false);
        expect(result.current.contextSource).toBe("none");
    });

    it("attaches and detaches session scope without wiping the library", async () => {
        fetchRagStatsMock.mockResolvedValue({ docs: 4, chunks: 20, total_bytes: 2048 });

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.indexStats?.docs).toBe(4);
        });

        act(() => {
            result.current.attachContext("library");
        });

        expect(result.current.contextAttached).toBe(true);
        expect(result.current.contextSource).toBe("library");

        act(() => {
            result.current.detachContext();
        });

        expect(result.current.contextAttached).toBe(false);
        expect(result.current.contextSource).toBe("none");
        expect(result.current.indexStats?.docs).toBe(4);
        expect(result.current.status).toContain("Detached library context");
    });

    it("attaches session scope after a successful upload", async () => {
        const file = new File(["hello world"], "notes.md", { type: "text/markdown" });

        uploadContextFileMock.mockResolvedValueOnce({
            ingested_docs: 1,
            total_chunks: 2,
            elapsed_ms: 5,
            filename: "notes.md",
            success: true,
            num_chunks: 2,
            message: "Indexed notes.md into the RAG index.",
        });

        const { result } = renderHook(() => useContextManager());

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true);
        });

        expect(result.current.contextAttached).toBe(false);

        await act(async () => {
            await result.current.uploadFiles([file]);
        });

        expect(result.current.contextAttached).toBe(true);
        expect(result.current.contextSource).toBe("session");
    });
});
