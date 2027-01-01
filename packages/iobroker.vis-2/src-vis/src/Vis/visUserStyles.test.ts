// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VisUserStyles } from './visUserStyles';

const css = (id: string): string | undefined => document.getElementById(id)?.innerHTML;

/** Lets the callbacks of all answers run */
const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

describe('VisUserStyles', () => {
    /** The answers by file name, given by the test */
    let answers: Record<string, (file: string) => void>;
    const read = vi.fn((fileName: string) => new Promise<string>(resolve => (answers[fileName] = resolve)));

    beforeEach(() => {
        answers = {};
        read.mockClear();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('shows the CSS it gets and reads nothing', () => {
        const styles = new VisUserStyles(read);
        styles.update('vis_user', '.a{}', 'p/vis-user.css');
        styles.update('vis_user', '.b{}', 'p/vis-user.css');

        expect(css('vis_user')).toBe('.b{}');
        expect(read).not.toHaveBeenCalled();
    });

    it('reads the file once if the CSS is not known', async () => {
        const styles = new VisUserStyles(read);
        styles.update('vis_user', '', 'p/vis-user.css');
        styles.update('vis_user', '', 'p/vis-user.css');
        answers['p/vis-user.css']('.a{}');
        await flush();
        styles.update('vis_user', '', 'p/vis-user.css');

        expect(css('vis_user')).toBe('.a{}');
        expect(read).toHaveBeenCalledTimes(1);
    });

    // #765: the page started with the project "main" and showed then the one of the address
    it('ignores the CSS of a project that is no longer shown', async () => {
        const main = new VisUserStyles(read);
        main.update('vis_user', '', 'main/vis-user.css');
        main.destroy();
        const styles = new VisUserStyles(read);
        styles.update('vis_user', '.own{}', 'own/vis-user.css');

        answers['main/vis-user.css']('.main{}');
        await flush();

        expect(css('vis_user')).toBe('.own{}');
    });

    it('does not replace newer CSS with the file that was asked for before', async () => {
        const styles = new VisUserStyles(read);
        styles.update('vis_user', '', 'p/vis-user.css');
        styles.update('vis_user', '.new{}', 'p/vis-user.css');

        answers['p/vis-user.css']('.old{}');
        await flush();

        expect(css('vis_user')).toBe('.new{}');
    });

    it('keeps the common CSS before the one of the project, whichever comes first', () => {
        const styles = new VisUserStyles(read);
        styles.update('vis_user', '.a{}', 'p/vis-user.css');
        styles.update('vis_common_user', '.c{}', 'vis-common-user.css');

        expect(Array.from(document.querySelectorAll('style')).map(el => el.id)).toEqual([
            'vis_common_user',
            'vis_user',
        ]);
    });

    it('takes both out of the page', () => {
        const styles = new VisUserStyles(read);
        styles.update('vis_user', '.a{}', 'p/vis-user.css');
        styles.update('vis_common_user', '.c{}', 'vis-common-user.css');
        styles.destroy();

        expect(document.querySelectorAll('style')).toHaveLength(0);
    });

    it('only warns if the file cannot be read', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const styles = new VisUserStyles(() => Promise.reject(new Error('Not exists')));
        styles.update('vis_user', '', 'p/vis-user.css');
        await flush();

        expect(css('vis_user')).toBeUndefined();
        expect(warn).toHaveBeenCalledTimes(1);
    });
});
