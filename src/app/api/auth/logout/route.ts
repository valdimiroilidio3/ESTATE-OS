import { NextResponse } from "next/server";
import { destroyCurrentSession, clearSessionCookieName, sessionCookieOptions } from "@/server/auth";
import { errorResponse } from "@/server/http";

export const runtime = "nodejs";

export async function POST() {
  try {
    await destroyCurrentSession();
    const res = NextResponse.json({ ok: true });
    // Same attributes as the session cookie, expired — otherwise browsers may
    // keep the original (e.g. a SameSite=None; Secure cookie) alive.
    res.cookies.set(clearSessionCookieName(), "", { ...sessionCookieOptions, maxAge: 0 });
    return res;
  } catch (error) {
    return errorResponse(error);
  }
}
