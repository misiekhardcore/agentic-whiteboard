const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow 'as never' casts.",
    },
    schema: [],
    messages: {
      banned:
        "'as never' hides the value's real type. Name the type the code needs, or guard the value so no cast is needed.",
    },
  },
  create(context) {
    return {
      TSAsExpression(node) {
        if (node.typeAnnotation.type === "TSNeverKeyword") {
          context.report({ node, messageId: "banned" });
        }
      },
    };
  },
};

export default rule;
