// Public online-test API (no login). Correct answers are only ever returned after a submission, and only with the attempt's secret token.
import { HttpError, clientIp, rateLimit, readJson, send, wrap } from "./_lib/http.js";
import { historyFor, marksheetPdf, publishedTests, resultFor, resumeAttempt, saveEnquiry, startAttempt, submitAttempt, validateStudent } from "./_lib/exam.js";
import { logActivity } from "./_lib/activity.js";

export default wrap(async (req, res) => {
  const action = new URL(req.url, "http://x").searchParams.get("action") || "";
  const ip = clientIp(req);
  if (action === "tests") {
    if (req.method !== "GET") throw new HttpError(405, "Method not allowed.");
    if (!rateLimit(`exam-list:${ip}`, 60, 60e3)) throw new HttpError(429, "Too many requests.");
    return send(res, 200, { tests: await publishedTests() }, { "Cache-Control": "public, max-age=30" });
  }
  if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
  const b = await readJson(req, 64 * 1024);
  if (action === "start") {
    if (!rateLimit(`exam-start:${ip}`, 12, 3600e3)) throw new HttpError(429, "Too many tests started. Please try again later.");
    return send(res, 200, await startAttempt(String(b.testId), validateStudent(b)));
  }
  if (!rateLimit(`exam:${ip}`, 90, 60e3)) throw new HttpError(429, "Too many requests. Please slow down.");
  if (action === "resume") return send(res, 200, await resumeAttempt(b.testId, b.attemptId, b.token));
  if (action === "submit") return send(res, 200, await submitAttempt(b.testId, b.attemptId, b.token, b.answers));
  if (action === "result") return send(res, 200, await resultFor(b.testId, b.attemptId, b.token));
  if (action === "history") return send(res, 200, { history: await historyFor(b.items) });
  if (action === "marksheet") {
    const pdf = marksheetPdf(await resultFor(b.testId, b.attemptId, b.token));
    res.setHeader("Content-Disposition", 'attachment; filename="DISE-marksheet.pdf"'); res.setHeader("Content-Type", "application/pdf"); res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Content-Type-Options", "nosniff");
    res.statusCode = 200; return res.end(pdf);
  }
  if (action === "enquiry") {
    if (b.website) return send(res, 200, { ok: true }); // honeypot field: bots fill it, people never see it
    if (!rateLimit(`enquiry:${ip}`, 5, 3600e3)) throw new HttpError(429, "Too many enquiries. Please call or WhatsApp us.");
    const id = await saveEnquiry(b); await logActivity({ actor: "website", action: "enquiry", summary: "New admission enquiry", meta: { id } });
    return send(res, 200, { ok: true });
  }
  throw new HttpError(404, "Unknown action.");
});
