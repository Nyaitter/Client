var h=new WeakMap;function g(e,d,{prepend:r=!1}={}){let n=h.get(e);(!n||n.length!==e.length)&&(n={ids:new Set(e.map(u=>Number(u.id))),length:e.length},h.set(e,n));let t=Number(d.id);return n.ids.has(t)?!1:(r?e.unshift(d):e.push(d),n.ids.add(t),n.length=e.length,!0)}export{g as a};
//# sourceMappingURL=chunk.2NXNPFIB.js.map
