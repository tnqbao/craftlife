import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { ensureSchema, getPool } from "@/lib/db";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const pool = getPool();
  if (!pool) {
    return NextResponse.json(
      { error: "PostgreSQL is not configured." },
      { status: 500 }
    );
  }

  const { slug } = await context.params;
  const body = (await req.json().catch(() => null)) as {
    published?: boolean;
  } | null;

  if (typeof body?.published !== "boolean") {
    return NextResponse.json(
      { error: "Missing boolean published field." },
      { status: 400 }
    );
  }

  try {
    await ensureSchema(pool);
    await pool.query("update public.models set published = $1 where slug = $2", [
      body.published,
      slug,
    ]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Update failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
