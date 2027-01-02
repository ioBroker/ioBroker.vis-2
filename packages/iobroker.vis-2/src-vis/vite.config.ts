import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import commonjs from 'vite-plugin-commonjs';
import { federation } from '@module-federation/vite';
import { resolve, sep } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { moduleFederationShared } from '@iobroker/types-vis-2/modulefederation.vis.config';
import topLevelAwait from 'vite-plugin-top-level-await';
import { removeForeignPreloads, type PreloadChunks } from './src/Utilities/pagePreloads';

// The dev server serves only the app; the data, the widget sets and the socket come from a running ioBroker.
// Which one, and on which port this server listens, is said when it is started:
//   npm run start                                  - web on 8082, this server on 3000
//   IOB_URL=http://localhost:8081 npm run start    - the admin instead, e.g. where web wants a login
//   VIS_PORT=3005 npm run start                    - another port, if 3000 is taken
const BACKEND = (process.env.IOB_URL || 'http://localhost:8082').replace(/\/+$/, '');
const PORT = Number(process.env.VIS_PORT) || 3000;

/**
 * Tells the page which ioBroker this server proxies to.
 *
 * The page needs the address before the bundle runs - the socket.io client is a plain script tag loaded from
 * ioBroker - and it may not be baked into the build, which is served by the web adapter and talks to its own
 * origin. So it is written into the HTML, and only while the dev server serves it.
 */
function devBackendPlugin(): Plugin {
    return {
        name: 'vis-dev-backend',
        apply: 'serve',
        transformIndexHtml: () => [
            {
                tag: 'script',
                injectTo: 'head-prepend',
                children: `window.visDevBackend = ${JSON.stringify(BACKEND)};`,
            },
        ],
    };
}

/**
 * Announces the shared modules of the federation host in the HTML of both pages.
 *
 * React, react-dom, MUI, emotion and moment are provided to the widget sets as shares. The federation bootstrap
 * imports them one after the other - each one only once the one before ran - and Vite preloads only what the entry
 * imports statically, which is the thin `loadShare` wrappers. Measured on a tablet: eight levels, 0.9 s before the
 * first line of vis-2 ran. As `modulepreload` the browser fetches and compiles them all at once with the page and
 * runs them when the bootstrap asks for them, in its order.
 */
function preloadSharesPlugin(): Plugin {
    return {
        name: 'vis-preload-shares',
        apply: 'build',
        transformIndexHtml: {
            order: 'post',
            handler: (html, ctx) => {
                if (!ctx.bundle) {
                    return html;
                }
                const files = Object.keys(ctx.bundle).filter(
                    file => /__prebuild__.*\.js$/.test(file) || /(^|\/)pendingShares-[^/]+\.js$/.test(file),
                );
                return files.map(file => ({
                    tag: 'link',
                    attrs: { rel: 'modulepreload', crossorigin: true, href: `./${file}` },
                    injectTo: 'head' as const,
                }));
            },
        },
    };
}

/** Keeps the editor out of the preloads of the runtime page and the other way round, see `removeForeignPreloads` */
function ownPreloadsPlugin(): Plugin {
    return {
        name: 'vis-own-preloads',
        apply: 'build',
        enforce: 'post',
        generateBundle: {
            // after the federation plugin, which writes the links
            order: 'post',
            handler(_options, bundle) {
                const chunks: PreloadChunks = {};
                for (const file of Object.values(bundle)) {
                    if (file.type === 'chunk') {
                        chunks[file.fileName] = {
                            isEntry: file.isEntry,
                            page: file.facadeModuleId?.match(/([^\\/]+\.html)$/)?.[1],
                            imports: file.imports,
                            dynamicImports: file.dynamicImports,
                        };
                    }
                }
                for (const file of Object.values(bundle)) {
                    if (file.type === 'asset' && file.fileName.endsWith('.html') && typeof file.source === 'string') {
                        file.source = removeForeignPreloads(file.source, file.fileName, chunks);
                    }
                }
            },
        },
    };
}

/**
 * Loads the host's own `remoteEntry.js` under the version of vis-2: `./remoteEntry.js?v=2.20.16`.
 *
 * It is the one script of the build whose name carries no hash, so a cache that was allowed to keep it - iobroker.pro
 * sent every file with a year of max-age, and a proxy may do the same - goes on handing out the remoteEntry.js of an
 * older vis-2 next to the page of a newer one. The two do not fit together: the remoteEntry.js of 2.15.8 resolves
 * `__mf_init____mf__virtual/...` while the shares of 2.20.8 wait on `__mf_init__virtual:mf:...mf_owner...`, so nothing
 * ever resolved, and vis-2 stayed black over iobroker.pro without a single line in the log - in the app and in every
 * browser that had opened it before the update. A new version is a new url that no cache has seen.
 *
 * Every reference changes together, or the browser loads the entry under two urls, which is two module instances and
 * two federation hosts (see the comment on `federation()` below): the import in the hostInit chunk, in `renderChunk`
 * so that the version goes into that chunk's hash as well, and the `modulepreload` of both pages. The build fails if
 * a bare reference is left anywhere. The file keeps its name; mf-manifest.json still names it, which only a remote
 * loading vis-2 would read.
 */
