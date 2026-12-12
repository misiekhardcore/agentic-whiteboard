const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow re-exports. Import a value from the module that defines it.",
    },
    schema: [],
    messages: {
      banned:
        "A re-export hides where the value is defined. Import it from the module that defines it.",
    },
  },
  create(context) {
    function report(node) {
      context.report({ node, messageId: "banned" });
    }

    return {
      Program(node) {
        const imported = new Set();
        for (const statement of node.body) {
          if (statement.type !== "ImportDeclaration") continue;
          for (const specifier of statement.specifiers) imported.add(specifier.local.name);
        }
        for (const statement of node.body) {
          if (
            statement.type !== "ExportNamedDeclaration" ||
            statement.source !== null ||
            statement.declaration !== null
          ) {
            continue;
          }
          for (const specifier of statement.specifiers) {
            if (imported.has(specifier.local.name)) report(specifier);
          }
        }
      },
      ExportNamedDeclaration(node) {
        if (node.source !== null) report(node);
      },
      ExportAllDeclaration: report,
    };
  },
};

export default rule;
