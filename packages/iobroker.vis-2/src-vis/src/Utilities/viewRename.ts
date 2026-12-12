/**
 * Giving a view of the project another name.
 *
 * The name of a view is its key in the project, so a rename touches everything that refers to the view by its name:
 * the open tabs of the editor and the widgets that show the view in themselves.
 */
import type { Project, View } from '@iobroker/types-vis-2';

/**
 * Rename a view in place.
 *
 * The view keeps its place among the views - the first one is the view a project opens with when nothing else is
 * chosen - and its tab keeps its place among the open ones. A tab left with the old name stood for a view that is not
 * there any more.
 *
 * @param project the project to change
 * @param oldName the name the view has
 * @param newName the name it gets
 * @returns false if nothing was renamed: no such view, the new name is taken, or it is no name of a view
 */
export function renameViewInProject(project: Project, oldName: string, newName: string): boolean {
    if (
        !oldName ||
        !newName ||
        oldName === newName ||
        oldName.startsWith('___') ||
        newName.startsWith('___') ||
        !project[oldName] ||
        project[newName]
    ) {
        return false;
    }

    const names = Object.keys(project);
    const entries = names.map(name => project[name]);
    for (const name of names) {
        delete project[name];
    }
    names.forEach((name, i) => {
        (project as unknown as Record<string, unknown>)[name === oldName ? newName : name] = entries[i];
    });

    const view: View = project[newName];
    // `name` is set when a view is created; one that still says the old name would contradict the key
    if (view.name === oldName) {
        view.name = newName;
    }

    const settings = project.___settings;
    if (Array.isArray(settings?.openedViews)) {
        settings.openedViews = settings.openedViews
            .map(name => (name === oldName ? newName : name))
            .filter((name, index, list) => list.indexOf(name) === index);
    }

    renameReferences(project, oldName, newName);

    return true;
}

/**
 * The view to show when the project is replaced as a whole - by undo or redo - and the selected view is not in it any
 * more, as after undoing its rename. The view that took its place is the open one the project before did not have;
 * failing that, the first open view, or the first view at all.
 *
 * @param selectedView the view shown now
 * @param before the project now
 * @param after the project that replaces it
 * @returns null if the selected view stays
 */
export function findViewInPlaceOf(selectedView: string, before: Project, after: Project): string | null {
    if (!selectedView || after[selectedView]) {
        return null;
    }
    const opened = (after.___settings?.openedViews || []).filter(name => !!after[name]);

    return (
        opened.find(name => !before[name]) ||
        opened[0] ||
        Object.keys(after).find(name => !name.startsWith('___')) ||
        ''
    );
}

/** The widgets that show another view in themselves: View in Widget and View in Widget 8 */
function renameReferences(project: Project, oldName: string, newName: string): void {
    for (const [name, view] of Object.entries(project)) {
        if (name === '___settings' || !view?.widgets) {
            continue;
        }

        for (const widget of Object.values(view.widgets)) {
            if (!widget?.data) {
                continue;
            }
            if (widget.tpl === 'tplContainerView' && widget.data.contains_view === oldName) {
                widget.data.contains_view = newName;
            }

            if (widget.tpl === 'tplStatefulContainerView8') {
                for (const [key, value] of Object.entries(widget.data)) {
                    if (key.startsWith('contains_view') && value === oldName) {
                        widget.data[key] = newName;
                    }
                }
            }
        }
    }
}
