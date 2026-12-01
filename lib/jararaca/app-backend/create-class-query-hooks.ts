import {
  InfiniteData,
  useInfiniteQuery,
  UseInfiniteQueryOptions,
  UseInfiniteQueryResult,
  useQuery,
  UseQueryOptions,
  UseQueryResult,
} from "@tanstack/react-query";

import { useControllerFactory } from "./abc";
import { useQueryKeys } from "./query-keys-context";

export function createClassQueryHooks<
  ClassT extends new (...args: any[]) => any,
  Methods extends Array<keyof InstanceType<ClassT>>,
>(classType: ClassT, ...methods: Methods) {
  type OptionalUseQueryOptions<T> = Omit<
    UseQueryOptions<T>,
    "queryKey" | "queryFn"
  >;
  type PrefixedMethods = {
    [K in Methods[number] as `use${Capitalize<string & K>}`]: InstanceType<ClassT>[K] extends (
      ...args: infer Args
    ) => Promise<infer Result>
      ? Args extends []
        ? (options?: OptionalUseQueryOptions<Result>) => UseQueryResult<Result>
        : Args extends [infer FirstArg]
          ? (
              args: FirstArg,
              options?: OptionalUseQueryOptions<Result>,
            ) => UseQueryResult<Result>
          : (
              args: Args,
              options?: OptionalUseQueryOptions<Result>,
            ) => UseQueryResult<Result>
      : never;
  };

  // Fail at import time rather than serving another class's cached data.
  getClassKeyName(classType);

  const hooks = {} as PrefixedMethods;

  methods.forEach((methodName) => {
    if (typeof methodName !== "string") {
      throw new Error("Method " + String(methodName) + " is not a string");
    }

    const method = classType.prototype[methodName];

    if (typeof method !== "function") {
      throw new Error("Method " + methodName + " is not a function");
    }

    const methodParamsLenPropertyDescriptor = Object.getOwnPropertyDescriptor(
      method,
      "length",
    );

    if (!methodParamsLenPropertyDescriptor)
      throw new Error("Method " + methodName + " is not a function");

    const methodParamLength = Number(methodParamsLenPropertyDescriptor.value);

    const hookName =
      `use${methodName.charAt(0).toUpperCase() + methodName.slice(1)}` as keyof PrefixedMethods;
    hooks[hookName] = function useQ(...args: any[]) {
      const cf = useControllerFactory(classType);
      const preKeys = useQueryKeys();

      // For 2+ params the hook receives args as a single spread array ([arg1, arg2, ...]);
      // for 0-1 params the arg is passed directly. Options are always the last positional
      // argument and are optional — presence is detected by comparing args.length to
      // the number of parameters the underlying method declares.
      const hasOptions =
        methodParamLength < 2
          ? args.length > methodParamLength
          : args.length > 1;
      let options: any;
      let finalArgs: any[];

      if (methodParamLength === 0) {
        // useMyHook() | useMyHook(options)
        options = hasOptions ? args[0] : {};
        finalArgs = [];
      } else if (methodParamLength === 1) {
        // useMyHook(arg) | useMyHook(arg, options)
        options = hasOptions ? args[1] : {};
        finalArgs = [args[0]];
      } else {
        // useMyHook([arg1, arg2, ...]) | useMyHook([arg1, arg2, ...], options)
        options = hasOptions ? args[1] : {};
        finalArgs = args[0] ?? [];
      }

      return useQuery({
        queryKey: getClassQueryKey(
          classType,
          methodName,
          finalArgs as Parameters<InstanceType<ClassT>[typeof methodName]>,
          preKeys,
        ),
        // The `signal` of the query function context is deliberately never read.
        // Touching it marks the query as "abort signal consumed", which makes
        // react-query abort and revert the in-flight request as soon as the last
        // observer unmounts. By leaving it untouched the request always runs to
        // completion and its result is stored in the cache, so remounting reads
        // the cached value instead of firing the same request again — react-query
        // already returns the ongoing promise for concurrent fetches of the same key.
        queryFn: async ({ signal }) => {
          const result = await cf.create({ signal })[methodName](...finalArgs);
          return result;
        },
        ...options,
      });
    } as PrefixedMethods[keyof PrefixedMethods];
  });

  return hooks;
}

