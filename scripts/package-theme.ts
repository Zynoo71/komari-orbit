import fs from "node:fs";
import path from "node:path";
import archiver from "archiver";

const root = process.cwd();
const distDir = path.join(root, "dist");
const releaseDir = path.join(root, "release");
const themeJsonPath = path.join(root, "komari-theme.json");
const previewPath = path.join(root, "public", "preview.png");

if (!fs.existsSync(distDir)) {
  console.error("Missing dist/ directory. Run `bun run build:only` first.");
  process.exit(1);
}

const themeMeta = JSON.parse(fs.readFileSync(themeJsonPath, "utf8")) as {
  short: string;
  version: string;
};

fs.mkdirSync(releaseDir, { recursive: true });
const outFile = path.join(
  releaseDir,
  `komari-theme-${themeMeta.short}-v${themeMeta.version}.zip`
);

const output = fs.createWriteStream(outFile);
const archive = archiver("zip", { zlib: { level: 9 } });

const done = new Promise<void>((resolve, reject) => {
  output.on("close", () => {
    const kb = (archive.pointer() / 1024).toFixed(1);
    console.log(`Packaged ${path.relative(root, outFile)} (${kb} KB)`);
    resolve();
  });
  archive.on("error", reject);
});

archive.pipe(output);
archive.file(themeJsonPath, { name: "komari-theme.json" });
if (fs.existsSync(previewPath)) {
  archive.file(previewPath, { name: "preview.png" });
}
archive.glob("**/*", { cwd: distDir, ignore: ["preview.png"] }, { prefix: "dist" });
await archive.finalize();
await done;
