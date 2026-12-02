"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { BriefcaseIcon, ExternalLinkIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, EmptyState } from "@/components/shared/async-state";
import { JobStatusBadge, SourceBadge } from "@/components/shared/status-badge";
import { RelevanceBar } from "@/components/jobs/relevance-bar";
import { apiGet, apiMutate } from "@/components/shared/api";
import { useAsyncData } from "@/components/shared/use-async-data";
import type { AutomationTask, Job, JobStatus } from "@/components/shared/types";

async function fetchJobs(): Promise<Job[]> {
  const result = await apiGet<Job[] | { jobs: Job[] }>("/api/jobs");
  if (!result.ok) throw new Error(result.error);
  return Array.isArray(result.data) ? result.data : result.data.jobs ?? [];
}

const STATUS_FILTERS: Array<JobStatus | "all"> = ["all", "matched", "applied", "skipped", "failed"];
const SOURCE_FILTERS = ["all", "remoteok", "google_jobs", "linkedin_jobs", "linkedin_post", "naukri"];

export default function JobsPage() {
  const { state, refresh } = useAsyncData(fetchJobs);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"relevance" | "recent">("relevance");
  const [searching, setSearching] = useState(false);

  const handleSearchNow = useCallback(async () => {
    setSearching(true);
    const result = await apiMutate<AutomationTask>("/api/automation/tasks", "POST", {
      type: "search_safe",
    });
    if (result.ok) {
      toast.success("Job search queued — the worker will pick it up shortly.");
    } else {
      toast.error(result.error);
    }
    setSearching(false);
  }, []);

  const jobs = useMemo(() => (state.status === "ready" ? state.data : []), [state]);

  const filtered = useMemo(() => {
    let list = jobs;
    if (statusFilter !== "all") list = list.filter((j) => j.status === statusFilter);
    if (sourceFilter !== "all") list = list.filter((j) => j.source === sourceFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (j) => j.title.toLowerCase().includes(q) || j.company.toLowerCase().includes(q)
      );
    }
    return [...list].sort((a, b) =>
      sortBy === "relevance"
        ? b.relevanceScore - a.relevanceScore
        : new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [jobs, statusFilter, sourceFilter, search, sortBy]);

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Jobs"
        description="Matched automatically from RemoteOK, Google Jobs, LinkedIn, and Naukri."
        actions={
          <Button size="sm" onClick={handleSearchNow} disabled={searching}>
            <SearchIcon className="size-4" />
            {searching ? "Queuing…" : "Search now"}
          </Button>
        }
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Input
            placeholder="Search title or company…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-56"
          />
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v ?? "all")}>
            <SelectTrigger className="w-36">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s === "all" ? "All statuses" : s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v ?? "all")}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Source" />
            </SelectTrigger>
            <SelectContent>
              {SOURCE_FILTERS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s === "all" ? "All sources" : s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sortBy} onValueChange={(v) => setSortBy(v as "relevance" | "recent")}>
            <SelectTrigger className="w-44">
              <SelectValue placeholder="Sort" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="relevance">Sort: relevance</SelectItem>
              <SelectItem value="recent">Sort: most recent</SelectItem>
            </SelectContent>
          </Select>
          <span className="ml-auto text-xs text-muted-foreground">
            {filtered.length} of {jobs.length} jobs
          </span>
        </CardContent>
      </Card>

      {state.status === "loading" && (
        <Card>
          <CardContent className="flex flex-col gap-3 py-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </CardContent>
        </Card>
      )}

      {state.status === "error" && <ErrorState message={state.error} onRetry={refresh} />}

      {state.status === "ready" && filtered.length === 0 && (
        <EmptyState
          icon={<BriefcaseIcon />}
          title={jobs.length === 0 ? "No jobs matched yet" : "No jobs match these filters"}
          description={
            jobs.length === 0
              ? "Upload a resume, then trigger a search to find matches."
              : "Try clearing filters or searching again."
          }
          action={
            jobs.length === 0 ? (
              <Button size="sm" variant="outline" onClick={handleSearchNow} disabled={searching}>
                <SearchIcon className="size-3.5" />
                Search now
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setStatusFilter("all");
                  setSourceFilter("all");
                  setSearch("");
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      )}

      {state.status === "ready" && filtered.length > 0 && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Job</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Relevance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Link</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((job) => (
                <TableRow key={job.id}>
                  <TableCell className="whitespace-normal">
                    <p className="font-medium text-foreground">{job.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {job.company}
                      {job.location ? ` · ${job.location}` : ""}
                    </p>
                  </TableCell>
                  <TableCell>
                    <SourceBadge source={job.source} />
                  </TableCell>
                  <TableCell>
                    <RelevanceBar score={job.relevanceScore} />
                  </TableCell>
                  <TableCell>
                    <JobStatusBadge status={job.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      render={<Link href={job.url} target="_blank" rel="noreferrer" />}
                      nativeButton={false}
                    >
                      <ExternalLinkIcon className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
