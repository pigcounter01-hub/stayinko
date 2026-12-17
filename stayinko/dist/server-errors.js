// Service-error recording is outside the first version, so requests pass
// through unchanged. Keep the wrapper so auth.js wiring stays the same.
export function monitoredFetch(projectOrigin,publishableKey,request=globalThis.fetch) {
  return (input,options) => request(input,options);
}
