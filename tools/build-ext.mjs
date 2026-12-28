// Puts src-ext/* (ИШР and the 3D flight) into index.html between the markers.  node tools/build-ext.mjs  (needs esbuild and three)
import fs from 'fs'; import path from 'path'; import {createRequire} from 'module'; import {fileURLToPath} from 'url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..'), mods=process.env.FMN_MODULES||path.join(root,'node_modules'), req=createRequire(path.join(mods,'x.js'));
const {build}=req('esbuild'), rd=f=>fs.readFileSync(path.join(root,'src-ext',f),'utf8').replace(/\r/g,'');
const r=await build({entryPoints:[path.join(root,'src-ext/fly3d-core.js')],bundle:true,minify:true,format:'iife',write:false,target:'chrome90',nodePaths:[mods],legalComments:'none',charset:'utf8'});
const js=r.outputFiles[0].text.replace(/<\/script/gi,'<\\/script').replace(/<!--/g,'<\\!--'), A='<!--FMN-EXT-START-->', B='<!--FMN-EXT-END-->';
let s=fs.readFileSync(path.join(root,'index.html'),'utf8').replace(/\r\n/g,'\n'); const i=s.indexOf(A); if(i>=0) s=s.slice(0,i)+s.slice(s.indexOf(B)+B.length+1);
const ext=`${A}\n<style>\n${rd('ext.css')}${rd('ishr-sheet.js').match(/const ISHX='(.*)';/)[1]}\n</style>\n<!-- three.js, MIT License, (c) three.js authors -->\n<script type="text/plain" id="fly3d-src">${js}</script>\n<script>\n${rd('ishr.js').replace('//SHEET//',()=>rd('ishr-sheet.js'))}${rd('icons.js')}${rd('project.js')}${rd('calc.js')}${rd('prep.js')}${rd('exit.js')}${rd('sidstar.js')}${rd('fly3d-open.js')}</script>\n${B}\n`;
const j=s.lastIndexOf('</body>'); fs.writeFileSync(path.join(root,'index.html'),s.slice(0,j)+ext+s.slice(j)); console.log('ok, 3D',(js.length/1e3|0)+' KB, total',((s.length+ext.length)/1e6).toFixed(2)+' MB');