export type Manipulator<Args, ResultType, ParamType> = {
  manipulateArgs: (args: Args, pageParam: ParamType) => Args;
  getNextPageParam: (
    args: Args,
    lastPage: ResultType,
    allPages: Array<ResultType>,
    lastPageParam: ParamType,
    allPageParams: Array<ParamType>,
  ) => ParamType | undefined | null;
  initialPageParam: ParamType;
};

const INFINITE_KEY = "infinite";

export function createClassInfiniteQueryHooks<
  ClassT extends new (...args: any[]) => any,
  Methods extends Partial<{
    [K in keyof InstanceType<ClassT>]: InstanceType<ClassT>[K] extends (
      ...args: any
    ) => Promise<infer ResultType>
      ? Manipulator<Parameters<InstanceType<ClassT>[K]>, ResultType, any>
      : never;
  }>,
>(classType: ClassT, methodMap: Methods) {
  type OptionalUseQueryOptions<T> = Omit<
    UseInfiniteQueryOptions<T>,
    "queryKey" | "queryFn" | "getNextPageParam" | "initialPageParam"
  >;
  type PrefixedMethods = {
    [K in keyof Methods as `use${Capitalize<string & K>}Infinite`]: InstanceType<ClassT>[K] extends (
      ...args: infer Args
    ) => Promise<infer Result>
      ? Args extends []
        ? (
            options?: OptionalUseQueryOptions<Result>,
          ) => UseInfiniteQueryResult<InfiniteData<Result>>
        : Args extends [infer FirstArg]
          ? (
              args: FirstArg,
              options?: OptionalUseQueryOptions<Result>,
            ) => UseInfiniteQueryResult<InfiniteData<Result>>
          : (
              args: Args,
              options?: OptionalUseQueryOptions<Result>,
            ) => UseInfiniteQueryResult<InfiniteData<Result>>
      : never;
  };

  // Fail at import time rather than serving another class's cached data.
  getClassKeyName(classType);

  const hooks = {} as PrefixedMethods;

  Object.entries(methodMap).forEach(([methodName, manipulators]) => {
    if (typeof methodName !== "string") {
      throw new Error("Method " + String(methodName) + " is not a string");
    }

    const method = classType.prototype[methodName];

    if (typeof method !== "function") {
      throw new Error("Method " + methodName + " is not a function");
    }

    const methosData = Object.getOwnPropertyDescriptor(method, "length");

    if (!methosData)
      throw new Error("Method " + methodName + " is not a function");
    const methodParamLength = Number(methosData.value);

    const hookName =
      `use${methodName.charAt(0).toUpperCase() + methodName.slice(1)}Infinite` as keyof PrefixedMethods;
    hooks[hookName] = function useQ(...args: any[]) {
      const cf = useControllerFactory(classType);
      const preKeys = useQueryKeys();

      const [options, methodArgs] =
        args.length > methodParamLength
          ? [args.pop(), args]
          : args.length === methodParamLength && !Array.isArray(args[0])
            ? [{}, args]
            : [{}, args[0]];
      const queryKey = serializeKeys(
        getClassInfiniteQueryKey(
          classType,
          methodName,
          methodArgs as Parameters<InstanceType<ClassT>[typeof methodName]>,
          preKeys,
        ),
      );
      return useInfiniteQuery({
        queryKey,
        // The `signal` of the query function context is deliberately never read.
        // Touching it marks the query as "abort signal consumed", which makes
        // react-query abort and revert the in-flight request as soon as the last
        // observer unmounts. By leaving it untouched the request always runs to
        // completion and its result is stored in the cache, so remounting reads
        // the cached page instead of firing the same request again — react-query
        // already returns the ongoing promise for concurrent fetches of the same key.
        queryFn: async ({ signal, pageParam }) => {
          const controller = cf.create({ signal });
          const func = controller[methodName];
          const args = manipulators.manipulateArgs(methodArgs, pageParam);
          return func(...args);
        },
        getNextPageParam: (...pArgs) =>
          manipulators.getNextPageParam(methodArgs, ...pArgs),
        initialPageParam: manipulators.initialPageParam,
        ...options,
      });
    } as PrefixedMethods[keyof PrefixedMethods];
  });

  return hooks;
}

