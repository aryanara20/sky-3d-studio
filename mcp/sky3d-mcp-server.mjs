#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rama Nararya Anuraga (SAVOSARENTEAM)
//
// Sky 3D Studio - World Edition MCP Server v2.0.0
// Zero-dependency Model Context Protocol server over stdio.
// Works with Muse, Hermes, Claude Code, Claude Desktop, and Codex:
// every client launches this same file as a local stdio subprocess.
//
// License note: this file is MIT and imports only Node.js built-ins
// (node:fs, node:path, node:crypto, node:zlib). It intentionally does NOT
// depend on @modelcontextprotocol/sdk, so no third-party license (the SDK
// v2 line is Apache-2.0) is pulled into the package and npm install is not
// required. See LICENSE and THIRD_PARTY_NOTICES.md.
//
// Security model:
// - stdout carries JSON-RPC only; all logging goes to stderr.
// - File writes are confined to SKY3D_OUTPUT_DIR (default: ./sky3d-output
//   under the working directory the client launched the server from).
//   Absolute paths and ".." escapes outside that root are rejected,
//   symlinked targets are refused, and existing files are never
//   overwritten unless the caller passes overwrite: true explicitly.
// - Only .hdr (generate_sky_hdr), .png (generate_sky_png), and .glb
//   (generate_skydome_glb) outputs are allowed. Inputs are schema-checked
//   server-side; unknown preset IDs, unknown argument keys, unknown
//   recipe keys, and out-of-range values are errors, never silent
//   fallbacks.
// - No network access, no shell execution, no eval.
//
// The sky itself is a CPU port of the Studio GLSL shader (gradient, sun,
// Mie haze, FBM clouds, cirrus, stars, Milky Way, moon, aurora, horizon
// silhouettes), so headless output matches the Studio presets. Time is
// frozen at 0 for baked files; animated lightning does not flash in them.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";

const SERVER_INFO = { name: "sky3d-world-mcp", title: "Sky 3D Studio - World Skies", version: "2.0.0" };
const SUPPORTED_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const LEGACY_FALLBACK_VERSION = "2025-06-18";
const MAX_LINE_BYTES = 1024 * 1024;
const OUTPUT_ROOT = path.resolve(process.env.SKY3D_OUTPUT_DIR || path.join(process.cwd(), "sky3d-output"));

