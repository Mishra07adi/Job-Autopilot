-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ColdEmail" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "jobId" INTEGER NOT NULL,
    "contactId" INTEGER,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "sentAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ColdEmail_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ColdEmail_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "HRContact" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ColdEmail" ("body", "contactId", "createdAt", "id", "jobId", "sentAt", "status", "subject") SELECT "body", "contactId", "createdAt", "id", "jobId", "sentAt", "status", "subject" FROM "ColdEmail";
DROP TABLE "ColdEmail";
ALTER TABLE "new_ColdEmail" RENAME TO "ColdEmail";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
