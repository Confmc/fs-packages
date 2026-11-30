// @vitest-environment happy-dom
import {enableAutoUnmount, mount} from '@vue/test-utils';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {defineComponent, h, nextTick, ref} from 'vue';

import type {UseForm, UseFormOptions} from '../../src';

import {TextInput, useForm} from '../../src';

// The shape of an axios error that the form reads (see src/form/http-contract.ts); no axios import needed.
const requestError = (status: number, data: unknown = {}) => ({isAxiosError: true, response: {status, data}});

// An action that rejects with a 422 carrying these validation errors, as a refused request does.
const refusedWith = (errors: Record<string, unknown>) => () => Promise.reject(requestError(422, {errors}));

const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((res) => {
        resolve = res;
    });
    return {promise, resolve};
};

// useForm takes its ids' unique part from Vue's useId(), so it runs in a component's setup().
const inSetup = <R>(use: () => R): R => {
    let result!: R;
    mount(
        defineComponent({
            setup() {
                result = use();
                return () => null;
            },
        }),
    );
    return result;
};

// A failing test still unmounts: ids from useId() repeat across mounts, so a form left in the DOM
// would be found in place of the next test's.
enableAutoUnmount(afterEach);

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('useForm', () => {
    it('keeps a key as it is without a draft', async () => {
        const form = inSetup(() => useForm());

        await form.handleSubmit(refusedWith({learningGoals1Title: ['Required']}));

        expect(form.errors.value).toEqual({learningGoals1Title: 'Required'});
    });

    it('hands out the validation bag, take, clearErrors, handleSubmit and submitting from one call', () => {
        const form = inSetup(() => useForm());

        expect(form.errors.value).toEqual({});
        expect(form.refused.value).toBe(false);
        expect(form.unmapped.value).toEqual([]);
        expect(form.refusedUnnamed.value).toBe(false);
        expect(form.submitting.value).toBe(false);
        expect(form.take).toBeTypeOf('function');
        expect(form.clearErrors).toBeTypeOf('function');
        expect(form.handleSubmit).toBeTypeOf('function');
    });

    it("binds the 422 its own action rejects with and resolves 'refused'", async () => {
        const form = inSetup(() => useForm<'email'>());

        await expect(form.handleSubmit(refusedWith({email: ['Taken']}))).resolves.toBe('refused');

        expect(form.errors.value).toEqual({email: 'Taken'});
        expect(form.refused.value).toBe(true);
    });

    it('keeps a dotted path as the backend sent it when no keyMapper is given', async () => {
        const form = inSetup(() => useForm());

        await form.handleSubmit(refusedWith({'learningGoals.0.title': ['Required']}));

        expect(form.errors.value).toEqual({'learningGoals.0.title': 'Required'});
    });

    it('passes keyMapper through to the validation bag', async () => {
        const camel = (key: string) => key.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
        const form = inSetup(() => useForm({keyMapper: camel}));

        await form.handleSubmit(refusedWith({street_name: ['Required']}));

        expect(form.errors.value).toEqual({streetName: 'Required'});
    });

    it('passes the fields allow-list through to the validation bag', async () => {
        const form = inSetup(() => useForm({fields: ['email']}));

        await form.handleSubmit(refusedWith({email: ['Taken'], token: ['Expired']}));

        expect(form.errors.value).toEqual({email: 'Taken'});
        expect(form.unmapped.value).toEqual(['token']);
        expect(form.refusedUnnamed.value).toBe(false);
    });

    it('signals a refusal that names no field the form holds', async () => {
        const form = inSetup(() => useForm({fields: ['password']}));

        await expect(form.handleSubmit(refusedWith({token: ['Expired']}))).resolves.toBe('refused');

        expect(form.refused.value).toBe(true);
        expect(form.refusedUnnamed.value).toBe(true);
        expect(form.unmapped.value).toEqual(['token']);
    });

    it("toggles submitting around the action and clears the messages when it resolves ('sent')", async () => {
        const form = inSetup(() => useForm<'email'>());
        await form.handleSubmit(refusedWith({email: ['Taken']}));
        const gate = deferred();

        const inFlight = form.handleSubmit(() => gate.promise);
        expect(form.submitting.value).toBe(true);
        expect(form.errors.value).toEqual({email: 'Taken'});

        gate.resolve();
        await expect(inFlight).resolves.toBe('sent');
        expect(form.submitting.value).toBe(false);
        expect(form.errors.value).toEqual({});
        expect(form.refused.value).toBe(false);
    });

    it("keeps the messages when the action resolves false ('cancelled')", async () => {
        const form = inSetup(() => useForm<'email'>());
        await form.handleSubmit(refusedWith({email: ['Taken']}));

        await expect(form.handleSubmit(async () => false)).resolves.toBe('cancelled');

        expect(form.errors.value).toEqual({email: 'Taken'});
    });

    it("ignores a submit while one is in flight ('ignored')", async () => {
        const form = inSetup(() => useForm());
        const gate = deferred();
        const action = vi.fn(() => gate.promise);

        const first = form.handleSubmit(action);
        await expect(form.handleSubmit(action)).resolves.toBe('ignored');
        expect(action).toHaveBeenCalledOnce();

        gate.resolve();
        await expect(first).resolves.toBe('sent');
    });

    it('re-throws any other rejection and leaves the messages as they were', async () => {
        const form = inSetup(() => useForm<'email'>());
        await form.handleSubmit(refusedWith({email: ['Taken']}));
        const error = requestError(500);

        await expect(form.handleSubmit(() => Promise.reject(error))).rejects.toBe(error);

        expect(form.errors.value).toEqual({email: 'Taken'});
        expect(form.submitting.value).toBe(false);
    });

    it('holds nothing of a 422 its action catches itself', async () => {
        const form = inSetup(() => useForm());

        await form.handleSubmit(() => refusedWith({email: ['Taken']})().catch(() => undefined));

        expect(form.errors.value).toEqual({});
        expect(form.refused.value).toBe(false);
    });

    it('binds a 422 caught outside a submit through take', () => {
        const form = inSetup(() => useForm<'email'>());

        expect(form.take(requestError(422, {errors: {email: ['Taken']}}))).toBe(true);

        expect(form.errors.value).toEqual({email: 'Taken'});
    });

    it('keeps one form out of another form’s refusals', async () => {
        const page = inSetup(() => useForm<'email'>());
        const dialog = inSetup(() => useForm<'email'>());

        await dialog.handleSubmit(refusedWith({email: ['Taken']}));

        expect(dialog.errors.value).toEqual({email: 'Taken'});
        expect(page.errors.value).toEqual({});
        expect(page.refused.value).toBe(false);
    });

    it('clearErrors empties a filled bag', async () => {
        const form = inSetup(() => useForm<'email'>());
        await form.handleSubmit(refusedWith({email: ['Taken']}));

        form.clearErrors();

        expect(form.errors.value).toEqual({});
        expect(form.refused.value).toBe(false);
    });
});

