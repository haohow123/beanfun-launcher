const isFunction = (node) => node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression"

export default {
  meta: { name: "repo" },
  rules: {
    "no-iife": {
      meta: {
        type: "suggestion",
        messages: {
          iife: "不要寫立即執行的函式（IIFE）：在 return 前先用 const 算好，或抽成有名字的函式再呼叫。",
        },
      },
      create(context) {
        return {
          CallExpression(node) {
            if (isFunction(node.callee)) context.report({ node, messageId: "iife" })
          },
        }
      },
    },
  },
}
