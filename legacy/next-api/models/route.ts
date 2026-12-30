import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { ensureSchema, getPool } from "@/lib/db";
import { seedModels } from "@/lib/catalog";
import { isMinioConfigured, uploadToMinio } from "@/lib/minio";

export async function GET(req: Request) {
  const pool = getPool();
  if (!pool) {
    return NextResponse.json({ models: [], configured: false });
  }

  const { searchParams } = new URL(req.url);
  const includeAll = searchParams.get("all") === "1";

  try {
    await ensureSchema(pool);
    if (includeAll) {
      const authed = await isAdminAuthenticated();
      if (!authed) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const { rows } = await pool.query(
        "select slug, data, published, created_at from public.models order by created_at desc"
      );
      return NextResponse.json({ models: rows, configured: true });
    }

    const { rows } = await pool.query(
      "select data from public.models where published = true order by created_at desc"
    );
    return NextResponse.json({
      models: rows.map((r) => r.data),
      configured: true,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Database error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const pool = getPool();
  if (!pool || !isMinioConfigured()) {
    return NextResponse.json(
      { error: "PostgreSQL or MinIO is not configured." },
      { status: 500 }
    );
  }

  try {
    await ensureSchema(pool);
    const f = await req.formData();
    const val = (k: string) => String(f.get(k) || "").trim();
    const slug = val("slug").toLowerCase();

    if (
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
      seedModels.some((m) => m.slug === slug)
    ) {
      return NextResponse.json(
        { error: "Choose a unique lowercase URL slug." },
        { status: 400 }
      );
    }

    const cover = f.get("cover") as File | null;
    const glb = f.get("glb") as File | null;
    const files = f
      .getAll("files")
      .filter((x): x is File => x instanceof File && x.size > 0);

    if (!cover?.size || !/^image\/(png|jpeg|webp)$/.test(cover.type)) {
      return NextResponse.json(
        { error: "Choose a PNG, JPEG or WebP cover." },
        { status: 400 }
      );
    }
    if (!glb?.size || !/\.glb$/i.test(glb.name)) {
      return NextResponse.json(
        { error: "Choose a GLB preview." },
        { status: 400 }
      );
    }
    if (files.some((x) => !/\.(stl|blend|3mf|zip)$/i.test(x.name))) {
      return NextResponse.json(
        { error: "Downloads must be STL, BLEND, 3MF or ZIP." },
        { status: 400 }
      );
    }

    const safeName = (name: string) => name.replace(/[^a-zA-Z0-9._-]+/g, "_");
    const prefix = `models/${slug}`;

    const coverUrl = await uploadToMinio(
      `${prefix}/cover-${safeName(cover.name)}`,
      Buffer.from(await cover.arrayBuffer()),
      cover.type || "image/png"
    );

    const glbUrl = await uploadToMinio(
      `${prefix}/preview-${safeName(glb.name)}`,
      Buffer.from(await glb.arrayBuffer()),
      "model/gltf-binary"
    );

    const downloads = await Promise.all(
      files.map(async (file) => {
        const url = await uploadToMinio(
          `${prefix}/files/${safeName(file.name)}`,
          Buffer.from(await file.arrayBuffer()),
          file.type || "application/octet-stream"
        );
        return {
          name: file.name,
          url,
          size: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
        };
      })
    );

    const lines = (k: string) =>
      val(k)
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

    const modelData = {
      slug,
      title: val("title"),
      category: val("category"),
      version: val("version") || "V1",
      difficulty: val("difficulty") || "Intermediate",
      status: val("status") || "Prototype",
      material: val("material"),
      dimensions: val("dimensions"),
      description: val("description"),
      overview: val("overview"),
      tags: val("tags")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      notes: lines("notes"),
      bom: lines("bom").map((line) => {
        const [name = "", quantity = "1", note = ""] = line
          .split("|")
          .map((s) => s.trim());
        return { name, quantity, note };
      }),
      logs: val("log")
        ? [
            {
              date: new Date().toISOString().slice(0, 10),
              title: "Initial release",
              body: val("log"),
            },
          ]
        : [],
      cover: coverUrl,
      modelUrl: glbUrl,
      downloads,
    };

    await pool.query(
      `insert into public.models (slug, data, published)
       values ($1, $2::jsonb, true)
       on conflict (slug) do update set data = excluded.data, published = true`,
      [slug, JSON.stringify(modelData)]
    );

    return NextResponse.json({ ok: true, slug, data: modelData });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
