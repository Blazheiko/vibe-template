# Self-hosted Inter (feat-302, Р12)

The app font is served from its own origin: no Google Fonts request, nothing outside
`font-src 'self'`, and the service worker stores the files on install (`PRECACHE_FILES` in
`src/utils/sw-precache.ts`), so the font works offline. The `@font-face` rules are at the top of
`src/styles.css`.

The files are static with stable names on purpose: an npm font package would emit hashed
`dist/assets/inter-*.woff2` names that `PRECACHE_FILES` cannot list.

## Source

- Font: Inter by The Inter Project Authors (https://github.com/rsms/inter), Google Fonts
  build `v20` (last modified 2025-09-10), variable `wght` axis 100–900, normal style.
- Package: `@fontsource-variable/inter@5.3.0` from the npm registry
  (https://www.npmjs.com/package/@fontsource-variable/inter), tarball integrity
  `sha512-OupL48va4JNofb97w6NYeF9S7W/kHNKM0Er8Dem5nqi4jeOLrVJDoE8tZEpnMJmtkvNbB1EIPPwHcdkF6b1oUA==`.
  It is not a dependency: the three files below were copied out of it and renamed.

| File                        | Package file                              | Subset      | Bytes  |
| --------------------------- | ----------------------------------------- | ----------- | ------ |
| `inter-var-latin.woff2`     | `files/inter-latin-wght-normal.woff2`     | `latin`     | 48 256 |
| `inter-var-latin-ext.woff2` | `files/inter-latin-ext-wght-normal.woff2` | `latin-ext` | 85 068 |
| `inter-var-cyrillic.woff2`  | `files/inter-cyrillic-wght-normal.woff2`  | `cyrillic`  | 18 748 |

The `unicode-range` of each `@font-face` is the one from the package's `index.css`, so a
browser downloads only the subsets a page actually uses (an English page loads `latin` only).

## Licence

SIL Open Font License 1.1, full text in [`OFL.txt`](./OFL.txt) (the package's `LICENSE`). The
licence travels with the files, which is why `OFL.txt` lives next to them.

## Updating

1. `npm pack @fontsource-variable/inter@<version>` in an empty directory and check the
   tarball integrity against `npm view @fontsource-variable/inter@<version> dist.integrity`.
2. Copy the three `*-wght-normal.woff2` files under the names above, copy `LICENSE` to
   `OFL.txt`, and take the `unicode-range` values from its `index.css`.
3. Update the version, integrity and sizes here.
