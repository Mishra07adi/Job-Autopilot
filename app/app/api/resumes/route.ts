// Compatibility alias: Dev-UI's resume page calls the plural `/api/resumes` for both
// listing and uploading. Dev-Core's real routes are singular: GET /api/resume (list)
// and POST /api/resume/upload (multipart upload). Re-exporting is safe here since both
// shapes match exactly what the plural alias needs (no param translation required).

export { GET } from "../resume/route";
export { POST } from "../resume/upload/route";
