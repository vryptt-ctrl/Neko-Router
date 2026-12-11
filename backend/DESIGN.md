# Neko-Router Rust Backend Rewrite

> Status: **draft desain** (belum ada kode).
> Branch: `feat/backend-rewrite-rust`.
> Dokumen ini adalah sumber kebenaran untuk arsitektur backend Rust. Perubahan
> keputusan besar harus dicatat di sini terlebih dahulu.

## 1. Tujuan

Menulis ulang seluruh backend Neko-Router (saat ini Bun + Elysia, ~15.9k LOC)
dalam Rust sebagai **drop-in replacement**:

- Endpoint, header, cookie, dan envelope error identik dengan versi sekarang.
- Skema SQLite dan isi `data/router.db` yang ada langsung kompatibel.
- Streaming SSE tetap zero-buffer (TTFT tidak boleh lebih buruk).
- Dashboard React tetap dipakai apa adanya.

**Non-tujuan (untuk fase ini):**

- Menulis ulang frontend dashboard.
- Pindah ke Postgres atau arsitektur multi-instance.
- Mengubah desain API publik.

## 2. Keputusan yang sudah disepakati

| Keputusan | Pilihan |
|---|---|
| Web framework | `actix-web` 4 |
| Database | SQLite, skema dan migrasi yang sama, via `sqlx` |
| Frontend | Dibiarkan; di-build terpisah dan di-serve sebagai file statis |
| Strategi cutover | Parallel run (backend lama & baru berdampingan) + differential testing |

Catatan untuk "shared DB": kedua backend **tidak pernah menulis ke file SQLite
yang sama secara bersamaan**. Parity harness memakai dua **salinan identik**
dari snapshot DB yang sama. Dua writer di satu file tetap mungkin secara teknis,
tapi tidak diizinkan dalam proses testing karena membuat hasil tidak
deterministik.

## 3. Prinsip arsitektur

1. **Parity dulu, baru perbaikan.** Setiap perilaku yang terlihat dari luar
   (status code, body, header, urutan SSE, kuota, rate limit) harus sama
   sebelum ada perbaikan internal.
2. **Modular monolith.** Satu binary, batas modul mencerminkan `services/` yang
   ada sekarang. Tidak memecah ke banyak crate di awal.
3. **Hot path bebas lock panjang.** Proxy tidak pernah menunggu penulisan
   telemetry; semua penulisan lewat antrean.
4. **Data domain tidak bocor ke HTTP layer.** Route hanya memanggil service;
   akses SQL hanya di lapisan `db::repo`.
5. **Semua perilaku rawan diuji dengan golden fixture.** Terutama translasi SSE
   dan pemilihan upstream.

## 4. Layout repository

> Catatan: pohon di bawah adalah draft awal rewrite. Struktur aktual kini
> feature-first (`backend/src/features/` + `backend/src/platform/`) dan
> frontend berada di `web/`; lihat `docs/ARCHITECTURE.md` untuk layout terkini.

