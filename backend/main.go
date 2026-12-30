package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

const sessionCookie = "craftlife_admin"

var slugRe = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)
var safeFileRe = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)

type server struct {
	db         *pgxpool.Pool
	minio      *minio.Client
	bucket     string
	publicURL  string
	adminPass  string
	authSecret string
	corsOrigin string
}

func main() {
	ctx := context.Background()

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		log.Fatal("DATABASE_URL is required")
	}
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		log.Fatalf("connect postgres: %v", err)
	}
	defer pool.Close()

	if err := ensureSchema(ctx, pool); err != nil {
		log.Fatalf("ensure schema: %v", err)
	}

	endpoint := strings.TrimPrefix(strings.TrimPrefix(os.Getenv("MINIO_ENDPOINT"), "https://"), "http://")
	useSSL := os.Getenv("MINIO_USE_SSL") != "false"
	accessKey := os.Getenv("MINIO_ACCESS_KEY")
	secretKey := os.Getenv("MINIO_SECRET_KEY")
	bucket := envOr("MINIO_BUCKET", "craftlife")
	publicURL := strings.TrimRight(envOr("MINIO_PUBLIC_URL", "https://cdn.gauas.com"), "/")

	var mc *minio.Client
	if endpoint != "" && accessKey != "" && secretKey != "" {
		mc, err = minio.New(endpoint, &minio.Options{
			Creds:  credentials.NewStaticV4(accessKey, secretKey, ""),
			Secure: useSSL,
		})
		if err != nil {
			log.Fatalf("init minio: %v", err)
		}
	}

	srv := &server{
		db:         pool,
		minio:      mc,
		bucket:     bucket,
		publicURL:  publicURL,
		adminPass:  os.Getenv("ADMIN_PASSWORD"),
		authSecret: envOr("AUTH_SECRET", os.Getenv("ADMIN_PASSWORD")),
		corsOrigin: envOr("CORS_ORIGIN", "*"),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", srv.handleHealth)
	mux.HandleFunc("GET /api/admin/session", srv.handleGetSession)
	mux.HandleFunc("POST /api/admin/session", srv.handleLogin)
	mux.HandleFunc("DELETE /api/admin/session", srv.handleLogout)
	mux.HandleFunc("GET /api/models", srv.handleListModels)
	mux.HandleFunc("POST /api/models", srv.handleCreateModel)
	mux.HandleFunc("PATCH /api/models/{slug}", srv.handlePatchModel)

	port := envOr("PORT", "8080")
	log.Printf("CraftLife Go backend listening on :%s", port)
	log.Fatal((&http.Server{Addr: ":" + port, Handler: srv.withCORS(mux), ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}).ListenAndServe())
}

func envOr(k, fallback string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return fallback
}

func ensureSchema(ctx context.Context, pool *pgxpool.Pool) error {
	_, err := pool.Exec(ctx, `
		create table if not exists public.models (
			slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
			data jsonb not null check (data->>'slug' = slug),
			created_at timestamptz not null default now(),
			published boolean not null default false
		);
	`)
	return err
}

func (s *server) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		allowed := false
		for _, candidate := range strings.Split(s.corsOrigin, ",") {
			if origin != "" && origin == strings.TrimSpace(candidate) {
				allowed = true
				break
			}
		}
		w.Header().Add("Vary", "Origin")
		if origin != "" && !allowed {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "Origin not allowed"})
			return
		}
		if allowed {
			w.Header().Set("Access-Control-Allow-Origin", origin)
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if allowed {
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if err := s.db.Ping(r.Context()); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *server) handleGetSession(w http.ResponseWriter, r *http.Request) {
	configured := s.adminPass != "" && s.minio != nil
	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated": s.isAuthed(r),
		"configured":    configured,
	})
}

func (s *server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if s.adminPass == "" || s.authSecret == "" {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "ADMIN_PASSWORD is not configured."})
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Password != s.adminPass {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "Invalid administrator password."})
		return
	}
	user := body.Username
	if user == "" {
		user = "admin"
	}
	token := s.signToken(user)
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteNoneMode,
		Secure:   true,
		MaxAge:   7 * 24 * 60 * 60,
	})
	writeJSON(w, http.StatusOK, map[string]any{"authenticated": true})
}