const serializeKeys = (keys: unknown[]): string[] => {
  return keys.map((key) => {
    if (typeof key === "object" && key !== null) {
      try {
        return JSON.stringify(key);
      } catch (e) {
        console.warn("Failed to serialize key", key, e);
        return String(key);
      }
    }
    return String(key);
  });
};

export interface Paginated<PAGINATED_T> {
  items: Array<PAGINATED_T>;
  total: number;
  unpaginatedTotal: number;
  totalPages: number;
}

export interface PaginatedFilter {
  page?: number;
  pageSize?: number;
}

export function paginationModelManipulator<
  FuncArgs,
  Result extends Paginated<T>,
  T,
  FilterT extends PaginatedFilter,
>(
  getParam: (args: FuncArgs) => FilterT,
  manipulateArgs: (args: FuncArgs, pageParam: number) => FuncArgs,
): Manipulator<FuncArgs, Result, number> {
  return pageNumberManipulator(
    (args) => getParam(args).pageSize || 10,
    (result) => result.total,
    manipulateArgs,
  );
}

export function paginationModelByFirstArgPaginationFilter<
  RestArgs extends Array<any>,
  FilterT extends PaginatedFilter,
  T,
  FuncArgs extends [FilterT, ...RestArgs],
>(): Manipulator<FuncArgs, Paginated<T>, number> {
  return pageNumberManipulator(
    (args) => args[0].pageSize ?? 0,
    (result) => result.total,
    (args, pageParam) => {
      const [filter, ...rest] = args;
      return [{ ...filter, page: pageParam }, ...rest] as FuncArgs;
    },
  );
}

export function pageNumberManipulator<FuncArgs, Result>(
  getPageSize: (args: FuncArgs) => number,
  getTotal: (result: Result) => number,
  manipulateArgs: (args: FuncArgs, pageParam: number) => FuncArgs,
): Manipulator<FuncArgs, Result, number> {
  return {
    manipulateArgs(args, pageParam) {
      return manipulateArgs(args, pageParam);
    },
    getNextPageParam: (
      args: FuncArgs,
      lastPage: Result,
      _: Array<Result>,
      lastParam: number,
    ) => (getTotal(lastPage) < getPageSize(args) ? undefined : lastParam + 1),
    initialPageParam: 0,
  };
}

const classKeyNameRegistry = new Map<
  string,
  abstract new (...args: any[]) => unknown
>();
const reportedDuplicateKeyNames = new Set<string>();

/**
 * Resolves the name used as the first segment of a class query key.
 *
 * Prefers an OWN static `queryKeyName` string (field or getter) so the key
 * survives minification, which renames classes or inlines them as anonymous
 * ones. Inherited `queryKeyName` values are ignored on purpose: a subclass
 * must not share its parent's cache entries. Falls back to `classType.name`.
 *
 * Throws when the resolved name is empty, since every such class would share
 * the same cache entries. Logs (without throwing, because HMR recreates
 * classes under the same name) when two distinct classes resolve to the same
 * name.
 */
