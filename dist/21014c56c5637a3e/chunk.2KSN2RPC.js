async function n(t,o){if(typeof globalThis.AbortSignal?.timeout=="function")return o(AbortSignal.timeout(t));let e=new AbortController,i=setTimeout(()=>{e.abort(new DOMException("Request timed out","TimeoutError"))},t);try{return await o(e.signal)}finally{clearTimeout(i)}}export{n as a};
//# sourceMappingURL=chunk.2KSN2RPC.js.map
