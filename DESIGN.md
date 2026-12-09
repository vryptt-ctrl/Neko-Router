# Design System: Neko-Router

> Design language for the Neko-Router dashboard (React + Tailwind v4, dark-first, self-hosted).
> This document is the source of truth for UI work. It refines the existing "skeuo" look into a
> calmer, more consistent product UI without changing the brand identity.

## 1. Visual Theme & Atmosphere

A focused operations console: dark, quiet, and legible at a glance. The mood is "night cockpit
without the noise" — dense where data lives, airy where decisions happen.

- **Density:** 6/10 (Daily App Balanced) — tables and key pools can be dense; pages breathe.
- **Variance:** 5/10 (Offset Asymmetric) — asymmetric splits for detail panels, symmetric grids for
  metrics only when the data is genuinely parallel.
- **Motion:** 4/10 (Fluid CSS, restrained) — short, purposeful transitions; no choreography.
- **Depth:** flat-first. Elevation only when it communicates hierarchy (modal, popover, dropdown).

## 2. Color Palette & Roles

Dark theme only for v1 (light theme is a later project). Neutral base stays bluish charcoal, never
pure black.

- **Ink Canvas** (#0B0D12) — App background.
- **Submerged** (#0F1218) — Sidebar, topbar, inset areas.
- **Panel** (#141821) — Primary card surface.
- **Panel Raised** (#1A1F2B) — Nested cards, popovers, modal body.
- **Control** (#222837) — Inputs, segmented controls, hovered rows.
- **Control Hover** (#2B3244) — Active/pressed control state.
- **Hairline** (#2A3142) / **Hairline Subtle** (#1F2533) / **Hairline Strong** (#3A4358) — Borders by emphasis.
- **Chalk** (#F3F5F9) — Primary text.
- **Ash** (#B4BBCB) — Secondary text.
- **Smoke** (#8A93A8) — Tertiary text, placeholders, metadata.
- **Ember** (#5A6277) — Disabled text.
- **Signal** (#6E72F0) — The single accent: primary actions, active nav, focus ring. Calibrated from
  the current #6366F1 to stay below 80% saturation.
- **Semantic status only:** Verdant (#34D399 success), Amber (#FBBF24 warning), Coral (#F87171
  danger), Azure (#38BDF8 info). These are functional colors, never decorative.
- **Charts:** keep the existing categorical/sequential/divergent ramps; they are data encoding.

Rules: one accent; no neon glows; no gradient text; no pure black; status colors never used as
general accents.

## 3. Typography Rules

- **Display / Headings:** `Geist` (fallback: system sans). Track-tight (-0.01em to -0.02em),
  weight-driven hierarchy (600/700), scale 24 / 20 / 16 / 14.
- **Body:** `Geist`. 14px base, 1.5–1.6 leading, max 72ch for prose, secondary color for descriptions.
- **Mono:** `Geist Mono` (fallback: ui-monospace). ALL model IDs, API keys, token counts, latency,
  TPS, timestamps and log payloads. Numbers in tables are always mono + tabular.
- **One scale only:** 11 (micro-label), 12 (meta), 13 (compact body), 14 (body), 16 (section),
  20 (page), 24 (hero metric). No arbitrary 9px/10px one-offs.
- **Banned:** Inter, generic serifs, more than two weights per heading, uppercase for body copy
  (uppercase only for micro-labels with letter-spacing ≥ 0.05em).

## 4. Component Stylings

- **Buttons:** variants `primary` (Signal fill), `secondary` (Control fill + hairline), `ghost`
  (transparent, hover Control), `danger` (Coral fill). Heights 28 / 32 / 36. Radius 6px. Active
  state is a tactile 1px press, never an outer glow. Every icon-only button has `aria-label`.
- **Inputs / Selects / Textareas:** height 32 (compact 28), radius 6px, inset Canvas background,
  hairline-strong border, 2px Signal focus ring with 2px offset. Label above, helper below, error in
  Coral below. No floating labels.
- **Cards:** `Panel` + hairline + radius 8px. Use a card only when it groups a decision or a metric.
  In dense lists prefer full-width rows separated by hairlines.
- **Tables:** sticky header (`Panel Raised`), 12px mono numerals right-aligned, row hover `Control`,
  no zebra stripes, one-line rows with `truncate` + `title` for long IDs.
- **Modals:** `role="dialog"` + `aria-modal`, focus trapped, Escape closes, backdrop `scrim` with a
  subtle blur, max-width 32rem–48rem, body scrolls independently, footer actions right-aligned.
  Replaces every native `confirm()`/`alert()`.
- **Badges:** pill, 10px semibold, semantic background at 15% + matching foreground + hairline.
- **Toggles / switches:** 20×36 track, 16px thumb, Signal when on, Control when off, `role="switch"`.
- **Toasts:** bottom-right stack, 4s auto-dismiss, semantic left border. Success / error / info only.
- **Loaders:** skeletons matching the final layout (rows, cards, metrics). Spinners only for
  sub-300ms inline actions.
- **Empty states:** icon + one-line title + one-line hint + one primary action when applicable.
- **Errors:** inline banner (semantic tint) with a retry action; never a bare red text.

## 5. Layout Principles

- **App shell:** sidebar 256px expanded / 72px collapsed (persisted), topbar 56px sticky, content
  scrolls independently.
- **Page container:** `max-width: 1440px`, centered, padding 16 / 24 / 32 (mobile / tablet / desktop).
- **Spacing scale:** 4-based only (4, 8, 12, 16, 24, 32, 48). Section gap 24, card padding 16–20,
  control gap 8.
- **Grid:** CSS Grid, 12 columns on desktop; every multi-column layout collapses to one column below
  768px. No horizontal overflow on mobile, ever.
- **Hierarchy per page:** title + description → primary action → filters → content → footer meta.
- **Touch targets:** ≥ 44px on mobile.
- **Full-height areas:** `min-h-dvh`, never `h-screen` (iOS Safari).

## 6. Motion & Interaction

- Durations 120ms (micro) / 180ms (panels) / 240ms (modals); easing `cubic-bezier(0.2, 0, 0, 1)`.
- Animate only `transform` and `opacity`. Never animate `top/left/width/height`.
- Respect `prefers-reduced-motion`: disable transforms and the router-flow animation.
- Perpetual animation is allowed only for real live state (active routing pulse), never decorative.
- Optimistic updates for toggles; revert + inline error on failure.

## 7. Anti-Patterns (Banned)

- No emojis in product UI (including labels, badges and toasts).
- No Inter; no generic serif fonts.
- No pure black backgrounds or pure white text blocks.
- No neon/outer-glow shadows, gradient text, or glassmorphism everywhere.
- No overlapping elements; every element owns its spatial zone.
- No 3-equal-card feature rows for marketing-style content.
- No native `alert()` / `confirm()` / `prompt()`.
- No circular spinner as the primary loading indicator.
- No arbitrary font sizes or one-off spacing outside the scale.
- No duplicated Tailwind class strings for the same component role (use the shared primitives).
- No AI copywriting clichés ("Elevate", "Seamless", "Unleash", "Next-Gen").
- No fake numbers or placeholder stats in the UI.

## 8. UX Audit of the Current UI (what this update fixes)

1. **Typography drift** — dozens of one-off sizes (9/10/11px) and inconsistent weights across tabs.
2. **Component duplication** — buttons, badges, toggles, modals and tables re-implemented per tab with
   slightly different classes (no shared primitives).
3. **Native dialogs** — `confirm()`/`alert()` used for destructive actions.
4. **Loading** — spinners instead of skeletons in list-heavy screens.
5. **Feedback** — some actions have no success feedback; errors appear in different shapes.
6. **Modal rigor** — no focus trap/focus return; Escape handled inconsistently.
7. **Motion inconsistency** — mixed durations/easings, no reduced-motion support.
8. **Density balance** — some cards are visually busy while data tables are cramped.

## 9. Implementation Roadmap

| Step | Deliverable | Impact |
|---|---|---|
| 1 | Token pass: typography scale, spacing, radius, elevation, motion tokens in `tokens.css` | Consistency |
| 2 | UI primitives in `src/web/components/ui/`: Button, IconButton, Input, Select, Textarea, Badge, Card, Modal, Toggle, Table shells, Skeleton, EmptyState, Toast | Consistency + speed |
| 3 | Replace native confirm/alert with `ConfirmDialog` + toast system (**done**, PR #8) | UX |
| 4 | Modal upgrade: shared `ui/Modal` (focus trap, Escape, focus return, aria, stack-aware) migrated across all tabs | A11y/UX |
| 5 | Skeleton loading for Models, Telemetry, Client Keys, Upstreams, Dashboard (**done**, PR #10) | Perceived speed |
| 6 | Migrate tabs to primitives (in progress), verified with `tsc` + `bun test` + bundle | Consistency |
| 7 | Motion + reduced-motion pass (**done**: enter animations for modal/toast/backdrop, reduced-motion respected) | Polish |
| 8 | Typography/font decision: **Geist + Geist Mono self-hosted** (done: `src/web/public/fonts`, variable woff2) | Identity |
