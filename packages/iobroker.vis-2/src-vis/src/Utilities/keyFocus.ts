/**
 * The keys of the editor are for the view: not while a field or code is edited, or a dialog or menu is open. Focus on
 * anything else does not count - e.g. after a switch of the view the tab or button of the view can still have it.
 *
 * The code editor (Monaco) has to be asked for on its own: in Chrome the focus is not on a textarea there, but on a
 * `div` with an `EditContext`, which is not `contenteditable` either.
 *
 * @param active - the element that has the focus
 */
export function isKeyForView(active: HTMLElement | null): boolean {
    if (!active || active.tagName === 'BODY') {
        return true;
    }
    if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT') {
        return false;
    }
    if (active.isContentEditable || (active as HTMLElement & { editContext?: unknown }).editContext) {
        return false;
    }
    return !active.closest('.monaco-editor, [role="dialog"], [role="menu"], [role="listbox"]');
}
