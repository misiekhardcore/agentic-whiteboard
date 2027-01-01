const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow 'as unknown as' double casts.",
    },
    schema: [],
    messages: {
      banned:
        "'as unknown as' hides a type mismatch. Fix the source or target type so a single, honest cast (or none) suffices.",
    },
  },
  create(context) {
    return {
      TSAsExpression(node) {
        const inner = node.expression;
        if (inner.type !== "TSAsExpression") return;
        const annotation = inner.typeAnnotation;
        if (annotation.type !== "TSUnknownKeyword") return;
        context.report({ node, messageId: "banned" });
      },
    };
  },
};

export default rule;