// 24 world & Nusantara presets, identical to the Studio page (index.html).
const SKY_PRESETS = [
  {
    "id": "senja_jawa",
    "name": "Senja Jawa (Golden Hour)",
    "category": "Nusantara",
    "elev": 8,
    "azim": 210,
    "sunSize": 1.3,
    "sunInt": 1.5,
    "exp": 1.05,
    "rayleigh": 1.2,
    "mie": 0.95,
    "fog": 0.24,
    "zenith": "#1d345c",
    "horizon": "#f58a42",
    "ground": "#241b16",
    "cCov": 0.48,
    "cDen": 0.72,
    "cScale": 2.2,
    "cWind": 0.35,
    "cTint": "#ffd0a1",
    "cirrus": true,
    "stars": 0.15,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 2,
    "twin": false
  },
  {
    "id": "pagi_kabut_merapi",
    "name": "Pagi Kabut Merapi",
    "category": "Nusantara",
    "elev": 14,
    "azim": 115,
    "sunSize": 1.1,
    "sunInt": 1.2,
    "exp": 1.0,
    "rayleigh": 0.9,
    "mie": 1.1,
    "fog": 0.44,
    "zenith": "#4c7ba6",
    "horizon": "#e8d7c3",
    "ground": "#2a332d",
    "cCov": 0.52,
    "cDen": 0.65,
    "cScale": 1.9,
    "cWind": 0.25,
    "cTint": "#fff2e3",
    "cirrus": true,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 2,
    "twin": false
  },
  {
    "id": "sunrise_bromo",
    "name": "Sunrise Penanjakan Bromo",
    "category": "Nusantara",
    "elev": 3,
    "azim": 95,
    "sunSize": 1.4,
    "sunInt": 1.6,
    "exp": 1.05,
    "rayleigh": 1.35,
    "mie": 1.2,
    "fog": 0.3,
    "zenith": "#1a2347",
    "horizon": "#ff6f42",
    "ground": "#1c181a",
    "cCov": 0.38,
    "cDen": 0.68,
    "cScale": 2.5,
    "cWind": 0.3,
    "cTint": "#ffb28a",
    "cirrus": true,
    "stars": 0.35,
    "milky": 0.1,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 2,
    "twin": false
  },
  {
    "id": "sunset_bali",
    "name": "Sunset Pantai Bali",
    "category": "Nusantara",
    "elev": 5,
    "azim": 255,
    "sunSize": 1.6,
    "sunInt": 1.7,
    "exp": 1.08,
    "rayleigh": 1.25,
    "mie": 1.1,
    "fog": 0.22,
    "zenith": "#2d2859",
    "horizon": "#ff6e54",
    "ground": "#1a2233",
    "cCov": 0.44,
    "cDen": 0.7,
    "cScale": 2.1,
    "cWind": 0.4,
    "cTint": "#ffc29e",
    "cirrus": true,
    "stars": 0.2,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 4,
    "twin": false
  },
  {
    "id": "siang_tropis",
    "name": "Siang Tropis Cerah",
    "category": "Nusantara",
    "elev": 64,
    "azim": 180,
    "sunSize": 0.9,
    "sunInt": 1.6,
    "exp": 1.0,
    "rayleigh": 1.1,
    "mie": 0.35,
    "fog": 0.16,
    "zenith": "#0e5bc4",
    "horizon": "#9cd7f7",
    "ground": "#2a4526",
    "cCov": 0.42,
    "cDen": 0.85,
    "cScale": 2.4,
    "cWind": 0.45,
    "cTint": "#ffffff",
    "cirrus": true,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 3,
    "twin": false
  },
  {
    "id": "mendung_hujan",
    "name": "Mendung Hujan Sore",
    "category": "Nusantara",
    "elev": 18,
    "azim": 200,
    "sunSize": 0.6,
    "sunInt": 0.35,
    "exp": 0.92,
    "rayleigh": 0.5,
    "mie": 0.4,
    "fog": 0.42,
    "zenith": "#2e3845",
    "horizon": "#6f7b87",
    "ground": "#1c2420",
    "cCov": 0.88,
    "cDen": 1.15,
    "cScale": 1.8,
    "cWind": 0.75,
    "cTint": "#9aa5b0",
    "cirrus": false,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 3,
    "twin": false
  },
  {
    "id": "malam_desa",
    "name": "Malam Desa & Bintang",
    "category": "Nusantara",
    "elev": -12,
    "azim": 180,
    "sunSize": 0.5,
    "sunInt": 0.05,
    "exp": 1.15,
    "rayleigh": 0.8,
    "mie": 0.15,
    "fog": 0.2,
    "zenith": "#050914",
    "horizon": "#14233b",
    "ground": "#0a0f0c",
    "cCov": 0.18,
    "cDen": 0.5,
    "cScale": 2.4,
    "cWind": 0.2,
    "cTint": "#4b6285",
    "cirrus": false,
    "stars": 1.45,
    "milky": 0.85,
    "moon": 1.1,
    "aurora": 0.0,
    "lightning": false,
    "sil": 3,
    "twin": false
  },
  {
    "id": "alpine_noon",
    "name": "Alpine Clear Noon",
    "category": "Day & Golden",
    "elev": 55,
    "azim": 165,
    "sunSize": 0.85,
    "sunInt": 1.65,
    "exp": 1.0,
    "rayleigh": 1.3,
    "mie": 0.25,
    "fog": 0.14,
    "zenith": "#0b4499",
    "horizon": "#9acbf0",
    "ground": "#2e3836",
    "cCov": 0.26,
    "cDen": 0.75,
    "cScale": 2.6,
    "cWind": 0.3,
    "cTint": "#ffffff",
    "cirrus": true,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 1,
    "twin": false
  },
  {
    "id": "mediterranean",
    "name": "Mediterranean Azure",
    "category": "Day & Golden",
    "elev": 44,
    "azim": 195,
    "sunSize": 1.0,
    "sunInt": 1.55,
    "exp": 1.02,
    "rayleigh": 1.25,
    "mie": 0.45,
    "fog": 0.18,
    "zenith": "#1261ba",
    "horizon": "#b5e2f7",
    "ground": "#1a3b52",
    "cCov": 0.2,
    "cDen": 0.65,
    "cScale": 2.8,
    "cWind": 0.25,
    "cTint": "#fffaf0",
    "cirrus": true,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 4,
    "twin": false
  },
  {
    "id": "sahara_haze",
    "name": "Sahara Heat Haze",
    "category": "Day & Golden",
    "elev": 32,
    "azim": 220,
    "sunSize": 1.5,
    "sunInt": 1.6,
    "exp": 1.05,
    "rayleigh": 0.7,
    "mie": 1.65,
    "fog": 0.45,
    "zenith": "#5785b0",
    "horizon": "#e8c08e",
    "ground": "#594127",
    "cCov": 0.12,
    "cDen": 0.45,
    "cScale": 3.0,
    "cWind": 0.4,
    "cTint": "#ffe3bd",
    "cirrus": true,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 1,
    "twin": false
  },
  {
    "id": "tokyo_dawn",
    "name": "Tokyo Pastel Dawn",
    "category": "Day & Golden",
    "elev": 6,
    "azim": 100,
    "sunSize": 1.2,
    "sunInt": 1.25,
    "exp": 1.05,
    "rayleigh": 1.1,
    "mie": 0.85,
    "fog": 0.26,
    "zenith": "#445e96",
    "horizon": "#f5b0c6",
    "ground": "#1c1d2b",
    "cCov": 0.35,
    "cDen": 0.62,
    "cScale": 2.3,
    "cWind": 0.28,
    "cTint": "#ffe0eb",
    "cirrus": true,
    "stars": 0.1,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 5,
    "twin": false
  },
  {
    "id": "nordic_dusk",
    "name": "Nordic Pink Dusk",
    "category": "Day & Golden",
    "elev": 2,
    "azim": 290,
    "sunSize": 1.1,
    "sunInt": 1.1,
    "exp": 1.05,
    "rayleigh": 1.2,
    "mie": 0.75,
    "fog": 0.28,
    "zenith": "#223154",
    "horizon": "#e089a0",
    "ground": "#1a2029",
    "cCov": 0.45,
    "cDen": 0.65,
    "cScale": 2.1,
    "cWind": 0.22,
    "cTint": "#f7c1d2",
    "cirrus": true,
    "stars": 0.35,
    "milky": 0.0,
    "moon": 0.3,
    "aurora": 0.0,
    "lightning": false,
    "sil": 1,
    "twin": false
  },
  {
    "id": "studio_softbox",
    "name": "Overcast Studio Softbox",
    "category": "Day & Golden",
    "elev": 45,
    "azim": 180,
    "sunSize": 2.5,
    "sunInt": 0.55,
    "exp": 1.0,
    "rayleigh": 0.4,
    "mie": 0.3,
    "fog": 0.35,
    "zenith": "#8f9ba8",
    "horizon": "#cfd7e0",
    "ground": "#4a5057",
    "cCov": 0.85,
    "cDen": 0.55,
    "cScale": 1.5,
    "cWind": 0.15,
    "cTint": "#eef2f7",
    "cirrus": false,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 0,
    "twin": false
  },
  {
    "id": "milky_way",
    "name": "Milky Way Desert Night",
    "category": "Night & Cosmic",
    "elev": -15,
    "azim": 180,
    "sunSize": 0.4,
    "sunInt": 0.0,
    "exp": 1.2,
    "rayleigh": 0.6,
    "mie": 0.1,
    "fog": 0.15,
    "zenith": "#03060f",
    "horizon": "#0d192e",
    "ground": "#0d0a08",
    "cCov": 0.08,
    "cDen": 0.4,
    "cScale": 2.5,
    "cWind": 0.15,
    "cTint": "#3b4e6b",
    "cirrus": false,
    "stars": 1.9,
    "milky": 1.4,
    "moon": 0.25,
    "aurora": 0.0,
    "lightning": false,
    "sil": 1,
    "twin": false
  },
  {
    "id": "arctic_aurora",
    "name": "Arctic Aurora Borealis",
    "category": "Night & Cosmic",
    "elev": -14,
    "azim": 180,
    "sunSize": 0.4,
    "sunInt": 0.0,
    "exp": 1.18,
    "rayleigh": 0.7,
    "mie": 0.15,
    "fog": 0.18,
    "zenith": "#040a14",
    "horizon": "#102936",
    "ground": "#0b141c",
    "cCov": 0.12,
    "cDen": 0.45,
    "cScale": 2.4,
    "cWind": 0.25,
    "cTint": "#4f857b",
    "cirrus": false,
    "stars": 1.5,
    "milky": 0.45,
    "moon": 0.4,
    "aurora": 1.65,
    "lightning": false,
    "sil": 1,
    "twin": false
  },
  {
    "id": "blood_moon",
    "name": "Blood Moon Eclipse",
    "category": "Night & Cosmic",
    "elev": -10,
    "azim": 205,
    "sunSize": 0.6,
    "sunInt": 0.05,
    "exp": 1.15,
    "rayleigh": 0.9,
    "mie": 0.3,
    "fog": 0.22,
    "zenith": "#0d060a",
    "horizon": "#45141c",
    "ground": "#12080a",
    "cCov": 0.32,
    "cDen": 0.65,
    "cScale": 2.2,
    "cWind": 0.3,
    "cTint": "#8c3b42",
    "cirrus": false,
    "stars": 1.25,
    "milky": 0.3,
    "moon": 1.85,
    "aurora": 0.0,
    "lightning": false,
    "sil": 2,
    "twin": false
  },
  {
    "id": "blue_hour",
    "name": "Blue Hour Twilight",
    "category": "Night & Cosmic",
    "elev": -3,
    "azim": 245,
    "sunSize": 0.8,
    "sunInt": 0.4,
    "exp": 1.08,
    "rayleigh": 1.4,
    "mie": 0.45,
    "fog": 0.22,
    "zenith": "#0c1b42",
    "horizon": "#3c68a8",
    "ground": "#101624",
    "cCov": 0.35,
    "cDen": 0.6,
    "cScale": 2.3,
    "cWind": 0.22,
    "cTint": "#87a8d9",
    "cirrus": true,
    "stars": 0.65,
    "milky": 0.15,
    "moon": 0.7,
    "aurora": 0.0,
    "lightning": false,
    "sil": 5,
    "twin": false
  },
  {
    "id": "monsoon_storm",
    "name": "Monsoon Supercell (Lightning)",
    "category": "Storm & Moody",
    "elev": 10,
    "azim": 190,
    "sunSize": 0.6,
    "sunInt": 0.25,
    "exp": 0.95,
    "rayleigh": 0.5,
    "mie": 0.5,
    "fog": 0.36,
    "zenith": "#151c26",
    "horizon": "#3d4d59",
    "ground": "#111717",
    "cCov": 0.94,
    "cDen": 1.35,
    "cScale": 1.7,
    "cWind": 1.25,
    "cTint": "#627382",
    "cirrus": false,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": true,
    "sil": 4,
    "twin": false
  },
  {
    "id": "volcanic_ash",
    "name": "Volcanic Ash & Ember",
    "category": "Storm & Moody",
    "elev": 12,
    "azim": 215,
    "sunSize": 1.3,
    "sunInt": 0.85,
    "exp": 0.98,
    "rayleigh": 0.6,
    "mie": 1.4,
    "fog": 0.4,
    "zenith": "#1c1716",
    "horizon": "#9e3e1c",
    "ground": "#1a1210",
    "cCov": 0.78,
    "cDen": 1.2,
    "cScale": 1.9,
    "cWind": 0.85,
    "cTint": "#b85c39",
    "cirrus": false,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": true,
    "sil": 2,
    "twin": false
  },
  {
    "id": "foggy_morning",
    "name": "Foggy Silent Morning",
    "category": "Storm & Moody",
    "elev": 15,
    "azim": 110,
    "sunSize": 1.6,
    "sunInt": 0.75,
    "exp": 1.0,
    "rayleigh": 0.5,
    "mie": 1.2,
    "fog": 0.65,
    "zenith": "#7d8c99",
    "horizon": "#d6dde3",
    "ground": "#37403e",
    "cCov": 0.65,
    "cDen": 0.55,
    "cScale": 1.8,
    "cWind": 0.15,
    "cTint": "#e3e8ed",
    "cirrus": false,
    "stars": 0.0,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 3,
    "twin": false
  },
  {
    "id": "cyberpunk_neon",
    "name": "Cyberpunk Neon Horizon",
    "category": "Fantasy & Sci-Fi",
    "elev": -2,
    "azim": 230,
    "sunSize": 1.5,
    "sunInt": 0.9,
    "exp": 1.12,
    "rayleigh": 1.0,
    "mie": 1.1,
    "fog": 0.32,
    "zenith": "#120b2e",
    "horizon": "#ff2a85",
    "ground": "#0c081a",
    "cCov": 0.45,
    "cDen": 0.8,
    "cScale": 2.2,
    "cWind": 0.55,
    "cTint": "#00e5ff",
    "cirrus": true,
    "stars": 0.75,
    "milky": 0.35,
    "moon": 0.0,
    "aurora": 0.4,
    "lightning": false,
    "sil": 5,
    "twin": false
  },
  {
    "id": "martian_dust",
    "name": "Martian Dust Sky",
    "category": "Fantasy & Sci-Fi",
    "elev": 24,
    "azim": 195,
    "sunSize": 0.65,
    "sunInt": 1.1,
    "exp": 1.02,
    "rayleigh": 0.6,
    "mie": 1.55,
    "fog": 0.46,
    "zenith": "#6e3a28",
    "horizon": "#d98a5b",
    "ground": "#4a2417",
    "cCov": 0.25,
    "cDen": 0.45,
    "cScale": 2.6,
    "cWind": 0.65,
    "cTint": "#e8a47b",
    "cirrus": true,
    "stars": 0.1,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 1,
    "twin": false
  },
  {
    "id": "magenta_rift",
    "name": "Magenta Rift (HD-2D Fantasy)",
    "category": "Fantasy & Sci-Fi",
    "elev": 12,
    "azim": 175,
    "sunSize": 1.4,
    "sunInt": 1.25,
    "exp": 1.08,
    "rayleigh": 1.1,
    "mie": 0.9,
    "fog": 0.28,
    "zenith": "#1f1147",
    "horizon": "#d946ef",
    "ground": "#150d26",
    "cCov": 0.5,
    "cDen": 0.75,
    "cScale": 2.1,
    "cWind": 0.4,
    "cTint": "#f5b8ff",
    "cirrus": true,
    "stars": 0.95,
    "milky": 0.9,
    "moon": 0.8,
    "aurora": 0.85,
    "lightning": false,
    "sil": 1,
    "twin": false
  },
  {
    "id": "twin_sun_desert",
    "name": "Twin-Sun Alien Desert",
    "category": "Fantasy & Sci-Fi",
    "elev": 16,
    "azim": 215,
    "sunSize": 1.5,
    "sunInt": 1.6,
    "exp": 1.05,
    "rayleigh": 0.95,
    "mie": 1.25,
    "fog": 0.3,
    "zenith": "#2c5478",
    "horizon": "#f0a860",
    "ground": "#4d321c",
    "cCov": 0.22,
    "cDen": 0.55,
    "cScale": 2.5,
    "cWind": 0.35,
    "cTint": "#ffe0b5",
    "cirrus": true,
    "stars": 0.05,
    "milky": 0.0,
    "moon": 0.0,
    "aurora": 0.0,
    "lightning": false,
    "sil": 1,
    "twin": true
  }
];

