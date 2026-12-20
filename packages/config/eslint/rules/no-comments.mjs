const DIRECTIVES =
  /^(?:eslint-(?:disable|enable|env)|@ts-(?:expect-error|ignore)|prettier-ignore|turbopackIgnore\b|tslint:|istanbul|global\s|exported\s)/;
const SKIPPED_TYPES = new Set(["Shebang"]);

const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow comments in TypeScript source.",
    },
    schema: [],
    messages: {
      banned:
        "Comments are not allowed. Rename or restructure the code so it states the fact itself; record a decision that the code cannot show in docs/architecture/ and name it in the pull request.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          if (SKIPPED_TYPES.has(comment.type)) continue;
          const text = comment.value.trim();
          if (DIRECTIVES.test(text)) continue;
          if (comment.type === "Line" && text.startsWith("/ <reference")) continue;
          context.report({ loc: comment.loc, messageId: "banned" });
        }
      },
    };
  },
};

export default rule;
