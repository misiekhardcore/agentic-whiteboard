function alwaysTruthy(node) {
  switch (node.type) {
    case "Literal":
      return Boolean(node.value);
    case "TemplateLiteral":
      return (
        node.quasis.some((quasi) => (quasi.value.cooked ?? quasi.value.raw).length > 0) ||
        node.expressions.length > 0
      );
    case "ArrayExpression":
    case "ObjectExpression":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
    case "ClassExpression":
      return true;
    case "SequenceExpression":
      return alwaysTruthy(node.expressions[node.expressions.length - 1]);
    default:
      return false;
  }
}

const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow loops that never end on their own.",
    },
    schema: [],
    messages: {
      banned:
        "An endless loop can hide a missing exit. Give the loop a condition that ends it, or a bounded retry count.",
    },
  },
  create(context) {
    function report(node) {
      context.report({ node, messageId: "banned" });
    }

    return {
      ForStatement(node) {
        if (node.test === null || alwaysTruthy(node.test)) report(node);
      },
      WhileStatement(node) {
        if (alwaysTruthy(node.test)) report(node);
      },
      DoWhileStatement(node) {
        if (alwaysTruthy(node.test)) report(node);
      },
    };
  },
};

export default rule;
