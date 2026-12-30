function f(n,s){let o=new Set,r=[],c=!1,a=e=>s instanceof Set?s.has(e):!1;for(let e of Array.isArray(n)?n:[]){let t=Number(e?.id);if(a(t)){c=!0;break}o.has(t)||(o.add(t),r.push(e))}return{posts:r,connected:c}}export{f as a};
//# sourceMappingURL=chunk.37DTYCJR.js.map
