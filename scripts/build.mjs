import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");const pkg=JSON.parse(await readFile(resolve(root,"package.json"),"utf8"));
const nativeVersion=(await readFile(resolve(root,"native/app/__init__.py"),"utf8")).match(/__version__ = "([^"]+)"/)?.[1];
if(pkg.version!==nativeVersion) throw new Error("Companion version mismatch");
for(const browser of ["firefox","chromium"]) {
  const manifest=JSON.parse(await readFile(resolve(root,"extension/manifest/"+browser+".json"),"utf8"));
  if(manifest.version!==pkg.version) throw new Error(browser+" version mismatch");
}
const requested=process.argv[2];const targets=requested?[requested]:["firefox","chromium"];
for(const target of targets){if(!["firefox","chromium"].includes(target))throw new Error(`Unknown target: ${target}`);const out=resolve(root,"dist",target);await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});await cp(resolve(root,"extension","src"),out,{recursive:true});await writeFile(resolve(out,"manifest.json"),await readFile(resolve(root,"extension","manifest",`${target}.json`)));}
const nativeOut=resolve(root,"dist","native");await rm(nativeOut,{recursive:true,force:true});await mkdir(nativeOut,{recursive:true});await cp(resolve(root,"native"),resolve(nativeOut,"native"),{recursive:true,filter:path=>!path.endsWith("__pycache__")&&!path.endsWith(".pyc")});await cp(resolve(root,"scripts"),resolve(nativeOut,"scripts"),{recursive:true});for(const file of ["README.md","LICENSE","THIRD_PARTY_NOTICES.md","docs"]){await cp(resolve(root,file),resolve(nativeOut,file),{recursive:true});}
console.log(`Built ${targets.join(", ")} and native companion output.`);
