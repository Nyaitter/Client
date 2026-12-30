function a(s,c){let t=new Set,n=[],o=!1;for(let r of Array.isArray(s)?s:[]){let e=Number(r?.id);if(c?.has(e)){o=!0;break}t.has(e)||(t.add(e),n.push(r))}return{posts:n,connected:o}}export{a};
//# sourceMappingURL=chunk.BAOP247P.js.map
