# Dashboard design system

Direction: **Precision Console** — dark, flat, editorial, dense but calm.
Reference points: Vercel Geist (color/type scales, materials), GitHub Primer
(primitives), IBM Carbon dashboard guidance (hierarchy, metric restraint),
Linear Method (focus), OpenRouter (AI-gateway information architecture).

## Principles

1. One type scale, nothing below 11px.
2. Elevation comes from surface steps and a single hairline border, never from
   inset highlights or drop shadows. Shadows are reserved for menus and modals.
3. Indigo is meaning: primary action, active navigation, focus, links, selected
   rows. Status colors appear only as a dot, label or tinted badge.
4. Numbers are first class: right-aligned, `font-mono tabular-nums`.
5. One border per divider; prefer `divide-y` over nested boxes.
6. Motion is 120–180ms on opacity/transform and respects reduced motion.

## Tokens

Defined in `src/styles/tokens.css` and consumed through Tailwind utilities:

- Text: `text-micro` 11, `text-meta` 12, `text-body-sm` 13, `text-body` 14,
  `text-section` 16, `text-page` 20, `text-metric` 24.
- Surfaces: `bg-canvas`, `bg-subtle`, `bg-surface-1`…`bg-surface-4`.
- Lines: `border-line`, `border-line-subtle`, `border-line-strong`,
  `border-line-input`.
- Text colors: `text-fg`, `text-fg-muted`, `text-fg-subtle`, `text-fg-disabled`.
- Radius: `rounded-control` (6), `rounded-card` (8), `rounded-modal` (12).
- Shadows: `shadow-popover`, `shadow-modal`.

## Components

Shared primitives live in `src/web/components/ui/`:

`Card`, `CardHeader`, `CardBody`, `CardTitle`, `Button`, `IconButton`, `Badge`,
`Input`, `Textarea`, `Select`, `Field`, `TableShell`, `TableHead`, `TableBody`,
`Th`, `ThNumeric`, `Td`, `TdNumeric`, `Tr`, `Modal`, `EmptyState`, `Skeleton`,
`SkeletonRows`, `Toggle`, `PageHeader`, `Toolbar`, `Stat`, `cn`.

Conventions:

- Start a page with `PageHeader`; put filters and primary actions in its
  `actions` slot or in the `children` row.
- Tables: `Toolbar` above, sticky `TableHead`, 44px rows, hover
  `bg-surface-2`, actions revealed on hover/focus but keyboard reachable.
- Status: dot + label. Badges only for categories.
- Empty and loading states mirror the final layout (`EmptyState`,
  `SkeletonRows`).