const PRESETS_BY_ID = new Map(SKY_PRESETS.map((p) => [p.id, p]));

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------
class ToolError extends Error {}

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkArgs(args, allowed, required) {
  if (!isPlainObject(args)) throw new ToolError("arguments must be an object.");
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) {
      throw new ToolError("Unknown argument '" + key + "'. Allowed: " + allowed.join(", ") + ".");
    }
  }
  for (const key of required) {
    if (args[key] === undefined) throw new ToolError("Missing required argument '" + key + "'.");
  }
}

function checkString(v, name, maxLen) {
  if (typeof v !== "string" || v.length === 0 || v.length > (maxLen || 256)) {
    throw new ToolError(name + " must be a non-empty string of at most " + (maxLen || 256) + " characters.");
  }
  return v;
}

function checkNumber(v, name, min, max) {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
    throw new ToolError(name + " must be a number between " + min + " and " + max + ".");
  }
  return v;
}

function checkBool(v, name) {
  if (typeof v !== "boolean") throw new ToolError(name + " must be a boolean.");
  return v;
}

function findPreset(presetId) {
  checkString(presetId, "presetId", 64);
  const p = PRESETS_BY_ID.get(presetId);
  if (!p) {
    const near = SKY_PRESETS.map((s) => s.id)
      .filter((id) => id.includes(presetId) || presetId.includes(id))
      .slice(0, 5);
    throw new ToolError(
      "Unknown presetId '" + presetId + "'." +
      (near.length ? " Did you mean: " + near.join(", ") + "?" : "") +
      " Call list_sky_presets to see all " + SKY_PRESETS.length + " valid IDs."
    );
  }
  return p;
}

// Recipe overrides: same keys and slider ranges as the Studio inspector.
const RECIPE_RANGES = {
  elev: [-15, 90], azim: [0, 360], sunSize: [0.3, 4], sunInt: [0, 3],
  exp: [0.4, 2.2], rayleigh: [0.1, 3], mie: [0, 2.5], fog: [0.02, 0.8],
  cCov: [0, 1], cDen: [0.1, 1.5], cScale: [0.8, 5], cWind: [0, 2],
  stars: [0, 2], milky: [0, 1.5], moon: [0, 2], aurora: [0, 2]
};
const RECIPE_COLORS = ["zenith", "horizon", "ground", "cTint"];
const RECIPE_BOOLS = ["cirrus", "lightning", "twin"];
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function applyRecipe(base, recipe, seedArg) {
  const p = Object.assign({}, base);
  let seed = 4281;
  if (recipe !== undefined) {
    if (!isPlainObject(recipe)) throw new ToolError("recipe must be an object of Studio parameter overrides.");
    for (const key of Object.keys(recipe)) {
      const v = recipe[key];
      if (key === "seed") {
        if (!Number.isInteger(v) || v < 0 || v > 4294967295) {
          throw new ToolError("recipe.seed must be an integer between 0 and 4294967295.");
        }
        seed = v;
      } else if (key === "sil") {
        if (!Number.isInteger(v) || v < 0 || v > 5) {
          throw new ToolError("recipe.sil must be an integer between 0 (Pure) and 5 (Skyline).");
        }
        p.sil = v;
      } else if (Object.prototype.hasOwnProperty.call(RECIPE_RANGES, key)) {
        const range = RECIPE_RANGES[key];
        p[key] = checkNumber(v, "recipe." + key, range[0], range[1]);
      } else if (RECIPE_COLORS.includes(key)) {
        if (typeof v !== "string" || !HEX_COLOR.test(v)) {
          throw new ToolError("recipe." + key + " must be a #rrggbb hex color.");
        }
        p[key] = v.toLowerCase();
      } else if (RECIPE_BOOLS.includes(key)) {
        p[key] = checkBool(v, "recipe." + key);
      } else {
        throw new ToolError(
          "Unknown recipe key '" + key + "'. Allowed: seed, sil, " +
          Object.keys(RECIPE_RANGES).join(", ") + ", " +
          RECIPE_COLORS.join(", ") + ", " + RECIPE_BOOLS.join(", ") + "."
        );
      }
    }
  }
  if (seedArg !== undefined) {
    if (!Number.isInteger(seedArg) || seedArg < 0 || seedArg > 4294967295) {
      throw new ToolError("seed must be an integer between 0 and 4294967295.");
    }
    seed = seedArg;
  }
  p.seed = seed;
  return p;
}

