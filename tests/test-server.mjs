// Test harness: spawns the MCP server and speaks JSON-RPC over stdio
// the way Muse / Hermes / Claude Code / Claude Desktop / Codex do.
// Run from the repo root:  node tests/test-server.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(repoRoot, "tests", ".tmp-output");
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });

const proc = spawn("node", [path.join(repoRoot, "mcp", "sky3d-mcp-server.mjs")], {
  env: { ...process.env, SKY3D_OUTPUT_DIR: root },
  stdio: ["pipe", "pipe", "pipe"]
});
let stderr = "";
proc.stderr.on("data", (d) => { stderr += d; });

let buf = "";
const waiters = new Map();
proc.stdout.setEncoding("utf8");
proc.stdout.on("data", (chunk) => {
  buf += chunk;
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (waiters.has(msg.id)) { waiters.get(msg.id)(msg); waiters.delete(msg.id); }
  }
});
let nextId = 1;
function rpc(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + method)), 30000);
    waiters.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
function notify(method, params) {
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}
const results = [];
function check(name, cond, extra = "") {
  results.push([name, !!cond, extra]);
  assert(cond, name + " " + extra);
}

// 1. Modern stateless discovery (2026-07-28 clients probe this first)
let r = await rpc("server/discover", {});
check("server/discover resultType", r.result.resultType === "complete");
check("server/discover versions", r.result.supportedVersions.includes("2026-07-28") && r.result.supportedVersions.includes("2024-11-05"));
check("server/discover serverInfo", r.result._meta["io.modelcontextprotocol/serverInfo"].name === "sky3d-world-mcp");

// 2. Legacy initialize (Claude Code / Codex / Hermes / Muse stdio)
r = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "test" } });
check("initialize negotiates 2025-06-18", r.result.protocolVersion === "2025-06-18");
check("initialize serverInfo", r.result.serverInfo.version === "2.0.0");
notify("notifications/initialized", {});

// 3. tools/list with annotations + strict schemas
r = await rpc("tools/list", {});
const names = r.result.tools.map((t) => t.name);
check("tools/list 4 tools", JSON.stringify(names) === JSON.stringify(
  ["list_sky_presets", "generate_sky_hdr", "generate_sky_png", "generate_skydome_glb"]), names.join(","));
check("readOnly annotations", r.result.tools[0].annotations.readOnlyHint === true && r.result.tools[1].annotations.destructiveHint === true);
check("additionalProperties false", r.result.tools.every((t) => t.inputSchema.additionalProperties === false));

// 4. list + filters (24 presets: 7 Nusantara, 6 Day & Golden, 4 Night &
//    Cosmic, 3 Storm & Moody, 4 Fantasy & Sci-Fi)
r = await rpc("tools/call", { name: "list_sky_presets", arguments: {} });
check("list all = 24", r.result.structuredContent.count === 24 && r.result.structuredContent.total === 24);
r = await rpc("tools/call", { name: "list_sky_presets", arguments: { category: "Nusantara" } });
check("list Nusantara = 7", r.result.structuredContent.count === 7);
check("preset carries full recipe", r.result.structuredContent.presets[0].id === "senja_jawa" &&
  r.result.structuredContent.presets[0].zenith === "#1d345c" &&
  typeof r.result.structuredContent.presets[0].cCov === "number");
r = await rpc("tools/call", { name: "list_sky_presets", arguments: { query: "aurora" } });
check("query aurora finds arctic_aurora", r.result.structuredContent.presets.some((p) => p.id === "arctic_aurora"));

// 5. unknown preset is an error, never a silent fallback
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa2", outputPath: "x.png", width: 256 } });
check("unknown preset isError + suggestion", r.result.isError === true && r.result.content[0].text.includes("senja_jawa"));
check("unknown preset wrote nothing", !fs.existsSync(path.join(root, "x.png")));

