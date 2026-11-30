<!--
Working note, not part of the amendment. Proposed through the same route as Amendment 1 (ADR-0015 § Amendment
Protocol). Before proposing: re-check every "(#…)" against the PR's current head, and turn a pending point into a rule
only once its code is in a PR. Reviewed 2026-11-30 against the PR heads; the fixes from that review are in.
Form and kit rules (`field()`, the bound controls, `FormDraft`, client refusals) are out of this amendment on purpose:
they are on fork branches only, and a later amendment carries them.
-->

# ADR-0043 Amendment 2 (draft): the rules every ui-form control follows

**Status.** Proposed by the package author, to be integrated under ADR-0015 § Amendment Protocol, as Amendment 1 was. It
records rules that are already in the controls' open PRs, so each reads as a package rule rather than one PR's choice.

| Point | State |
|---|---|
| § 1 A control's surface | In the open control PRs. DateInput (#336) still types its model `string \| null` both ways; it follows § 1's emit rule in a later PR. |
| § 2 Clear buttons | In #341, #342, #353. |
| § 3 Buttons inside an input | In #341, #342, #343. |
| § 4 Options | In #344. #353 declares a narrower option type (`id: string \| number`, no `disabled`) and takes #344's when the two meet. |
| § 5 Looks are tokens | In #342. Token resolution (§ 5, last paragraph): **pending**, its code is not in a PR yet. |
| § 6 App defaults | **Pending**, until the app-defaults code is in a PR. |
| § 7 A consumer's own controls | Restates Amendment 1 § 6 for domain widgets. |
| § 8 fs-form in the interim | Extends Amendment 1 § 5, which names only ui-inputs. |

## Context

Amendment 1 set the architecture: one package, a control takes `invalid` while the field owns the message, no default
look, a control comes in because a consumer needs it. Reviewing the controls one PR at a time turned up rules that hold
for every control but are visible only in the PR where each first appeared, so in a single PR they read as a one-off
choice. A review of emmie's templates checked them against a real consumer.

## Decision

1. **A control's surface.**
   - `id` is required.
   - `class` and `style` land on the control's root, every other attribute on the inner control.
   - `placeholder` is required on every control that shows one (TextInput, NumberInput, Textarea, SearchInput,
     PasswordInput); a date or time input has none.
   - Values: string controls emit `''` on clear (the backend's empty-string-to-null middleware maps it back);
     NumberInput and TimeInput emit `null`; Checkbox and Switch model a plain `boolean`.
   - Types: a control's model prop reads what it can show (`string | null`, an `id | null`); its
     `update:modelValue` declares only what it writes: a string control `string`, RadioGroup an option's id;
     NumberInput, TimeInput and a select with a `clearLabel` can write `null`.

2. **Clear buttons.** A control shows a clear button only when `clearLabel` is given, and that label is the button's
   accessible name, so a clear button has no built-in English name. A value that must stay set leaves `clearLabel` out.

3. **Buttons inside an input.** They are reachable by keyboard, show a focus ring and an outline in forced colours, are
   a 24px target at least, and a pointer press keeps focus in the field. A toggle keeps one name and carries its state
   in `aria-pressed`. A status notice is a live region that is always rendered; only its text changes.

4. **Options.** An option is any object with `id: string | number | boolean`; its shown text is `optionLabel` (a key
   or a getter). A group honours `disabled` on an option; a select has no disabled options. `alphabeticalSort` is
   opt-in: the caller's order is the default. A group's legend is its default slot, falling back to `label`.

5. **Looks are tokens.** No control takes a look prop (`small`, `size`, `variant`). A different look is a class on the
   control that sets `--ui-*` tokens, in the app's one token map; an app may wrap a control in its own component whose
   props set such a class. A look the tokens cannot express is a missing token: the package adds it with a neutral
   default. Component-scoped CSS on a control in an app is the sign that a token is missing, not the fix.

   **[pending]** A token that defaults to another is resolved where it is used (`var(--ui-x, var(--ui-base))`), never
   declared on `:root` as `var()`, so a base token set on one area reaches its focus, invalid and checked states.

6. **[pending] App defaults.** An app sets its defaults once, through the factory that sets its texts:
   `alphabeticalSort`, and a default `clearLabel` per control type. A prop at the call site overrides it, and
   `clear-label=""` opts one field out of a default clear button (which then renders none).

7. **A consumer's own controls.** The package ships controls any consumer would want in the same shape. A domain widget
   stays the consumer's and binds to a form through the props a control takes: `id`, `invalid`, `describedby`,
   `modelValue` and `update:modelValue`. The date picker stays deferred, as Amendment 1 § 6 says.

8. **fs-form in the interim.** fs-form follows Amendment 1 § 5's interim rule for ui-inputs: frozen, fixes only as
   patch releases, each fix carrying its ui-form port.

## Consequences

- **Positive:** one set of rules to review instead of one per PR; a consumer sets its house style once, in its token
  map; a consumer keeps its domain widgets and still binds them to a form.
- **Negative (emmie):** time and search fields that emmie made clearable by default keep a clear button only through a
  `clear-label` (or, once § 6 lands, an app default); selects emmie sorted by default need `alphabetical-sort`; emmie's
  `small` and `width-class` props become classes; area looks move from `:deep()` CSS to tokens; fields without a
  placeholder get one written.

## Enforcement

| What | Mechanism | Scope |
|---|---|---|
| Required props (§ 1), option shape (§ 4), model and emit types (§ 1) | vue-tsc: a missing `id` or `placeholder` is a type error; a type test per control for what it emits | ui-form |
| Clear buttons (§ 2), buttons inside an input (§ 3) | Unit tests per control; browser tests for focus ring, forced colours, target size and focus on press | ui-form |
| Option behaviour (§ 4): disabled options in groups, sort opt-in, legend slot | Unit tests per control | ui-form |
| Looks as tokens (§ 5) | Review: no look prop on a control | ui-form |
| Token resolution (§ 5, pending) | Browser tests: a scoped base reaches the derived tokens, every use carries its fallback, nothing on `:root` | ui-form |
| A consumer's own controls (§ 7) | Review in the consumer: a domain widget takes the five props | consumer |
| fs-form interim (§ 8) | Review: an fs-form PR is a fix with its ui-form port | fs-packages |
