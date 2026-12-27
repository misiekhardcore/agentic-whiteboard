function isEmptyObject(node) {
  return node.type === "ObjectExpression" && node.properties.length === 0;
}

function isDefinedObject(node) {
  return node.type === "ObjectExpression" && node.properties.length > 0;
}

const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow object spreads of conditional object expressions.",
    },
    schema: [],
    messages: {
      banned:
        "Spread only defined properties instead of conditionally spreading an object: '...(condition ? { value } : {})'.",
    },
  },
  create(context) {
    return {
      SpreadElement(node) {
        if (node.parent.type !== "ObjectExpression") return;
        if (node.argument.type !== "ConditionalExpression") return;

        const { consequent, alternate } = node.argument;
        const conditionalObject =
          (isDefinedObject(consequent) && isEmptyObject(alternate)) ||
          (isEmptyObject(consequent) && isDefinedObject(alternate));

        if (conditionalObject) {
          context.report({ node, messageId: "banned" });
        }
      },
    };
  },
};

export default rule;
