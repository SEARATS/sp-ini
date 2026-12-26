import {button,element,select} from "./list-controls";
import {triggerClauses,triggerExpression,type Clause} from "./trigger-logic";
import {variablePicker} from "./variable-condition-view";

type Update=(value:string)=>void;
export const joins=["AND","OR","AND NOT","OR NOT"];

function choice(label:string,values:string[],value:string,locked:boolean,update:Update) {
  const input=select(label);
  for(const id of values)input.add(new Option(id,id));
  input.value=value;input.disabled=locked;
  input.onchange=()=>update(input.value);
  return input;
}

export function expressionRows(body:HTMLElement,value:string,names:string[],locked:boolean,update:Update) {
  const terms=value?triggerClauses(value):[];
  if(!terms)return false;
  const sync=()=>update(triggerExpression(terms));
  body.classList.add("trigger-expression");
  function render(parent:HTMLElement,group:Clause[]) {
    group.forEach((term,i)=>{
      const row=element("div","","logic-row");
      const operator=i?term.operator:term.operator.endsWith(" NOT")?"IF NOT":"IF";
      row.append(choice("Operator "+(i+1),i?joins:["IF","IF NOT"],operator,locked,next=>{
        term.operator=next;sync();
      }));
      parent.append(row);
      const target=term.target;
      if(typeof target==="string") {
        const known=names.includes(target);
        const name=choice("Condition "+(i+1),known?names:[target,...names],target,locked,next=>{
          term.target=next;name.title=next;sync();
        });
        name.title=target;
        row.append(name);
      } else {
        row.append(element("span","Group","logic-label"));
        const sub=element("div","","logic-group");
        parent.append(sub);
        render(sub,target);
      }
      if(!locked&&group.length>1)row.append(button("Remove from expression",()=>{
        group.splice(i,1);sync();refresh();
      },"close"));
    });
  }
  function refresh() {
    body.replaceChildren();
    render(body,terms);
    if(locked||!names.length)return;
    const add=choice("Use existing condition",names,"",false,target=>{
      terms.push({operator:terms.length?"AND":"IF",target});
      sync();refresh();
      body.querySelector<HTMLElement>(":scope > .logic-row:last-of-type select").focus();
    });
    add.prepend(new Option("+ Use existing condition…","",true,true));
    add.options[0].disabled=true;
    add.className="use-condition";
    body.append(add);
  }
  refresh();
}

export const actionLabels:Record<string,string>={
  set:"Set variable",add:"Add to variable",multiply:"Multiply variable",divide:"Divide variable",invertbool:"Invert boolean"
};

export function assignmentRows(body:HTMLElement,value:string,op:string,locked:boolean,update:Update) {
  const items=value.split("|"),invert=op==="invertbool";
  const pattern=invert?/^([^,]+)$/:/^([^,]+),(.*)$/;
  if(value&&items.some(item=>!pattern.test(item)))return false;
  body.classList.add("trigger-assignments");
  function render() {
    body.replaceChildren();
    items.forEach((item,i)=>{
      const [,original="",initial=""]=pattern.exec(item)??[];
      let name=original,arg=initial;
      function sync() {
        items[i]=invert?name:name+","+arg;
        update(items.join("|"));
      }
      const row=element("div","","assignment");
      row.append(variablePicker(name,locked,next=>{name=next;sync();}," "+(i+1)));
      if(!invert) {
        const label=op==="set"?"Value":op==="add"?"Amount":"By";
        const field=element("label",label);
        const edit=()=>{
          const text=element("input");
          text.value=arg;text.readOnly=locked;text.ariaLabel=label+" "+(i+1);
          text.pattern="[^\\|]*";text.spellcheck=false;
          text.required=op!=="set";
          text.oninput=()=>{arg=text.value;sync();};
          return text;
        };
        if(op==="set"&&(!item||/^(true|false)$/i.test(arg))) {
          const bool=choice(label+" "+(i+1),["True","False"],arg.toLowerCase()==="false"?"False":"True",locked,next=>{
            if(next){arg=next;sync();return;}
            const text=edit();bool.replaceWith(text);text.focus();text.select();
          });
          bool.add(new Option("Enter value…",""));
          if(!item)arg=bool.value;
          field.append(bool);
        } else field.append(edit());
        row.append(field);
      }
      if(!locked&&items.length>1)row.append(button("Remove assignment "+(i+1),()=>{
        items.splice(i,1);update(items.join("|"));render();
      },"close"));
      body.append(row);
    });
    if(!locked) {
      const add=button("Add another variable",()=>{
        const invalid=body.querySelector<HTMLInputElement>(":invalid");
        if(invalid){invalid.reportValidity();return;}
        items.push("");render();
        body.querySelector<HTMLElement>(".assignment:last-of-type select").focus();
      },"add");
      add.classList.add("trigger-link");
      body.lastElementChild.append(add);
    }
  }
  render();
}