```text
Neko-Router/
├── src/                     # backend TypeScript lama (dipertahankan selama transisi)
├── backend/                 # backend Rust baru
│   ├── Cargo.toml
│   ├── rust-toolchain.toml
│   ├── DESIGN.md            # dokumen ini
│   ├── fixtures/            # golden SSE / JSON untuk test
│   ├── src/
│   │   ├── main.rs          # bootstrap tipis: config, db, server, shutdown
│   │   ├── lib.rs           # re-export modul untuk integration test
│   │   ├── app.rs           # factory App -> wiring middleware & routes
│   │   ├── config.rs        # env bertipe (pengganti src/config/env.ts)
│   │   ├── error.rs         # AppError -> OpenAI/Anthropic envelope
│   │   ├── state.rs         # AppState (config, pool, http client, rotator, ...)
│   │   ├── db/
│   │   │   ├── mod.rs       # pool baca/tulis, pragma, writer task
│   │   │   ├── models.rs    # struct per tabel
│   │   │   ├── migrations.rs# port migrasi 001-004 dengan ID identik
│   │   │   └── repo/        # users, invites, keys, upstreams, models,
│   │   │                    # telemetry, settings, cache, aliases
│   │   ├── auth/
│   │   │   ├── mod.rs
│   │   │   ├── password.rs  # bcrypt verify (kompatibel Bun.password)
│   │   │   ├── jwt.rs       # HS256, claims sub/role/tv, cookie "session"
│   │   │   └── guards.rs    # session / router key / client key extractors
│   │   ├── api/            # route /api/*
│   │   │   ├── auth.rs users.rs invites.rs keys.rs router_keys.rs
│   │   │   ├── upstreams.rs models.rs model_aliases.rs admin.rs
│   │   │   ├── telemetry.rs playground.rs tools.rs mcp.rs
│   │   ├── proxy/
│   │   │   ├── mod.rs       # route /v1/*
│   │   │   ├── select.rs    # round-robin, permission, model filter, self-loop
│   │   │   ├── failover.rs  # status retryable, urutan key
│   │   │   ├── upstream.rs  # request builder OpenAI/Anthropic native
│   │   │   ├── stream.rs    # SSE tee + parser telemetry
│   │   │   ├── cache.rs     # exact response cache
│   │   │   └── optimizer.rs # RTK, caveman, minify, settings
│   │   ├── compat/         # translasi Anthropic <-> OpenAI
│   │   │   ├── mod.rs
│   │   │   ├── request.rs response.rs
│   │   │   └── sse.rs       # stream translation dua arah
│   │   ├── telemetry/
│   │   │   ├── mod.rs       # event, writer task, aggregates
│   │   │   ├── active.rs    # in-flight requests
│   │   │   └── retention.rs # housekeeping
│   │   ├── tools/          # web search & readable fetch
│   │   ├── mcp/            # JSON-RPC MCP server
│   │   └── web/            # serve dashboard statis + SPA fallback
│   └── tests/               # integration test (actix_web::test)
├── tooling/parity/          # harness differential (dijalankan dengan Bun/Node)
└── ...
```

Satu crate dengan target `lib` + `bin`. `main.rs` tipis agar
`tests/` bisa membangun `App` langsung tanpa proses terpisah.

## 5. Stack dependency

| Kebutuhan | Crate | Alasan |
|---|---|---|
| HTTP server | `actix-web` 4 | Pilihan tim; performa tinggi |
| Static files | `actix-files` | Serve dashboard build |
| CORS | `actix-cors` | Setara `@elysiajs/cors` |
| Runtime | `tokio` (full) | Runtime default actix |
| DB | `sqlx` (`runtime-tokio`, `sqlite`) | Async, pooling, query macros opsional |
| HTTP client | `reqwest` (`rustls-tls`, `stream`, `json`) | Upstream streaming + TLS tanpa OpenSSL |
| Serialisasi | `serde`, `serde_json` | Body proxy tetap `serde_json::Value` |
| JWT | `jsonwebtoken` | HS256, klaim sama |
| Password | `bcrypt` | Verifikasi hash Bun.password yang sudah ada |
| ID | `uuid` (v4) | Format ID sama |
| Hash | `sha2`, `hex` | Cache key & invite code |
| Concurrency | `dashmap`, `parking_lot` | Index rotasi per key/provider |
| Stream util | `futures-util`, `tokio-stream`, `bytes` | Tee SSE tanpa buffering |
| Cancellation | `tokio-util` (`CancellationToken`) | Graceful shutdown |
| Logging | `tracing`, `tracing-subscriber` | Structured log |
| Config | `dotenvy` | `.env` sama seperti sekarang |
| Env watch | `notify` | Perilaku restart saat `.env` berubah |
| OpenAPI | `utoipa`, `utoipa-swagger-ui` | Parity `/swagger` (fase akhir) |
| HTML parse | `scraper`, `html2text` | Pengganti cheerio untuk tools |
| Random | `rand` | Shuffle failover |
| Error | `thiserror` | Error domain tanpa `anyhow` di boundary |

