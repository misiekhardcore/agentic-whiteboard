const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallow re-exports of imported values. Import a value from the module that defines it.",
    },
    schema: [],
    messages: {
      banned:
        "A re-export hides where the value is defined. Import it from the module that defines it.",
    },
  },
  create(context) {
    const imported = new Set();

    function report(node) {
      context.report({ node, messageId: "banned" });
    }

    function isImportedIdentifier(node) {
      return node.type === "Identifier" && imported.has(node.name);
    }

    return {
      Program(node) {
        for (const statement of node.body) {
          if (statement.type !== "ImportDeclaration") continue;
          for (const specifier of statement.specifiers) imported.add(specifier.local.name);
        }
      },
      ExportNamedDeclaration(node) {
        if (node.source !== null) return;
        for (const specifier of node.specifiers) {
          if (isImportedIdentifier(specifier.local)) report(specifier);
        }
      },
      ExportDefaultDeclaration(node) {
        if (isImportedIdentifier(node.declaration)) report(node);
      },
    };
  },
};

export default rule;
