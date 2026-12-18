# Contributing to Critr

Keep each module focused on one responsibility. Biome limits files to 300 nonblank
lines, function bodies to 100 nonblank lines, and cognitive complexity to 20.
Extract cohesive helpers, components, or hooks when a unit grows. Avoid splitting
at arbitrary line numbers, compressing code, or suppressing checks to meet a limit.
Use explicit types and narrow nullable values without `any` or non-null assertions.

Run `npm run check`, `npm test`, and `npm run build` before committing.
Tests require FFmpeg.
