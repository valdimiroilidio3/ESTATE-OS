import crypto from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { one, run, uid, now, type Row } from "./db";
import { hashToken, safeEqualHex } from "./security";
import type { Organization, Profile, Role, Session } from "@/lib/types";

const COOKIE = "estate_session";
const SESSION_DAYS = 30;
const SCRYPT_N = 16384;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64, { N: SCRYPT_N }).toString("hex");
  return `scrypt$${SCRYPT_N}$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, nStr, salt, hash] = stored.split("$");
    if (scheme !== "scrypt") return false;
    const derived = crypto.scryptSync(password, salt, 64, { N: Number(nStr) }).toString("hex");
    return safeEqualHex(derived, hash);
  } catch {
    return false;
  }
}

/**
 * A hash of a throwaway password. Verifying against it when the account does
 * not exist keeps failed logins roughly as slow as real ones, so response time
 * does not reveal which e-mail addresses are registered.
 */
const DUMMY_HASH = hashPassword(crypto.randomBytes(24).toString("hex"));

export async function createSession(profileId: string, orgId: string): Promise<{ token: string; expires: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  // A fresh token is issued on every login (no session fixation), and expired
  // rows for the same profile are dropped instead of accumulating forever.
  await run(`DELETE FROM sessions WHERE profile_id = ? AND expires_at < ?`, [profileId, now()]);
  await run(`INSERT INTO sessions (id, profile_id, org_id, expires_at) VALUES (?, ?, ?, ?)`, [
    hashToken(token),
    profileId,
    orgId,
    expires.toISOString(),
  ]);
  return { token, expires };
}

// SameSite=Lax is the default (and the right choice on the app's own domain).
// `SESSION_COOKIE_SAMESITE=none` exists only for HTTPS preview proxies that
// embed the app in a cross-site iframe: browsers refuse to store/send Lax
// cookies in that context, so the session appeared to "not enter" even though
// login succeeded server-side. None requires Secure, hence it is forced here.
const cookieSameSite: "lax" | "strict" | "none" = (() => {
  const raw = (process.env.SESSION_COOKIE_SAMESITE ?? "").toLowerCase();
  return raw === "none" ? "none" : raw === "strict" ? "strict" : "lax";
})();

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: cookieSameSite,
  secure:
    cookieSameSite === "none"
      ? true
      : process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false",
  path: "/",
  maxAge: SESSION_DAYS * 86400,
};

/**
 * One-click entry into the seeded demo organisation. Explicitly opt-in
 * (`ENABLE_DEMO_ENTRY=1`) and only ever for throwaway preview/demo instances:
 * it is absent from a real deployment unless the operator turns it on, and
 * even then it refuses to sign in anywhere that is not a `settings.demo` org.
 */
export const DEMO_ENTRY_EMAIL = "helena@estateos.demo";

export function demoEntryEnabled(): boolean {
  return process.env.ENABLE_DEMO_ENTRY === "1";
}

export async function demoEntryAvailable(): Promise<boolean> {
  if (!demoEntryEnabled()) return false;
  const row = await one<Row>(
    `SELECT o.settings FROM profiles p
     JOIN organization_members m ON m.profile_id = p.id
     JOIN organizations o ON o.id = m.org_id
     WHERE lower(p.email) = lower(?) LIMIT 1`,
    [DEMO_ENTRY_EMAIL],
  );
  if (!row) return false;
  return (safeJson(row.settings) as Record<string, unknown>).demo === true;
}

export function clearSessionCookieName() {
  return COOKIE;
}

export const getSession = cache(async (): Promise<Session | null> => {
  const jar = await cookies();
  const token = await jar.get(COOKIE)?.value;
  if (!token) return null;
  const row = await one<Row>(
    `SELECT s.id AS session_id, s.expires_at,
            p.id AS profile_id, p.email, p.full_name, p.locale, p.avatar_url,
            o.id AS org_id, o.name AS org_name, o.slug AS org_slug, o.plan_code,
            o.branding, o.settings, m.role
     FROM sessions s
     JOIN profiles p ON p.id = s.profile_id
     JOIN organizations o ON o.id = s.org_id
     JOIN organization_members m ON m.org_id = s.org_id AND m.profile_id = s.profile_id
     WHERE s.id = ?`,
    [hashToken(token)],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await run(`DELETE FROM sessions WHERE id = ?`, [row.session_id]);
    return null;
  }
  const profile: Profile = {
    id: row.profile_id,
    email: row.email,
    full_name: row.full_name,
    locale: row.locale,
    avatar_url: row.avatar_url,
  };
  const org: Organization = {
    id: row.org_id,
    name: row.org_name,
    slug: row.org_slug,
    plan_code: row.plan_code,
    branding: safeJson(row.branding),
    settings: safeJson(row.settings),
  };
  return { profile, org, role: row.role as Role, sessionId: row.session_id };
});

function safeJson(v: unknown): Record<string, unknown> {
  try {
    return typeof v === "string" ? JSON.parse(v) : {};
  } catch {
    return {};
  }
}

export async function destroyCurrentSession() {
  const jar = await cookies();
  const token = await jar.get(COOKIE)?.value;
  if (token) await run(`DELETE FROM sessions WHERE id = ?`, [hashToken(token)]);
}

export async function authenticate(email: string, password: string) {
  const row = await one<Row>(`SELECT * FROM profiles WHERE lower(email) = lower(?)`, [email]);
  if (!row) {
    verifyPassword(password, DUMMY_HASH);
    return null;
  }
  if (!verifyPassword(password, row.password_hash)) return null;
  const membership = await one<Row>(
    `SELECT org_id, role FROM organization_members WHERE profile_id = ? ORDER BY created_at LIMIT 1`,
    [row.id],
  );
  if (!membership) return null;
  return { profile: row, orgId: membership.org_id as string, role: membership.role as Role };
}

export const roles = {
  canManageOrg: (role: Role) => role === "owner" || role === "admin",
  canEdit: (role: Role) => role !== "viewer",
  canDelete: (role: Role) => role === "owner" || role === "admin",
};

export function canEdit(role: Role) {
  return role !== "viewer";
}

export function assertRole(role: Role, allowed: Role[]): boolean {
  return allowed.includes(role);
}

export function avatarInitials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function newId() {
  return uid();
}

export function timestamp() {
  return now();
}