func (s *server) handleLogout(w http.ResponseWriter, _ *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		MaxAge:   -1,
		SameSite: http.SameSiteNoneMode,
		Secure:   true,
	})
	writeJSON(w, http.StatusOK, map[string]any{"authenticated": false})
}

func (s *server) handleListModels(w http.ResponseWriter, r *http.Request) {
	includeAll := r.URL.Query().Get("all") == "1"
	if includeAll {
		if !s.isAuthed(r) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "Unauthorized"})
			return
		}
		rows, err := s.db.Query(r.Context(), "select slug, data, published from public.models order by created_at desc")
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
			return
		}
		defer rows.Close()

		type adminRow struct {
			Slug      string          `json:"slug"`
			Data      json.RawMessage `json:"data"`
			Published bool            `json:"published"`
		}
		out := []adminRow{}
		for rows.Next() {
			var item adminRow
			if err := rows.Scan(&item.Slug, &item.Data, &item.Published); err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
				return
			}
			out = append(out, item)
		}
		writeJSON(w, http.StatusOK, map[string]any{"models": out, "configured": true})
		return
	}

	rows, err := s.db.Query(r.Context(), "select data from public.models where published = true order by created_at desc")
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	defer rows.Close()

	out := []json.RawMessage{}
	for rows.Next() {
		var data json.RawMessage
		if err := rows.Scan(&data); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
			return
		}
		out = append(out, data)
	}
	writeJSON(w, http.StatusOK, map[string]any{"models": out, "configured": true})
}

func (s *server) handleCreateModel(w http.ResponseWriter, r *http.Request) {
	if !s.isAuthed(r) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "Unauthorized"})
		return
	}
	if s.minio == nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "MinIO is not configured."})
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 90<<20)
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Invalid multipart form."})
		return
	}

	defer r.MultipartForm.RemoveAll()
	slug := strings.ToLower(strings.TrimSpace(r.FormValue("slug")))
	if !slugRe.MatchString(slug) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Choose a unique lowercase URL slug."})
		return
	}

	coverFile, coverHdr, err := r.FormFile("cover")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Cover image is required."})
		return
	}
	defer coverFile.Close()

	glbFile, glbHdr, err := r.FormFile("glb")
	if err != nil || !strings.HasSuffix(strings.ToLower(glbHdr.Filename), ".glb") {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "GLB preview is required."})
		return
	}
	defer glbFile.Close()

	if err := s.ensureBucket(r.Context()); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}

	prefix := "models/" + slug
	coverURL, err := s.uploadMultipart(r.Context(), fmt.Sprintf("%s/cover-%s", prefix, safeName(coverHdr.Filename)), coverFile, coverHdr.Size, coverHdr.Header.Get("Content-Type"))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}

	glbURL, err := s.uploadMultipart(r.Context(), fmt.Sprintf("%s/preview-%s", prefix, safeName(glbHdr.Filename)), glbFile, glbHdr.Size, "model/gltf-binary")
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}

	downloads := []map[string]string{}
	if r.MultipartForm != nil {
		for _, fh := range r.MultipartForm.File["files"] {
			if fh.Size == 0 {
				continue
			}
			ext := strings.ToLower(filepath.Ext(fh.Filename))
			if ext != ".stl" && ext != ".blend" && ext != ".3mf" && ext != ".zip" {
				writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Downloads must be STL, BLEND, 3MF or ZIP."})
				return
			}
			f, err := fh.Open()
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
				return
			}
			url, err := s.uploadMultipart(r.Context(), fmt.Sprintf("%s/files/%s", prefix, safeName(fh.Filename)), f, fh.Size, "application/octet-stream")
			f.Close()
			if err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
				return
			}
			downloads = append(downloads, map[string]string{
				"name": fh.Filename,
				"url":  url,
				"kind": strings.ToUpper(strings.TrimPrefix(ext, ".")),
			})
		}
	}

	bom := []map[string]string{}
	for _, line := range splitLines(r.FormValue("bom")) {
		parts := strings.Split(line, "|")
		item := map[string]string{"item": strings.TrimSpace(parts[0]), "quantity": "1", "note": ""}
		if len(parts) > 1 {
			item["quantity"] = strings.TrimSpace(parts[1])
		}
		if len(parts) > 2 {
			item["note"] = strings.TrimSpace(parts[2])
		}
		bom = append(bom, item)
	}

	logs := []map[string]string{}
	if logText := strings.TrimSpace(r.FormValue("log")); logText != "" {
		logs = append(logs, map[string]string{
			"date":   time.Now().Format("2006-01-02"),
			"title":  "Initial release",
			"detail": logText,
		})
	}

	tags := []string{}
	for _, t := range strings.Split(r.FormValue("tags"), ",") {
		if tt := strings.TrimSpace(t); tt != "" {
			tags = append(tags, tt)
		}
	}

	modelData := map[string]any{
		"slug":        slug,
		"title":       strings.TrimSpace(r.FormValue("title")),
		"category":    strings.TrimSpace(r.FormValue("category")),
		"version":     envOrValue(strings.TrimSpace(r.FormValue("version")), "V1"),
		"difficulty":  envOrValue(strings.TrimSpace(r.FormValue("difficulty")), "Intermediate"),
		"status":      envOrValue(strings.TrimSpace(r.FormValue("status")), "Prototype"),
		"material":    strings.TrimSpace(r.FormValue("material")),
		"dimensions":  strings.TrimSpace(r.FormValue("dimensions")),
		"description": strings.TrimSpace(r.FormValue("description")),
		"overview":    strings.TrimSpace(r.FormValue("overview")),
		"tags":        tags,
		"notes":       splitLines(r.FormValue("notes")),
		"bom":         bom,
		"logs":        logs,
		"cover":       coverURL,
		"glb":         glbURL,
		"gallery":     []string{coverURL},
		"files":       downloads,
		"date":        time.Now().Format("2006-01-02"),
		"featured":    false,
	}

	raw, _ := json.Marshal(modelData)
	_, err = s.db.Exec(r.Context(), `
		insert into public.models (slug, data, published)
		values ($1, $2::jsonb, true)
		on conflict (slug) do update set data = excluded.data, published = true
	`, slug, string(raw))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "slug": slug, "data": modelData})
}