// 6. generate PNG + verify structure (magic, IHDR, CRC, inflate, pixels)
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "assets/sky/senja_jawa.png", width: 512 } });
check("generate PNG ok", r.result.isError === false, r.result.content[0].text);
const png = fs.readFileSync(path.join(root, "assets/sky/senja_jawa.png"));
check("PNG magic", png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
check("PNG IHDR 512x256 RGB8", png.readUInt32BE(16) === 512 && png.readUInt32BE(20) === 256 && png[24] === 8 && png[25] === 2);
{
  // Walk chunks, verify every CRC, inflate IDAT.
  const crcTable = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c; }
  const crc32 = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  let off = 8, idat = [], sawIend = false, crcOk = true;
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.subarray(off + 4, off + 8).toString("ascii");
    const data = png.subarray(off + 8, off + 8 + len);
    if (crc32(Buffer.concat([Buffer.from(type), data])) !== png.readUInt32BE(off + 8 + len)) crcOk = false;
    if (type === "IDAT") idat.push(data);
    if (type === "IEND") sawIend = true;
    off += 12 + len;
  }
  check("PNG chunk CRCs valid + IEND", crcOk && sawIend);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  check("PNG IDAT inflates to 256 rows", raw.length === 256 * (1 + 512 * 3));
  // Zenith row is dark blue, horizon row is warm: R(horizon) > R(zenith).
  const zenithR = raw[1 + 256 * 3];
  const horizonOff = 120 * (1 + 512 * 3) + 1 + 256 * 3;
  check("PNG sky gradient (warm horizon > zenith R)", raw[horizonOff] > zenithR, zenithR + " vs " + raw[horizonOff]);
}

// 7. determinism: same seed -> identical bytes; different seed differs
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "assets/sky/senja_jawa_b.png", width: 512 } });
check("deterministic same seed", fs.readFileSync(path.join(root, "assets/sky/senja_jawa_b.png")).equals(png));
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "assets/sky/senja_jawa_c.png", width: 512, seed: 7 } });
check("different seed differs", !fs.readFileSync(path.join(root, "assets/sky/senja_jawa_c.png")).equals(png));

// 8. generate HDR + decode RLE scanlines, check real HDR sun values
r = await rpc("tools/call", { name: "generate_sky_hdr", arguments: { presetId: "siang_tropis", outputPath: "assets/sky/siang_tropis.hdr", width: 512 } });
check("generate HDR ok", r.result.isError === false, r.result.content[0].text);
{
  const hdr = fs.readFileSync(path.join(root, "assets/sky/siang_tropis.hdr"));
  const headerEnd = hdr.indexOf("\n\n") + 2;
  const header = hdr.subarray(0, headerEnd).toString("ascii");
  check("HDR header #?RADIANCE + FORMAT", header.startsWith("#?RADIANCE") && header.includes("FORMAT=32-bit_rle_rgbe"));
  const resLine = hdr.subarray(headerEnd, hdr.indexOf("\n", headerEnd)).toString("ascii");
  check("HDR resolution line -Y 256 +X 512", resLine === "-Y 256 +X 512", resLine);
  let pos = hdr.indexOf("\n", headerEnd) + 1;
  let maxVal = 0, rows = 0, rleOk = true;
  for (let y = 0; y < 256; y++) {
    if (hdr[pos] !== 2 || hdr[pos + 1] !== 2 || ((hdr[pos + 2] << 8) | hdr[pos + 3]) !== 512) { rleOk = false; break; }
    pos += 4;
    const channels = [[], [], [], []];
    for (let ch = 0; ch < 4; ch++) {
      while (channels[ch].length < 512) {
        const count = hdr[pos++];
        if (count > 128) {
          const byte = hdr[pos++];
          for (let i = 0; i < count - 128; i++) channels[ch].push(byte);
        } else {
          for (let i = 0; i < count; i++) channels[ch].push(hdr[pos++]);
        }
      }
      if (channels[ch].length !== 512) rleOk = false;
    }
    for (let x = 0; x < 512; x++) {
      const e = channels[3][x];
      if (e > 0) {
        const f = Math.pow(2, e - 136);
        maxVal = Math.max(maxVal, channels[0][x] * f, channels[1][x] * f, channels[2][x] * f);
      }
    }
    rows++;
  }
  check("HDR RLE scanlines decode (256 rows)", rleOk && rows === 256 && pos === hdr.length);
  check("HDR carries true HDR values (sun > 1.0)", maxVal > 1.0, "max=" + maxVal.toFixed(2));
}

