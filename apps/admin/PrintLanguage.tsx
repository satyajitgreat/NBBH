import React,{useState} from "react";
export function PrintLanguage({value,onChange}:{value:string,onChange:(lang:string)=>void}){
  return <label className="no-print">Print language
    <select aria-label="Print language" value={value} onChange={e=>onChange(e.target.value)}>
      <option value="en">English</option>
      <option value="hi" lang="hi">हिन्दी</option>
      <option value="bn" lang="bn">বাংলা</option>
    </select>
  </label>
}
export function PrintLink({href,...props}:React.AnchorHTMLAttributes<HTMLAnchorElement> & {href:string}){
  const [lang,set]=useState("en");
  return <span className="actions no-print">
    <PrintLanguage value={lang} onChange={set}/>
    <a {...props} href={href+(lang==="en"?"":(href.includes("?")?"&":"?")+"lang="+lang)}/>
  </span>
}