// ---------------------------------------------------------------------------
// Safe output paths: confined to OUTPUT_ROOT, extension-checked,
// symlink-refusing, no overwrite unless explicitly requested.
// ---------------------------------------------------------------------------
function resolveOutput(outputPath, extension) {
  checkString(outputPath, "outputPath", 512);
  if (outputPath.includes("\0")) throw new ToolError("outputPath must not contain NUL bytes.");
  if (path.extname(outputPath).toLowerCase() !== extension) {
    throw new ToolError("outputPath must end with '" + extension + "', got '" + outputPath + "'.");
  }
  const resolved = path.resolve(OUTPUT_ROOT, outputPath);
  const rel = path.relative(OUTPUT_ROOT, resolved);
  if (rel === "" || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    throw new ToolError(
      "outputPath '" + outputPath + "' escapes the allowed output directory (" + OUTPUT_ROOT + "). " +
      "Use a path inside it, or set SKY3D_OUTPUT_DIR in the MCP client config to widen the root."
    );
  }
  return resolved;
}

function assertInsideRoot(realRoot, realTarget) {
  const rel = path.relative(realRoot, realTarget);
  // rel === ".." is a symlink landing exactly one level above the root;
  // it must be rejected just like deeper "../" escapes.
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    throw new ToolError("Refusing to write through a symlinked directory that leaves " + OUTPUT_ROOT + ".");
  }
}

function writeFileSafely(resolved, data, overwrite) {
  fs.mkdirSync(OUTPUT_ROOT, { recursive: true });
  const parent = path.dirname(resolved);
  const realRoot = fs.realpathSync(OUTPUT_ROOT);
  // Check the deepest existing ancestor BEFORE mkdir, so a symlinked
  // parent cannot even create directories outside the root.
  let ancestor = parent;
  while (!fs.existsSync(ancestor)) {
    const up = path.dirname(ancestor);
    if (up === ancestor) break;
    ancestor = up;
  }
  assertInsideRoot(realRoot, fs.realpathSync(ancestor));
  fs.mkdirSync(parent, { recursive: true });
  // Re-check after mkdir so a symlinked parent cannot smuggle the write out.
  assertInsideRoot(realRoot, fs.realpathSync(parent));
  let stat = null;
  try { stat = fs.lstatSync(resolved); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (stat && stat.isSymbolicLink()) {
    throw new ToolError("Refusing to write to a symbolic link: " + resolved);
  }
  if (stat && !stat.isFile()) {
    throw new ToolError("outputPath exists and is not a regular file: " + resolved);
  }
  if (stat && !overwrite) {
    throw new ToolError(
      "File already exists: " + resolved + ". Pass overwrite: true to replace it, or choose another outputPath."
    );
  }
  // Atomic write: temp file in the same directory, then rename.
  const tmp = path.join(parent, ".sky3d-" + crypto.randomBytes(6).toString("hex") + ".tmp");
  try {
    fs.writeFileSync(tmp, data, { flag: "wx" });
    fs.renameSync(tmp, resolved);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (ignore) { /* temp may not exist */ }
    throw e;
  }
  return resolved;
}

// ---------------------------------------------------------------------------
// CPU port of the Studio GLSL sky (evalSky). Colors are converted from
// sRGB hex to linear, matching THREE.Color uniforms in the Studio.
// Time is frozen at 0: clouds/aurora are still, lightning never flashes
// in a baked file (it is an animated Studio effect).
// ---------------------------------------------------------------------------
function hexToLinearRgb(hex) {
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    out[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return out;
}
const fract = (x) => x - Math.floor(x);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
function hash12(x, y) {
  let px = fract(x * 0.1031), py = fract(y * 0.1031), pz = fract(x * 0.1031);
  const d = px * (py + 33.33) + py * (pz + 33.33) + pz * (px + 33.33);
  px += d; py += d; pz += d;
  return fract((px + py) * pz);
}
function hash13(x, y, z) {
  let px = fract(x * 0.1031), py = fract(y * 0.1031), pz = fract(z * 0.1031);
  const d = px * (pz + 31.32) + py * (py + 31.32) + pz * (px + 31.32);
  px += d; py += d; pz += d;
  return fract((px + py) * pz);
}
function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return mix(
    mix(hash12(ix, iy), hash12(ix + 1, iy), ux),
    mix(hash12(ix, iy + 1), hash12(ix + 1, iy + 1), ux),
    uy
  );
}
function fbm(x, y) {
  let v = 0, a = 0.5;
  for (let i = 0; i < 5; i++) {
    v += a * noise2(x, y);
    const nx = 0.8 * x - 0.6 * y, ny = 0.6 * x + 0.8 * y;
    x = nx * 2.03 + 1.7; y = ny * 2.03 + 9.2;
    a *= 0.5;
  }
  return v;
}

function makeSkyContext(p) {
  const er = p.elev * Math.PI / 180, ar = p.azim * Math.PI / 180;
  const sun = [Math.cos(er) * Math.sin(ar), Math.sin(er), Math.cos(er) * Math.cos(ar)];
  const ml = Math.hypot(-sun[0], Math.max(0.28, Math.abs(sun[1]) + 0.25), -sun[2]);
  return {
    p: p,
    zenith: hexToLinearRgb(p.zenith),
    horizon: hexToLinearRgb(p.horizon),
    ground: hexToLinearRgb(p.ground),
    cTint: hexToLinearRgb(p.cTint),
    sun: sun,
    moonDir: [-sun[0] / ml, Math.max(0.28, Math.abs(sun[1]) + 0.25) / ml, -sun[2] / ml],
    seedOff: (p.seed * 0.173) % 100
  };
}

function silhouetteHeight(ctx, az) {
  const p = ctx.p, seedOff = ctx.seedOff;
  if (p.sil < 0.5) return 0;
  if (p.sil < 1.5) return 0.025 + 0.065 * fbm(az * 2.2 + seedOff, 1.5);
  if (p.sil < 2.5) {
    const peak = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(az * 1.5 + seedOff))), 3) * 0.12;
    return 0.02 + peak + 0.04 * fbm(az * 4.0, 2.0);
  }
  if (p.sil < 3.5) return 0.018 + 0.028 * noise2(az * 28.0 + seedOff, 3.0) + 0.015 * fbm(az * 6.0, 1.0);
  if (p.sil < 4.5) return 0.002;
  const b = Math.floor(az * 26.0);
  return 0.015 + (hash12(b, seedOff) > 0.35 ? 1 : 0) * hash12(b + 7.0, 2.0) * 0.085;
}

