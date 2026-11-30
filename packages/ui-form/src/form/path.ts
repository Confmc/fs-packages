// Dotted paths into a draft (`learningGoals.0.title`), the same shape a keyMapped 422 names its fields.

/** How deep `Path` descends: a recursive draft type stops here instead of exploding the union. */
type Depth = [never, 0, 1, 2, 3, 4, 5, 6];

/**
 * A value a form edits as a whole, even when it is an object: its own members are not fields, so a path
 * stops at it and a draft keeps it as it is. Internal: shared with `FormDraft`, not exported by the package.
 */
export type Whole =
    | Date
    | File
    | Blob
    | ReadonlyMap<unknown, unknown>
    | ReadonlySet<unknown>
    | ((...args: never[]) => unknown);

/** Every dotted path into `T`; an array index is any `${number}`, a tuple's too (a tuple reads as its array). */
export type Path<T, D extends number = 6> = [D] extends [never]
    ? never
    : T extends Whole
      ? never
      : T extends readonly (infer U)[]
        ? `${number}` | `${number}.${Path<U, Depth[D]>}`
        : T extends object
          ? {[K in keyof T & string]: K | `${K}.${Path<T[K], Depth[D]>}`}[keyof T & string]
          : never;

/** The value at a dotted path into `T`. */
export type PathValue<T, P extends string> = T extends readonly (infer U)[]
    ? P extends `${number}.${infer Rest}`
        ? PathValue<NonNullable<U>, Rest>
        : P extends `${number}`
          ? U
          : never
    : P extends `${infer K}.${infer Rest}`
      ? K extends keyof T
          ? PathValue<NonNullable<T[K]>, Rest>
          : never
      : P extends keyof T
        ? T[P]
        : never;

type Indexable = Record<string, unknown>;

/** Read a dotted path; a missing step on the way reads as `undefined`. */
export const readPath = (target: unknown, path: string): unknown =>
    path.split('.').reduce<unknown>((value, key) => (value == null ? undefined : (value as Indexable)[key]), target);

/** Write a dotted path. The step before the last must exist: a missing parent is a loud error, never a guess. */
export const writePath = (target: unknown, path: string, value: unknown): void => {
    const keys = path.split('.');
    const last = keys.pop() as string;
    const parent = keys.length ? readPath(target, keys.join('.')) : target;
    if (parent == null || typeof parent !== 'object')
        throw new Error(`[ui-form] cannot write "${path}": "${keys.join('.')}" is ${String(parent)}`);
    (parent as Indexable)[last] = value;
};

/**
 * The paths of `T` a control can be bound to: it can read the value there (`Reads` takes it), and the
 * value's type holds everything the control writes back (`Writes`). A date input reads `string | null`
 * but writes only strings, so it binds a `string` path as well as a `string | null` one.
 */
export type PathsFor<T, Reads, Writes> = {
    [P in Path<T>]: [PathValue<T, P>] extends [Reads] ? ([Writes] extends [PathValue<T, P>] ? P : never) : never;
}[Path<T>];

/** The paths of `T` whose value is exactly `V`: a control that reads and writes `V`. */
export type PathsOf<T, V> = PathsFor<T, V, V>;

// Letters and digits only, lower-cased: `learning_goals.1.title`, `learningGoals.1.title` and the flattened
// `learningGoals1Title` all read `learninggoals1title`.
const fold = (key: string): string => key.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

// An object has fields unless `Whole` names it (a function is no object here, so it never descends).
const hasFields = (value: unknown): value is object =>
    typeof value === 'object' && value !== null && ![Date, Blob, Map, Set].some((whole) => value instanceof whole);

// Every dotted path into `target`, as deep as `Path` types it.
const pathsOf = (target: unknown, prefix = '', depth = 7): string[] =>
    hasFields(target) && depth > 0
        ? Object.keys(target).flatMap((key) => {
              const path = prefix + key;
              return [path, ...pathsOf((target as Indexable)[key], `${path}.`, depth - 1)];
          })
        : [];

/**
 * The draft path a 422 key names: the one path whose letters and digits are the same, ignoring case. A
 * transform on the way may change case and drop the dots, as a deep camel-case of the body turns
 * `learning_goals.1.title` into `learningGoals1Title`. A key that matches no path, or more than one, is
 * returned as it is.
 */
export const matchPath = (target: unknown, key: string): string => {
    // A key that is a path matches itself, so it comes back as it is unless another path folds the same.
    const folded = fold(key);
    const matches = pathsOf(target).filter((path) => fold(path) === folded);
    return matches.length === 1 ? (matches[0] as string) : key;
};
