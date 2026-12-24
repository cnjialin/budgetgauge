import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const read=p=>readFile(p,'utf8');
const dir='scripts/lens-lab/';

const bundle=await build({stdin:{contents:await read(dir+'main.js'),resolveDir:process.cwd()},bundle:true,write:false,minify:true});
const texture='data:image/jpeg;base64,'+(await readFile('public/milky-way-gaia.jpg')).toString('base64');
const html=await read(dir+'index.html');
const data=await read('public/real-sky-catalog.json');
const credits=await read('public/real-sky-data-license.txt')+'\n'+await read('public/sky-extras-license.txt');
await mkdir('outputs',{recursive:true});
await writeFile('outputs/lens-lab.html',html+'\n<!-- '+credits+' -->\n<script type="application/json" id="galaxyTexture">'+JSON.stringify(texture)+'</script><script type="application/json" id="catalog">'+data+'</script><script>'+bundle.outputFiles[0].text+'</script>');