describe('useForm with a draft', () => {
    interface Draft {
        firstName: string | null;
        learningGoals: {title: string | null}[];
    }

    it('binds a 422 keyed by the draft paths and leaves the draft as it was', async () => {
        const draft = ref<Draft>({firstName: 'Ann', learningGoals: [{title: 'Lezen'}]});
        const form = inSetup(() => useForm({draft, fields: ['firstName', 'learningGoals.0.title']}));

        await expect(
            form.handleSubmit(refusedWith({'learningGoals.0.title': ['Required'], token: ['Expired']})),
        ).resolves.toBe('refused');

        expect(form.errors.value).toEqual({'learningGoals.0.title': 'Required'});
        expect(form.unmapped.value).toEqual(['token']);
        expect(draft.value).toEqual({firstName: 'Ann', learningGoals: [{title: 'Lezen'}]});
    });

    // A response middleware that deep-camel-cases the body flattens `learning_goals.1.title` to
    // `learningGoals1Title`: the key still lands on the row's field.
    it('lands a key a transform flattened on the draft path it names', async () => {
        const draft = ref<Draft>({firstName: null, learningGoals: [{title: 'Lezen'}, {title: null}]});
        const form = inSetup(() => useForm({draft}));

        await form.handleSubmit(refusedWith({learningGoals1Title: ['Required'], firstName: ['Required']}));

        expect(form.errors.value).toEqual({'learningGoals.1.title': 'Required', firstName: 'Required'});
        expect(form.field('learningGoals.1.title').invalid).toBe(true);
        expect(form.field('learningGoals.0.title').invalid).toBe(false);
    });

    it('matches after the keyMapper, and the fields list by the matched path', async () => {
        const draft = ref<Draft>({firstName: null, learningGoals: [{title: null}]});
        const form = inSetup(() =>
            useForm({
                draft,
                keyMapper: (key) => key.replace('goal_', 'learning_goals.'),
                fields: ['learningGoals.0.title'],
            }),
        );

        await form.handleSubmit(refusedWith({'goal_0.title': ['Required'], token: ['Expired']}));

        expect(form.errors.value).toEqual({'learningGoals.0.title': 'Required'});
        expect(form.unmapped.value).toEqual(['token']);
    });

    it('reads the draft as it is when the 422 arrives', async () => {
        const draft = ref<Draft>({firstName: null, learningGoals: []});
        const form = inSetup(() => useForm({draft}));
        draft.value.learningGoals.push({title: null});

        await form.handleSubmit(refusedWith({learningGoals0Title: ['Required']}));

        expect(form.errors.value).toEqual({'learningGoals.0.title': 'Required'});
    });
});

