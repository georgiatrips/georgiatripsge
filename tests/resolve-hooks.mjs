// Test-only module resolution: the app imports "./x" and "next/server"
// without extensions, as Next's bundler allows. Plain Node needs the file
// name, so a failed lookup is retried with the usual endings.
const ENDINGS = [".js", ".ts", ".mjs", "/index.js", "/index.ts"];

export async function resolve(specifier, context, next) {
  // Next's bundler provides these marker packages; outside it they are no-ops.
  if (specifier === "server-only" || specifier === "client-only") {
    return { url: "data:text/javascript,export{}", shortCircuit: true };
  }
  try {
    return await next(specifier, context);
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND" && err?.code !== "ERR_UNSUPPORTED_DIR_IMPORT") throw err;
    for (const ending of ENDINGS) {
      try {
        return await next(specifier + ending, context);
      } catch (_) {}
    }
    throw err;
  }
}
