"use client";

import { useCallback, useState } from "react";
import { DownloadIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, EmptyState } from "@/components/shared/async-state";
import { ResumeStatusBadge } from "@/components/shared/status-badge";
import { UploadDropzone } from "@/components/resume/upload-dropzone";
import { ParsedPreview } from "@/components/resume/parsed-preview";
import { AtsScore } from "@/components/resume/ats-score";
import { SuggestionsList } from "@/components/resume/suggestions-list";
import { apiGet, apiMutate } from "@/components/shared/api";
import { useAsyncData } from "@/components/shared/use-async-data";
import type { AiSuggestion, ParsedResumeData, Resume } from "@/components/shared/types";

function parseJsonSafely<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function fetchLatestResume(): Promise<Resume | null> {
  const result = await apiGet<Resume[] | { resumes: Resume[] }>("/api/resumes");
  if (!result.ok) throw new Error(result.error);
  const resumes = Array.isArray(result.data) ? result.data : result.data.resumes ?? [];
  if (resumes.length === 0) return null;
  return [...resumes].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];
}

export default function ResumePage() {
  const { state, refresh } = useAsyncData(fetchLatestResume);
  const [uploading, setUploading] = useState(false);
  const [tailoring, setTailoring] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [tab, setTab] = useState("upload");

  const handleUpload = useCallback(
    async (file: File) => {
      setUploading(true);
      const formData = new FormData();
      formData.append("file", file);
      try {
        const res = await fetch("/api/resumes", { method: "POST", body: formData });
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.error ?? `Upload failed (${res.status})`);
        }
        toast.success("Resume uploaded — parsing started.");
        refresh();
        setTab("preview");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Upload failed");
      } finally {
        setUploading(false);
      }
    },
    [refresh]
  );

  // There's no persistent "accepted but not yet tailored" state on the server —
  // acceptedSuggestionIds is always passed directly to /tailor. Accepting one
  // suggestion individually just tailors that one section immediately; "Accept
  // all & tailor" (below) does the same with every suggestion's id at once.
  const handleAccept = useCallback(
    async (suggestion: AiSuggestion, resumeId: number) => {
      const id = suggestion.id ?? suggestion.title;
      setAcceptingId(id);
      const result = await apiMutate(`/api/resumes/${resumeId}/tailor`, "POST", {
        acceptedSuggestionIds: [suggestion.id],
      });
      if (result.ok) {
        toast.success("Suggestion applied to tailored draft.");
        refresh();
      } else {
        toast.error(result.error);
      }
      setAcceptingId(null);
    },
    [refresh]
  );

  const handleTailor = useCallback(
    async (resumeId: number, suggestions: AiSuggestion[]) => {
      setTailoring(true);
      const result = await apiMutate(`/api/resumes/${resumeId}/tailor`, "POST", {
        acceptedSuggestionIds: suggestions.map((s) => s.id),
      });
      if (result.ok) {
        toast.success("Tailored resume generated.");
        refresh();
      } else {
        toast.error(result.error);
      }
      setTailoring(false);
    },
    [refresh]
  );

  const resume = state.status === "ready" ? state.data : null;

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Resume"
        description="Upload once. The AI reviews it, scores it against ATS criteria, and can tailor it per job."
      />

      <Tabs value={tab} onValueChange={setTab} className="flex-1">
        <TabsList>
          <TabsTrigger value="upload">Upload</TabsTrigger>
          <TabsTrigger value="preview" disabled={!resume}>
            Preview
          </TabsTrigger>
          <TabsTrigger value="review" disabled={!resume}>
            AI Review &amp; Tailor
          </TabsTrigger>
        </TabsList>

        <TabsContent value="upload" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Upload resume</CardTitle>
              <CardDescription>PDF or Word. Re-uploading replaces the active resume used for matching.</CardDescription>
            </CardHeader>
            <CardContent>
              <UploadDropzone onUpload={handleUpload} uploading={uploading} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="preview" className="mt-4">
          {state.status === "loading" && <PreviewSkeleton />}
          {state.status === "error" && <ErrorState message={state.error} onRetry={refresh} />}
          {state.status === "ready" && !resume && (
            <EmptyState title="No resume uploaded yet" description="Switch to the Upload tab to add one." />
          )}
          {resume && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>{resume.fileName}</CardTitle>
                  <CardDescription>
                    Uploaded {new Date(resume.createdAt).toLocaleDateString()}
                  </CardDescription>
                </div>
                <ResumeStatusBadge status={resume.status} />
              </CardHeader>
              <CardContent>
                <ParsedPreview data={parseJsonSafely<ParsedResumeData>(resume.parsedData, {})} />
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="review" className="mt-4 flex flex-col gap-4">
          {resume && (() => {
            const suggestions = parseJsonSafely<AiSuggestion[]>(resume.aiSuggestions, []);
            return (
              <>
                <Card>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4">
                    <AtsScore score={resume.atsScore} />
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        onClick={() => handleTailor(resume.id, suggestions)}
                        disabled={tailoring || suggestions.length === 0}
                      >
                        <SparklesIcon className="size-4" />
                        {tailoring ? "Tailoring…" : "Accept all & tailor"}
                      </Button>
                      <Button
                        disabled={!resume.tailoredText}
                        render={<a href={`/api/resumes/${resume.id}/download`} download />}
                        nativeButton={false}
                      >
                        <DownloadIcon className="size-4" />
                        Download tailored resume
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>AI suggestions</CardTitle>
                    <CardDescription>Grouped by priority. Accept individually or tailor everything at once.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {suggestions.length === 0 ? (
                      <EmptyState
                        icon={<SparklesIcon />}
                        title="No suggestions yet"
                        description="AI analysis may still be running, or hasn't been triggered for this resume."
                      />
                    ) : (
                      <SuggestionsList
                        suggestions={suggestions}
                        onAccept={(s) => handleAccept(s, resume.id)}
                        acceptingId={acceptingId}
                      />
                    )}
                  </CardContent>
                </Card>
              </>
            );
          })()}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function PreviewSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-3 w-32" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </CardContent>
    </Card>
  );
}
