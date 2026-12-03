import {
  CANVAS_BINDING_DEFAULT_PROPS,
  CANVAS_BINDING_TYPES,
  CANVAS_SHAPE_DEFAULT_PROPS,
  CANVAS_SHAPE_TYPES,
} from "@v2/contracts";
import { defaultBindingUtils, defaultShapeUtils } from "tldraw";
import { describe, expect, it } from "vitest";

type UtilConstructor = new (editor: null) => {
  getDefaultProps(): Record<string, unknown>;
};

describe("the generated canvas shape defaults", () => {
  it("match tldraw's own shape utils", () => {
    for (const type of CANVAS_SHAPE_TYPES) {
      const ShapeUtil = defaultShapeUtils.find((util) => util.type === type);
      expect(ShapeUtil, `tldraw has no default shape util for ${type}`).toBeDefined();

      const util = new (ShapeUtil as unknown as UtilConstructor)(null);
      expect(CANVAS_SHAPE_DEFAULT_PROPS[type]).toEqual(util.getDefaultProps());
    }
  });

  it("match tldraw's own binding utils", () => {
    expect(defaultBindingUtils.map((util) => util.type).sort()).toEqual([...CANVAS_BINDING_TYPES]);

    for (const type of CANVAS_BINDING_TYPES) {
      const BindingUtil = defaultBindingUtils.find((util) => util.type === type);
      expect(BindingUtil, `tldraw has no default binding util for ${type}`).toBeDefined();

      const util = new (BindingUtil as unknown as UtilConstructor)(null);
      expect(CANVAS_BINDING_DEFAULT_PROPS[type]).toEqual(util.getDefaultProps());
    }
  });
});
