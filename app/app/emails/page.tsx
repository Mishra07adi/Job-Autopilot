"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { MailIcon, SendIcon, UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, EmptyState } from "@/components/shared/async-state";
import { ColdEmailStatusBadge } from "@/components/shared/status-badge";
import { apiGet, apiMutate } from "@/components/shared/api";
import { useAsyncData } from "@/components/shared/use-async-data";
import type { ColdEmail, HRContact } from "@/components/shared/types";

interface EmailsData {
  contacts: HRContact[];
  emails: ColdEmail[];
}

async function fetchData(): Promise<EmailsData> {
  const [contactsRes, emailsRes] = await Promise.all([
    apiGet<HRContact[] | { contacts: HRContact[] }>("/api/contacts"),
    apiGet<ColdEmail[] | { emails: ColdEmail[] }>("/api/emails"),
  ]);

  if (!contactsRes.ok && !emailsRes.ok) {
    throw new Error(contactsRes.error);
  }

  const contacts = contactsRes.ok
    ? Array.isArray(contactsRes.data)
      ? contactsRes.data
      : contactsRes.data.contacts ?? []
    : [];
  const emails = emailsRes.ok
    ? Array.isArray(emailsRes.data)
      ? emailsRes.data
      : emailsRes.data.emails ?? []
    : [];

  return { contacts, emails };
}

export default function EmailsPage() {
  const { state, refresh } = useAsyncData(fetchData);
  const [sendingId, setSendingId] = useState<number | null>(null);

  const handleSend = useCallback(
    async (email: ColdEmail) => {
      setSendingId(email.id);
      const result = await apiMutate(`/api/emails/${email.id}/send`, "POST");
      if (result.ok) {
        toast.success(`Sent to ${email.contact?.email ?? "contact"}`);
        refresh();
      } else {
        toast.error(result.error);
      }
      setSendingId(null);
    },
    [refresh]
  );

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Emails"
        description="HR contacts discovered on LinkedIn posts, and the cold emails drafted for them."
      />

      {state.status === "loading" && (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      )}

      {state.status === "error" && <ErrorState message={state.error} onRetry={refresh} />}

      {state.status === "ready" && (
        <Tabs defaultValue="drafts">
          <TabsList>
            <TabsTrigger value="drafts">Cold emails ({state.data.emails.length})</TabsTrigger>
            <TabsTrigger value="contacts">HR contacts ({state.data.contacts.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="drafts" className="mt-4">
            {state.data.emails.length === 0 ? (
              <EmptyState
                icon={<MailIcon />}
                title="No cold emails drafted yet"
                description="Drafts appear once the worker scans LinkedIn posts and finds HR contacts for matched jobs."
              />
            ) : (
              <div className="flex flex-col gap-3">
                {[...state.data.emails]
                  .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                  .map((email) => (
                    <Card key={email.id}>
                      <CardHeader className="flex flex-row items-start justify-between space-y-0">
                        <div>
                          <CardTitle className="text-sm">{email.subject}</CardTitle>
                          <CardDescription>
                            To {email.contact?.name ?? email.contact?.email ?? "unknown contact"}
                            {email.job ? ` · ${email.job.title} at ${email.job.company}` : ""}
                          </CardDescription>
                        </div>
                        <ColdEmailStatusBadge status={email.status} />
                      </CardHeader>
                      <CardContent className="flex flex-col gap-3">
                        <p className="line-clamp-3 text-sm whitespace-pre-line text-muted-foreground">{email.body}</p>
                        <Separator />
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-muted-foreground">
                            {email.status === "sent" && email.sentAt
                              ? `Sent ${new Date(email.sentAt).toLocaleString()}`
                              : `Drafted ${new Date(email.createdAt).toLocaleString()}`}
                          </span>
                          <Button
                            size="sm"
                            disabled={email.status === "sent" || sendingId === email.id}
                            onClick={() => handleSend(email)}
                          >
                            <SendIcon className="size-3.5" />
                            {email.status === "sent"
                              ? "Sent"
                              : sendingId === email.id
                                ? "Sending…"
                                : "Send now"}
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="contacts" className="mt-4">
            {state.data.contacts.length === 0 ? (
              <EmptyState
                icon={<UsersIcon />}
                title="No HR contacts found yet"
                description="The worker extracts these from LinkedIn job posts and company pages."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {state.data.contacts.map((contact) => (
                  <Card key={contact.id}>
                    <CardContent className="flex flex-col gap-1.5">
                      <p className="font-medium">{contact.name ?? "Unknown name"}</p>
                      <p className="text-sm text-muted-foreground">{contact.email}</p>
                      {contact.role ? <p className="text-xs text-muted-foreground">{contact.role}</p> : null}
                      <div className="mt-1 flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px] font-normal normal-case">
                          {contact.source.replace(/_/g, " ")}
                        </Badge>
                        <Badge variant="outline" className="text-[10px] font-normal">
                          {contact.confidence}% confidence
                        </Badge>
                      </div>
                      {contact.job ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          For {contact.job.title} at {contact.job.company}
                        </p>
                      ) : null}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
