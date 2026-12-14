# What a feed reader saw before t337

`feed-content.py` run on the build of `4bc2660` (before t337): the ten entries in
`feed.xml` as a reader shows them, meaning `<content>` without CSS or JavaScript
and without relying on `xml:base`. 190 errors in all, zero after t337.

| # | Article | What went wrong |
|---|---------|-----------------|
| 1 | One Engine, Four Worlds | 10 images and 2 links root-relative (`/log/…`). All three comparisons left as raw controls: 29 dead buttons, "Left:/Right:" tab rows, the hint text, the slider knob, both layers stacked with their labels as loose text after them, and a `compare.js` script tag. The YouTube preview's poster was relative and shown twice (player plus the hidden print copy), plus a duplicate "Watch on YouTube" line. |
| 2 | Six G-Buffers, Zero Seams | Same as 1: 12 relative images, 1 relative link, four comparisons with 14 dead buttons and loose labels, duplicate YouTube poster. |
| 3 | CoreCAD | Legacy YouTube `<iframe>` (most readers drop it) inside a frame with `height:0` inline style, so the print poster after it could be hidden too. 3 relative images. |
| 4 | Teaching a Diffusion Model… | 6 relative images (YouTube poster counted twice), 1 relative link. |
| 5 | Butterfly Meadow | 5 relative images. |
| 6 | Image Forge | Relative video poster, 2 relative images, 1 relative link. |
| 7 | Noatun: six days under water | Legacy YouTube iframe as in 3; 5 relative images. |
| 8 | The editor retires | 7 relative images. |
| 9 | The Sea Gets Its Close-Up | Two `<video>` with relative `src` and `poster`; 1 relative image. |
| 10 | The Wind Has an Opinion | Two `<video>` with relative `src` and `poster`. |

The deferred Noatun images (t320) already had a real `src` (native lazy
loading) and needed only the absolute URL. None of the ten carried a WASM
demo; the four demo articles (2025) had the canvas, dead buttons and inline
scripts, now replaced in the feed by one sentence and a link to the article.
