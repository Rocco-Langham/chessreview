// Copies the browser libraries (chess.js, Stockfish) from node_modules into
// public/vendor/, so Cloudflare can serve them as static files.
// Locally, server.js serves the same paths straight from node_modules.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const out = path.join(root, "public", "vendor");
const files = {
  "chess.js": "node_modules/chess.js/dist/esm/chess.js",
  "stockfish.js": "node_modules/stockfish/bin/stockfish-19-lite-single.js",
  "stockfish.wasm": "node_modules/stockfish/bin/stockfish-19-lite-single.wasm",
};

fs.mkdirSync(out, { recursive: true });
for (const [name, src] of Object.entries(files)) {
  fs.copyFileSync(path.join(root, src), path.join(out, name));
}
console.log(`Copied ${Object.keys(files).length} files to public/vendor/`);
