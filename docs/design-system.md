# Truthboard design system

Truthboard follows **Fluent 2's structure with Truthboard's own look** (decided 2026-12-13). We take Fluent's
token model, ramps, component sizes and states; we keep Truthboard green, Hanken Grotesk, and Newsreader for a
candidate's own words.

- Tokens: `prototype/tokens.css` (the source of truth for values).
- Live reference: `#/design` in the prototype renders every token and core component with the real styles.
- Fluent 2 reference: https://fluent2.microsoft.design (layout, typography, shapes, elevation, color).

## Principles

1. **Evidence first.** The candidate's work is the loudest thing on screen. Serif (Newsreader) is only ever
   their actual words; everything the product says is sans.
2. **Calm, not loud.** Apple blue is for primary buttons, Apple's accessible green (#248A3D) for toggles that are on; brand green is for the logo and selection, not big surfaces. Status colour always
   comes with words or an icon, never colour alone.
3. **Space groups things.** Separate sections with the spacing ramp before adding lines or boxes.
4. **No score theatre.** No combined numbers, rankings, gauges or "winner" styling. Gaps look like gaps, never
   like low scores.
5. **One way to do a thing.** One button per role, one card radius, one dialog shape. New patterns are added to
   `#/design` first.

## Tokens

Global tokens hold raw values (`--brand-80`, `--grey-88`, `--size-160`). **Alias tokens** say what a value is for
(`--colorBrandBackground`, `--colorNeutralStroke1`). Components use alias tokens only. Older names in
`styles.css` (`--ink`, `--line`, `--brand`…) now point at alias tokens and should not be used in new rules.

| Group | Tokens |
|---|---|
| Spacing | `--size-20` (2px) … `--size-560` (56px), 4px base; 2/6/10 for icon alignment |
| Radius | small 2 · medium 4 · large 8 · xlarge 12 · circular |
| Stroke | thin 1 · thick 2 · thicker 3 · thickest 4 |
| Elevation | `--shadow2/4/8/16/28/64` (key + ambient) |
| Type | `--font-size-100…1000`, `--line-height-100…1000`, weights regular/medium/semibold/bold |
| Motion | `--duration-fast/normal/slow`, `--curve-easy-ease`, `--curve-decelerate` |
| Color | brand ramp `--brand-10…160` (80 = Truthboard green); neutrals; alias neutral/brand/status |

### Action colors

| Use | Token | Hex | Notes |
|---|---|---|---|
| Primary button | `--colorActionBackground` | `#0071E3` | Apple's button blue. White text 4.7:1 (WCAG AA). |
| Primary button, hover | `--colorActionBackgroundHover` | `#0077ED` | |
| Primary button, pressed | `--colorActionBackgroundPressed` | `#006EDB` | |
| Toggle on | `--colorToggleOn` | `#248A3D` | Apple's accessible green. The knob position also shows the state. |
| Toggle off | (knob track) | `#CBD1D9` | |
| Brand (logo, selected tab underline) | `--colorBrandBackground` | `#0F3B31` | Truthboard green, `--brand-80`. Not used for buttons. |

### Type ramp (web)

| Style | Size / line height | Weight | Use |
|---|---|---|---|
| Caption 1 | 12 / 16 | regular, semibold | meta, hints, small buttons |
| Body 1 | 14 / 20 | regular, semibold | default text, controls |
| Subtitle 2 | 16 / 22 | semibold | card and section titles |
| Subtitle 1 | 20 / 26 | semibold | larger section titles |
| Title 2 | 28 / 36 | semibold | page titles |
| Title 1 | 32 / 40 | semibold | marketing headers |
| Large Title | 40 / 52 | semibold | landing hero |
| Work (Newsreader) | 17 / 28 | regular | candidate excerpts only |

## Layout

- Page side padding 32px desktop, 16px phone; **24px (`--size-240`) below the main content on every page**.
- Page header: title (Title 2) and a **one-line** subtitle on the left, actions on the right. The header stays
  pinned under the top bar on desktop.
- Side panels pin under the header and scroll on their own. List-and-detail pages (Review, Shared with you) are
  fixed to the window with both panes scrolling independently.
- Gaps: 16px between cards, 24px card padding.

## Components

| Component | Spec |
|---|---|
| Button | small 24 / medium 32 / large 40 high; radius 4; Body 1 semibold (Caption 1 on small). Roles: primary (Apple blue `colorActionBackground` #0071E3, white text 4.7:1), secondary (outline), subtle (no border). One primary per area. |
| Input / select | 32 high, radius 4, 1px border with accessible bottom stroke; focus = 2px brand underline. Labels Body 1 semibold above the field. |
| Card / panel | white, 1px `colorNeutralStroke1`, radius 8, padding 24, no shadow. |
| Dialog | radius 12, `shadow64`; title Subtitle 1; actions bottom-right, primary last. |
| Popover / menu / toast | radius 12 (toast 8), `shadow16`. |
| Badge | 20 high, circular, Caption 1 semibold; tones neutral / success / warning / info. |
| Callout | radius 4, one line where possible, icon + text, status tone. No explanatory banners about how the product works. |
| Tabs | underline tabs for views (3px brand indicator); filled tabs for filters. |
| Focus | 2px `colorStrokeFocus2` outline, 2px offset, on every interactive control. |

## Writing

Sentence case; short, plain words; one-line subtitles; no banners explaining the product's nature (customers know
it masks identity). Never "fit", "qualified", "rank", or "verified" for anything not verified.
