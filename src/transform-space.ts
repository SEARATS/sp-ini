// The selector changes handle axes only. INI transforms always remain in
// parent coordinates. Three.js supports scaling along local axes only.
export type HandleSpace="world"|"local";
export function spacePicker(parent:HTMLElement,onChange:(space:HandleSpace)=>void) {
  const select=document.createElement("select");
  select.ariaLabel="Handle space";
  select.title="World aligns handles with the scene. Local follows the selected object's axes.";
  select.append(new Option("World","world"),new Option("Local","local"));
  parent.append(select);
  let space:HandleSpace="world";
  select.onchange=()=>{
    space=select.value==="local"?"local":"world";
    onChange(space);
  };
  return {
    get space(){return space;},
    update(disabled:boolean,scale=false) {
      select.disabled=disabled||scale;
      select.value=scale?"local":space;
    },
    select
  };
}