// Returns linear HDR [r, g, b] (before exposure) for a unit direction.
function evalSky(ctx, dx, dy, dz, silH) {
  const p = ctx.p, zen = ctx.zenith, hor = ctx.horizon, gnd = ctx.ground;
  const y = dy, seedOff = ctx.seedOff;
  const hGrad = Math.pow(clamp(Math.max(y, 0), 0, 1), 0.45 / Math.max(0.2, p.rayleigh * 0.65));
  let r = mix(hor[0], zen[0], hGrad), g = mix(hor[1], zen[1], hGrad), b = mix(hor[2], zen[2], hGrad);
  const haze = Math.exp(-Math.abs(y) / Math.max(0.03, p.fog * 0.65));
  const hazeK = 0.95 + p.mie * 0.2;
  r = mix(r, hor[0] * hazeK, haze * 0.72);
  g = mix(g, hor[1] * hazeK, haze * 0.72);
  b = mix(b, hor[2] * hazeK, haze * 0.72);

  const s = ctx.sun;
  const sunDotRaw = dx * s[0] + dy * s[1] + dz * s[2];
  const sunDot = Math.max(sunDotRaw, 0);
  const mieHalo = Math.pow(sunDot, 6) * 0.45 * p.mie + Math.pow(sunDot, 48) * 0.75 * p.mie;
  const sunMix = clamp(s[1] * 2.5, 0, 1);
  const sunCol = [
    mix(hor[0] * 1.4 + 0.4, 1.0, sunMix),
    mix(hor[1] * 1.4 + 0.2, 0.97, sunMix),
    mix(hor[2] * 1.4 + 0.05, 0.92, sunMix)
  ];
  r += sunCol[0] * mieHalo * p.sunInt;
  g += sunCol[1] * mieHalo * p.sunInt;
  b += sunCol[2] * mieHalo * p.sunInt;
  const sunRad = 0.018 * p.sunSize;
  const sunDisc = smoothstep(Math.cos(sunRad * 1.5), Math.cos(sunRad * 0.7), sunDotRaw);
  const discK = sunDisc * 6.0 * p.sunInt * smoothstep(-0.08, 0.04, y);
  r += sunCol[0] * discK; g += sunCol[1] * discK; b += sunCol[2] * discK;
  if (p.twin) {
    let tx = s[0] + 0.18, ty = s[1] + 0.09, tz = s[2] + 0.05;
    const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const td = dx * tx + dy * ty + dz * tz;
    const sd2 = smoothstep(Math.cos(sunRad * 1.1), Math.cos(sunRad * 0.5), td);
    const k = (sd2 * 4.5 + Math.pow(Math.max(td, 0), 32) * 0.6) * p.sunInt;
    r += 1.0 * k; g += 0.65 * k; b += 0.35 * k;
  }

  const nightMask = smoothstep(-0.02, 0.18, y);
  if (p.stars > 0.01 && y > 0) {
    const st = hash13(Math.floor(dx * 240) + seedOff, Math.floor(dy * 240) + seedOff, Math.floor(dz * 240) + seedOff);
    if (st > 0.992) {
      const twinkle = 0.7 + 0.3 * Math.sin(st * 400);
      const bright = Math.pow((st - 0.992) / 0.008, 2) * p.stars * twinkle * nightMask * 2.2;
      const warm = fract(st * 91.0);
      r += mix(0.75, 1.0, warm) * bright;
      g += mix(0.85, 0.9, warm) * bright;
      b += mix(1.0, 0.75, warm) * bright;
    }
  }
  if (p.milky > 0.01 && y > 0) {
    const gal = Math.exp(-Math.pow(Math.abs(dx * 0.65 + dy * 0.55 - dz * 0.45) * 4.2, 2));
    if (gal > 0.001) {
      const dust = fbm(dx / (y + 0.35) * 3.5 + seedOff, dz / (y + 0.35) * 3.5 + seedOff);
      const k = gal * dust * p.milky * 0.65 * nightMask;
      r += 0.32 * k; g += 0.42 * k; b += 0.68 * k;
    }
  }
  if (p.moon > 0.01 && y > -0.05) {
    const m = ctx.moonDir;
    const md = Math.max(dx * m[0] + dy * m[1] + dz * m[2], 0);
    const k = (smoothstep(0.9982, 0.9992, md) * 2.8 + Math.pow(md, 24) * 0.45) * p.moon;
    r += 0.85 * k; g += 0.92 * k; b += 1.0 * k;
  }
  if (p.aurora > 0.01 && y > 0.02) {
    const ax = dx / (y + 0.18) * 1.4, ay = dz / (y + 0.18) * 1.4;
    const wave = Math.sin(ax * 2.5 + fbm(ax, ay) * 4.0);
    const curtain = smoothstep(0.25, 0.95, wave * 0.5 + 0.5) * Math.exp(-Math.abs(y - 0.28) * 4.2);
    const t = smoothstep(0.15, 0.55, y);
    const k = curtain * p.aurora * 0.85;
    r += mix(0.05, 0.45, t) * k; g += mix(0.95, 0.22, t) * k; b += mix(0.52, 0.95, t) * k;
  }

  if (y > 0.01 && p.cCov > 0.01) {
    const cx = dx / (y + 0.14) * p.cScale + seedOff;
    const cy = dz / (y + 0.14) * p.cScale;
    const cBase = fbm(cx, cy);
    const cDetail = fbm(cx * 2.4, cy * 2.4);
    const cField = cBase * 0.72 + cDetail * 0.28;
    const thresh = mix(0.82, 0.22, p.cCov);
    let cloudAlpha = smoothstep(thresh, thresh + 0.32 / Math.max(0.25, p.cDen), cField);
    cloudAlpha *= smoothstep(0.01, 0.16, y);
    if (cloudAlpha > 0.001) {
      const silver = Math.pow(sunDot, 5) * 0.9 * (1 - cloudAlpha * 0.5);
      const litK = 0.85 + 0.55 * p.sunInt;
      const shade = clamp(cDetail * 1.15 + 0.15, 0, 1);
      const a = cloudAlpha * clamp(p.cDen, 0, 1);
      for (let i = 0; i < 3; i++) {
        const lit = ctx.cTint[i] * litK + sunCol[i] * silver;
        const dark = mix(zen[i], hor[i], 0.45) * 0.55;
        const cCol = mix(dark, lit, shade);
        if (i === 0) r = mix(r, cCol, a); else if (i === 1) g = mix(g, cCol, a); else b = mix(b, cCol, a);
      }
    }
    if (p.cirrus) {
      const ciX = dx / (y + 0.25) * (p.cScale * 1.9) + seedOff * 2.0;
      const ciY = dz / (y + 0.25) * (p.cScale * 1.9);
      const ci = smoothstep(0.56, 0.86, fbm(ciX * 2.2, ciY * 0.6));
      const a = ci * 0.28 * smoothstep(0.05, 0.25, y);
      if (a > 0.001) {
        r = mix(r, ctx.cTint[0] * 1.15, a);
        g = mix(g, ctx.cTint[1] * 1.15, a);
        b = mix(b, ctx.cTint[2] * 1.15, a);
      }
    }
  }

  if (y < 0) {
    const gMix = smoothstep(0.0, -0.25, y);
    r = mix(hor[0] * 0.75, gnd[0], gMix);
    g = mix(hor[1] * 0.75, gnd[1], gMix);
    b = mix(hor[2] * 0.75, gnd[2], gMix);
  } else if (p.sil > 0.5 && y < silH) {
    const a = smoothstep(silH, silH - 0.004, y);
    r = mix(r, mix(gnd[0] * 0.6, hor[0] * 0.38, 0.45), a);
    g = mix(g, mix(gnd[1] * 0.6, hor[1] * 0.38, 0.45), a);
    b = mix(b, mix(gnd[2] * 0.6, hor[2] * 0.38, 0.45), a);
  }
  return [Math.max(r, 0), Math.max(g, 0), Math.max(b, 0)];
}

