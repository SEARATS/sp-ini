export function element<K extends keyof HTMLElementTagNameMap>(tag:K,text="",cls="") {
  const item=document.createElement(tag);item.className=cls;item.textContent=text;return item;
}
export function button(label:string,run:()=>void,icon?:string) {
  const b=element("button",icon?"":label,icon?"codicon codicon-"+icon:"");
  b.type="button";b.title=b.ariaLabel=label;b.onclick=run;return b;
}
export function select(label:string) {
  const s=element("select");s.ariaLabel=label;return s;
}
