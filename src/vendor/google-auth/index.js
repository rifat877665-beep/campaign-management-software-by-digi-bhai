/* VENDORED FORK — @codetrix-studio/capacitor-google-auth@3.4.0-rc.4
   (dist/esm, verified byte-identical to the published npm tarball).
   FORK PATCH (v2.3.3): the bare import '@capacitor/core' is replaced
   by the relative shim '../capacitor-core-shim.js' — the app has no
   bundler and an inline <script type="importmap"> would be blocked
   by the Content-Security-Policy in index.html. Also, the published
   extensionless specifiers './definitions' and './web' gain their
   '.js' extensions — browsers refuse extensionless ESM imports. */
import { registerPlugin } from '../capacitor-core-shim.js';
const GoogleAuth = registerPlugin('GoogleAuth', {
    web: () => import('./web.js') /* FORK (v2.3.3): browsers need the explicit .js extension */.then((m) => new m.GoogleAuthWeb()),
});
export * from './definitions.js'; // FORK (v2.3.3): browsers need the explicit .js extension
export { GoogleAuth };
//# sourceMappingURL=index.js.map