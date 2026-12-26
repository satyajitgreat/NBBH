import React from "react";
import {stage} from "./selection";

export function Books(){
  return <svg className="shelf" viewBox="0 0 436 246" fill="none" aria-hidden="true">
    <defs>
      <pattern id="grid" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M18 0H0V18" stroke="#e4efde" opacity=".14"/></pattern>
      <pattern id="rule" width="5" height="4" patternUnits="userSpaceOnUse"><path d="M0 2H5" stroke="#937651" strokeWidth=".7" opacity=".48"/></pattern>
    </defs>
    <path fill="url(#grid)" d="M0 0h436v246H0z"/>
    <circle cx="224" cy="126" r="105" fill="#4a8974" opacity=".47"/>
    <g stroke="#bad9bd" strokeWidth="1.6" opacity=".85" strokeLinecap="round">
      <path d="M43 99Q6 41 61 31q28 2 9 18t-23-2Q42 27 103 27" strokeDasharray="4 6"/>
      <path d="m100 27 56-17-25 45-6-19-25-9 56-17-31 26-11 6 3-11"/>
      <path d="M355 69h28m-14-14v28M50 158h19m-9-10v20M244 25h12m-6-6v12"/>
      <circle cx="398" cy="108" r="4"/><circle cx="77" cy="74" r="5"/>
    </g>
    <ellipse fill="#082f2d" opacity=".46" cx="221" cy="220" rx="182" ry="14"/>
    <g stroke="#163e36" strokeLinejoin="round" strokeWidth="2">
      <g transform="translate(58,164)">
        <path fill="#c95739" d="M21 0h240l27 12v41H18C-6 53-6 0 21 0Z"/>
        <path fill="#fb9362" d="M18 0h244l26 12H8Q10 4 18 0Z"/>
        <path fill="#fff3cc" d="M172 17h114q-7 15 0 30H172q-15-15 0-30Z"/>
        <path fill="url(#rule)" stroke="none" d="M174 19h108v26H174z"/>
        <path stroke="#ffe3ae" strokeWidth="3" d="M22 16v32m8-32v32m114-32v32"/>
        <path stroke="#ffda9a" d="M63 31h48m-39 5h31"/>
        <path fill="#146055" d="M221 37h17v31l-8-6-9 6Z"/>
      </g>
      <g transform="translate(76,119) rotate(-2 140 20)">
        <path fill="#86b6c6" d="M0 8 35 0h219q35 23 0 53H0Z"/>
        <path fill="#5388a0" d="M0 10h258q27 20-4 43H0Z"/>
        <path fill="#fff6df" d="M3 15h181q20 16 0 32H3q7-14 0-32Z"/>
        <path fill="url(#rule)" stroke="none" d="M9 17h176v28H9z"/>
        <path stroke="#d5f1ec" strokeWidth="3" d="M222 15v33m9-33v33"/>
        <path fill="#f57754" d="M42 29h15l-2 34-8-7-7 5z"/>
      </g>
      <g transform="translate(98,73) rotate(4 100 20)">
        <path fill="#eba738" d="M18 0h211l19 13v41H18C-8 54-8 0 18 0Z"/>
        <path fill="#ffdb7f" d="M19 0h210l19 13H6Q11 1 19 0Z"/>
        <path fill="#fff8dd" d="M124 18h122q-8 14 0 30H124q-20-15 0-30Z"/>
        <path fill="url(#rule)" stroke="none" d="M124 20h117v26H124z"/>
        <path d="M24 18v31m8-31v31m52-30v30" stroke="#734f2d" strokeWidth="2"/>
        <path fill="#fcf2cc" d="m56 22 5 9 9 2-9 3-5 8-3-8-10-3 10-3Z"/>
      </g>
      <g transform="translate(126,61) rotate(-12)">
        <path fill="#f9d386" d="m0 8 26-8h169v16H26Z"/>
        <path fill="#ed8546" d="M26 0h142v16H26l6-5-6-3 6-4Z"/>
        <path d="M32 9h135" stroke="#ffd19a"/>
        <path fill="#ef9f9c" d="M176 0h17q10 8 0 16h-17z"/>
        <path fill="#b5d9d5" d="M164 0h13v16h-13Z"/><path fill="#173f35" d="M0 8l11-3v6z"/>
      </g>
      <path d="M338 218v-96q38 15 25 46 15-30 49-26-6 40-49 46 13 6 23 30" fill="#a3c49d"/>
      <path d="M363 188q17-24 35-36m-36 26-15-39"/>
    </g>
  </svg>
}
export function Steps({state}:{state?:string}){
 const index=stage(state);
 if(state==="EXPIRED"||state==="CANCELLED")return null;
 return <ol className="steps" aria-label="Order progress">
  {["Booklist","School review","Payment","Collection"].map((s,i)=>
    <li key={s} aria-current={i===index && state!=="CLOSED"?"step":undefined} className={i<index||state==="CLOSED"?"complete":i===index?"current":""}>
      <span>{i<index||state==="CLOSED"?"✓":i+1}</span>{s}
    </li>)}
 </ol>
}
export function Guide(){
 return <div id="collection-guide" className="guide">
  <h2>Collection guide</h2>
  <details><summary>How do I order for another child?</summary><p>Choose “Switch or add order”, save the current order’s reference and secret, then start another order. Use “Find my order” to see your orders on this device. Clear the family session before sharing your phone.</p></details>
  <details><summary>When is my set reserved?</summary><p>Review the quote and submit it to your school. A reservation starts once staff approve your order. Check the deadline on your order before visiting the desk.</p></details>
  <details><summary>Where do I pay and collect my books?</summary><p>Choose cash at pickup and pay the school cashier before the hold expires. Once your set is packed, generate a pickup code and show it to the collection desk. Generate a new code for any remaining items.</p></details>
  <details><summary>How do I return to my order?</summary><p>Save the order reference and private restore secret when you review the quote. On another device, choose “Recover an existing order” and enter both. Save the new secret after recovery. Keep it private, even at pickup.</p></details>
 </div>
}
