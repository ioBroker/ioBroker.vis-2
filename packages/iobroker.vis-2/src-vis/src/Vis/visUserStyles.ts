/**
 *  ioBroker.vis-2
 *  https://github.com/ioBroker/ioBroker.vis-2
 *
 *  Copyright (c) 2026 Denis Haev https://github.com/GermanBluefox,
 *  Creative Common Attribution-NonCommercial (CC BY-NC)
 *
 *  http://creativecommons.org/licenses/by-nc/4.0/
 */

/** IDs of the style elements: the CSS for all projects and the one of the project */
export type UserStyleId = 'vis_common_user' | 'vis_user';

/**
 * We add user styles to the body, after widgets so that user style takes priority
 *
 * @param id - id of the html style element to insert
 * @param styles - the actual styles to insert
 */
function applyUserStyles(id: UserStyleId, styles: string): void {
    let styleEl = window.document.getElementById(id);
    if (styleEl) {
        styleEl.innerHTML = styles;
        return;
    }
    styleEl = window.document.createElement('style');
    styleEl.setAttribute('id', id);
    styleEl.innerHTML = styles;
    // the common CSS is always the first one, as the CSS of the project has the bigger priority
    const userStyleEl = id === 'vis_common_user' ? window.document.getElementById('vis_user') : null;
    window.document.body.insertBefore(styleEl, userStyleEl);
}

/**
 * The CSS of the user in the page, for as long as one engine shows its project.
 *
 * The engine normally gets the CSS with the project. Without it, it reads the file itself, and the answer may come
 * late: the CSS may be there meanwhile, or the page shows another project. Such an answer must not replace the CSS of
 * the page - that showed a project with the CSS of `main` (#765).
 */
export class VisUserStyles {
    /** The CSS in the page, or `true` if there is none yet: the file is empty, missing or on its way */
    private readonly loaded: Partial<Record<UserStyleId, string | true>> = {};

    private destroyed = false;

    /**
     * @param read - reads a file of the projects, like `main/vis-user.css`
     */
    constructor(private readonly read: (fileName: string) => Promise<string>) {}

    /**
     * Called with every render: does something only if the CSS is new
     *
     * @param id - id of the html style element
     * @param styles - the CSS, or empty if it is not known
     * @param fileName - where the CSS is read from if it is not known
     */
    update(id: UserStyleId, styles: string, fileName: string): void {
        const loaded = this.loaded[id];
        if (loaded && (!styles || loaded === styles)) {
            return;
        }
        this.loaded[id] = styles || true;
        if (styles) {
            applyUserStyles(id, styles);
            return;
        }
        this.read(fileName)
            .then(file => {
                if (!this.destroyed && this.loaded[id] === true) {
                    this.loaded[id] = file || true;
                    applyUserStyles(id, file || '');
                }
            })
            .catch(e => console.warn(`User CSS "${fileName}" not found: ${e}`));
    }

    /** Takes the CSS out of the page. What is still on its way is ignored */
    destroy(): void {
        this.destroyed = true;
        window.document.getElementById('vis_common_user')?.remove();
        window.document.getElementById('vis_user')?.remove();
    }
}