Versi di-pin lewat `Cargo.lock`; `rust-toolchain.toml` mengunci channel stable.

## 6. Lapisan data

### 6.1 Skema

14 tabel dipertahankan persis: `settings`, `users`, `invites`, `api_keys`,
`client_keys`, `upstream_keys`, `telemetry_logs`, `usage_stats`, `usage_meta`,
`tool_logs`, `response_cache`, `model_aliases`, `schema_migrations`.

Tipe kolom mengikuti definisi Drizzle sekarang. JSON disimpan sebagai TEXT
(`allowed_providers`, `api_keys`, `models`, ...) dan diparse di domain model.

### 6.2 Koneksi

```text
read pool   : max 8 koneksi, PRAGMA journal_mode=WAL,
              synchronous=NORMAL, foreign_keys=ON, busy_timeout=5000
write pool  : max 1 koneksi, dipakai hanya oleh penulis
```

- Semua transaksi tulis memakai `BEGIN IMMEDIATE` agar tidak deadlock dengan
  writer lain.
- Penulisan telemetry tidak langsung ke DB dari hot path: event dikirim ke
  `mpsc` channel, writer task melakukan batch insert / upsert aggregate setiap
  ~250 ms atau 100 event. Ini mencegah `SQLITE_BUSY` saat banyak stream aktif.

### 6.3 Migrasi

`db/migrations` versi TS berisi JS, jadi tidak bisa dijalankan Rust. Solusi:

- Port setiap migrasi ke SQL murni dengan **ID string identik**
  (`001-baseline`, `002-legacy-columns`, `003-indexes`, `004-model-aliases`).
- Runner Rust membaca `schema_migrations` yang sama, hanya menerapkan ID yang
  belum ada, masing-masing dalam satu transaksi.
- DB lama tidak akan menjalankan ulang migrasi; DB baru mendapat hasil yang
  sama.
- Test `db-migrations.test.ts` dijadikan acuan parity (bandingkan skema hasil
  `PRAGMA table_info` antara DB lama dan DB buatan Rust).

### 6.4 SQLite writer serialization

Satu-satunya jalur tulis:

```text
handler/service -> WriteCommand -> mpsc -> writer task -> sqlx (1 koneksi)
```

Perintah baca-tulis yang butuh hasil (mis. create key) memakai request-response
channel atau langsung ke write pool dengan `BEGIN IMMEDIATE`. Telemetry tetap
fire-and-forget.

## 7. Konfigurasi

`Config::from_env()` membaca variabel yang sama dengan `src/config/env.ts`:

