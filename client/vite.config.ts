import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({mode})=>({plugins:[react(),{
  name:'ctedu-pwa-cache', apply:'build', enforce:'post',
  generateBundle(_options,bundle){
    const html=bundle['index.html'];
    if(!html||html.type!=='asset')throw Error('HAEdu: missing index.html');
    const files=new Set<string>(['/index.html','/haan-logo.png','/pwa-192.png','/manifest.webmanifest']);
    for(const match of String(html.source).matchAll(/(?:src|href)="(\/assets\/[^" ]+)"/g))files.add(match[1]);
    // Include static imports of entry chunks, not lazy modules.
    const visit=(name:string)=>{const chunk=bundle[name];if(chunk?.type==='chunk'){for(const dep of chunk.imports){if(!files.has('/'+dep)){files.add('/'+dep);visit(dep);}}}};
    for(const item of Object.values(bundle))if(item.type==='chunk'&&item.isEntry){files.add('/'+item.fileName);visit(item.fileName);}
    const version=Array.from(files).sort().join('|');
    let hash=2166136261;for(const ch of version+'|'+String(html.source))hash=Math.imul(hash^ch.charCodeAt(0),16777619);
    this.emitFile({type:'asset',fileName:'ctedu-cache-manifest.js',source:'self.CTEDU_CACHE='+JSON.stringify({enabled:mode!=='cache-disabled',version:(hash>>>0).toString(16),files:[...files]})+';'});
  }
}]}));
