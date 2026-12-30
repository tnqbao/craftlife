"use client";
import {apiFetch} from "@/lib/api";

import { useEffect, useState, type FormEvent } from "react";
import { Check, CloudUpload, Lock, LogOut, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { categories, seedModels, type Model } from "@/lib/catalog";

type AdminRow = {
  slug: string;
  data: Model;
  published: boolean;
};

export default function AdminPage() {
  const [configured, setConfigured] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [checked, setChecked] = useState(false);
  const [rows, setRows] = useState<AdminRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function checkSession() {
    try {
      const res = await apiFetch("/api/admin/session");
      const data = (await res.json()) as {
        authenticated?: boolean;
        configured?: boolean;
      };
      setConfigured(Boolean(data.configured));
      setAuthenticated(Boolean(data.authenticated));
    } catch {
      setError("Failed to check session.");
    } finally {
      setChecked(true);
    }
  }

  async function refresh() {
    const res = await apiFetch("/api/models?all=1");
    if (!res.ok) return;
    const data = (await res.json()) as { models?: AdminRow[] };
    setRows(data.models ?? []);
  }

  useEffect(() => {
    void checkSession();
  }, []);

  useEffect(() => {
    if (authenticated) {
      void refresh();
    }
  }, [authenticated]);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: String(f.get("username") || "admin"),
          password: String(f.get("password") || ""),
        }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
      } else {
        setAuthenticated(Boolean(data.authenticated));
      }
    } catch {
      setError("Network error while signing in.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await apiFetch("/api/admin/session", { method: "DELETE" });
    setAuthenticated(false);
    setRows([]);
  }

  async function publish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await apiFetch("/api/models", {
        method: "POST",
        body: f,
      });
      const data = (await res.json()) as { error?: string; slug?: string };
      if (!res.ok) {
        throw new Error(data.error || "Upload failed.");
      }
      form.reset();
      setMessage(`Published ${data.slug ?? "model"} to CraftLife.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function visibility(slug: string, published: boolean) {
    setError("");
    const res = await apiFetch(`/api/models/${encodeURIComponent(slug)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ published }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error || "Failed to update visibility.");
      return;
    }
    await refresh();
  }

  return (
    <>
      <header className="page-heading">
        <div className="eyebrow">CRAFTLIFE STUDIO</div>
        <h1>Publish models.</h1>
        <p>Manage your model library, files and build notes in one place.</p>
      </header>

      {error && <div className="notice error">{error}</div>}
      {message && (
        <div className="notice success">
          <Check size={18} />
          {message}
        </div>
      )}

      {!checked ? (
        <div className="admin-card">Checking permissions…</div>
      ) : !configured ? (
        <div className="admin-card">
          <Lock size={26} />
          <h2>Connect PostgreSQL &amp; MinIO to activate Studio</h2>
          <p>
            The public catalog is fully available. Publishing requires
            PostgreSQL, MinIO, and an administrator password in{" "}
            <code>.env.local</code>.
          </p>
          <code>DATABASE_URL</code>
          <br />
          <code>MINIO_ENDPOINT / MINIO_ACCESS_KEY / MINIO_SECRET_KEY</code>
          <br />
          <code>ADMIN_PASSWORD</code>
        </div>
      ) : !authenticated ? (
        <form className="admin-card form-column" onSubmit={login}>
          <Lock size={25} />
          <h2>Administrator sign in</h2>
          <label>
            Username
            <input
              name="username"
              defaultValue="admin"
              autoComplete="username"
            />
          </label>
          <label>
            Password
            <input
              name="password"
              required
              type="password"
              autoComplete="current-password"
            />
          </label>
          <Button disabled={busy} type="submit">
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      ) : (
        <>
          <div className="section-heading">
            <span>Signed in as Administrator</span>
            <Button variant="outline" onClick={() => void logout()}>
              <LogOut size={16} /> Sign out
            </Button>
          </div>

          <form className="admin-card form-grid" onSubmit={publish}>
            <h2 className="form-wide">
              <Plus size={20} /> New model
            </h2>
            <label>
              Title
              <input name="title" required maxLength={100} />
            </label>
            <label>
              URL slug
              <input
                name="slug"
                required
                placeholder="my-new-model"
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
              />
            </label>
            <label>
              Category
              <select name="category">
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Version
              <input name="version" defaultValue="V1" required />
            </label>
            <label>
              Difficulty
              <select name="difficulty">
                <option>Beginner</option>
                <option>Intermediate</option>
                <option>Advanced</option>
              </select>
            </label>
            <label>
              Status
              <select name="status">
                <option>Prototype</option>
                <option>Print-tested</option>
                <option>Released</option>
              </select>
            </label>
            <label>
              Material
              <input name="material" required placeholder="PETG" />
            </label>
            <label>
              Dimensions
              <input name="dimensions" required placeholder="100 × 70 × 40 mm" />
            </label>
            <label className="form-wide">
              Summary
              <textarea name="description" required rows={2} maxLength={250} />
            </label>
            <label className="form-wide">
              Overview
              <textarea name="overview" rows={4} required />
            </label>
            <label className="form-wide">
              Tags, comma separated
              <input name="tags" />
            </label>
            <label className="form-wide">
              Print notes, one per line
              <textarea name="notes" rows={3} />
            </label>
            <label className="form-wide">
              Bill of materials, one per line (name | quantity | note)
              <textarea name="bom" rows={3} />
            </label>
            <label className="form-wide">
              Initial build log
              <textarea name="log" rows={3} />
            </label>
            <label>
              Cover image
              <input
                name="cover"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                required
              />
            </label>
            <label>
              3D preview
              <input name="glb" type="file" accept=".glb" required />
            </label>
            <label className="form-wide">
              Download files
              <input
                name="files"
                type="file"
                accept=".stl,.blend,.3mf,.zip"
                multiple
              />
            </label>
            <p className="form-wide">
              Only upload files you intend to share publicly.
            </p>
            <Button type="submit" disabled={busy}>
              <CloudUpload size={17} />
              {busy ? "Uploading…" : "Publish model"}
            </Button>
          </form>

          <section className="section">
            <div className="section-heading">
              <h2>Published library</h2>
            </div>
            <div className="admin-list">
              {seedModels.map((m) => (
                <div className="admin-row" key={m.slug}>
                  <strong>{m.title}</strong>
                  <span>Built-in model</span>
                </div>
              ))}
              {rows.map((r) => (
                <div className="admin-row" key={r.slug}>
                  <strong>{r.data.title}</strong>
                  <span>{r.published ? "Published" : "Unlisted"}</span>
                  <Button
                    variant="outline"
                    onClick={() => void visibility(r.slug, !r.published)}
                  >
                    {r.published ? "Unpublish" : "Publish"}
                  </Button>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}
