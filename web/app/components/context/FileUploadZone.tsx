"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import type { UploadProgress } from "../../hooks/useContextManager";
import UploadProgressCard from "./UploadProgressCard";

type FileUploadZoneProps = {
    ingesting: boolean;
    uploadProgress: UploadProgress | null;
    onUploadFiles: (files: File[]) => Promise<void>;
};

export default function FileUploadZone({ ingesting, uploadProgress, onUploadFiles }: FileUploadZoneProps) {
    const msg = useMessages();
    const [isDragging, setIsDragging] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const directoryInputRef = useRef<HTMLInputElement>(null);

    const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) {
            await onUploadFiles(files);
        }
    };

    const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        await onUploadFiles(Array.from(files));
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const handleDirectorySelect = async (e: ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        await onUploadFiles(Array.from(files));
        if (directoryInputRef.current) directoryInputRef.current.value = "";
    };

    return (
        <div
            onDrop={handleDrop}
            onDragOver={(e: DragEvent<HTMLDivElement>) => {
                e.preventDefault();
                setIsDragging(true);
            }}
            onDragLeave={(e: DragEvent<HTMLDivElement>) => {
                e.preventDefault();
                setIsDragging(false);
            }}
            className={`
                relative flex flex-col items-center justify-center gap-1.5 p-3
                border-2 border-dashed rounded-xl
                transition-all duration-200
                ${isDragging ? "border-blue-500 bg-blue-500/10 scale-[1.02]" : "border-white/10 bg-white/[0.02]"}
                ${ingesting ? "pointer-events-none opacity-50" : ""}
            `}
        >
            <label htmlFor="file-upload" className="sr-only">
                {msg("Upload Files")}
            </label>
            <input
                id="file-upload"
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFileSelect}
                className="hidden"
            />
            <label htmlFor="directory-upload" className="sr-only">
                {msg("Upload Folder")}
            </label>
            <input
                id="directory-upload"
                ref={directoryInputRef}
                type="file"
                multiple
                // @ts-expect-error - webkitdirectory is not in standard types but supported by browsers
                webkitdirectory=""
                directory=""
                onChange={handleDirectorySelect}
                className="hidden"
            />

            {ingesting && uploadProgress ? (
                <UploadProgressCard uploadProgress={uploadProgress} />
            ) : (
                <>
                    <div
                        className={`text-sm font-semibold text-zinc-300 ${isDragging ? "scale-105" : ""} transition-transform`}
                    >
                        {msg("Add context")}
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="text-xs text-blue-400 font-medium hover:text-blue-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded px-1"
                            aria-label={msg("Upload Files")}
                        >
                            {msg("Upload Files")}
                        </button>
                        <span className="text-xs text-zinc-500">|</span>
                        <button
                            type="button"
                            onClick={() => directoryInputRef.current?.click()}
                            className="text-xs text-blue-400 font-medium hover:text-blue-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded px-1"
                            aria-label={msg("Upload Folder")}
                        >
                            {msg("Upload Folder")}
                        </button>
                    </div>
                    <div className="mt-0.5 text-[10px] text-zinc-600">
                        {msg("Drag and drop files or folders")}
                    </div>
                </>
            )}
        </div>
    );
}
