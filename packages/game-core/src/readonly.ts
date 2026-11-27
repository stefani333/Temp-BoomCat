/**
 * 递归只读类型，用于对外暴露的引擎状态快照。
 * 数组、Map、Set 与普通对象都会被约束为只读，编译期无法通过返回值修改引擎内部状态。
 */
export type DeepReadonly<T> = T extends (infer Item)[]
  ? ReadonlyArray<DeepReadonly<Item>>
  : T extends Map<infer Key, infer Value>
    ? ReadonlyMap<DeepReadonly<Key>, DeepReadonly<Value>>
    : T extends Set<infer Item>
      ? ReadonlySet<DeepReadonly<Item>>
      : T extends (...args: never[]) => unknown
        ? T
        : T extends object
          ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
          : T;