// Equirectangular linear HDR pixels (exposure applied), row 0 = zenith.
function renderEquirect(p, width) {
  const height = width / 2;
  const ctx = makeSkyContext(p);
  const pixels = new Float32Array(width * height * 3);
  const silHeights = new Float32Array(width);
  const sinPhi = new Float64Array(width), cosPhi = new Float64Array(width);
  for (let x = 0; x < width; x++) {
    const phi = ((x + 0.5) / width - 0.5) * Math.PI * 2;
    sinPhi[x] = Math.sin(phi); cosPhi[x] = Math.cos(phi);
    silHeights[x] = silhouetteHeight(ctx, Math.atan2(cosPhi[x], sinPhi[x]));
  }
  for (let y = 0; y < height; y++) {
    const theta = (0.5 - (y + 0.5) / height) * Math.PI;
    const dy = Math.sin(theta), horiz = Math.cos(theta);
    for (let x = 0; x < width; x++) {
      const rgb = evalSky(ctx, horiz * sinPhi[x], dy, horiz * cosPhi[x], silHeights[x]);
      const o = (y * width + x) * 3;
      pixels[o] = rgb[0] * p.exp;
      pixels[o + 1] = rgb[1] * p.exp;
      pixels[o + 2] = rgb[2] * p.exp;
    }
  }
  return { width: width, height: height, pixels: pixels };
}

// ---------------------------------------------------------------------------
// Radiance .HDR writer with proper RLE scanlines (FORMAT=32-bit_rle_rgbe).
// ---------------------------------------------------------------------------
function buildHDR(p, width) {
  const img = renderEquirect(p, width);
  const W = img.width, H = img.height;
  const header = Buffer.from(
    "#?RADIANCE\n# Generated by Sky 3D Studio (MIT, Rama Nararya Anuraga)\n" +
    "# Preset: " + p.id + " (" + p.name + "), seed " + p.seed + "\n" +
    "FORMAT=32-bit_rle_rgbe\n\n-Y " + H + " +X " + W + "\n", "ascii");
  const chunks = [header];
  const scan = new Uint8Array(W * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3;
      const r = img.pixels[o], g = img.pixels[o + 1], b = img.pixels[o + 2];
      const v = Math.max(r, g, b);
      const d = x * 4;
      if (v > 1e-32) {
        const e = Math.ceil(Math.log2(v));
        const sc = Math.pow(2, -e) * 255.999;
        scan[d] = Math.min(255, Math.floor(r * sc));
        scan[d + 1] = Math.min(255, Math.floor(g * sc));
        scan[d + 2] = Math.min(255, Math.floor(b * sc));
        scan[d + 3] = clamp(e + 128, 0, 255);
      } else {
        scan[d] = scan[d + 1] = scan[d + 2] = scan[d + 3] = 0;
      }
    }
    const out = [2, 2, (W >> 8) & 0xff, W & 0xff];
    for (let ch = 0; ch < 4; ch++) {
      let i = 0;
      const byteAt = (j) => scan[j * 4 + ch];
      const runAt = (j) => {
        let n = 1;
        while (j + n < W && byteAt(j + n) === byteAt(j) && n < 127) n++;
        return n;
      };
      while (i < W) {
        const run = runAt(i);
        if (run >= 4) {
          out.push(128 + run, byteAt(i));
          i += run;
        } else {
          const start = i;
          i++;
          while (i < W && i - start < 128 && runAt(i) < 4) i++;
          out.push(i - start);
          for (let j = start; j < i; j++) out.push(byteAt(j));
        }
      }
    }
    chunks.push(Buffer.from(out));
  }
  return Buffer.concat(chunks);
}

// ---------------------------------------------------------------------------
// PNG writer (zlib built-in). LDR tone mapping matches the Studio:
// ACES filmic + gamma 1/2.2.
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function acesByte(v) {
  const c = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
  return Math.round(Math.pow(clamp(c, 0, 1), 1 / 2.2) * 255);
}
function buildPNG(p, width) {
  const img = renderEquirect(p, width);
  const W = img.width, H = img.height;
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    const rowOff = y * (1 + W * 3);
    raw[rowOff] = 0; // filter: None
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3;
      const d = rowOff + 1 + x * 3;
      raw[d] = acesByte(img.pixels[o]);
      raw[d + 1] = acesByte(img.pixels[o + 1]);
      raw[d + 2] = acesByte(img.pixels[o + 2]);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB
  const text = Buffer.from(
    "Software\0Sky 3D Studio (MIT, Rama Nararya Anuraga), preset " + p.id + ", seed " + p.seed, "latin1");
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("tEXt", text),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

// ---------------------------------------------------------------------------
// SkyDome .GLB: inverted sphere (48x32, like the Studio) with the baked
// equirect PNG as an unlit texture, double-sided.
// ---------------------------------------------------------------------------
function buildSkyDomeGLB(p, textureWidth, radius) {
  const png = buildPNG(p, textureWidth);
  const lonSegs = 48, latSegs = 32;
  const vertCount = (lonSegs + 1) * (latSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  let v = 0;
  for (let i = 0; i <= latSegs; i++) {
    const polar = (i / latSegs) * Math.PI;
    const dy = Math.cos(polar), horiz = Math.sin(polar);
    for (let j = 0; j <= lonSegs; j++) {
      const phi = (j / lonSegs - 0.5) * Math.PI * 2;
      const dx = horiz * Math.sin(phi), dz = horiz * Math.cos(phi);
      positions[v * 3] = dx * radius;
      positions[v * 3 + 1] = dy * radius;
      positions[v * 3 + 2] = dz * radius;
      normals[v * 3] = -dx; normals[v * 3 + 1] = -dy; normals[v * 3 + 2] = -dz;
      uvs[v * 2] = j / lonSegs;
      uvs[v * 2 + 1] = i / latSegs;
      v++;
    }
  }
  const indices = new Uint32Array(lonSegs * latSegs * 6);
  let k = 0;
  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const a = i * (lonSegs + 1) + j, b = a + lonSegs + 1;
      indices[k++] = a; indices[k++] = b; indices[k++] = a + 1;
      indices[k++] = b; indices[k++] = b + 1; indices[k++] = a + 1;
    }
  }
  const posBuf = Buffer.from(positions.buffer, positions.byteOffset, positions.byteLength);
  const norBuf = Buffer.from(normals.buffer, normals.byteOffset, normals.byteLength);
  const uvBuf = Buffer.from(uvs.buffer, uvs.byteOffset, uvs.byteLength);
  const idxBuf = Buffer.from(indices.buffer, indices.byteOffset, indices.byteLength);
  const parts = [posBuf, norBuf, uvBuf, idxBuf, png];
  const offsets = [];
  let total = 0;
  for (const part of parts) {
    offsets.push(total);
    total += part.length;
    total += (4 - (total % 4)) % 4;
  }
  const bin = Buffer.alloc(total);
  parts.forEach((part, i) => part.copy(bin, offsets[i]));
  const gltf = {
    asset: {
      version: "2.0",
      generator: "Sky 3D Studio MCP (MIT)",
      extras: { license: "MIT", presetId: p.id, seed: p.seed, author: "Rama Nararya Anuraga (SAVOSARENTEAM)" }
    },
    extensionsUsed: ["KHR_materials_unlit"],
    scene: 0,
    scenes: [{ name: "SkyDome", nodes: [0] }],
    nodes: [{ name: "SkyDome_" + p.id, mesh: 0 }],
    materials: [{
      name: "SkyDomeMaterial",
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 },
        metallicFactor: 0,
        roughnessFactor: 1
      },
      emissiveFactor: [1, 1, 1],
      emissiveTexture: { index: 0 },
      extensions: { KHR_materials_unlit: {} }
    }],
    meshes: [{
      name: "SkyDome_" + p.id,
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 },
        indices: 3,
        material: 0
      }]
    }],
    textures: [{ sampler: 0, source: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 33071 }],
    images: [{ name: "sky_" + p.id, mimeType: "image/png", bufferView: 4 }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: posBuf.length, target: 34962 },
      { buffer: 0, byteOffset: offsets[1], byteLength: norBuf.length, target: 34962 },
      { buffer: 0, byteOffset: offsets[2], byteLength: uvBuf.length, target: 34962 },
      { buffer: 0, byteOffset: offsets[3], byteLength: idxBuf.length, target: 34963 },
      { buffer: 0, byteOffset: offsets[4], byteLength: png.length }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertCount, type: "VEC3",
        min: [-radius, -radius, -radius], max: [radius, radius, radius] },
      { bufferView: 1, componentType: 5126, count: vertCount, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: vertCount, type: "VEC2" },
      { bufferView: 3, componentType: 5125, count: indices.length, type: "SCALAR" }
    ]
  };
  let jsonBuf = Buffer.from(JSON.stringify(gltf), "utf8");
  const padJson = (4 - (jsonBuf.length % 4)) % 4;
  if (padJson) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(padJson, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + bin.length, 8);
  const jsonHead = Buffer.alloc(8);
  jsonHead.writeUInt32LE(jsonBuf.length, 0);
  jsonHead.writeUInt32LE(0x4e4f534a, 4); // "JSON"
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(bin.length, 0);
  binHead.writeUInt32LE(0x004e4942, 4); // "BIN\0"
  return Buffer.concat([header, jsonHead, jsonBuf, binHead, bin]);
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------
const RECIPE_SCHEMA = {
  type: "object",
  description: "Optional Studio parameter overrides on top of the preset: seed, sil (0-5), " +
    "elev, azim, sunSize, sunInt, exp, rayleigh, mie, fog, cCov, cDen, cScale, cWind, " +
    "stars, milky, moon, aurora (numbers in Studio slider ranges), zenith/horizon/ground/cTint " +
    "(#rrggbb), cirrus/lightning/twin (booleans). Unknown keys are rejected.",
  additionalProperties: true
};
const OUTPUT_PATH_DESC =
  "Relative path inside the server output directory (SKY3D_OUTPUT_DIR, default ./sky3d-output), " +
  "e.g. 'assets/sky/senja_jawa.hdr'. Escapes, absolute paths outside the root, and symlinks are rejected.";
