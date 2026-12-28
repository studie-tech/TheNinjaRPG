WebGL 1 texture styles must skip the WebGL 2-only texture comparison state.
PixiJS applies this guard to both CommonJS and ES module distributions
to prevent `INVALID_ENUM` errors. Verify WebGL 1 compatibility when updating PixiJS.

`GlTextureSystem` also never re-creates a destroyed texture source: `bind` swaps in
`Texture.EMPTY`, `getGlSource` hands back the empty texture's GPU data for any other path
(render targets, unbind, text uploads), and `updateStyle` skips a source whose style is
gone. Destroyed sources have a null style, which crashed `applyStyleParams`
(Sentry THENINJARPG-359, "reading 'addressModeU'").

Three.js releases a WebGL program with its last material. The travel renderer
sets `idleProgramLimit` to retain a bounded set across sector unloads. The
browser ESM patch reuses Three's cache keys and frees idle programs on eviction
or renderer disposal. Other renderers keep the default lifetime. When upgrading
Three, check shader links on a return trip through several villages.
