"use client";

import { useCallback, useRef, useState } from "react";
import { FileUpIcon, Loader2Icon, UploadCloudIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const ACCEPTED = [".pdf", ".doc", ".docx"];

export function UploadDropzone({
  onUpload,
  uploading,
}: {
  onUpload: (file: File) => void;
  uploading: boolean;
}) {
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (file) onUpload(file);
    },
    [onUpload]
  );

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-10 text-center transition-colors",
        dragActive ? "border-primary bg-primary/5" : "border-border bg-muted/30",
        uploading && "pointer-events-none opacity-70"
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        handleFiles(e.dataTransfer.files);
      }}
    >
      <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
        {uploading ? <Loader2Icon className="size-5 animate-spin" /> : <UploadCloudIcon className="size-5" />}
      </div>
      <div>
        <p className="text-sm font-medium text-foreground">
          {uploading ? "Uploading…" : "Drag and drop your resume here"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">PDF, DOC, or DOCX up to 10MB</p>
      </div>
      <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => inputRef.current?.click()}>
        <FileUpIcon className="size-3.5" />
        Browse files
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED.join(",")}
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
    </div>
  );
}