const OVERWRITE_SCHEMA = { type: "boolean", description: "Replace the file if it already exists (default false)." };

const TOOLS = [
  {
    name: "list_sky_presets",
    title: "List sky presets",
    description: "List the 24 Sky 3D Studio world & Nusantara sky presets with their full recipe " +
      "parameters. Optionally filter by category (Nusantara, Day & Golden, Night & Cosmic, " +
      "Storm & Moody, Fantasy & Sci-Fi) or a free-text query. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Substring match on category, case-insensitive." },
        query: { type: "string", description: "Substring match on id/name/category, case-insensitive." },
        limit: { type: "integer", minimum: 1, maximum: 24, description: "Max presets to return (default 24)." }
      },
      additionalProperties: false
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: "generate_sky_hdr",
    title: "Generate sky .hdr",
    description: "Generate a true 32-bit Radiance RGBE equirectangular .hdr sky (RLE scanlines) " +
      "directly to disk for Blender/Godot/Three.js environment lighting. " + OUTPUT_PATH_DESC +
      " Existing files are kept unless overwrite is true.",
    inputSchema: {
      type: "object",
      properties: {
        presetId: { type: "string", description: "Preset ID from list_sky_presets, e.g. 'senja_jawa'." },
        outputPath: { type: "string", description: OUTPUT_PATH_DESC + " Must end in .hdr." },
        width: { type: "integer", minimum: 256, maximum: 4096, description: "Equirect width in px, even; height = width/2 (default 1024)." },
        seed: { type: "integer", minimum: 0, maximum: 4294967295, description: "Cloud/star variation seed (default 4281)." },
        recipe: RECIPE_SCHEMA,
        overwrite: OVERWRITE_SCHEMA
      },
      required: ["presetId", "outputPath"],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }
  },
  {
    name: "generate_sky_png",
    title: "Generate sky .png",
    description: "Generate a 360 equirectangular .png sky panorama (ACES tone-mapped) directly to " +
      "disk, e.g. for Godot PanoramaSky on mobile. " + OUTPUT_PATH_DESC +
      " Existing files are kept unless overwrite is true.",
    inputSchema: {
      type: "object",
      properties: {
        presetId: { type: "string", description: "Preset ID from list_sky_presets, e.g. 'siang_tropis'." },
        outputPath: { type: "string", description: OUTPUT_PATH_DESC + " Must end in .png." },
        width: { type: "integer", minimum: 256, maximum: 4096, description: "Equirect width in px, even; height = width/2 (default 1024)." },
        seed: { type: "integer", minimum: 0, maximum: 4294967295, description: "Cloud/star variation seed (default 4281)." },
        recipe: RECIPE_SCHEMA,
        overwrite: OVERWRITE_SCHEMA
      },
      required: ["presetId", "outputPath"],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }
  },
  {
    name: "generate_skydome_glb",
    title: "Generate SkyDome .glb",
    description: "Generate a SkyDome glTF 2.0 binary (.glb): inverted 48x32 sphere with the baked " +
      "equirect sky as an unlit texture, double-sided. " + OUTPUT_PATH_DESC +
      " Existing files are kept unless overwrite is true.",
    inputSchema: {
      type: "object",
      properties: {
        presetId: { type: "string", description: "Preset ID from list_sky_presets, e.g. 'malam_desa'." },
        outputPath: { type: "string", description: OUTPUT_PATH_DESC + " Must end in .glb." },
        textureWidth: { type: "integer", minimum: 256, maximum: 2048, description: "Baked texture width in px, even (default 1024)." },
        radius: { type: "number", minimum: 10, maximum: 500, description: "Dome radius in meters (default 50)." },
        seed: { type: "integer", minimum: 0, maximum: 4294967295, description: "Cloud/star variation seed (default 4281)." },
        recipe: RECIPE_SCHEMA,
        overwrite: OVERWRITE_SCHEMA
      },
      required: ["presetId", "outputPath"],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }
  }
];

function toolResult(structured, text) {
  return {
    content: [{ type: "text", text: text || JSON.stringify(structured, null, 2) }],
    structuredContent: structured,
    isError: false
  };
}

function checkWidth(v, name, min, max, fallback) {
  if (v === undefined) return fallback;
  if (!Number.isInteger(v) || v < min || v > max || v % 2 !== 0) {
    throw new ToolError(name + " must be an even integer between " + min + " and " + max + ".");
  }
  return v;
}

