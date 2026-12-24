# Folio static vendor bundles

Third-party JS/CSS dropped into the static dir as plain files so the SPA can
reference them via `<script>` / `<link>` tags without a build step.  Each
entry below records the **source-of-truth URL**, the **version**, and a
**sha256** so future bumps can be reproduced byte-for-byte.

To re-vendor any of these, run from a tmp dir:

```bash
npm pack <pkg>@<version>          # produces <pkg>-<version>.tgz
tar xzf <pkg>-<version>.tgz       # extracts to ./package/
cp package/<dist-file> <vendor-path>
sha256sum <vendor-path>           # confirm the digest matches below
```

## codemirror.min.js + codemirror.min.css — code editor

- **Package:** legacy CodeMirror 5 single-file build.
- See `app.js` / `conflicts.js` for usage.
