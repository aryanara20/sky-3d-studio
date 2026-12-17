# Third-Party Notices

Sky 3D Studio — World Edition and its MCP server are licensed under the
MIT License (see `LICENSE`). Third-party components keep their own licenses:

## MCP server (`mcp/sky3d-mcp-server.mjs`)

- **Zero third-party dependencies.** The server imports only Node.js
  built-ins (`node:fs`, `node:path`, `node:crypto`, `node:zlib`), so no
  third-party license is pulled into the MCP package and `npm install` is
  not required. It deliberately does not depend on
  `@modelcontextprotocol/sdk` (the SDK v2 line is Apache-2.0; the older v1
  line is MIT), which keeps the whole MCP package MIT-only.
- It implements the Model Context Protocol wire format (JSON-RPC 2.0 over
  stdio) for Muse, Hermes, Claude Code, Claude Desktop, and Codex.
  Product names belong to their respective owners; this project is not
  affiliated with or endorsed by Meta, Anthropic, OpenAI, or the Hermes
  project.

## Studio web page (`index.html`)

Loaded from CDNs at runtime, **not bundled** into this repository:

| Component | Version | License |
| --- | --- | --- |
| Three.js (incl. OrbitControls, GLTFExporter) | 0.160.0 (pinned) | MIT — Copyright © 2010–2023 three.js authors |
| Tailwind CSS Play CDN | 3.4.17 (pinned) | MIT — Copyright © Tailwind Labs, Inc. |
| Inter font (Google Fonts) | — | SIL Open Font License 1.1 |
| JetBrains Mono font (Google Fonts) | — | SIL Open Font License 1.1 |

If you redistribute the Studio page offline or bundle those components,
include their license texts. The Tailwind Play CDN is a development
convenience; for a production website, compile Tailwind or vendor the
pinned build instead.

## Generated assets

Skies (`.hdr`, `.png`, `.glb`) and recipes (`.json`) generated with this
software are yours to use, including commercially. The generator stamps
provenance (preset, seed, MIT) into HDR/PNG headers and the glTF asset
extras; you may keep or remove those stamps in your own pipeline.