`NODE_ENV`, `PORT` (3000), `HOST` (0.0.0.0), `DB_PATH` (`data/router.db`),
`JWT_SECRET`, `CORS_ORIGINS`, `SETUP_TOKEN`, `TELEMETRY_RETENTION_HOURS` (24),
`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `ANTIGRAVITY_CLIENT_ID`,
`ANTIGRAVITY_CLIENT_SECRET`, `TOOLS_ALLOW_PRIVATE_HOSTS`.

Aturan parsing (trim, fallback, clamp) diport apa adanya. Wildcard `*` pada
CORS tetap dibuang karena credentials dipakai.

`.env` watcher: `notify` memantau file, debounce 300 ms, lalu graceful shutdown
(exit 0) seperti proses sekarang yang di-restart supervisor.

## 8. Autentikasi & otorisasi

### 8.1 Tiga mekanisme paralel

1. **Session dashboard** — JWT HS256 di cookie `session` (HttpOnly). Claims:
   `sub`, `role`, `tv`. Validasi: user aktif dan `tv == users.token_version`.
2. **Router integration key** (`nr-api-...`) — Bearer atau `x-api-key` /
   `x-router-key`, dicocokkan ke `api_keys.key`.
3. **Client key** (`sk-neko-...`) untuk `/v1/*` — `Authorization: Bearer` atau
   `x-api-key`, prioritas per endpoint sama seperti sekarang (`getProvidedKey`).

Middleware actix dipecah menjadi extractor:

- `SessionAuth` / `RouterAuth` untuk `/api/*` (isAdmin / isOwner / apiKey).
- `ClientKeyAuth` untuk `/v1/*` (key aktif, rate limit RPM, token quota).

Tetap mempertahankan: `401` vs `403` dan envelope error yang berbeda untuk
OpenAI vs Anthropic.

### 8.2 Password

- Hash lama dari `Bun.password` adalah bcrypt (`$2b$...`) → diverifikasi dengan
  crate `bcrypt`.
- Setelah cutover, hash baru boleh memakai argon2id (upgrade on login).
  Selama parallel run, tetap tulis bcrypt agar backend lama bisa login.
- JWT secret dibootstrap ke tabel `settings` dengan aturan weak-marker yang
  sama (`change-me`, `neko-router-default-secret`, panjang < 32).

## 9. Pipeline proxy

### 9.1 Request lifecycle `/v1`

```text
1. parse body (serde_json::Value; field tak dikenal diteruskan)
2. resolve model alias
3. pilih kandidat upstream:
   - aktif, permission client key, model enabled, filter self-loop
   - round-robin / weight, preview tidak menaikkan index
4. tentukan path:
   - native OpenAI  -> /v1/chat/completions
   - native Anthropic -> /v1/messages
   - compat bridge jika tidak ada provider format yang diminta
5. kirim request, cek status retryable -> failover key/provider
6. stream response melalui tee telemetry
7. catat telemetry log + update aggregate
```

### 9.2 Pemilihan upstream

Port `services/router.ts` 1:1, termasuk:

- Rotasi per `${clientKeyId || "global"}:${provider}:${model || "any"}`.
- `preview: true` tidak menaikkan index rotasi.
- Provider dengan `follow_upstream` melewati filter model.
- Dedupe provider yang menunjuk base URL sama.
- Deteksi self-reference dari header Host / X-Forwarded-Host / env URL publik.
- Prefix router vs namespace vendor model.

Implementasi Rust: `DashMap<String, AtomicUsize>` untuk rotasi, `AtomicU64`
per provider pool. Tidak ada lock saat pemilihan.

### 9.3 Failover

- `FAILOVER_MAX_PROVIDERS = 3`, `FAILOVER_MAX_ATTEMPTS = 5`.
- Set status retryable sama persis: `401, 402, 403, 408, 409, 425, 429, 500,
  502, 503, 504, 520-524, 529`.
- Retry hanya jika body belum dikonsumsi client. Response yang sudah mulai
  streaming tidak boleh di-retry.

### 9.4 Streaming

- `reqwest::Response::bytes_stream()` → `Stream` adapter:
  - meneruskan chunk **byte identik** ke client (tanpa re-encode),
  - mem-buffer hanya baris yang belum lengkap untuk parsing,
  - menghitung usage dari SSE event OpenAI/Anthropic,
  - flush di akhir stream.
- Response actix: `HttpResponse::Ok().streaming(body)` dengan content type
  upstream.
- Client disconnect → stream di-drop → koneksi upstream ikut dibatalkan →
  telemetry mencatat status `aborted`.
- Parser baris SSE diport dari `src/lib/sse.ts` (menangani UTF-8 multi-byte
  yang terpotong antar chunk) dan wajib punya fuzz/property test.

### 9.5 Compat layer

Translasi murni `serde_json::Value`:

- `openai-request-to-anthropic`, `anthropic-request-to-openai`
- response dua arah
- SSE dua arah (bagian paling rawan)
- estimasi token input

Setiap fungsi diuji dengan golden fixture request/response/stream yang
direkam dari backend lama.

### 9.6 Optimizer & cache

- Settings `opt_*` dibaca dari tabel `settings` dengan default yang sama.
- Exact cache: hash kanonik request → `response_cache`.
- Selama parallel run, cache dipisah (dua salinan DB) agar hash tidak harus
  identik antar backend; setelah cutover algoritma hash dibekukan.
- RTK compression, caveman, minify: port fungsi murni + unit test.

## 10. Telemetry

- `telemetry_logs`: satu baris per request, termasuk streaming/aborted.
- `usage_stats`: upsert aggregate per `${clientKeyId}|${provider}|${model}`.
- `active_requests`: `DashMap<RequestId, ActiveRequest>` untuk dashboard.
- Retention housekeeping: interval per jam, prune `telemetry_logs` &
  `tool_logs`; prune `response_cache` selalu.
- Semua penulisan lewat writer task (bagian 6.4).

## 11. Tools & MCP

- `POST /v1/tools/search` dan `/v1/tools/fetch` dengan provider yang sama.
- SSRF guard dipertahankan: tolak host privat kecuali
  `TOOLS_ALLOW_PRIVATE_HOSTS=1`.
- Fetch readable content memakai `scraper` + ekstraksi teks; output shape sama
  (`title`, `url`, `content`, ...).
- MCP: JSON-RPC 2.0 di `POST /mcp` (`initialize`, `ping`, `tools/list`,
  `tools/call`) — implementasi manual, tanpa framework MCP.
- Registry tool ada di `services/mcp/tools/`, dipecah per domain (web, catalog,
  telemetry, keys, upstreams, aliases, admin, users). Setiap descriptor membawa
  JSON Schema dan anotasi MCP (`readOnlyHint`, `destructiveHint`, ...).
- Argumen divalidasi terhadap schema sebelum eksekusi; kegagalan domain
  dikembalikan sebagai `isError` di content, bukan error JSON-RPC.
- Tool owner-only (user/invite) mensyaratkan sesi owner. `MCP_WRITE_TOOLS=0`
  mematikan seluruh tool non-read-only tanpa mengubah daftar tool.

## 12. Frontend

- Dashboard tetap React. Build produksi menghasilkan `web/dist`.
- Rust hanya menyajikan file statis + fallback SPA ke `index.html`.
- Selama parallel run, dashboard tetap di-serve backend lama; Rust cukup
  endpoint API-nya.
- Konsekuensi: export tipe `App` untuk Elysia Eden hilang. Pengganti: OpenAPI
  (`/swagger`) + generated client. Ini breaking change untuk konsumen TS dan
  harus didokumentasikan di README/docs/API.md saat cutover.

## 13. Envelope error & response parity

- OpenAI envelope: `{ "error": { "message", "type", "param"?, "code"? } }`.
- Anthropic envelope: `{ "type": "error", "error": { "type", "message" } }`.
- `param` hanya muncul jika eksplisit; `param: null` tetap boleh.
- Header security (CSP, HSTS, frame, content-type) diport dari
  `middleware/security.ts`.
- CORS allowlist + credentials sama.
- `/health` mengembalikan `{ status: "ok", timestamp }`.

## 14. Testing & parity gates

### 14.1 Level test

| Level | Isi |
|---|---|
| Unit | fungsi murni: SSE parser, compat, model resolve, failover ordering, optimizer |
| DB | migrasi, repo, writer serialization, quota update |
| Integration | `actix_web::test::init_service` + SQLite sementara per test |
| Golden | fixture SSE/JSON direkam dari backend lama |
| Parity | harness dua proses, salinan DB sama, diff response ternormalisasi |
| Load | `oha` untuk TTFT, TPS, throughput, dan soak SQLITE_BUSY |

### 14.2 Parity harness

`tooling/parity/` (Bun/TS, boleh memakai SDK yang sudah ada):

1. Ambil snapshot `data/router.db` → dua salinan.
2. Boot backend lama di `:3100` dan Rust di `:3200`.
3. Seed data deterministik (user, router key, client key, upstream mock).
4. Jalankan matriks request dari `docs/API.md` terhadap kedua server.
5. Normalisasi field non-deterministik (id, timestamp, durasi, urutan acak).
6. Diff JSON; untuk stream, diff urutan event setelah normalisasi.
7. Exit code non-zero jika ada perbedaan.

### 14.3 Exit criteria cutover

- [ ] 19 suite test lama terpetakan dan hijau di Rust.
- [ ] Matriks parity dari `docs/API.md` 100% sama (kecuali field yang
      didokumentasikan non-deterministik).
- [ ] Golden SSE OpenAI→Anthropic dan Anthropic→OpenAI sama event-per-event.
- [ ] TTFT p95 tidak lebih buruk >5% dari baseline Bun.
- [ ] Soak 30 menit, tidak ada `SQLITE_BUSY`, tidak ada kebocoran memori.
- [ ] Restore/import DB lama berhasil dan dashboard tetap berfungsi.

## 15. Fase implementasi

| Fase | Deliverable | Exit criteria |
|---|---|---|
| 0 | Skeleton: Cargo, config, tracing, `/health`, security headers, DB pool + migrasi, static frontend | `cargo test` hijau; server boot dengan DB lama |
| 1 | Auth + management API read-only (auth, users, invites, keys, upstreams, models, aliases, telemetry read) | Parity endpoint GET |
| 2 | Management API write (CRUD, rotate, quota, admin export/import) | Parity endpoint mutasi |
| 3 | Proxy native: `/v1/chat/completions`, `/v1/messages`, `/v1/models`, streaming + telemetry + failover | Parity stream & non-stream |
| 4 | Compat bridge dua arah + optimizer/cache + key pool | Golden SSE hijau |
| 5 | Tools, MCP, playground | Parity endpoint |
| 6 | Parity harness penuh, benchmark, Docker multi-stage, CI | Exit criteria cutover |
| 7 | Cutover: hapus backend TS, perbarui README/docs/ARCHITECTURE.md/docs/API.md | Main hanya Rust |

Docker final: multi-stage (`rust:...` builder, `debian-slim`/distroless runtime),
satu binary + folder `data` + `web/dist`.

## 16. Risiko & mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Edge case translasi SSE | Client rusak saat stream | Golden fixture + property test + diff event-per-event |
| Hash password tidak kompatibel | User tidak bisa login | Test verifikasi hash fixture bcrypt Bun |
| Migrasi SQLite beda hasil | Data rusak | Bandingkan `PRAGMA table_info` & index antara DB lama dan baru |
| `SQLITE_BUSY` saat beban stream | Telemetry hilang / 500 | Writer tunggal + antrean batch + busy_timeout + soak test |
| Perataan rotasi round-robin berbeda | Distribusi provider berubah | Port rumus index & key rotasi 1:1 + unit test deterministik |
| Frontend bundling | Dashboard mati | Prebuild terpisah; Rust hanya serve statis |
| Hilangnya tipe Eden | Breaking untuk konsumen TS | Dokumentasikan + sediakan OpenAPI client |
| Deadlock/blocking di hot path | TTFT naik | Tidak ada I/O DB sinkron di stream; ukur dengan `oha` |

## 17. Pertanyaan terbuka

1. Apakah `/swagger` wajib parity penuh di fase 1 atau boleh fase 6?
2. Setelah cutover, apakah hash password dinaikkan ke argon2id?
3. Apakah `App` Eden type tetap dipertahankan lewat jembatan TS tipis, atau
   cukup OpenAPI?
4. Apakah `.env` watcher tetap ingin ada di Rust, atau diserahkan ke
   supervisor/container restart?