function versionedRemoteEntryPlugin(): Plugin {
    const version: string = JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf8')).version;
    const query = `?v=${encodeURIComponent(version)}`;
    // `"../remoteEntry.js"` in a chunk under assets/, `"./remoteEntry.js"` in the pages
    const bare = /(["'`])((?:\.\.?\/)+)remoteEntry\.js\1/g;
    const versioned = (code: string): string => code.replace(bare, `$1$2remoteEntry.js${query}$1`);

    return {
        name: 'vis-versioned-remote-entry',
        apply: 'build',
        enforce: 'post',
        renderChunk(code) {
            const changed = versioned(code);
            return changed === code ? null : { code: changed, map: null };
        },
        generateBundle: {
            order: 'post',
            handler(_options, bundle) {
                for (const file of Object.values(bundle)) {
                    if (file.type === 'asset' && file.fileName.endsWith('.html') && typeof file.source === 'string') {
                        file.source = versioned(file.source);
                    }
                }
                for (const file of Object.values(bundle)) {
                    const text =
                        file.type === 'chunk'
                            ? file.code
                            : file.fileName.endsWith('.html') && typeof file.source === 'string'
                              ? file.source
                              : '';
                    if (new RegExp(bare.source).test(text)) {
                        this.error(
                            `${file.fileName} still refers to remoteEntry.js without "${query}": the browser would load the federation host twice`,
                        );
                    }
                }
            },
        },
    };
}

export default defineConfig({
    plugins: [
        // The host name configured here is used verbatim by @module-federation/vite
        // for the auto-init in the generated remoteEntry.js. The runtime init() call
        // in src/Vis/visLoadWidgets.tsx MUST use this exact name, or two host
        // instances are created, the global FederationInstance is overwritten with an
        // empty one, shared React/MUI is not shared, and remote widgets fall back to
        // their own React — resulting in `Cannot read properties of null (reading
        // 'useContext')`. The plugin and the runtime are pinned to exact versions
        // (no caret) in package.json because the init behaviour has changed between
        // releases (earlier versions prefixed the name with `__mfe_internal__`).
        // Do not loosen those pins without re-verifying the host name in remoteEntry.js.
        // 1.26.2 and 1.26.3 of the plugin do not work here: they split the shared modules into chunks that import
        // each other, and both pages stay black with `n is not a function`. The build and the unit tests pass,
        // only a browser shows it: open both pages, or run `npm run test-gui`, before you take a newer one.
        federation({
            name: 'iobroker_vis',
            shared: moduleFederationShared(),
            exposes: {
                './visRxWidget': './src/Vis/visRxWidget',
            },
            // vis-2 registers its remotes - the widget sets - at runtime with `registerRemotes()`, so there is
            // nothing to declare here. One is declared anyway: @module-federation/vite decides by `exposes` and
            // `remotes` alone whether it builds a host or a remote, and "exposes but no remotes" makes vis-2 a
            // REMOTE. For a remote the plugin defers every shared module to the federation bootstrap: the
            // exports of `react/jsx-runtime`, `@mui/system`, ... become `let` bindings that are filled
            // asynchronously, and whatever uses them while a module is evaluated (every MUI icon, MUI's own
            // theme setup) dies with `jsx is not a function` or `createCssVarsProvider is not a function`.
            // One declared remote turns vis-2 back into the host it is, and the shares are provided
            // synchronously from the local copies again. The plugin preloads every declared remote from its
            // entry bootstrap, so the entry has to exist: `public/vis2-dynamic-remotes.js` is an inert remote
            // that hands out an empty module. The runtime resolves a relative entry against the origin, not
            // the page, hence the same `./vis-2/` prefix the widget sets get (VIS2_URL_PREFIX in
            // visLoadWidgets.tsx); the dev server proxies `/vis-2` to ioBroker web.
            remotes: {
                vis2DynamicRemotes: {
                    type: 'module',
                    name: 'vis2DynamicRemotes',
                    entry: './vis-2/vis2-dynamic-remotes.js',
                },
            },
            // Every shared module is a singleton, and this decides WHOSE copy the single instance is. With the
            // default `version-first` a widget set can overwrite the registration of vis-2 as long as the module
            // is not loaded yet - measured: `@mui/material` was then provided by the `echarts` widget set, not by
            // vis-2. `loaded-first` makes the registration of the host stick (the runtime skips the overwrite for
            // an active share whose strategy is `loaded-first`), so a widget set always renders with the MUI,
            // react and gui-components of vis-2, whatever version it was built against.
            shareStrategy: 'loaded-first',
            filename: 'remoteEntry.js',
            manifest: true,
            dts: false,
        }),
        topLevelAwait({
            // The export name of top-level awaits promise for each chunk module
            promiseExportName: '__tla',
            // The function to generate import names of top-level awaits promise in each chunk module
            promiseImportName: (i: number): string => `__tla_${i}`,
        }),
        react(),
        commonjs(),
        devBackendPlugin(),
        preloadSharesPlugin(),
        ownPreloadsPlugin(),
        versionedRemoteEntryPlugin(),
    ],
    server: {
        port: PORT,
        proxy: {
            '/_socket': BACKEND,
            '/vis-2.0': BACKEND,
            '/adapter': BACKEND,
            // the icon of an adapter, as `<name>.admin/<icon>`: a key that starts with ^ is read as a regexp,
            // because the name of the adapter stands in the middle of the path
            '^/[^/]+\\.admin/': BACKEND,
            '/habpanel': BACKEND,
            // React for web components (`/lib/esm/react-19.js`), served by the web adapter
            '/lib/esm': BACKEND,
            '/vis-2': BACKEND,
            '/widgets': {
                target: `${BACKEND}/vis-2`,
                // The app brings the previews of the widget sets it has itself in `public/widgets`. Only what is
                // not there belongs to an installed widget set and is asked of the web adapter.
                bypass: req => {
                    const publicDir = resolve(__dirname, 'public');
                    const asked = resolve(publicDir, (req.url || '').split('?')[0].replace(/^\/+/, ''));
                    return asked.startsWith(publicDir + sep) && existsSync(asked) ? req.url : undefined;
                },
            },
            '/widgets.html': `${BACKEND}/vis-2`,
            '/web': BACKEND,
            '/state': BACKEND,
        },
    },
    preview: {
        port: PORT,
    },
    base: './',
    resolve: {
        alias: {
            '@': resolve(__dirname, 'src'),
            '@iobroker/types-vis-2': resolve(__dirname, '..', '..', 'types-vis-2'),
        },
        tsconfigPaths: true,
    },
    build: {
        target: 'chrome81',
        outDir: './build',
        rollupOptions: {
            // Two HTML inputs from a single source tree:
            //   index.html → src/indexRuntime.tsx → Runtime (end-user, slim bundle)
            //   edit.html  → src/index.tsx       → Editor (full bundle)
            // The runtime entry tree-shakes the editor import graph out of its bundle,
            // replacing the tasks.js copy-and-substitute runtime build.
            input: {
                index: resolve(__dirname, 'index.html'),
                edit: resolve(__dirname, 'edit.html'),
            },
            output: {
                codeSplitting: {
                    groups: [
                        {
                            // `@iobroker/type-detector` has to stay in one chunk of its own. Its patterns read
                            // `StateType.Number` while the module is evaluated, and when the bundler splits the
                            // package, `StateType` ends up in a large shared chunk that imports `import()` users.
                            // vite-plugin-top-level-await 1.6 wraps such a chunk in an asynchronous `__tla` block,
                            // but does not make the chunks that import it wait for that block. The chunk holding
                            // the patterns (the one of `DialogSelectID` since gui-components 10.5) then runs
                            // before `StateType` is assigned, and the editor stays black with
                            // "Cannot read properties of undefined (reading 'Number')".
                            // A chunk of its own has no imports, is never wrapped and is evaluated at once.
                            name: 'type-detector',
                            test: /[\\/]node_modules[\\/]@iobroker[\\/]type-detector[\\/]/,
                        },
                        {
                            // The same trap: the tables with the icons of the device types, of the states and of the
                            // object types (`DialogSelectID`, `ObjectBrowser`, the icon selector) are filled while
                            // their modules are evaluated. With the icons in the large shared chunk, the tables kept
                            // `undefined`, and a light was shown as the letter "L".
                            // These chunks have no `import()`, so they are never wrapped.
                            name: 'react-icons',
                            test: /[\\/]node_modules[\\/]react-icons[\\/]/,
                        },
                        {
                            // Only the icons, without what they import: with it, the chunk takes `createSvgIcon` and the
                            // system of MUI too, runs before the shared React is ready, and the editor stays black.
                            name: 'mui-icons',
                            test: /[\\/]node_modules[\\/]@mui[\\/]icons-material[\\/]/,
                            includeDependenciesRecursively: false,
                        },
                    ],
                },
            },
        },
    },
});