func (s *server) handlePatchModel(w http.ResponseWriter, r *http.Request) {
	if !s.isAuthed(r) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "Unauthorized"})
		return
	}
	slug := r.PathValue("slug")
	var body struct {
		Published *bool `json:"published"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Published == nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Missing boolean published field."})
		return
	}
	if _, err := s.db.Exec(r.Context(), "update public.models set published = $1 where slug = $2", *body.Published, slug); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *server) ensureBucket(ctx context.Context) error {
	exists, err := s.minio.BucketExists(ctx, s.bucket)
	if err != nil {
		return err
	}
	if !exists {
		return s.minio.MakeBucket(ctx, s.bucket, minio.MakeBucketOptions{})
	}
	return nil
}

func (s *server) uploadMultipart(ctx context.Context, key string, r io.Reader, size int64, contentType string) (string, error) {
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	_, err := s.minio.PutObject(ctx, s.bucket, key, r, size, minio.PutObjectOptions{ContentType: contentType})
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s/%s/%s", s.publicURL, s.bucket, key), nil
}

func (s *server) signToken(username string) string {
	payload := base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf(`{"u":%q,"exp":%d}`, username, time.Now().Add(7*24*time.Hour).UnixMilli())))
	mac := hmac.New(sha256.New, []byte(s.authSecret))
	mac.Write([]byte(payload))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return payload + "." + sig
}

func (s *server) isAuthed(r *http.Request) bool {
	if s.authSecret == "" || s.adminPass == "" {
		return false
	}
	c, err := r.Cookie(sessionCookie)
	if err != nil || c.Value == "" {
		return false
	}
	parts := strings.Split(c.Value, ".")
	if len(parts) != 2 {
		return false
	}
	mac := hmac.New(sha256.New, []byte(s.authSecret))
	mac.Write([]byte(parts[0]))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expected)) {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return false
	}
	var parsed struct {
		Exp int64 `json:"exp"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return false
	}
	return parsed.Exp > time.Now().UnixMilli()
}

func safeName(name string) string {
	return safeFileRe.ReplaceAllString(name, "_")
}

func splitLines(s string) []string {
	out := []string{}
	for _, line := range strings.Split(s, "\n") {
		if t := strings.TrimSpace(line); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func envOrValue(v, fallback string) string {
	if v == "" {
		return fallback
	}
	return v
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}