// 9. generate SkyDome GLB + verify binary structure and embedded PNG
r = await rpc("tools/call", { name: "generate_skydome_glb", arguments: { presetId: "malam_desa", outputPath: "assets/sky/malam_desa_dome.glb", textureWidth: 512, radius: 80 } });
check("generate GLB ok", r.result.isError === false, r.result.content[0].text);
{
  const glb = fs.readFileSync(path.join(root, "assets/sky/malam_desa_dome.glb"));
  check("GLB magic glTF", glb.readUInt32LE(0) === 0x46546c67);
  check("GLB version 2", glb.readUInt32LE(4) === 2);
  check("GLB length field = file size", glb.readUInt32LE(8) === glb.length);
  const jsonLen = glb.readUInt32LE(12);
  check("GLB JSON chunk type", glb.readUInt32LE(16) === 0x4e4f534a);
  const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
  check("glTF asset extras MIT + preset", gltf.asset.extras.license === "MIT" && gltf.asset.extras.presetId === "malam_desa");
  check("glTF unlit + doubleSided", gltf.extensionsUsed.includes("KHR_materials_unlit") && gltf.materials[0].doubleSided === true);
  check("glTF POSITION count/min/max", gltf.accessors[0].count === 49 * 33 &&
    gltf.accessors[0].min[0] === -80 && gltf.accessors[0].max[0] === 80);
  check("glTF indices count", gltf.accessors[3].count === 48 * 32 * 6);
  const binStart = 20 + jsonLen + 8;
  const imgView = gltf.bufferViews[gltf.images[0].bufferView];
  const imgBytes = glb.subarray(binStart + imgView.byteOffset, binStart + imgView.byteOffset + 8);
  check("GLB embedded image is PNG", imgBytes.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  check("GLB image mimeType", gltf.images[0].mimeType === "image/png");
}

// 10. recipe overrides: valid applies, invalid rejected
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "recipe-ok.png", width: 256, recipe: { elev: 2, zenith: "#101030", cCov: 0.1, sil: 5 } } });
check("recipe override ok", r.result.isError === false, r.result.content[0].text);
for (const [label, recipe] of [
  ["unknown recipe key", { shell: "rm -rf" }],
  ["__proto__ recipe key", JSON.parse('{"__proto__":{"polluted":true}}')],
  ["out-of-range elev", { elev: 999 }],
  ["bad hex color", { zenith: "red" }],
  ["sil out of range", { sil: 9 }],
  ["non-boolean cirrus", { cirrus: "yes" }]
]) {
  r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "recipe-bad.png", width: 256, recipe } });
  check("blocked recipe: " + label, r.result.isError === true, r.result.content[0].text);
}
check("no prototype pollution", ({}).polluted === undefined);
check("bad recipe wrote nothing", !fs.existsSync(path.join(root, "recipe-bad.png")));

// 11. overwrite protection
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "assets/sky/senja_jawa.png", width: 256 } });
check("overwrite refused by default", r.result.isError === true && r.result.content[0].text.includes("already exists"));
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "assets/sky/senja_jawa.png", width: 256, overwrite: true } });
check("overwrite:true works", r.result.isError === false);

