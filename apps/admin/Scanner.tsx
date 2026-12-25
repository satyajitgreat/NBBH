import React,{useEffect,useRef,useState} from "react";

type Props={label:string;product?:boolean;onCode:(code:string)=>void};
type Detection={rawValue:string};
type NativeDetector={
  new(options:{formats:string[]}):{detect:(video:HTMLVideoElement)=>Promise<Detection[]>};
  getSupportedFormats:()=>Promise<string[]>;
};

// One gesture, one read. A scan fills an input and never submits a business command.
export function Scanner({label,product=false,onCode}:Props){
  const [open,start]=useState(false),[message,notify]=useState("");
  const dialog=useRef<HTMLDialogElement>(null),video=useRef<HTMLVideoElement>(null);
  const read=useRef(onCode);
  read.current=onCode;
  useEffect(()=>{
    if(!open)return;
    const panel=dialog.current!,preview=video.current!;
    let stream:MediaStream|undefined,done=false,timer=0;
    const stop=()=>{
      done=true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach(t=>t.stop());
      preview.srcObject=null;
    };
    const finish=(msg:string)=>{
      if(done)return;
      stop();notify(msg);start(false);
    };
    const fallback="Enter the code manually or use a keyboard scanner.";
    const away=()=>{if(document.hidden)finish("Scanner paused. "+fallback)};
    const close=()=>finish("");
    const limit=window.setTimeout(()=>finish("Scan timed out. "+fallback),45000);
    document.addEventListener("visibilitychange",away);
    window.addEventListener("pagehide",close);
    panel.addEventListener("cancel",close);
    async function capture(){
      const Detector=(window as Window & {BarcodeDetector?:NativeDetector}).BarcodeDetector;
      if(!window.isSecureContext||!Detector||!navigator.mediaDevices?.getUserMedia){
        finish("Camera scanning unavailable. "+fallback);return;
      }
      panel.showModal();
      const available=await Detector.getSupportedFormats();
      if(done)return;
      const formats=(product?["ean_13","ean_8","upc_a","upc_e","code_128","code_39","qr_code"]:["qr_code"])
        .filter(f=>available.includes(f));
      if(!formats.length){finish("Code format unsupported. "+fallback);return}
      const detector=new Detector({formats});
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
      if(done){stop();return}
      preview.srcObject=stream;
      await preview.play();
      async function frame(){
        if(done)return;
        try{
          const codes=await detector.detect(preview);
          if(done)return;
          if(codes.length===1){
            const code=codes[0].rawValue.trim();
            if(!/^[\w.-]{1,100}$/.test(code)){finish("Unrecognised label. "+fallback);return}
            finish("Code read. Check the entry before continuing.");
            read.current(code);return;
          }
          timer=window.setTimeout(frame,160);
        }catch{finish("Unable to read camera. "+fallback)}
      }
      await frame();
    }
    capture().catch(e=>finish((e?.name==="NotAllowedError"?"Camera permission denied. ":"Camera unavailable. ")+fallback));
    return ()=>{
      stop();window.clearTimeout(limit);
      document.removeEventListener("visibilitychange",away);
      window.removeEventListener("pagehide",close);
      panel.removeEventListener("cancel",close);
      if(panel.open)panel.close();
    };
  },[open,product]);
  return <>
    <button type="button" className={product?"light":""} onClick={()=>{notify("");start(true)}}>{label}</button>
    {message&&<small role="status">{message}</small>}
    {open&&<dialog aria-label={label} ref={dialog} style={{width:"min(90vw,420px)",borderRadius:12}}>
      <p>Centre one label in the frame. Images stay on this device.</p>
      <video ref={video} muted playsInline style={{width:"100%",maxHeight:"55vh"}}/>
      <button type="button" onClick={()=>start(false)}>Stop camera</button>
    </dialog>}
  </>
}