function callTool(name, args) {
  if (name === "list_sky_presets") {
    checkArgs(args, ["category", "query", "limit"], []);
    let res = SKY_PRESETS;
    if (args.category !== undefined) {
      const q = checkString(args.category, "category", 64).toLowerCase();
      res = res.filter((p) => p.category.toLowerCase().includes(q));
    }
    if (args.query !== undefined) {
      const q = checkString(args.query, "query", 64).toLowerCase();
      res = res.filter((p) =>
        p.id.includes(q) || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
    }
    let limit = 24;
    if (args.limit !== undefined) {
      if (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 24) {
        throw new ToolError("limit must be an integer between 1 and 24.");
      }
      limit = args.limit;
    }
    const presets = res.slice(0, limit);
    return toolResult({ count: presets.length, total: SKY_PRESETS.length, presets: presets });
  }
  if (name === "generate_sky_hdr" || name === "generate_sky_png") {
    checkArgs(args, ["presetId", "outputPath", "width", "seed", "recipe", "overwrite"],
      ["presetId", "outputPath"]);
    const base = findPreset(args.presetId);
    const p = applyRecipe(base, args.recipe, args.seed);
    const width = checkWidth(args.width, "width", 256, 4096, 1024);
    const overwrite = args.overwrite === undefined ? false : checkBool(args.overwrite, "overwrite");
    const isHdr = name === "generate_sky_hdr";
    const out = resolveOutput(args.outputPath, isHdr ? ".hdr" : ".png");
    const data = isHdr ? buildHDR(p, width) : buildPNG(p, width);
    writeFileSafely(out, data, overwrite);
    const structured = {
      presetId: p.id, name: p.name, seed: p.seed,
      format: isHdr ? "Radiance RGBE (.hdr)" : "PNG equirectangular panorama (.png)",
      width: width, height: width / 2, bytes: data.length,
      outputPath: out, license: "MIT"
    };
    return toolResult(structured,
      "Generated " + p.name + " " + (isHdr ? "HDR" : "PNG") + " (" + width + "x" + (width / 2) +
      ", seed " + p.seed + ", " + data.length + " bytes) -> " + out);
  }
  if (name === "generate_skydome_glb") {
    checkArgs(args, ["presetId", "outputPath", "textureWidth", "radius", "seed", "recipe", "overwrite"],
      ["presetId", "outputPath"]);
    const base = findPreset(args.presetId);
    const p = applyRecipe(base, args.recipe, args.seed);
    const textureWidth = checkWidth(args.textureWidth, "textureWidth", 256, 2048, 1024);
    const radius = args.radius === undefined ? 50 : checkNumber(args.radius, "radius", 10, 500);
    const overwrite = args.overwrite === undefined ? false : checkBool(args.overwrite, "overwrite");
    const out = resolveOutput(args.outputPath, ".glb");
    const data = buildSkyDomeGLB(p, textureWidth, radius);
    writeFileSafely(out, data, overwrite);
    const structured = {
      presetId: p.id, name: p.name, seed: p.seed,
      format: "glTF 2.0 binary SkyDome (.glb)",
      textureWidth: textureWidth, textureHeight: textureWidth / 2, radius: radius,
      bytes: data.length, outputPath: out, license: "MIT"
    };
    return toolResult(structured,
      "Generated " + p.name + " SkyDome GLB (texture " + textureWidth + "x" + (textureWidth / 2) +
      ", radius " + radius + ", seed " + p.seed + ", " + data.length + " bytes) -> " + out);
  }
  throw new ToolError("Unknown tool '" + name + "'. Available: " + TOOLS.map((t) => t.name).join(", ") + ".");
}

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 over stdio (newline-delimited).
// Dual-era: legacy initialize handshake (2024-11-05 .. 2025-11-25) and
// stateless server/discover + per-request _meta version (2026-07-28).
// ---------------------------------------------------------------------------
const INSTRUCTIONS =
  "Sky 3D Studio generates procedural skies from 24 world & Nusantara presets. " +
  "Call list_sky_presets first to get valid preset IDs and recipes, then generate_sky_hdr, " +
  "generate_sky_png, or generate_skydome_glb with a relative outputPath inside the output " +
  "directory (" + OUTPUT_ROOT + "). Files are never overwritten unless overwrite: true is passed.";

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}
function sendResult(id, result) { send({ jsonrpc: "2.0", id: id, result: result }); }
function sendError(id, code, message, data) {
  const error = { code: code, message: message };
  if (data !== undefined) error.data = data;
  send({ jsonrpc: "2.0", id: id, error: error });
}

function handleMessage(msg) {
  if (!isPlainObject(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    if (isPlainObject(msg) && msg.id !== undefined) {
      sendError(msg.id, -32600, "Invalid Request: expected JSON-RPC 2.0 with a method.");
    }
    return;
  }
  const isNotification = msg.id === undefined || msg.id === null;
  const id = msg.id;
  const params = isPlainObject(msg.params) ? msg.params : {};
  const meta = isPlainObject(params._meta) ? params._meta : {};
  const requestedVersion = meta["io.modelcontextprotocol/protocolVersion"];
  const isModern = requestedVersion === "2026-07-28";

  if (requestedVersion !== undefined && !SUPPORTED_VERSIONS.includes(requestedVersion)) {
    if (!isNotification) {
      sendError(id, -32022, "Unsupported protocol version: " + requestedVersion,
        { supportedVersions: SUPPORTED_VERSIONS });
    }
    return;
  }

  try {
    switch (msg.method) {
      case "server/discover":
        if (!isNotification) {
          sendResult(id, {
            resultType: "complete",
            supportedVersions: SUPPORTED_VERSIONS,
            capabilities: { tools: { listChanged: false } },
            instructions: INSTRUCTIONS,
            _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
            ttlMs: 3600000,
            cacheScope: "public"
          });
        }
        return;
      case "initialize": {
        if (isNotification) return;
        const clientVersion = params.protocolVersion;
        const negotiated = SUPPORTED_VERSIONS.includes(clientVersion) && clientVersion !== "2026-07-28"
          ? clientVersion
          : LEGACY_FALLBACK_VERSION;
        sendResult(id, {
          protocolVersion: negotiated,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS
        });
        return;
      }
      case "ping":
        if (!isNotification) sendResult(id, isModern ? { resultType: "complete" } : {});
        return;
      case "tools/list": {
        if (isNotification) return;
        const result = { tools: TOOLS };
        if (isModern) { result.resultType = "complete"; result.ttlMs = 3600000; result.cacheScope = "public"; }
        sendResult(id, result);
        return;
      }
      case "tools/call": {
        if (isNotification) return;
        const name = params.name;
        const args = params.arguments === undefined ? {} : params.arguments;
        if (typeof name !== "string") {
          sendError(id, -32602, "Invalid params: tools/call requires a string 'name'.");
          return;
        }
        let result;
        try {
          result = callTool(name, args);
        } catch (e) {
          // Tool execution errors are results with isError, so the model
          // can read the message and correct its next call.
          result = {
            content: [{ type: "text", text: "Error: " + (e && e.message ? e.message : String(e)) }],
            isError: true
          };
        }
        if (isModern) result.resultType = "complete";
        sendResult(id, result);
        return;
      }
      default:
        if (!isNotification) sendError(id, -32601, "Method not found: " + msg.method);
        return;
    }
  } catch (e) {
    if (!isNotification) {
      sendError(id, -32603, "Internal error: " + (e && e.message ? e.message : String(e)));
    }
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  if (Buffer.byteLength(buffer, "utf8") > MAX_LINE_BYTES && !buffer.includes("\n")) {
    console.error("sky3d-world-mcp: dropping oversized message (>1 MiB without newline).");
    buffer = "";
    return;
  }
  let nl;
  while ((nl = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (e) {
      sendError(null, -32700, "Parse error: line is not valid JSON.");
      continue;
    }
    // Legacy 2025-03-26 clients may batch; answer each message in order.
    if (Array.isArray(msg)) {
      for (const item of msg) handleMessage(item);
    } else {
      handleMessage(msg);
    }
  }
});
process.stdin.on("end", () => process.exit(0));
console.error("sky3d-world-mcp v" + SERVER_INFO.version + " (MIT, zero-dependency) on stdio; output root: " + OUTPUT_ROOT);
