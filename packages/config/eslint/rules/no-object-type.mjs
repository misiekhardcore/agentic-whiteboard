const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow the object keyword as a type.",
    },
    schema: [],
    messages: {
      banned:
        "The object type hides the fields a value has. Name the fields, use Record<string, unknown> for a keyed bag, or use unknown before narrowing.",
    },
  },
  create(context) {
    return {
      TSObjectKeyword(node) {
        context.report({ node, messageId: "banned" });
      },
    };
  },
};

export default rule;
