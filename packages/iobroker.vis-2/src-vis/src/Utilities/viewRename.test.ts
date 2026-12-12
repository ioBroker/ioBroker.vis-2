import { describe, expect, it } from 'vitest';

import type { Project, View } from '@iobroker/types-vis-2';

import { findViewInPlaceOf, renameViewInProject } from './viewRename';

const view = (name: string, widgets: Record<string, Record<string, unknown>> = {}): View =>
    ({
        name,
        activeWidgets: [],
        filterList: [],
        rerender: false,
        settings: { style: {} },
        widgets,
    }) as unknown as View;

const project = (): Project =>
    ({
        ___settings: { folders: [], openedViews: ['Kitchen', 'Marina', 'Boat'] },
        Boat: view('Boat', {
            w000001: { tpl: 'tplContainerView', data: { contains_view: 'Marina' }, style: {} },
            w000002: {
                tpl: 'tplStatefulContainerView8',
                data: { contains_view_0: 'Kitchen', contains_view_1: 'Marina', count: 2 },
                style: {},
            },
            w000003: { tpl: 'tplValue', data: { contains_view: 'Marina' }, style: {} },
        }),
        Marina: view('Marina', { w000004: { tpl: 'tplValue', data: {}, style: {} } }),
        Kitchen: view('Kitchen'),
    }) as unknown as Project;

describe('renameViewInProject', () => {
    it('keeps the place of the view among the views', () => {
        const p = project();
        expect(renameViewInProject(p, 'Marina', 'Harbour')).toBe(true);
        expect(Object.keys(p)).toEqual(['___settings', 'Boat', 'Harbour', 'Kitchen']);
        expect(p.Marina).toBeUndefined();
        expect(Object.keys(p.Harbour.widgets)).toEqual(['w000004']);
    });

    it('renames the open tab in its place instead of leaving a tab of a view that is gone', () => {
        const p = project();
        renameViewInProject(p, 'Marina', 'Harbour');
        expect(p.___settings.openedViews).toEqual(['Kitchen', 'Harbour', 'Boat']);
    });

    it('leaves the tabs alone when the view was not open', () => {
        const p = project();
        p.___settings.openedViews = ['Boat'];
        renameViewInProject(p, 'Marina', 'Harbour');
        expect(p.___settings.openedViews).toEqual(['Boat']);
    });

    it('follows with the name stored in the view, but only when it was the old one', () => {
        const p = project();
        renameViewInProject(p, 'Marina', 'Harbour');
        expect(p.Harbour.name).toBe('Harbour');

        const q = project();
        q.Marina.name = 'Something else';
        renameViewInProject(q, 'Marina', 'Harbour');
        expect(q.Harbour.name).toBe('Something else');
    });

    it('points the views shown in widgets to the new name', () => {
        const p = project();
        renameViewInProject(p, 'Marina', 'Harbour');
        expect(p.Boat.widgets.w000001.data.contains_view).toBe('Harbour');
        expect(p.Boat.widgets.w000002.data).toEqual({
            contains_view_0: 'Kitchen',
            contains_view_1: 'Harbour',
            count: 2,
        });
        // another widget with an attribute of the same name is not a view in a widget
        expect(p.Boat.widgets.w000003.data.contains_view).toBe('Marina');
    });

    it('renames nothing for a missing view, a taken name, the same name or the settings', () => {
        for (const [from, to] of [
            ['Nowhere', 'Harbour'],
            ['Marina', 'Kitchen'],
            ['Marina', 'Marina'],
            ['Marina', ''],
            ['___settings', 'Harbour'],
            ['Marina', '___settings'],
        ]) {
            const p = project();
            expect(renameViewInProject(p, from, to)).toBe(false);
            expect(p).toEqual(project());
        }
    });
});

describe('findViewInPlaceOf', () => {
    it('keeps the selected view while it is there', () => {
        const before = project();
        const after = project();
        delete (after as unknown as Record<string, unknown>).Kitchen;
        expect(findViewInPlaceOf('Marina', before, after)).toBeNull();
        expect(findViewInPlaceOf('', before, after)).toBeNull();
    });

    it('goes back to the old name when the rename is undone', () => {
        const old = project();
        const renamed = project();
        renameViewInProject(renamed, 'Marina', 'Harbour');
        // undo: the project before the rename replaces the renamed one, while "Harbour" is selected
        expect(findViewInPlaceOf('Harbour', renamed, old)).toBe('Marina');
        // redo: and back
        expect(findViewInPlaceOf('Marina', old, renamed)).toBe('Harbour');
    });

    it('takes the first open view, or the first view, when no other view came instead', () => {
        const before = project();
        const after = project();
        delete (after as unknown as Record<string, unknown>).Marina;
        expect(findViewInPlaceOf('Marina', before, after)).toBe('Kitchen');

        after.___settings.openedViews = ['Marina'];
        expect(findViewInPlaceOf('Marina', before, after)).toBe('Boat');
    });
});
