import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {resolve} from 'node:path';

export default defineConfig({
 define:{'import.meta.env.VITE_BUILD_ID':JSON.stringify(process.env.GITHUB_SHA??'local-'+new Date().toISOString()),'import.meta.env.VITE_APP_VERSION':JSON.stringify(process.env.npm_package_version??'0.1.0')},
 plugins:[react()],
 base:'/casovac/',
 build:{rollupOptions:{input:{
  main:resolve(process.cwd(),'index.html'),
  rawdebug:resolve(process.cwd(),'rawdebug/index.html')
 }}}
});
