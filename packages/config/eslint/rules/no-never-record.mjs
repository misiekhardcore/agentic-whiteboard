const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow Record<never, never> as an empty-object stand-in.",
    },
    schema: [],
    messages: {
      banned:
        "Record<never, never> is an empty-object stand-in. Name the real shape or use Record<string, unknown>.",
    },
  },
  create(context) {
    return {
      TSTypeReference(node) {
        if (node.typeName.type !== "Identifier" || node.typeName.name !== "Record") return;

        const params = node.typeArguments?.params ?? [];
        if (params.length !== 2) return;
        if (!params.every((param) => param.type === "TSNeverKeyword")) return;

        context.report({ node, messageId: "banned" });
      },
    };
  },
};

export default rule;
