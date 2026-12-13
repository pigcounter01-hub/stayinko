const operations = new Map([
  ['/auth/v1/token','login'],
  ['/rest/v1/community_posts','post_create'],
  ['/rest/v1/housing_listings','housing_create'],
  ['/rest/v1/rpc/submit_housing_review','housing_create'],
]);

export function monitoredFetch(projectOrigin,publishableKey,request=globalThis.fetch) {
  return async (input,options) => {
    const url = new URL(input instanceof Request ? input.url : input,projectOrigin);
    const method = options?.method || (input instanceof Request ? input.method : 'GET');
    const operation = url.origin===projectOrigin && method.toUpperCase()==='POST'
      ? operations.get(url.pathname) : undefined;
    const isPasswordLogin = operation!=='login' || url.searchParams.get('grant_type')==='password';
    function record(status) {
      if (!operation || !isPasswordLogin) return;
      const headers = new Headers(options?.headers || (input instanceof Request ? input.headers : undefined));
      const authorization = headers.get('Authorization');
      const safeHeaders = {'apikey':publishableKey,'Content-Type':'application/json'};
      if (authorization) safeHeaders.Authorization = authorization;
      // A failed request can leave the service unreachable. Logging must not block the user flow.
      void Promise.resolve().then(()=>request(projectOrigin+'/rest/v1/rpc/record_service_error',{
        method:'POST',headers:safeHeaders,body:JSON.stringify({p_operation:operation,p_status:status}),
        keepalive:true,
      })).catch(()=>{});
    }
    try {
      const response = await request(input,options);
      if (response.status>=500 && response.status<=599) record(response.status);
      return response;
    } catch (error) {
      if (!(options?.signal || (input instanceof Request ? input.signal : null))?.aborted
          && error?.name!=='AbortError' && error?.name!=='TimeoutError') record(0);
      throw error;
    }
  };
}
