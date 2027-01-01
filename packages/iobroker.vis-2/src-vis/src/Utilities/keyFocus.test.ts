// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { isKeyForView } from './keyFocus';

/** Puts the HTML into the document and gives the element with the id `focus` */
function render(html: string): HTMLElement {
    document.body.innerHTML = html;
    return document.getElementById('focus')!;
}

describe('isKeyForView', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('takes the keys if nothing has the focus', () => {
        expect(isKeyForView(null)).toBe(true);
        expect(isKeyForView(document.body)).toBe(true);
    });

    // #775: after a switch of the view its tab or button still has the focus
    it('takes the keys if a button or tab has the focus', () => {
        expect(isKeyForView(render('<button id="focus"></button>'))).toBe(true);
        expect(isKeyForView(render('<div role="tab" id="focus"></div>'))).toBe(true);
    });

    it('leaves the keys to a field', () => {
        expect(isKeyForView(render('<input id="focus" />'))).toBe(false);
        expect(isKeyForView(render('<textarea id="focus"></textarea>'))).toBe(false);
        expect(isKeyForView(render('<select id="focus"></select>'))).toBe(false);
    });

    it('leaves the keys to an editable element', () => {
        const element = render('<div contenteditable="true" id="focus"></div>');
        // jsdom does not know `isContentEditable`
        Object.defineProperty(element, 'isContentEditable', { value: true });
        expect(isKeyForView(element)).toBe(false);
    });

    // #790: in Chrome the focus is on a div and not on a textarea
    it('leaves the keys to the code editor', () => {
        const element = render('<div class="monaco-editor"><div class="native-edit-context" id="focus"></div></div>');
        expect(isKeyForView(element)).toBe(false);
    });

    it('leaves the keys to an element with an EditContext', () => {
        const element = render('<div id="focus"></div>');
        Object.defineProperty(element, 'editContext', { value: {} });
        expect(isKeyForView(element)).toBe(false);
    });

    it('leaves the keys to a dialog or menu', () => {
        expect(isKeyForView(render('<div role="dialog"><button id="focus"></button></div>'))).toBe(false);
        expect(isKeyForView(render('<ul role="menu"><li id="focus"></li></ul>'))).toBe(false);
    });
});
