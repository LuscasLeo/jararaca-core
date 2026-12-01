import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createClassInfiniteQueryHooks,
  createClassQueryHooks,
  getClassBaseInfiniteQueryKey,
  getClassBaseQueryKey,
  getClassKeyName,
  getClassQueryKey,
} from "./create-class-query-hooks";

// Mirrors what a minifier emits when it inlines a class used only once.
const makeAnonymous = () =>
  [
    class {
      async getConfiguration() {
        return 1;
      }
    },
  ][0];

describe("getClassKeyName", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("throws for an anonymous class", () => {
    const Anonymous = makeAnonymous();
    expect(Anonymous.name).toBe("");
    expect(() => getClassKeyName(Anonymous)).toThrow(/anonymous class/);
    expect(() => getClassBaseQueryKey(Anonymous, "getConfiguration")).toThrow();
    expect(() =>
      getClassBaseInfiniteQueryKey(Anonymous, "getConfiguration"),
    ).toThrow();
  });

  it("fails at hook creation for an anonymous class", () => {
    const Anonymous = makeAnonymous();
    expect(() => createClassQueryHooks(Anonymous, "getConfiguration")).toThrow(
      /anonymous class/,
    );
    expect(() => createClassInfiniteQueryHooks(Anonymous, {})).toThrow(
      /anonymous class/,
    );
  });

  it("falls back to the class name", () => {
    class NamedFallbackController {
      async getConfiguration() {
        return 1;
      }
    }
    expect(
      getClassQueryKey(NamedFallbackController, "getConfiguration", [], ["ws"]),
    ).toEqual(["NamedFallbackController", "getConfiguration", "ws"]);
  });

  it("uses an own static queryKeyName field", () => {
    const Controller = [
      class {
        static readonly queryKeyName = "FieldController";
        async getConfiguration() {
          return 1;
        }
      },
    ][0];
    expect(Controller.name).toBe("");
    expect(
      getClassQueryKey(Controller, "getConfiguration", [], ["ws"]),
    ).toEqual(["FieldController", "getConfiguration", "ws"]);
    expect(
      getClassBaseInfiniteQueryKey(Controller, "getConfiguration", ["ws"]),
    ).toEqual(["FieldController", "getConfiguration", "infinite", "ws"]);
  });

  it("uses an own static queryKeyName getter", () => {
    const Controller = [
      class {
        static get queryKeyName() {
          return "GetterController";
        }
        async getConfiguration() {
          return 1;
        }
      },
    ][0];
    expect(Controller.name).toBe("");
    expect(getClassKeyName(Controller)).toBe("GetterController");
    expect(() =>
      createClassQueryHooks(Controller, "getConfiguration"),
    ).not.toThrow();
  });

  it("does not inherit the parent's queryKeyName", () => {
    class ParentController {
      static get queryKeyName() {
        return "ParentController";
      }
      async getConfiguration() {
        return 1;
      }
    }
    class ChildController extends ParentController {}
    const AnonymousChild = [class extends ParentController {}][0];

    expect(getClassKeyName(ParentController)).toBe("ParentController");
    expect(getClassKeyName(ChildController)).toBe("ChildController");
    expect(() => getClassKeyName(AnonymousChild)).toThrow(/anonymous class/);
  });

  it("logs once when two distinct classes resolve to the same name", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const makeController = () =>
      [
        class {
          static readonly queryKeyName = "DuplicatedController";
          async getConfiguration() {
            return 1;
          }
        },
      ][0];
    const First = makeController();
    const Second = makeController();

    getClassKeyName(First);
    getClassKeyName(First);
    expect(errorSpy).not.toHaveBeenCalled();

    getClassKeyName(Second);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toMatch(/DuplicatedController/);

    getClassKeyName(First);
    getClassKeyName(Second);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
