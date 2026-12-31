import { NextResponse } from "next/server";
import {
  createSession,
  demoEntryAvailable,
  DEMO_ENTRY_EMAIL,
  sessionCookieOptions,
} from "@/server/auth";
import { one, type Row } from "@/server/db";
import { ApiError, clientIp, enforceRateLimit, errorResponse } from "@/server/http";
import { logAudit, logSecurityEvent } from "@/server/audit";

export const runtime = "nodejs";

/**
 * Passwordless one-click entry into the seeded demo organisation.
 *
 * Guarded three ways: the operator must set ENABLE_DEMO_ENTRY=1, the target
 * organisation must carry `settings.demo = true` (real organisations created
 * via /signup never do), and the endpoint is rate-limited and audit-logged.
 * With the flag off — the production default — this route answers 403.
 */
export async function POST(req: Request) {
  try {
    enforceRateLimit(req, "demo-entry", 10, 5 * 60_000);
    if (!(await demoEntryAvailable())) {
      throw new ApiError(
        "A entrada de demonstração não está activa nesta instância.",
        403,
        "demo_entry_disabled",
      );
    }
    const row = await one<Row>(
      `SELECT p.id AS profile_id, m.org_id
       FROM profiles p
       JOIN organization_members m ON m.profile_id = p.id
       WHERE lower(p.email) = lower(?) LIMIT 1`,
      [DEMO_ENTRY_EMAIL],
    );
    if (!row) {
      throw new ApiError(
        "A entrada de demonstração não está activa nesta instância.",
        403,
        "demo_entry_disabled",
      );
    }
    const { token } = await createSession(row.profile_id as string, row.org_id as string);
    await logAudit({
      orgId: row.org_id as string,
      actorId: row.profile_id as string,
      action: "auth.demo_entry",
      entity: "session",
    });
    await logSecurityEvent({
      orgId: row.org_id as string,
      actorId: row.profile_id as string,
      action: "auth.demo_entry",
      outcome: "allowed",
      route: "/api/auth/demo-entry",
      ip: clientIp(req),
    });
    const res = NextResponse.json({ ok: true, redirect: "/app" });
    res.cookies.set("estate_session", token, sessionCookieOptions);
    return res;
  } catch (error) {
    return errorResponse(error);
  }
}
