import { Router } from "express";

function wrapHandler(handler) {
  if (handler.asyncAware) return handler;
  const wrapped = function (...args) {
    const next = args.at(-1);
    try {
      const result = handler.apply(this, args);
      if (result && typeof result.then === "function") result.catch(next);
      return result;
    } catch (error) {
      return next(error);
    }
  };
  Object.defineProperty(wrapped, "length", { value: handler.length });
  Object.defineProperty(wrapped, "asyncAware", { value: true });
  return wrapped;
}

function wrapHandlers(value) {
  if (Array.isArray(value)) return value.map(wrapHandlers);
  return typeof value === "function" ? wrapHandler(value) : value;
}

export function createAsyncRouter() {
  const router = Router();
  for (const method of ["all", "get", "post", "put", "patch", "delete", "options", "head", "use"]) {
    const register = router[method].bind(router);
    router[method] = (...args) => {
      const firstArgument = args[0];
      const hasPath = method !== "use" ||
        typeof firstArgument === "string" ||
        firstArgument instanceof RegExp ||
        Array.isArray(firstArgument);
      const handlerStart = method === "use" && !hasPath ? 0 : 1;
      return register(...args.map((argument, index) => index < handlerStart ? argument : wrapHandlers(argument)));
    };
  }
  return router;
}