export function getClassKeyName(
  classType: abstract new (...args: any[]) => unknown,
): string {
  const ownQueryKeyName = Object.prototype.hasOwnProperty.call(
    classType,
    "queryKeyName",
  )
    ? (classType as { queryKeyName?: unknown }).queryKeyName
    : undefined;

  const name =
    typeof ownQueryKeyName === "string" && ownQueryKeyName !== ""
      ? ownQueryKeyName
      : classType.name;

  if (!name) {
    throw new Error(
      "Cannot build a query key for an anonymous class: declare a static " +
        "`queryKeyName` on it or keep class names in the build " +
        "(e.g. keepNames). Its query keys would collide with other classes.",
    );
  }

  const registered = classKeyNameRegistry.get(name);
  if (registered !== undefined && registered !== classType) {
    if (!reportedDuplicateKeyNames.has(name)) {
      reportedDuplicateKeyNames.add(name);
      console.error(
        `Two different classes resolve to the query key name "${name}"; ` +
          "their query caches will collide. Declare a unique static " +
          "`queryKeyName` on each (this is expected once after a hot reload).",
      );
    }
  }
  classKeyNameRegistry.set(name, classType);

  return name;
}

export function getClassBaseQueryKey<
  ClassT extends new (...args: any[]) => any,
  MethodName extends keyof InstanceType<ClassT>,
>(
  classType: ClassT,
  methodName: MethodName,
  preKeys: unknown[] = [],
): unknown[] {
  return [getClassKeyName(classType), methodName, ...preKeys];
}

export function useClassBaseQueryKey<
  ClassT extends new (...args: any[]) => any,
  MethodName extends keyof InstanceType<ClassT>,
>(classType: ClassT, methodName: MethodName): unknown[] {
  const preKeys = useQueryKeys();
  return getClassBaseQueryKey(classType, methodName, preKeys);
}

export function getClassQueryKey<
  ClassT extends new (...args: any[]) => any,
  MethodName extends keyof InstanceType<ClassT>,
>(
  classType: ClassT,
  methodName: MethodName,
  args: Parameters<InstanceType<ClassT>[MethodName]>,
  baseKeys: unknown[] = [],
): unknown[] {
  return getClassBaseQueryKey(classType, methodName, baseKeys).concat(args);
}

export function useClassQueryKey<
  ClassT extends new (...args: any[]) => any,
  MethodName extends keyof InstanceType<ClassT>,
>(
  classType: ClassT,
  methodName: MethodName,
  ...args: Parameters<InstanceType<ClassT>[MethodName]>
): unknown[] {
  const preKeys = useQueryKeys();
  return getClassQueryKey(classType, methodName, args, preKeys);
}

export function getClassBaseInfiniteQueryKey<
  ClassT extends new (...args: any[]) => any,
  MethodName extends keyof InstanceType<ClassT>,
>(
  classType: ClassT,
  methodName: MethodName,
  preKeys: unknown[] = [],
): unknown[] {
  return [getClassKeyName(classType), methodName, INFINITE_KEY, ...preKeys];
}

export function useClassBaseInfiniteQueryKey<
  ClassT extends new (...args: any[]) => any,
  MethodName extends keyof InstanceType<ClassT>,
>(classType: ClassT, methodName: MethodName): unknown[] {
  const preKeys = useQueryKeys();
  return getClassBaseInfiniteQueryKey(classType, methodName, preKeys);
}

export function getClassInfiniteQueryKey<
  ClassT extends new (...args: any[]) => any,
  MethodName extends keyof InstanceType<ClassT>,
>(
  classType: ClassT,
  methodName: MethodName,
  args: Parameters<InstanceType<ClassT>[MethodName]>,
  baseKeys: unknown[] = [],
): unknown[] {
  return getClassBaseInfiniteQueryKey(classType, methodName, baseKeys).concat(
    args,
  );
}
export function useClassInfiniteQueryKey<
  ClassT extends new (...args: any[]) => any,
  MethodName extends keyof InstanceType<ClassT>,
>(
  classType: ClassT,
  methodName: MethodName,
  ...args: Parameters<InstanceType<ClassT>[MethodName]>
): unknown[] {
  const preKeys = useQueryKeys();
  return getClassInfiniteQueryKey(classType, methodName, args, preKeys);
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    Object.getOwnPropertyNames(value).forEach((prop) => {
      const propValue = (value as any)[prop];
      if (
        propValue &&
        typeof propValue === "object" &&
        !Object.isFrozen(propValue)
      ) {
        deepFreeze(propValue);
      }
    });
  }
  return value;
}
