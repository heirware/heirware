# Heirware brand

<p align="center">
  <img src="logo/heirware-logo.svg" alt="Heirware" width="360">
</p>

## The mark: Guardian Ring

Five guardians stand in a ring. Three are lit and joined around a keyhole: **any 3 of 5 guardians can open it, and nobody can open it alone.** That's the release rule at the heart of Heirware, drawn as simply as we could.

- **Amber dots:** the three guardians whose shares release the escrow.
- **Outlined dots:** the guardians who aren't needed this time.
- **Keyhole:** the sealed bundle and user data they unlock together.

## Files

| Use | File |
| --- | --- |
| Logo, light backgrounds | [`logo/heirware-logo.svg`](logo/heirware-logo.svg) · [PNG](png/heirware-logo-1200.png) |
| Logo, dark backgrounds | [`logo/heirware-logo-on-dark.svg`](logo/heirware-logo-on-dark.svg) · [PNG](png/heirware-logo-on-dark-1200.png) |
| Stacked logo (square spaces) | [`logo/heirware-logo-stacked.svg`](logo/heirware-logo-stacked.svg) · [`…-on-dark.svg`](logo/heirware-logo-stacked-on-dark.svg) |
| Mark only | [`logo/heirware-mark.svg`](logo/heirware-mark.svg) · [`…-on-dark.svg`](logo/heirware-mark-on-dark.svg) · [PNG](png/heirware-mark-512.png) |
| One colour (print, engraving, stamps) | [`logo/heirware-logo-mono-pine.svg`](logo/heirware-logo-mono-pine.svg) · [`…-mono-white.svg`](logo/heirware-logo-mono-white.svg) · same for `mark` |
| Wordmark only | [`logo/heirware-wordmark.svg`](logo/heirware-wordmark.svg) · [`…-on-dark.svg`](logo/heirware-wordmark-on-dark.svg) |
| Favicon | [`icon/favicon.svg`](icon/favicon.svg) · [`icon/favicon.ico`](icon/favicon.ico) (16, 32, 48) |
| App / PWA icons | [`icon/icon-512.png`](icon/icon-512.png) · [`icon/icon-192.png`](icon/icon-192.png) · [`icon/apple-touch-icon.png`](icon/apple-touch-icon.png) |
| GitHub org, npm, PyPI, pub.dev avatars | [`icon/avatar-1024.png`](icon/avatar-1024.png) (square; the site crops it) |
| GitHub social preview (1280 × 640) | [`social/social-preview.png`](social/social-preview.png) |
| Colour and font variables | [`tokens.css`](tokens.css) |

All text in the SVGs is converted to outlines, so the files render the same everywhere without fonts installed.

## Colour

| Name | Hex | Use |
| --- | --- | --- |
| Pine | `#12302A` | Primary ink; dark backgrounds |
| Night | `#0D1F1B` | Deepest background (terminals, code) |
| Amber | `#C07A12` | Accent: the three guardians. Graphics and large text only |
| Amber light | `#E6B566` | Accent text on Pine or Night |
| Cream | `#F4F1E8` | Text and mark on dark backgrounds |
| Mist | `#F1F3EF` | Light page background |
| Slate | `#3B4A46` | Body text on light backgrounds |

Contrast (WCAG 2.x):

- Pine on white: 14.2:1
- Slate on Mist: 8.3:1
- Cream on Pine: 12.6:1
- Amber light on Pine: 7.5:1
- Amber on white: **3.5:1**. That passes for graphics and for text 24 px or larger, but not for body text. Use Pine or Slate for small text.

## Type

- **Display and wordmark:** [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk), 600 weight, tracking −2%.
- **Body:** [Inter](https://fonts.google.com/specimen/Inter).
- **Code and CLI:** [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono).

All three are under the SIL Open Font License 1.1. The wordmark is always written in lower case: **heirware**. In running text, write **Heirware**.

## Using the logo

- **Clear space:** leave at least the width of one amber dot (about 1/6 of the mark's height) on every side.
- **Minimum size:** use the full mark down to 24 px. Below that, use `icon/favicon.svg`, which drops the joining lines and has bigger dots so it stays legible at 16 px.
- **Backgrounds:** use the normal files on white, Mist or light photos. Use the `on-dark` files on Pine, Night or dark photos. On a busy or coloured background, use a one-colour file.

Please **don't**:

- recolour the guardians, or light more or fewer than three
- rotate, stretch or outline the mark
- redraw the wordmark in another font
- add effects (shadows, gradients, glows)
- place the full-colour logo on Amber; use the mono Pine version there

## Licence and trademark

The logo files are shared so people can refer to Heirware: in articles, talks, integrations, and "this app has a Heirware will" badges. Please don't use them in a way that suggests Heirware endorses your product, and don't use them as your own product's logo.

The Heirware code is Apache-2.0 and the specification is CC BY 4.0 (see [`../NOTICE`](../NOTICE)). Neither licence grants rights to the Heirware name or logo.
