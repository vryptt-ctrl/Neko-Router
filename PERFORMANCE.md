# Frontend Performance Plan

Fokus: web dashboard (`src/web`), terutama perangkat mobile.

## Baseline (production build, sebelum perbaikan)

Diukur dengan `NODE_ENV=production bun scripts/build-web.ts`:

| Artefak | Raw | Gzip |
|---|---:|---:|
| `_web/main.js` | 594,881 B (~581 KB) | 155,519 B (~152 KB) |
| `_web/main.css` | 57,592 B (~56 KB) | 10,424 B (~10 KB) |

Catatan baseline:

- Backend Actix menyajikan aset statis tanpa middleware kompresi HTTP.
- Tidak ada `Cache-Control` untuk aset statis (hanya ETag/Last-Modified).
- Semua tab di-import eager di `App.tsx` (tidak ada code splitting).
- Dashboard mem-poll `/api/telemetry/active` tiap 1,2 detik dan me-render ulang seluruh topologi.
- Pan/pinch topologi memanggil `setState` di setiap pointer move.
- `ModelsListView` me-mount versi mobile dan desktop sekaligus.
- Streaming playground me-render ulang seluruh chat per token.
- Beberapa elemen memakai `backdrop-blur` dan animasi SVG terus-menerus.

## Target

- Transfer JS awal < 180 KB gzip, CSS < 15 KB gzip.
- TTI < 2,5 s pada Lighthouse mobile (Slow 4G, CPU 4x throttle).
- Tidak ada long task > 50 ms saat dashboard idle.
- Pan/pinch topologi tetap ~60 fps di device kelas menengah.

## Fase

### Fase 1 - Delivery & quick wins

- [x] Kompresi HTTP untuk aset statis (bukan SSE/API) - `Compress` hanya pada `/_web` dan `/public`.
- [x] `Cache-Control` immutable untuk aset ber-hash, `no-cache` untuk HTML.
- [x] Hapus polling duplikat, backoff saat idle, stabilkan state agar poll identik tidak re-render.
- [x] `React.memo` pada topologi, metrics, model breakdown.
- [x] Ref-based pan/pinch (tanpa re-render per pointer move).
- [x] Perbaiki ukuran gambar, `loading`, `decoding`, dimensi eksplisit.

### Fase 2 - Code splitting & shell

- [x] `React.lazy` + `Suspense` per tab (7 tab lazy, dashboard eager).
- [x] Pisahkan state sidebar dari konten tab (memoized `TabContent`).
- [x] Hoist navigasi statis, `useCallback` handler, `memo` Sidebar/Topbar.
- [x] Fallback blur mobile yang murah (tanpa `backdrop-filter` di layar kecil).
- [x] Hash nama aset + budget check di CI.

### Fase 3 - List & streaming

- [x] Hanya satu varian list (mobile/desktop) yang di-mount.
- [x] Pagination / incremental rendering untuk telemetry dan katalog model.
- [x] `useDeferredValue` untuk pencarian model.
- [x] `content-visibility` untuk blok list panjang.
- [x] Batching chunk SSE per animation frame + bubble memo + auto-scroll yang tidak memaksa.

### Fase 4 - Budget & verifikasi

- [x] Script budget ukuran bundle + langkah CI.
- [x] Verifikasi: typecheck, lint, unit test, cargo test, production build.
- [x] Ukur ulang dan catat hasil akhir di bawah.

## Hasil akhir

Production build setelah semua fase (`splitting: true`, nama aset ber-hash):

| Artefak | Raw | Gzip | Perubahan gzip |
|---|---:|---:|---:|
| Entry `main.<hash>.js` | 269,675 B | 82,456 B | -47% vs baseline |
| `main.<hash>.css` | 58,806 B | 10,740 B | +3% |
| Total semua JS chunk (termasuk lazy) | 607,894 B | 172,260 B | - |

- Budget CI: JS 172,260 / 184,320 B, CSS 10,740 / 15,360 B - **lulus**.
- Build menghasilkan 19 chunk JS; tab non-dashboard dimuat sesuai kebutuhan.
- Verifikasi akhir: `tsc --noEmit` bersih, Biome bersih (113 file), 18 test UI lulus,
  151 test Rust lulus (0 gagal), `cargo clippy -D warnings` bersih.
- Backend: kompresi gzip aktif untuk `/_web` dan `/public`; aset ber-hash mendapat
  `Cache-Control: public, max-age=31536000, immutable`, HTML/SPA fallback `no-cache`.

### Catatan implementasi

- Virtualisasi penuh tidak dipakai; dipilih pagination/incremental rendering +
  `content-visibility` karena lebih sederhana dan cukup membatasi biaya render.
- Vendor split manual tidak diperlukan; `splitting` Bun sudah memisahkan chunk bersama.
- Budget menjumlahkan semua chunk JS (lebih ketat daripada transfer awal). Transfer
  awal yang sebenarnya hanya entry + chunk yang di-import entry.
