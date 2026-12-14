# Focuzzz brand

Use **Focuzzz** with a capital F and three lowercase z’s. The open circle reads as a clock and the F joins a check mark. Keep the wordmark horizontal in both English and Arabic. The final three letters share the accent color. Use “Focus better. Achieve more.” when the surface has room for a tagline.

## Logo files

![Focuzzz](../public/brand/logo-light.svg)

| Surface | Editable master |
| --- | --- |
| White or pale backgrounds | [Light lockup](../public/brand/logo-light.svg) |
| Navy backgrounds | [Dark lockup](../public/brand/logo-dark.svg) |
| Single ink | [Purple](../public/brand/logo-purple.svg), [navy](../public/brand/logo-navy.svg), [white](../public/brand/logo-white.svg) |
| Small or square placement | [Symbol](../public/brand/logo-symbol.svg), [favicon](../public/brand/favicon.svg), [app icon](../public/brand/app-icon.svg) |
| Branded surfaces | [Splash](../public/brand/splash.svg), [social preview](../public/brand/social-preview.svg) |

The mark and wordmark use vector paths. Edit [scripts/brand.mjs](../scripts/brand.mjs) and run `node scripts/brand.mjs` to regenerate the set, including the PNG exports and Next.js icon. This overwrites the generated brand files. Keep one quarter of the symbol width clear on each side. Use the symbol alone when the full wordmark cannot fit at a readable size. Preserve aspect ratio and draw no additional outlines or shadows on the logo.

## Color, type and imagery

Use vivid purple `#7029F5` for the main action, navy `#09052B` for primary text, white for panels and `#F7F5FF` for the light workspace background. Use pale purple `#C39FFF` for dark-mode links. DM Sans and IBM Plex Sans Arabic are served locally. Keep numerals clear in timers and avoid letter spacing in Arabic.

The mountain cabin is the focus scene. Leave clear space behind the timer. Mirror the landscape in right-to-left layouts and keep the logo in its original orientation. Use the smaller illustrations for onboarding, task planning, collaboration and achievements. Keep essential information in live text.

## Illustration sources

The built-in OpenAI image generation tool produced two original illustrations. The web assets are local, optimized WebP files. The SVG logo is independently drawn in code. The following prompts document the artwork.

**[Lake](../public/brand/lake.webp)**

> Create a wide 2.6:1 edge to edge panoramic landscape illustration for a premium study timer. Clean, beautifully crafted layered modern vector travel poster art. A serene alpine lake and lavender violet mountains receding in the distance, pale lilac sky with delicate wispy peach clouds, glowing round cream sun above the horizon at 55 percent from left, three tiny flying birds, reflections streaked in the water. A charming angular A-frame study cabin on a rocky lake promontory on the RIGHT at 76 percent from left with warm golden glowing windows and chimney smoke, dark violet fir trees framing the right edge, little jetty. Distinct silhouetted pines in layers, atmospheric aerial perspective, exquisite flat graphic details with tasteful grain, lush, peaceful. Entire palette of periwinkle, blue-violet, lilac and peach light. Left third fades into misty near-white light lavender, low detail. No text, no UI, no borders, no people.

**[Plan](../public/brand/plan.webp), [timer](../public/brand/timer.webp), [library](../public/brand/library.webp) and [trophy](../public/brand/trophy.webp)** were exported from the four quadrants.

> A square four-panel contact sheet for a premium productivity app. Four EQUAL 1:1 SQUARE full bleed illustrations in an exact two-by-two grid, NO gaps, no frames, no text anywhere. Each quadrant is an independent illustration with all focal points centered and generous space at edges. A unified style of crisp soft vector digital illustration with gentle shadows, rich violet and periwinkle, pale lavender skies, small golden-peach highlights, cream, navy. Fresh minimal delightful and sophisticated editorial product art. Top left: a lovely study desk still life, large white rounded checklist card with three purple checkmarks and lavender lines, a yellow pencil, little potted plant, few sparkles, VERY pale lavender background fading almost to white. Top right: a large white round analog kitchen focus timer in a soft purple mountain valley by a meandering river with pastel sunset. Bottom left: two friendly university students at a shared table working on laptops in a cozy purple library with a large arched window, bookshelves and hanging lamp. Bottom right: a golden trophy with star in center, lavender steps and rising purple bar chart, floating sparkles and leafy stems. No numbers or words, perfect 2 by 2 equal size tiled grid.
