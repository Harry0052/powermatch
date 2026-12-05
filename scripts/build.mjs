import {cpSync, mkdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
rmSync("dist", {recursive: true, force: true});
mkdirSync("dist", {recursive: true});
cpSync("web", "dist", {recursive: true});
writeFileSync("dist/.nojekyll", "\n");
for (const name of ["matcher", "app"]) {
  const clean = stripTypeScriptTypes(readFileSync(`src/${name}.ts`, "utf8"), {mode: "strip"})
    .replaceAll("./matcher.ts", "./matcher.js");
  writeFileSync(`dist/${name}.js`, clean);
}
