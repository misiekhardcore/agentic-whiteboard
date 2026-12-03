import { CANVAS_SHAPE_DEFAULT_PROPS, CANVAS_SHAPE_TYPES } from "@v2/contracts";
import { defaultShapeUtils } from "tldraw";
import { describe, expect, it } from "vitest";

type ShapeUtilConstructor = new (editor: null) => {
  getDefaultProps(): Record<string, unknown>;
};

describe("the generated canvas shape defaults", () => {
  it("match tldraw's own shape utils", () => {
    for (const type of CANVAS_SHAPE_TYPES) {
      const ShapeUtil = defaultShapeUtils.find((util) => util.type === type);
      expect(ShapeUtil, `tldraw has no default shape util for ${type}`).toBeDefined();

      const util = new (ShapeUtil as unknown as ShapeUtilConstructor)(null);
      expect(CANVAS_SHAPE_DEFAULT_PROPS[type]).toEqual(util.getDefaultProps());
    }
  });
});
