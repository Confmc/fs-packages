import {describe, expect, it} from 'vitest';
import {reactive} from 'vue';

import {matchPath} from '../../src/form/path';

const draft = {
    clientFirstName: 'Ann',
    traject: {startDate: '2026-01-01'},
    learningGoals: [{title: 'Lezen'}, {title: 'Schrijven'}],
    attachment: new Date(0),
};

describe('matchPath', () => {
    it('returns a key that is a path as it is', () => {
        expect(matchPath(draft, 'learningGoals.1.title')).toBe('learningGoals.1.title');
        expect(matchPath(draft, 'learningGoals.1')).toBe('learningGoals.1');
        expect(matchPath(draft, 'traject')).toBe('traject');
    });

    it('finds the path a flattened camel-case key names', () => {
        expect(matchPath(draft, 'learningGoals1Title')).toBe('learningGoals.1.title');
        expect(matchPath(draft, 'trajectStartDate')).toBe('traject.startDate');
        expect(matchPath(draft, 'learningGoals0')).toBe('learningGoals.0');
    });

    it('finds the path a raw snake-case key names, ignoring case', () => {
        expect(matchPath(draft, 'learning_goals.1.title')).toBe('learningGoals.1.title');
        expect(matchPath(draft, 'client_first_name')).toBe('clientFirstName');
        expect(matchPath(draft, 'CLIENT-FIRST-NAME')).toBe('clientFirstName');
    });

    it('reads a reactive draft like a plain one', () => {
        expect(matchPath(reactive(structuredClone(draft)), 'learningGoals1Title')).toBe('learningGoals.1.title');
    });

    it('returns a key that matches no path as it is', () => {
        expect(matchPath(draft, 'token')).toBe('token');
        expect(matchPath(draft, 'learningGoals2Title')).toBe('learningGoals2Title');
        expect(matchPath(null, 'token')).toBe('token');
    });

    it('does not look inside a whole value', () => {
        expect(matchPath(draft, 'attachmentGetTime')).toBe('attachmentGetTime');
        expect(matchPath({when: new Map([['a', 1]])}, 'whenA')).toBe('whenA');
    });

    it('returns a key that matches more than one path as it is', () => {
        const twins = {ab: {c: ''}, a: {bc: ''}};
        expect(matchPath(twins, 'abC')).toBe('abC');
        expect(matchPath(twins, 'a.bc')).toBe('a.bc');
    });

    it('reads a class instance and a member left undefined like any object', () => {
        class Person {
            firstName = 'Ann';
            nickname = undefined;
        }
        expect(matchPath({person: new Person()}, 'personFirstName')).toBe('person.firstName');
        expect(matchPath({person: new Person()}, 'personNickname')).toBe('person.nickname');
    });

    it('does not look inside a File or a Set', () => {
        const file = Object.assign(new File([''], 'a.txt'), {label: 'x'});
        expect(matchPath({file}, 'fileLabel')).toBe('fileLabel');
        expect(matchPath({tags: Object.assign(new Set(), {first: 'x'})}, 'tagsFirst')).toBe('tagsFirst');
    });

    it('reads an object without a prototype', () => {
        const bare = Object.assign(Object.create(null) as Record<string, unknown>, {firstName: 'Ann'});
        expect(matchPath({person: bare}, 'personFirstName')).toBe('person.firstName');
    });

    it('stops at the depth Path types', () => {
        const deep = {a: {b: {c: {d: {e: {f: {g: {h: ''}}}}}}}};
        expect(matchPath(deep, 'aBCDEFG')).toBe('a.b.c.d.e.f.g');
        expect(matchPath(deep, 'aBCDEFGH')).toBe('aBCDEFGH');
    });
});
