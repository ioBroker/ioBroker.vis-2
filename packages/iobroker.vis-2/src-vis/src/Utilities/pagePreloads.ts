/** What `removeForeignPreloads` has to know about a chunk of the build */
export interface PreloadChunk {
    isEntry: boolean;
    /** The HTML page this chunk is the entry of */
    page?: string;
    imports: string[];
    dynamicImports: string[];
}

export type PreloadChunks = Record<string, PreloadChunk>;

function reachableFrom(start: string[], chunks: PreloadChunks): Set<string> {
    const seen = new Set<string>();
    const open = [...start];
    while (open.length) {
        const file = open.pop()!;
        if (!seen.has(file)) {
            seen.add(file);
            open.push(...(chunks[file]?.imports || []), ...(chunks[file]?.dynamicImports || []));
        }
    }
    return seen;
}

/**
 * Take the `modulepreload` links out of a page that only another page needs.
 *
 * vis-2 is built with two pages, the runtime and the editor. The federation plugin preloads the entries of both,
 * with all they import, in both of them: every runtime loaded and compiled the whole editor for nothing.
 *
 * @param html - the page
 * @param page - its file name, like `index.html`
 * @param chunks - the chunks of the build by file name
 * @returns The page without the preloads of the others. What the page itself or the federation can reach stays,
 *   also over a dynamic import, and so does every link that is not a chunk of the build.
 */
export function removeForeignPreloads(html: string, page: string, chunks: PreloadChunks): string {
    const files = Object.keys(chunks);
    const isForeign = (file: string): boolean => !!chunks[file].page && chunks[file].page !== page;
    const foreign = reachableFrom(files.filter(isForeign), chunks);
    const own = reachableFrom(
        files.filter(file => chunks[file].isEntry && !isForeign(file)),
        chunks,
    );
    const unused = files.filter(file => foreign.has(file) && !own.has(file));

    return html.replace(/<link\b[^>]*>/g, tag => {
        if (!/\brel=["']modulepreload["']/.test(tag)) {
            return tag;
        }
        const href = tag.match(/\bhref=["']([^"'?]+)/)?.[1];
        return href && unused.some(file => `/${href}`.endsWith(`/${file}`)) ? '' : tag;
    });
}
