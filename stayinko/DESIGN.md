---
name: StayInKo
description: One integrated board for foreigners in Korea: memories, evidence-checked rooms, help and free talk. Live in Korea. Share your memories.
colors:
  brand: "#F97316"
  primary: "#C2410C"
  primary-pressed: "#9A3412"
  background: "#FFFFFF"
  surface: "#FFFFFF"
  surface-warm: "#FFF1E0"
  soft: "#FFF1E0"
  badge-bg: "#FFEDD5"
  badge-text: "#9A3412"
  text: "#1A1A1A"
  text-muted: "#5F5348"
  border: "#EAD9C2"
  control-border: "#7A6A56"
  danger: "#B3261E"
  warning-bg: "#FFF4E0"
typography:
  ui:
    fontFamily: "Pretendard, system-ui, -apple-system, 'Segoe UI', sans-serif"
    note: "English/Korean/UI. SIL Open Font License 1.1, commercial use allowed."
  display:
    fontFamily: "'Noto Serif KR', Georgia, 'Times New Roman', serif"
    note: "Headings, board tabs, post titles, prices. Weight 700. SIL OFL 1.1."
  scale:
    xs: "0.75rem"
    sm: "0.8125rem"
    md: "0.875rem"
    base: "1rem"
    lg: "1.125rem"
    xl: "1.25rem"
    2xl: "1.5rem"
    3xl: "clamp(1.75rem, 4vw, 2.25rem)"
rounded:
  default: "4px"
  avatar: "50%"
  create-plus: "999px"
spacing:
  gutter: "clamp(1rem, 4vw, 2rem)"
  section: "clamp(1.5rem, 4vw, 2.6rem)"
  header-height: "56px"
  touch-target: "44px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "{rounded.default}"
    minHeight: "{spacing.touch-target}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    borderColor: "{colors.control-border}"
    rounded: "{rounded.default}"
  chip:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.border}"
    rounded: "{rounded.default}"
  chip-current:
    backgroundColor: "{colors.text}"
    textColor: "#FFFFFF"
  board-tab:
    fontFamily: "{typography.display.fontFamily}"
    fontWeight: 700
    textColor: "{colors.text-muted}"
    currentBorderColor: "{colors.primary}"
  create-plus:
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "{rounded.create-plus}"
    size: "48px mobile / 56px desktop"
---

# StayInKo design

Extracted from the live site on 2026-12-25 (extract-design-md step).
This file describes what is already built; it is not a redesign.
Source of truth in code: `dist/style.css` `:root` tokens.

## Direction

Newspaper/board, not cards. Sections are separated by divider lines,
titles and prices are large, time/views/meta are small and muted.
One accent color (brand orange); everything else is black, warm gray,
and white. No gradients, no pastel badge walls, no big radii, no
shadows, no glassmorphism, no parallax, no bento grid: those read as
generic AI templates and fight the plain board look.

## Layout (confirmed 2026-12-25, do not change without the owner)

- One integrated board. Top menu: **All · Memories · Rooms available ·
  Looking for a room · Help · Free talk**. Home headline: "Live in
  Korea. Share your memories."
- Bottom menu (mobile): **Home · Search · + · Messages · My**.
  The center `+` opens a post-type sheet: memory, room available,
  looking for a room, help, free talk.
- Help is the old questions (request/question/offer); Free talk is the
  old living info (general/travel/food/language/beauty). Old posts keep
  showing under the new tabs. Memories are photo + a sentence or two,
  optional place/tag, and collect in My > My Korea Memories.
- Desktop: bottom menu hidden (no duplicate menu), only the round
  `+` shows at bottom center. Main column is 560px.
- My page is settings-style (profile, list rows, dividers).
  Community is feed-style (avatar, text, like/comment/share, dividers).

## Language and type

- English is the default (foreign users); Korean is a toggle.
  Menus are English by default and Korean in Korean mode.
- Pretendard for UI/body, Noto Serif KR 700 for headings, board tabs,
  post titles and prices. Both SIL OFL 1.1: commercial use and web
  embedding allowed; the font files themselves must not be sold alone.
- Fonts load via `<link>` in each HTML head, never `@import` inside
  `style.css` (that delayed the serif on first paint). The display
  stack falls back to Georgia/serif only, never to a sans.
- Inputs stay 16px on phones so iOS does not auto-zoom.

## Color rules

- `--brand #F97316` is the logo/brand orange. `--primary #C2410C` is
  the darker orange used where white text sits on it (contrast).
- Background is white `#FFFFFF`. Ivory and deep-green/emerald
  backgrounds were tried and rejected by the owner; do not revive.
- Evidence/help marks are plain orange text, not pastel badges.
- Provider brand marks keep their own colors (Kakao yellow, Apple
  black); everything else uses the tokens above.

## Interaction

- Smooth color/background transitions, button press scale, hover
  background on list rows (hover-capable devices only), scroll reveal
  with stagger, photo carousel with scroll snap on narrow screens,
  native `<details>` accordion, toast for short confirmations.
- All motion respects `prefers-reduced-motion`.
- Empty, loading (skeleton), and error states are designed, not blank.
- Primary vs secondary buttons are visually distinct.

## Accessibility floor

- Touch targets at least 44px. Visible `:focus-visible` outline in
  primary orange. Muted text `#5F5348` on white; do not lighten it.
- No horizontal scroll at 375px/390px; header (logo, language,
  login/signup, 4 icons) fits one line without clipping the logo.

## Unknown / not extracted

- Hover states for operator/admin screens and exact operator sidebar
  spacing were not re-measured for this file; read `dist/style.css`
  before changing them instead of guessing from this document.
