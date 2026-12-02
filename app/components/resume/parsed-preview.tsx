import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import type { ParsedResumeData } from "@/components/shared/types";

export function ParsedPreview({ data }: { data: ParsedResumeData }) {
  return (
    <div className="flex flex-col gap-5 text-sm">
      <div>
        <p className="font-heading text-base font-semibold">{data.fullName ?? "Unnamed candidate"}</p>
        <p className="text-muted-foreground">
          {[data.email, data.phone, data.location].filter(Boolean).join(" · ") || "No contact details parsed"}
        </p>
      </div>

      {data.summary ? (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground uppercase tracking-wide">Summary</p>
          <p className="text-foreground/90">{data.summary}</p>
        </div>
      ) : null}

      {data.skills && data.skills.length > 0 ? (
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">Skills</p>
          <div className="flex flex-wrap gap-1.5">
            {data.skills.map((skill) => (
              <Badge key={skill} variant="secondary">
                {skill}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

      {data.experience && data.experience.length > 0 ? (
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">Experience</p>
          <div className="flex flex-col gap-3">
            {data.experience.map((exp, i) => (
              <div key={i}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-medium">
                    {exp.title} {exp.company ? <span className="text-muted-foreground">· {exp.company}</span> : null}
                  </p>
                  {exp.duration ? <span className="shrink-0 text-xs text-muted-foreground">{exp.duration}</span> : null}
                </div>
                {exp.bullets && exp.bullets.length > 0 ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-foreground/80">
                    {exp.bullets.map((b, j) => (
                      <li key={j}>{b}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {data.education && data.education.length > 0 ? (
        <>
          <Separator />
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">Education</p>
            <div className="flex flex-col gap-1">
              {data.education.map((edu, i) => (
                <div key={i} className="flex items-baseline justify-between gap-2">
                  <p>
                    {edu.degree} {edu.school ? <span className="text-muted-foreground">· {edu.school}</span> : null}
                  </p>
                  {edu.year ? <span className="text-xs text-muted-foreground">{edu.year}</span> : null}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
