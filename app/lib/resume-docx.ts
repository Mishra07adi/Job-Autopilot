// lib/resume-docx.ts
// Generates a real .docx file from tailored resume plain text using the `docx` package.
// Input is plain text (either tailoredText or formatResumePlainText(parsedData)) —
// we render it with simple heuristics: ALL-CAPS lines followed by a dashed underline
// become headings, "- " lines become sub-items, "  * " lines become indented bullets.

import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";

function isUnderlineRule(line: string): boolean {
  return /^-+$/.test(line.trim()) && line.trim().length > 0;
}

function isHeadingCandidate(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length > 0 && trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed);
}

/** Converts resume plain text (as produced by lib/resume-format.ts) into a .docx Buffer. */
export async function renderResumeDocx(plainText: string, title = "Resume"): Promise<Buffer> {
  const rawLines = plainText.split("\n");
  const paragraphs: Paragraph[] = [
    new Paragraph({
      text: title,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
    }),
  ];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const nextLine = rawLines[i + 1];

    if (line.trim() === "") {
      paragraphs.push(new Paragraph({ text: "" }));
      continue;
    }

    if (isHeadingCandidate(line) && nextLine !== undefined && isUnderlineRule(nextLine)) {
      paragraphs.push(
        new Paragraph({
          text: line.trim(),
          heading: HeadingLevel.HEADING_1,
        })
      );
      i++; // skip the underline rule line
      continue;
    }

    const trimmed = line.trim();
    if (trimmed.startsWith("* ")) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun(trimmed.slice(2))],
          bullet: { level: 1 },
        })
      );
    } else if (trimmed.startsWith("- ")) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun(trimmed.slice(2))],
          bullet: { level: 0 },
        })
      );
    } else {
      paragraphs.push(new Paragraph({ children: [new TextRun(trimmed)] }));
    }
  }

  const doc = new Document({
    sections: [{ properties: {}, children: paragraphs }],
  });

  return Packer.toBuffer(doc);
}