describe('useForm scroll-to-error', () => {
    let scrollIntoView: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    });

    // A form rendering `names` as controls wired by field(), in that order, attached to the document;
    // or, with `control` false, as the form's own FormError for each name.
    const mountFields = (names: string[], options: UseFormOptions = {}, control = true) => {
        let form!: UseForm;
        const wrapper = mount(
            defineComponent({
                setup() {
                    form = useForm(options);
                    return () =>
                        h(
                            'div',
                            names.map((name) =>
                                control
                                    ? h(TextInput, {...form.field(name), placeholder: name, modelValue: ''})
                                    : h(form.FormError, {name}),
                            ),
                        );
                },
            }),
            {attachTo: document.body},
        );
        return {wrapper, form: () => form};
    };

    it("scrolls to the control of the first refused field, by the form's own id, when a submit is refused", async () => {
        const {wrapper, form} = mountFields(['email']);

        await form().handleSubmit(refusedWith({email: ['Taken']}));

        expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({behavior: 'smooth', block: 'center'});
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.find('input').element);
    });

    it('passes over a field whose message is empty', async () => {
        const {wrapper, form} = mountFields(['first', 'second']);

        await form().handleSubmit(refusedWith({first: [''], second: ['Taken']}));

        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.findAll('input')[1]!.element);
    });

    it.each([
        ['after', ['second', 'first']],
        ['before', ['first', 'second']],
    ])('takes the first in document order, the bag listing it %s the other', async (_, order) => {
        const {wrapper, form} = mountFields(['first', 'second']);

        await form().handleSubmit(refusedWith(Object.fromEntries(order.map((name) => [name, ['Required']]))));

        expect(Object.keys(form().errors.value)).toEqual(order);
        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.findAll('input')[0]!.element);
    });

    it("falls back to the field's message element when no control carries the id", async () => {
        const {wrapper, form} = mountFields(['email'], {}, false);

        await form().handleSubmit(refusedWith({email: ['Taken']}));

        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.find('p.ui-error').element);
    });

    it('prefers the control to the message when both are rendered', async () => {
        let form!: UseForm;
        const wrapper = mount(
            defineComponent({
                setup() {
                    form = useForm();
                    return () =>
                        h('div', [
                            h(form.FormError, {name: 'email'}),
                            h(TextInput, {...form.field('email'), placeholder: 'email', modelValue: ''}),
                        ]);
                },
            }),
            {attachTo: document.body},
        );

        await form.handleSubmit(refusedWith({email: ['Taken']}));

        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.find('input').element);
    });

    it('never scrolls to another form on the page that refused the same name', async () => {
        // one page is one app, so useId keeps the two forms' ids apart
        const forms: UseForm[] = [];
        const Block = defineComponent({
            setup() {
                const form = useForm();
                forms.push(form);
                return () => h(TextInput, {...form.field('email'), placeholder: 'email', modelValue: ''});
            },
        });
        const wrapper = mount(defineComponent({setup: () => () => h('div', [h(Block), h(Block)])}), {
            attachTo: document.body,
        });
        await forms[0]!.handleSubmit(refusedWith({email: ['Taken']}));
        scrollIntoView.mockClear();

        await forms[1]!.handleSubmit(refusedWith({email: ['Taken']}));

        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.findAll('input')[1]!.element);
    });

    it('does nothing for a refusal it renders no element for, or an empty message', async () => {
        const {form} = mountFields(['email']);

        await expect(form().handleSubmit(refusedWith({elsewhere: ['Not rendered'], email: ['']}))).resolves.toBe(
            'refused',
        );

        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('scrolls to the field it renders when the refusal also names one it renders no element for', async () => {
        const {wrapper, form} = mountFields(['email']);

        await expect(form().handleSubmit(refusedWith({elsewhere: ['Not rendered'], email: ['Taken']}))).resolves.toBe(
            'refused',
        );

        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.find('input').element);
    });

    it('does not scroll for a 422 taken outside a submit', async () => {
        const {wrapper, form} = mountFields(['email']);

        form().take(requestError(422, {errors: {email: ['Taken']}}));
        await nextTick();

        expect(wrapper.find('input').attributes('aria-invalid')).toBe('true');
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("does not scroll when the next submit ends 'cancelled', though its messages still stand", async () => {
        const {form} = mountFields(['email']);
        await form().handleSubmit(refusedWith({email: ['Taken']}));
        scrollIntoView.mockClear();

        await expect(form().handleSubmit(async () => false)).resolves.toBe('cancelled');

        expect(form().errors.value).toEqual({email: 'Taken'});
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("scrolls to the first field validate refuses, in document order, by the form's own id", async () => {
        const {wrapper, form} = mountFields(['first', 'second']);

        await expect(
            form().handleSubmit(async () => {}, {validate: () => ({second: 'Required', first: 'Required'})}),
        ).resolves.toBe('refused');

        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.findAll('input')[0]!.element);
    });

    it('scrolls to a message rendered only once validate refused its field', async () => {
        let form!: UseForm<'email'>;
        const wrapper = mount(
            defineComponent({
                setup() {
                    form = useForm<'email'>();
                    return () => h('div', [form.fieldErrors.value.email ? h(form.FormError, {name: 'email'}) : null]);
                },
            }),
            {attachTo: document.body},
        );

        await form.handleSubmit(async () => {}, {validate: () => ({email: 'Required'})});

        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView.mock.contexts[0]).toBe(wrapper.find('p.ui-error').element);
    });

    it('does nothing for a validate refusal it renders no element for, or an empty message', async () => {
        const {form} = mountFields(['email']);

        await expect(
            form().handleSubmit(async () => {}, {validate: () => ({elsewhere: 'Not rendered', email: ''})}),
        ).resolves.toBe('refused');

        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('never scrolls on refuse or setRefusals alone, so typing never jumps the page', async () => {
        const {wrapper, form} = mountFields(['email']);

        form().refuse('email', 'Taken');
        form().setRefusals({email: 'Required'});
        await nextTick();

        expect(wrapper.find('input').attributes('aria-invalid')).toBe('true');
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('does not scroll when scrollToError is false', async () => {
        const {form} = mountFields(['email'], {scrollToError: false});

        await form().handleSubmit(refusedWith({email: ['Taken']}));
        await form().handleSubmit(async () => {}, {validate: () => ({email: 'Required'})});

        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('scrolls without animation under prefers-reduced-motion', async () => {
        vi.stubGlobal('matchMedia', (query: string) => ({matches: query === '(prefers-reduced-motion: reduce)'}));
        const {form} = mountFields(['email']);

        await form().handleSubmit(refusedWith({email: ['Taken']}));

        expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({behavior: 'auto', block: 'center'});
    });

    it('scrolls with smooth behavior when the runtime has no matchMedia', async () => {
        vi.stubGlobal('matchMedia', undefined);
        const {form} = mountFields(['email']);

        await form().handleSubmit(refusedWith({email: ['Taken']}));

        expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({behavior: 'smooth', block: 'center'});
    });
});

describe('useForm field()', () => {
    it('links a control to the form: an id from the name, and the mark and describedby while it has a message', () => {
        const form = inSetup(() => useForm<'email' | 'name' | 'learningGoals.0.title'>({idPrefix: 'f'}));

        expect(form.field('email')).toEqual({id: 'f-email', invalid: false, describedby: undefined});

        form.take(requestError(422, {errors: {email: ['Taken']}}));

        expect(form.field('email')).toEqual({id: 'f-email', invalid: true, describedby: 'f-email-error'});
        expect(form.field('name')).toEqual({id: 'f-name', invalid: false, describedby: undefined});
        expect(form.field('learningGoals.0.title').id).toBe('f-learningGoals-0-title');
    });

    it('treats an empty message as no message', () => {
        const form = inSetup(() => useForm({idPrefix: 'f'}));

        form.take(requestError(422, {errors: {email: ['']}}));

        expect(form.field('email')).toEqual({id: 'f-email', invalid: false, describedby: undefined});
    });

    it("puts the name first and appends each form's own part from useId, so same-named fields never share an id", () => {
        const ids: string[] = [];
        const Block = defineComponent({
            setup() {
                ids.push(useForm<'email'>().field('email').id);
                return () => null;
            },
        });
        // one page (one app), two blocks that both have an `email`
        mount(defineComponent({setup: () => () => h('div', [h(Block), h(Block)])}));

        expect(ids[0]).toMatch(/^email-v-\S+$/);
        expect(ids[1]).toMatch(/^email-v-\S+$/);
        expect(ids[0]).not.toBe(ids[1]);
    });

    it('lets idPrefix replace the generated prefix, for an id something outside the form must know', () => {
        const form = inSetup(() => useForm<'email'>({idPrefix: 'invoice'}));

        expect(form.field('email').id).toBe('invoice-email');
    });

    it('marks and describes the control it is bound to', async () => {
        let form!: UseForm<'email'>;
        const wrapper = mount(
            defineComponent({
                setup() {
                    form = useForm<'email'>({idPrefix: 'f'});
                    return () => h(TextInput, {...form.field('email'), placeholder: 'email', modelValue: ''});
                },
            }),
        );
        const input = () => wrapper.find('input');

        expect(input().attributes('id')).toBe('f-email');
        expect(input().attributes('aria-invalid')).toBeUndefined();
        expect(input().attributes('aria-describedby')).toBeUndefined();

        form.take(requestError(422, {errors: {email: ['Taken']}}));
        await nextTick();

        expect(input().attributes('aria-invalid')).toBe('true');
        expect(input().attributes('aria-describedby')).toBe('f-email-error');
    });
});

describe('useForm FormLabel and FormError (form-bound)', () => {
    const mountRow = (options?: UseFormOptions<'firstName'>) => {
        let form!: UseForm<'firstName'>;
        const wrapper = mount(
            defineComponent({
                setup() {
                    form = useForm<'firstName'>(options);
                    return () =>
                        h('div', [
                            h(form.FormLabel, {name: 'firstName', label: 'Voornaam', required: true, class: 'w-40'}),
                            h(TextInput, {...form.field('firstName'), placeholder: 'Voornaam', modelValue: ''}),
                            h(form.FormError, {name: 'firstName', class: 'mt-1'}),
                        ]);
                },
            }),
        );
        return {wrapper, form: () => form};
    };

    it("labels the control field() wires, and fills the message the control's describedby names", async () => {
        const {wrapper, form} = mountRow({idPrefix: 'client'});
        const label = wrapper.find('label');

        expect(label.attributes('for')).toBe('client-firstName');
        expect(label.attributes('for')).toBe(wrapper.find('input').attributes('id'));
        expect(label.text()).toBe('Voornaam*');
        expect(label.find('.ui-label__req').exists()).toBe(true);
        expect(label.classes()).toContain('w-40');

        form().take(requestError(422, {errors: {firstName: ['Vul een voornaam in']}}));
        await nextTick();

        const message = wrapper.find(`#${wrapper.find('input').attributes('aria-describedby')}`);
        expect(message.text()).toBe('Vul een voornaam in');
        expect(message.attributes('role')).toBe('alert');
        expect(message.classes()).toEqual(['ui-error', 'mt-1']);
    });

    it('renders no required mark unless asked', () => {
        const wrapper = mount(
            defineComponent({
                setup() {
                    const {FormLabel} = useForm<'firstName'>();
                    return () => h(FormLabel, {name: 'firstName', label: 'Voornaam'});
                },
            }),
        );

        expect(wrapper.find('label').text()).toBe('Voornaam');
        expect(wrapper.find('.ui-label__req').exists()).toBe(false);
    });

    it('renders its slot after the label text and the required mark, apart from the text', () => {
        const wrapper = mount(
            defineComponent({
                setup() {
                    const {FormLabel} = useForm<'firstName'>();
                    return () =>
                        h(
                            FormLabel,
                            {name: 'firstName', label: 'Voornaam', required: true},
                            {default: () => h('em', {class: 'note'}, '(roepnaam)')},
                        );
                },
            }),
        );
        const label = wrapper.find('label');

        expect(label.element.lastElementChild?.className).toBe('note');
        expect(label.find('.ui-label__req + .note').exists()).toBe(true);
        expect(label.element.textContent).toBe('Voornaam* (roepnaam)');
    });

    it("keeps the message's element in place, empty, while the field is clean", () => {
        const {wrapper} = mountRow({idPrefix: 'client'});
        const message = wrapper.find('p.ui-error');

        expect(message.exists()).toBe(true);
        expect(message.attributes('id')).toBe('client-firstName-error');
        expect(message.text()).toBe('');
    });
});

describe('useForm handleSubmit validate', () => {
    it('refuses without running the action when validate names a field', async () => {
        const form = inSetup(() => useForm<'email'>());
        const action = vi.fn(async () => {});

        await expect(form.handleSubmit(action, {validate: () => ({email: 'Required'})})).resolves.toBe('refused');

        expect(action).not.toHaveBeenCalled();
        expect(form.clientErrors.value).toEqual({email: 'Required'});
        expect(form.fieldErrors.value).toEqual({email: 'Required'});
    });

    it('clears the client refusals and runs the action when validate finds nothing', async () => {
        const form = inSetup(() => useForm<'email'>());
        form.refuse('email', 'Required');
        const action = vi.fn(async () => {});

        await expect(form.handleSubmit(action, {validate: () => ({email: ''})})).resolves.toBe('sent');

        expect(action).toHaveBeenCalledOnce();
        expect(form.clientErrors.value).toEqual({});
    });

    it('ignores a call while a submit is in flight, before validating', async () => {
        const form = inSetup(() => useForm<'email'>());
        const gate = deferred();
        const validate = vi.fn(() => ({}));

        const first = form.handleSubmit(() => gate.promise);
        await expect(form.handleSubmit(async () => {}, {validate})).resolves.toBe('ignored');
        expect(validate).not.toHaveBeenCalled();

        gate.resolve();
        await first;
    });
});

describe('client refusals share the bag', () => {
    // Each name as a control wired by field() and the form's FormError for it, attached to the document.
    const mountRows = (names: string[]) => {
        let form!: UseForm;
        const wrapper = mount(
            defineComponent({
                setup() {
                    form = useForm();
                    return () =>
                        h(
                            'form',
                            names.map((name) =>
                                h('div', [
                                    h(TextInput, {...form.field(name), placeholder: name, modelValue: ''}),
                                    h(form.FormError, {name}),
                                ]),
                            ),
                        );
                },
            }),
            {attachTo: document.body},
        );
        return {wrapper, form};
    };

    // What a sighted and a screen-reader user both depend on, for one named field.
    const expectMarked = (wrapper: ReturnType<typeof mount>, name: string, message: string) => {
        const control = wrapper.find(`input[placeholder="${name}"]`);

        expect(control.attributes('aria-invalid')).toBe('true');
        expect(wrapper.find(`#${control.attributes('aria-describedby')}`).text()).toBe(message);
    };

    // The messages the form shows, one per refused field.
    const shown = (wrapper: ReturnType<typeof mount>) =>
        wrapper
            .findAll('p.ui-error')
            .map((message) => message.text())
            .filter(Boolean);

    it('shows a refusal the form made itself, before any request', async () => {
        const {form, wrapper} = mountRows(['name', 'url']);

        form.refuse('name', 'Vul een naam in');
        await nextTick();

        expectMarked(wrapper, 'name', 'Vul een naam in');
        expect(shown(wrapper)).toEqual(['Vul een naam in']);
    });

    it('keeps client refusals through a submit, which clears only the server errors', async () => {
        const {form, wrapper} = mountRows(['name', 'url']);

        await form.handleSubmit(refusedWith({url: ['Ongeldige url']}));
        form.refuse('name', 'Vul een naam in');
        await form.handleSubmit(() => Promise.resolve());
        await nextTick();

        expect(form.errors.value).toEqual({});
        expectMarked(wrapper, 'name', 'Vul een naam in');
        expect(shown(wrapper)).toEqual(['Vul een naam in']);
    });

    it('lets the client refusal win over the server on the same field', async () => {
        const {form, wrapper} = mountRows(['name']);

        await form.handleSubmit(refusedWith({name: ['Server zegt nee']}));
        form.refuse('name', 'Client zegt nee');
        await nextTick();

        expect(shown(wrapper)).toEqual(['Client zegt nee']);
    });

    it('takes an empty refusal as none, so the server message on that field shows again', async () => {
        const {form, wrapper} = mountRows(['name']);

        await form.handleSubmit(refusedWith({name: ['Server zegt nee']}));
        form.refuse('name', 'Client zegt nee');
        form.refuse('name', '');
        await nextTick();

        expect(form.clientErrors.value).toEqual({});
        expectMarked(wrapper, 'name', 'Server zegt nee');
    });

    it('assigns nothing for a refusal that is already standing, so a check per keystroke costs no render', () => {
        const {form} = mountRows(['name']);

        form.refuse('name', 'Vul een naam in');
        const standing = form.clientErrors.value;
        form.refuse('name', 'Vul een naam in');
        form.refuse('url', '');

        expect(form.clientErrors.value).toBe(standing);
    });

    it("clears the client refusals with the server's on clearErrors, as a form reset expects", async () => {
        const {form, wrapper} = mountRows(['name', 'url']);

        await form.handleSubmit(refusedWith({url: ['Ongeldige url']}));
        form.refuse('name', 'Vul een naam in');
        form.clearErrors();
        await nextTick();

        expect(form.fieldErrors.value).toEqual({});
        expect(shown(wrapper)).toEqual([]);
    });

    it('keeps every standing refusal when it refuses another field', async () => {
        const {form, wrapper} = mountRows(['name', 'url']);

        form.refuse('name', 'Vul een naam in');
        form.refuse('url', 'Ongeldige url');
        await nextTick();

        expect(shown(wrapper)).toEqual(['Vul een naam in', 'Ongeldige url']);
    });

    it('assigns nothing on clearErrors when the form refused nothing itself', () => {
        const {form} = mountRows(['name']);
        const empty = form.clientErrors.value;

        form.clearErrors();

        expect(form.clientErrors.value).toBe(empty);
    });

    it('withdraws per field, and clears all client refusals at once', async () => {
        const {form, wrapper} = mountRows(['name', 'url', 'kvkNumber']);

        form.refuse('name', 'Vul een naam in');
        form.refuse('url', 'Ongeldige url');
        form.refuse('kvkNumber', 'Ongeldig KvK-nummer');
        form.withdraw('name', 'url');
        await nextTick();

        expect(form.clientErrors.value).toEqual({kvkNumber: 'Ongeldig KvK-nummer'});
        expect(shown(wrapper)).toEqual(['Ongeldig KvK-nummer']);

        form.setRefusals({});
        await nextTick();

        expect(shown(wrapper)).toEqual([]);
    });

    it("withdraws a field's server message too: the user acted on it", async () => {
        const {form, wrapper} = mountRows(['clientId', 'date']);

        await form.handleSubmit(refusedWith({clientId: ['Niet in deze caseload'], date: ['Vul een datum in']}));
        form.withdraw('clientId');
        await nextTick();

        expect(form.fieldErrors.value).toEqual({date: 'Vul een datum in'});
        expect(shown(wrapper)).toEqual(['Vul een datum in']);
    });

    it('sets the whole client verdict from a bag, and says whether it refused anything', async () => {
        const {form, wrapper} = mountRows(['name', 'url', 'kvkNumber']);

        expect(form.setRefusals({name: 'Vul een naam in', url: 'Ongeldige url', kvkNumber: ''})).toBe(true);
        await nextTick();

        expectMarked(wrapper, 'name', 'Vul een naam in');
        expectMarked(wrapper, 'url', 'Ongeldige url');
        expect(form.clientErrors.value).toEqual({name: 'Vul een naam in', url: 'Ongeldige url'});

        // the next check replaces the verdict: the fixed field is no longer refused
        expect(form.setRefusals({url: 'Ongeldige url'})).toBe(true);
        await nextTick();
        expect(form.clientErrors.value).toEqual({url: 'Ongeldige url'});
        expect(shown(wrapper)).toEqual(['Ongeldige url']);

        // a clean draft refuses nothing and clears the client layer
        expect(form.setRefusals({})).toBe(false);
        expect(form.setRefusals({name: undefined, url: ''})).toBe(false);
        await nextTick();
        expect(shown(wrapper)).toEqual([]);
    });

    it('leaves the server errors alone when it sets the client verdict', async () => {
        const {form, wrapper} = mountRows(['name', 'url']);

        await form.handleSubmit(refusedWith({url: ['Server zegt nee']}));
        form.setRefusals({});
        await nextTick();

        expect(shown(wrapper)).toEqual(['Server zegt nee']);
    });

    it('still re-throws what is not a refusal', async () => {
        const {form} = mountRows(['name']);
        const error = requestError(500);

        await expect(form.handleSubmit(() => Promise.reject(error))).rejects.toBe(error);
        expect(form.fieldErrors.value).toEqual({});
    });
});

describe('useForm withdraw', () => {
    it('leaves both bags untouched when the field has nothing to withdraw, so a keystroke costs no re-render', () => {
        const form = inSetup(() => useForm<'email' | 'name'>());
        form.take(requestError(422, {errors: {email: ['Taken']}}));
        form.refuse('email', 'Too short');
        const errors = form.errors.value;
        const client = form.clientErrors.value;

        form.withdraw('name');

        expect(form.errors.value).toBe(errors);
        expect(form.clientErrors.value).toBe(client);
    });

    it('replaces only the bag that held the field', () => {
        const form = inSetup(() => useForm<'email' | 'name'>());
        form.take(requestError(422, {errors: {email: ['Taken']}}));
        form.refuse('name', 'Required');
        const errors = form.errors.value;

        form.withdraw('name');

        expect(form.errors.value).toBe(errors);
        expect(form.clientErrors.value).toEqual({});
    });

    // A message is keyed by its path, index included: after a row is added or removed before it, it would
    // sit on another row. The component that changes the list withdraws what was said about it.
    it('withdraws everything under a path: the list itself and every row, nothing that merely shares the prefix', () => {
        const form = inSetup(() => useForm());
        form.take(
            requestError(422, {
                errors: {
                    goals: ['Add a goal'],
                    'goals.1.title': ['Fill in a title'],
                    'goals.2.end': ['Too early'],
                    goalsNote: ['Too long'],
                },
            }),
        );
        form.refuse('goals.0.title', 'Too short');

        form.withdraw('goals');

        expect(form.errors.value).toEqual({goalsNote: 'Too long'});
        expect(form.clientErrors.value).toEqual({});
    });
});