// 12. path traversal / absolute escape / wrong extension / symlink
for (const [label, tool, p] of [
  ["dotdot escape", "generate_sky_png", "../evil.png"],
  ["nested escape", "generate_sky_hdr", "assets/../../evil.hdr"],
  ["absolute escape", "generate_skydome_glb", "/tmp/evil-sky.glb"],
  ["wrong extension", "generate_sky_png", "assets/sky/evil.js"],
  ["mismatched extension", "generate_sky_hdr", "assets/sky/evil.png"],
  ["no extension", "generate_sky_png", "assets/sky/evil"]
]) {
  const sizeArg = tool === "generate_skydome_glb" ? { textureWidth: 256 } : { width: 256 };
  r = await rpc("tools/call", { name: tool, arguments: { presetId: "senja_jawa", outputPath: p, ...sizeArg } });
  check("blocked: " + label, r.result.isError === true, r.result.content[0].text);
}
check("no evil file written", !fs.existsSync("/tmp/evil-sky.glb") && !fs.existsSync(path.join(root, "..", "evil.png")));
fs.symlinkSync("/tmp", path.join(root, "linkdir"));
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "linkdir/evil2.png", width: 256 } });
check("blocked: symlinked parent", r.result.isError === true, r.result.content[0].text);
check("no symlinked write", !fs.existsSync("/tmp/evil2.png"));
// Symlink landing exactly one level above the root (rel === "..") must
// be rejected too, including nested paths that would mkdir outside.
fs.symlinkSync(path.join(root, ".."), path.join(root, "linkparent"));
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "linkparent/evil-parent.png", width: 256 } });
check("blocked: symlink to parent (rel == ..)", r.result.isError === true, r.result.content[0].text);
check("no parent-level write", !fs.existsSync(path.join(root, "..", "evil-parent.png")));
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "linkparent/newsub/evil-nested.png", width: 256 } });
check("blocked: nested through parent symlink", r.result.isError === true, r.result.content[0].text);
check("no directory created outside root", !fs.existsSync(path.join(root, "..", "newsub")));
fs.symlinkSync("/tmp/evil3.png", path.join(root, "linkfile.png"));
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "linkfile.png", width: 256, overwrite: true } });
check("blocked: symlinked file", r.result.isError === true, r.result.content[0].text);
check("no symlinked file write", !fs.existsSync("/tmp/evil3.png"));

// 13. unknown argument / unknown tool / out-of-range numbers
r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "x.png", shell: "rm -rf" } });
check("unknown argument rejected", r.result.isError === true);
r = await rpc("tools/call", { name: "delete_everything", arguments: {} });
check("unknown tool isError", r.result.isError === true);
for (const [label, args] of [
  ["width too small", { width: 100 }],
  ["width odd", { width: 511 }],
  ["width too large", { width: 8192 }],
  ["negative seed", { seed: -1 }]
]) {
  r = await rpc("tools/call", { name: "generate_sky_png", arguments: { presetId: "senja_jawa", outputPath: "range.png", ...args } });
  check("blocked: " + label, r.result.isError === true, r.result.content[0].text);
}
r = await rpc("tools/call", { name: "generate_skydome_glb", arguments: { presetId: "senja_jawa", outputPath: "range.glb", radius: 5 } });
check("blocked: radius too small", r.result.isError === true);

// 14. modern stateless tools/call carries resultType
r = await rpc("tools/call", {
  name: "list_sky_presets", arguments: { limit: 2 },
  _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "codex", version: "test" } }
});
check("modern call resultType complete", r.result.resultType === "complete" && r.result.structuredContent.count === 2);
r = await rpc("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2099-01-01" } });
check("unsupported version -32022", r.error && r.error.code === -32022);

// 15. ping + unknown method
r = await rpc("ping", {});
check("ping ok", r.result !== undefined);
r = await rpc("resources/list", {});
check("unknown method -32601", r.error && r.error.code === -32601);

proc.stdin.end();
await new Promise((res) => proc.on("exit", res));
check("stderr banner only, stdout pure JSON-RPC", stderr.includes("zero-dependency"));
fs.rmSync(root, { recursive: true, force: true });

for (const [name, ok, extra] of results) console.log((ok ? "PASS" : "FAIL") + "  " + name + (extra ? "  [" + extra + "]" : ""));
console.log("\n" + results.filter((x) => x[1]).length + "/" + results.length + " checks passed");
if (results.some((x) => !x[1])) process.exit(1);
