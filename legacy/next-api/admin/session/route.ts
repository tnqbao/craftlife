import { NextResponse } from "next/server";
import { isAdminAuthenticated, SESSION_COOKIE, signAdminToken } from "@/lib/auth";
import { getPool } from "@/lib/db";
import { isMinioConfigured } from "@/lib/minio";

export async function GET() {
  const configured = Boolean(
    process.env.ADMIN_PASSWORD && getPool() && isMinioConfigured()
  );
  const authenticated = await isAdminAuthenticated();
  return NextResponse.json({ authenticated, configured });
}

export async function POST(req: Request) {
  const expectedPassword = process.env.ADMIN_PASSWORD;
  if (!expectedPassword) {
    return NextResponse.json(
      { error: "ADMIN_PASSWORD is not configured on the server." },
      { status: 500 }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    username?: string;
    password?: string;
  } | null;

  if (!body?.password || body.password !== expectedPassword) {
    return NextResponse.json(
      { error: "Invalid administrator password." },
      { status: 401 }
    );
  }

  const token = signAdminToken(body.username || "admin");
  const res = NextResponse.json({ authenticated: true });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
