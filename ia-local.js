/* IALocal — modelo local de Cortes Transparentes (SERNAGEOMIN, CC BY-NC 4.0)
 *
 * Idea: un modelo base preentrenado y congelado (DINOv2-small, ONNX q8 vía transformers.js)
 * convierte cada recorte PPL y XPL en un vector; sobre esos vectores se entrena aquí mismo
 * una regresión logística multiclase. Nada sale del navegador.
 *
 * Contrato del vector (debe coincidir con el preentrenamiento en Python, vendor/modelo-base/):
 *   vista = token CLS de last_hidden_state[0,0,:] (384), normalizado L2
 *   ejemplo = concat [PPL, XPL] (768); si falta una vista, ceros en esa mitad.
 *
 * La parte matemática (sin DOM) se prueba con Node: node ia-local.test.js
 */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.IALocal=api;
})(typeof self!=="undefined"?self:this,function(){
"use strict";

const DIM_VIEW=384, DIM=768;
const BACKBONE_ID="Xenova/dinov2-small";
const CROP_PX=224;          // lado del recorte que entra al modelo
const CROP_FRAC=0.10;       // lado del recorte = 10 % del lado corto de la imagen
const DB_NAME="cortes-transparentes-ia-local"; // nombre propio: el origen github.io lo comparten otras PWAs

// ── Vocabulario de clases que no son minerales primarios ──────────────
const COMPONENT_CLASSES=["Vidrio volcánico","Masa fundamental","Matriz","Cemento","Opacos","Vesícula","Poro","Amígdala","Venilla","Fragmento lítico","Fragmento pumíceo","Fiamme","Bioclasto","Micrita","Peloide","Ooide","Intraclasto"];
const ALTERATION_MINERALS=["Sericita","Clorita","Epidota","Calcita","Arcillas","Caolinita","Esmectita","Alunita","Pirofilita","Diásporo","Actinolita","Prehnita","Pumpellyita","Zeolitas","Serpentina","Iddingsita","Palagonita","Óxidos de Fe","Biotita secundaria","Feldespato potásico secundario","Adularia","Albita secundaria","Escapolita","Cuarzo secundario","Uralita","Saussurita","Pirita","Turmalina","Anhidrita","Granate cálcico","Clinopiroxeno cálcico","Wollastonita","Vesuvianita"];

// Reglas de ensamble → tipo de alteración (revisadas por el agente geólogo, 2026-12-11).
// Cada indicador suma su % modal × peso. En un ensamble cada mineral pesa MENOS que en su regla
// de un solo mineral, pero los pesos suman >1: una combinación equilibrada gana al mineral aislado.
// requiere (opcional): la regla sólo puntúa si está presente al menos uno de esos minerales.
// Los pesos son un criterio de ordenamiento, no salen de una publicación; los ensambles siguen
// las clasificaciones de uso común (Meyer y Hemley 1967; Seedorff et al. 2005; Sillitoe 2010).
const ALTERATION_RULES=[
  {tipo:"Potásica",indicadores:{"Feldespato potásico secundario":1,"Biotita secundaria":1,"Adularia":0.6,"Anhidrita":0.2},requiere:["Feldespato potásico secundario","Biotita secundaria"]},
  {tipo:"Fílica (cuarzo-sericita)",indicadores:{"Sericita":1,"Cuarzo secundario":0.7,"Pirita":0.5},requiere:["Cuarzo secundario","Pirita"]},
  {tipo:"Sericitización",indicadores:{"Sericita":0.9}},
  {tipo:"Argílica",indicadores:{"Arcillas":1,"Caolinita":1,"Esmectita":1}},
  {tipo:"Argílica avanzada",indicadores:{"Alunita":1.5,"Pirofilita":1.5,"Diásporo":1.5,"Cuarzo secundario":0.6,"Caolinita":0.3},requiere:["Alunita","Pirofilita","Diásporo"]},
  {tipo:"Propilítica",indicadores:{"Clorita":0.8,"Epidota":0.9,"Calcita":0.6,"Actinolita":0.5,"Albita secundaria":0.3,"Prehnita":0.4,"Pumpellyita":0.4},requiere:["Clorita","Epidota","Calcita"]},
  {tipo:"Sódico-cálcica",indicadores:{"Albita secundaria":0.8,"Actinolita":0.7,"Escapolita":1},requiere:["Actinolita","Escapolita"]},
  {tipo:"Albitización",indicadores:{"Albita secundaria":1}},
  {tipo:"Calcosilicatada (skarn)",indicadores:{"Granate cálcico":1.2,"Clinopiroxeno cálcico":1.2,"Wollastonita":1.2,"Vesuvianita":1.2,"Epidota":0.3,"Actinolita":0.3,"Calcita":0.2},requiere:["Granate cálcico","Clinopiroxeno cálcico","Wollastonita","Vesuvianita"]},
  {tipo:"Silicificación",indicadores:{"Cuarzo secundario":1}},
  {tipo:"Turmalinización",indicadores:{"Turmalina":1.5}},
  {tipo:"Carbonatización",indicadores:{"Calcita":1}},
  {tipo:"Cloritización",indicadores:{"Clorita":1}},
  {tipo:"Epidotización",indicadores:{"Epidota":1}},
  {tipo:"Serpentinización",indicadores:{"Serpentina":1.5}},
  {tipo:"Zeolitización",indicadores:{"Zeolitas":1.5}},
  {tipo:"Uralitización",indicadores:{"Uralita":1.5,"Actinolita":0.8}},
  {tipo:"Saussuritización",indicadores:{"Saussurita":1.5,"Epidota":0.3}},
  {tipo:"Iddingsitización",indicadores:{"Iddingsita":1.5}},
  {tipo:"Palagonitización",indicadores:{"Palagonita":1.5}},
  {tipo:"Oxidación",indicadores:{"Óxidos de Fe":1}},
];
// Minerales que en ese tipo de roca son paragénesis primaria/metamórfica o cemento, no alteración
const ALT_EXCLUIR_POR_ROCA={
  "sedimentaria":["Calcita","Anhidrita","Cuarzo secundario","Pirita","Zeolitas","Arcillas","Caolinita","Esmectita"],
  "metamórfica":["Clorita","Epidota","Actinolita","Prehnita","Pumpellyita","Zeolitas","Sericita","Albita secundaria","Escapolita","Granate cálcico","Clinopiroxeno cálcico","Wollastonita","Vesuvianita"],
};
const NO_CUENTA_INTENSIDAD=["Poro","Vesícula"]; // los huecos no diluyen la intensidad
// Deben coincidir con ALT_DEGS de index.html
const ALT_INTENSITY=[[10,"incipiente (<10%)"],[25,"débil (10–25%)"],[50,"moderada (25–50%)"],[75,"intensa (50–75%)"],[101,"muy intensa (>75%)"]];

const norm=s=>String(s||"").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"");
// Singular por palabra ("Fragmentos líticos" → "fragmento litico"), para que plural y singular sean la misma clase
const sing=s=>s.split(" ").map(w=>w.length>3&&w.endsWith("s")?w.slice(0,-1):w).join(" ");
const classKind=label=>{
  const n=sing(norm(label));
  // un componente con calificativo ("Fragmento lítico volcánico") sigue siendo componente
  if(COMPONENT_CLASSES.some(c=>{const k=sing(norm(c));return n===k||n.startsWith(k+" ");}))return"componente";
  if(ALTERATION_MINERALS.some(c=>sing(norm(c))===n))return"alteracion";
  return"primario";
};

// ── RNG con semilla (resultados reproducibles) ────────────────────────
function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
function shuffle(arr,rand){const a=arr.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}

// ── Vectores ──────────────────────────────────────────────────────────
function l2normalize(v){let s=0;for(let i=0;i<v.length;i++)s+=v[i]*v[i];s=Math.sqrt(s)||1;const o=new Float32Array(v.length);for(let i=0;i<v.length;i++)o[i]=v[i]/s;return o;}
function concatViews(ppl,xpl){const o=new Float32Array(DIM);if(ppl)o.set(ppl,0);if(xpl)o.set(xpl,DIM_VIEW);return o;}

// ── Regresión logística multiclase (softmax, L2, Adam en mini-lotes) ──
// examples: [{emb:Float32Array, y:int, w?:number}]
function trainSoftmax(examples,C,opts={}){
  const N=examples.length,d=examples[0].emb.length;
  const scale=Math.sqrt(d/2);           // vectores L2 por vista → componentes ~1
  const l2=opts.l2??1e-3,lr=opts.lr??0.02,batch=Math.min(opts.batch??64,N);
  const steps=opts.steps??300;
  const rand=rng(opts.seed??1);
  const W=new Float32Array(C*d),b=new Float32Array(C);
  const mW=new Float32Array(C*d),vW=new Float32Array(C*d),mb=new Float32Array(C),vb=new Float32Array(C);
  const gW=new Float32Array(C*d),gb=new Float32Array(C),z=new Float64Array(C);
  const b1=0.9,b2=0.999,eps=1e-8;
  let order=shuffle([...Array(N).keys()],rand),pos=0;
  for(let t=1;t<=steps;t++){
    gW.fill(0);gb.fill(0);let wsum=0;
    for(let k=0;k<batch;k++){
      if(pos>=N){order=shuffle(order,rand);pos=0;}
      const ex=examples[order[pos++]],x=ex.emb,w=ex.w??1;wsum+=w;
      let mx=-Infinity;
      for(let c=0;c<C;c++){let s=b[c];const off=c*d;for(let i=0;i<d;i++)s+=W[off+i]*x[i]*scale;z[c]=s;if(s>mx)mx=s;}
      let se=0;for(let c=0;c<C;c++){z[c]=Math.exp(z[c]-mx);se+=z[c];}
      for(let c=0;c<C;c++){
        const g=(z[c]/se-(c===ex.y?1:0))*w;if(g===0)continue;
        gb[c]+=g;const off=c*d;for(let i=0;i<d;i++)gW[off+i]+=g*x[i]*scale;
      }
    }
    const inv=1/(wsum||1),bc1=1-Math.pow(b1,t),bc2=1-Math.pow(b2,t);
    for(let j=0;j<C*d;j++){
      const g=gW[j]*inv+l2*W[j];
      mW[j]=b1*mW[j]+(1-b1)*g;vW[j]=b2*vW[j]+(1-b2)*g*g;
      W[j]-=lr*(mW[j]/bc1)/(Math.sqrt(vW[j]/bc2)+eps);
    }
    for(let c=0;c<C;c++){
      const g=gb[c]*inv;mb[c]=b1*mb[c]+(1-b1)*g;vb[c]=b2*vb[c]+(1-b2)*g*g;
      b[c]-=lr*(mb[c]/bc1)/(Math.sqrt(vb[c]/bc2)+eps);
    }
  }
  return{W,b,C,d,scale};
}
function predictProba(m,x){
  const{W,b,C,d,scale}=m,z=new Float64Array(C);let mx=-Infinity;
  for(let c=0;c<C;c++){let s=b[c];const off=c*d;for(let i=0;i<d;i++)s+=W[off+i]*x[i]*scale;z[c]=s;if(s>mx)mx=s;}
  let se=0;for(let c=0;c<C;c++){z[c]=Math.exp(z[c]-mx);se+=z[c];}
  for(let c=0;c<C;c++)z[c]/=se;
  return z;
}

// ── Clasificador con nombres ──────────────────────────────────────────
// ex: [{emb,label,group,weight?}] ; los ejemplos del modelo base llevan weight<1
function fit(ex,opts={}){
  const classes=[...new Set(ex.map(e=>e.label))].sort((a,b)=>a.localeCompare(b,"es"));
  if(classes.length<2)return null;
  const idx=new Map(classes.map((c,i)=>[c,i]));
  const N=ex.length;
  const steps=opts.steps??Math.max(150,Math.min(1200,Math.ceil(N*25/64)));
  const model=trainSoftmax(ex.map(e=>({emb:e.emb,y:idx.get(e.label),w:e.weight??1})),classes.length,{...opts,steps});
  return{classes,model,n:N,trainedAt:Date.now()};
}
function classify(clf,emb,k=3){
  if(!clf)return[];
  const p=predictProba(clf.model,emb);
  return[...p].map((v,i)=>({label:clf.classes[i],p:v})).sort((a,b)=>b.p-a.p).slice(0,k);
}
const margin=top=>top.length<2?(top[0]?.p??0):top[0].p-top[1].p; // bajo = el modelo duda

// ── Validación dejando fuera un corte completo ────────────────────────
// ex: ejemplos del usuario (con group); extra: ejemplos que siempre van al entrenamiento (modelo base)
async function crossValidate(ex,extra=[],opts={}){
  const groups=[...new Set(ex.map(e=>e.group))];
  if(groups.length<2)return null;
  const perClass={},confusion={};let ok=0,tot=0,unseen=0;
  for(const e of ex){perClass[e.label]??={n:0,groups:new Set(),correct:0,total:0};perClass[e.label].n++;perClass[e.label].groups.add(e.group);}
  for(let gi=0;gi<groups.length;gi++){
    const g=groups[gi];
    const train=ex.filter(e=>e.group!==g).concat(extra),test=ex.filter(e=>e.group===g);
    const clf=fit(train,{steps:opts.steps??250,seed:gi+1});
    if(!clf)continue;
    for(const e of test){
      if(!clf.classes.includes(e.label)){unseen++;continue;} // clase sólo presente en este corte: no evaluable
      const pred=classify(clf,e.emb,1)[0].label;
      const pc=perClass[e.label];pc.total++;tot++;
      if(pred===e.label){pc.correct++;ok++;}
      confusion[e.label]??={};confusion[e.label][pred]=(confusion[e.label][pred]||0)+1;
    }
    opts.onProgress?.((gi+1)/groups.length);
    await new Promise(r=>setTimeout(r,0));
  }
  const out={};
  for(const[k,v]of Object.entries(perClass))out[k]={n:v.n,nGroups:v.groups.size,acc:v.total?v.correct/v.total:null,evaluated:v.total};
  return{perClass:out,confusion,acc:tot?ok/tot:null,unseen,nFolds:groups.length};
}

// ── Curva de aprendizaje: error por clase vs. n.º de ejemplos por clase ──
async function learningCurve(ex,extra=[],opts={}){
  const ns=opts.ns??[2,3,5,8,12,20,30,50,80];
  const repeats=opts.repeats??2,maxFolds=opts.maxFolds??5;
  const rand=rng(opts.seed??7);
  let groups=shuffle([...new Set(ex.map(e=>e.group))],rand).slice(0,maxFolds);
  if(groups.length<2)return null;
  const acc={}; // label → n → {err,m}
  const total=groups.length*ns.length*repeats;let done=0;
  for(const g of groups){
    const test=ex.filter(e=>e.group===g),pool=ex.filter(e=>e.group!==g);
    const byClass={};for(const e of pool)(byClass[e.label]??=[]).push(e);
    for(const n of ns){
      // sólo tiene sentido si al menos 2 clases alcanzan n ejemplos de entrenamiento
      const elig=Object.keys(byClass).filter(c=>byClass[c].length>=n);
      if(elig.length<2&&extra.length===0){done+=repeats;continue;}
      for(let r=0;r<repeats;r++){
        const train=[];
        for(const c of Object.keys(byClass))train.push(...shuffle(byClass[c],rand).slice(0,n));
        const clf=fit(train.concat(extra),{steps:opts.steps??200,seed:r+11});
        if(clf){
          for(const e of test){
            if(!elig.includes(e.label))continue; // la clase no llegó a n ejemplos en este pliegue
            const pred=classify(clf,e.emb,1)[0].label;
            const a=((acc[e.label]??={})[n]??={err:0,m:0});a.m++;if(pred!==e.label)a.err++;
          }
        }
        done++;opts.onProgress?.(done/total);
        await new Promise(res=>setTimeout(res,0));
      }
    }
  }
  const out={};
  for(const[c,byN]of Object.entries(acc))out[c]=Object.entries(byN).map(([n,v])=>({n:+n,err:v.err/v.m,m:v.m})).sort((a,b)=>a.n-b.n);
  return out;
}

// error(n) ≈ eInf + a·n^(−b) — búsqueda en grilla de b y eInf; a por mínimos cuadrados ponderados
function fitPowerLaw(pts){
  const P=pts.filter(p=>p.m>0);
  if(P.length<3)return null;
  const minErr=Math.min(...P.map(p=>p.err));
  let best=null;
  for(let bi=1;bi<=40;bi++){
    const b=bi*0.05;
    for(let ei=0;ei<=20;ei++){
      const eInf=minErr*ei/20;
      let num=0,den=0;
      for(const p of P){const f=Math.pow(p.n,-b);num+=p.m*(p.err-eInf)*f;den+=p.m*f*f;}
      const a=Math.max(0,den?num/den:0);
      let sse=0,ws=0;for(const p of P){const r=p.err-(eInf+a*Math.pow(p.n,-b));sse+=p.m*r*r;ws+=p.m;}
      if(!best||sse<best.sse)best={eInf,a,b,sse,rmse:Math.sqrt(sse/ws)};
    }
  }
  return best;
}
// n donde un ejemplo más mejora menos que `slope` (por defecto 1 punto % cada 10 ejemplos)
function nOptimo(f,slope=0.001){
  if(!f)return null;
  if(f.a<=0)return 1;
  return Math.max(1,Math.ceil(Math.pow(f.a*f.b/slope,1/(f.b+1))));
}
const predictErr=(f,n)=>f?f.eInf+f.a*Math.pow(n,-f.b):null;

// Relevo API ↔ local por clase
function classStatus({n,nGroups,acc,nOpt}){
  if(nGroups<2)return{estado:"api",msg:n?"agrega ejemplos de otro corte":"sin ejemplos"};
  if(acc==null)return{estado:"api",msg:"aún no evaluable"};
  const falta=nOpt&&n<nOpt?nOpt-n:0;
  if(acc>=0.85&&nGroups>=3&&!falta)return{estado:"local",msg:"suficiente"};
  const msg=falta?`faltan ~${falta} ejemplos`:nGroups<3?"agrega ejemplos de otros cortes":"revisa ejemplos mal etiquetados o clases que se confunden";
  return{estado:acc>=0.6?"ambos":"api",msg};
}

// ── Alteración desde el % modal (conteo de puntos del usuario o del modelo) ──
// rtype: excluye minerales que en esa roca no son alteración; allowed: tipos válidos para la roca (ALTERATION_TYPES)
function estimateAlteration(modal,rtype,allowed){
  const huecos=new Set(NO_CUENTA_INTENSIDAD.map(norm)),excl=new Set((ALT_EXCLUIR_POR_ROCA[rtype]||[]).map(norm));
  const solid=Object.entries(modal).filter(([k])=>!huecos.has(norm(k)));
  const tot=solid.reduce((a,[,v])=>a+v,0)||1;
  const pct={};for(const[k,v]of solid)if(!excl.has(norm(k)))pct[norm(k)]=v/tot*100;
  const altPresent=solid.filter(([k])=>classKind(k)==="alteracion"&&!excl.has(norm(k)));
  const altPct=altPresent.reduce((a,[,v])=>a+v,0)/tot*100;
  if(!altPresent.length)return{tipo:"",intensidad:"",altPct:0,ensamble:[],puntajes:[]};
  const ok=allowed&&allowed.length?new Set(allowed.map(norm)):null;
  const puntajes=ALTERATION_RULES
    .filter(r=>!r.requiere||r.requiere.some(m=>(pct[norm(m)]||0)>0))
    .filter(r=>!ok||ok.has(norm(r.tipo)))
    .map(r=>({tipo:r.tipo,score:Object.entries(r.indicadores).reduce((a,[m,w])=>a+(pct[norm(m)]||0)*w,0)}))
    .filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  const intensidad=ALT_INTENSITY.find(([lim])=>altPct<lim)[1];
  return{tipo:puntajes[0]?.tipo||"",intensidad,altPct,ensamble:altPresent.sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k} (${(v/tot*100).toFixed(1)}%)`),puntajes};
}

// ══ A partir de aquí: navegador (DOM, IndexedDB, transformers.js) ═══
let DBP=null;
function db(){
  if(DBP)return DBP;
  DBP=new Promise((res,rej)=>{
    const r=indexedDB.open(DB_NAME,1);
    r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains("ejemplos"))d.createObjectStore("ejemplos",{keyPath:"id"});if(!d.objectStoreNames.contains("meta"))d.createObjectStore("meta",{keyPath:"key"});};
    r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);
  });
  return DBP;
}
const tx=async(store,mode,fn)=>{const d=await db();return new Promise((res,rej)=>{const t=d.transaction(store,mode);const s=t.objectStore(store);const out=fn(s);t.oncomplete=()=>res(out&&out.result!==undefined?out.result:out);t.onerror=()=>rej(t.error);});};
const putExamples=list=>tx("ejemplos","readwrite",s=>{list.forEach(e=>s.put(e));});
const getExamples=()=>tx("ejemplos","readonly",s=>s.getAll());
const deleteExamples=ids=>tx("ejemplos","readwrite",s=>{ids.forEach(id=>s.delete(id));});
const clearExamples=()=>tx("ejemplos","readwrite",s=>{s.clear();});
const putMeta=(key,value)=>tx("meta","readwrite",s=>{s.put({key,value});});
const getMeta=key=>tx("meta","readonly",s=>s.get(key)).then(r=>r?r.value:null);

// Modelo entrenado → objeto serializable (IndexedDB acepta Float32Array)
const saveClassifier=clf=>putMeta("clasificador",clf);
const loadClassifier=()=>getMeta("clasificador");

// ── Extractor de vectores (DINOv2-small) ──────────────────────────────
let EMB=null;
async function loadEmbedder(cdn){
  if(EMB)return EMB;
  const mod=await import(/* webpackIgnore: true */ cdn);
  const model=await mod.AutoModel.from_pretrained(BACKBONE_ID,{dtype:"q8",device:"wasm"});
  const processor=await mod.AutoProcessor.from_pretrained(BACKBONE_ID);
  EMB={mod,model,processor};
  return EMB;
}
const IMG_CACHE=new Map();
function loadImageEl(url){
  if(IMG_CACHE.has(url))return IMG_CACHE.get(url);
  const p=new Promise((res,rej)=>{const im=new Image();im.onload=()=>res(im);im.onerror=()=>rej(new Error("No se pudo leer la imagen"));im.src=url;});
  IMG_CACHE.set(url,p);
  if(IMG_CACHE.size>6)IMG_CACHE.delete(IMG_CACHE.keys().next().value);
  return p;
}
// Recorte cuadrado centrado en (x,y) relativos; lo que cae fuera de la imagen queda negro
function cropCanvas(im,x,y,frac=CROP_FRAC){
  const side=Math.max(48,frac*Math.min(im.naturalWidth,im.naturalHeight));
  const cv=document.createElement("canvas");cv.width=cv.height=CROP_PX;
  const ctx=cv.getContext("2d");ctx.fillStyle="#000";ctx.fillRect(0,0,CROP_PX,CROP_PX);
  ctx.drawImage(im,x*im.naturalWidth-side/2,y*im.naturalHeight-side/2,side,side,0,0,CROP_PX,CROP_PX);
  return cv;
}
// Recorte que encierra un polígono o línea (en coordenadas relativas), con margen
function bboxOf(pts,marginFrac=0.3){
  const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  return{cx:(x0+x1)/2,cy:(y0+y1)/2,w:(x1-x0)*(1+marginFrac),h:(y1-y0)*(1+marginFrac)};
}
async function embedCanvases(canvases){
  const{mod,model,processor}=EMB;
  const imgs=canvases.map(c=>mod.RawImage.fromCanvas?mod.RawImage.fromCanvas(c):null);
  const raw=imgs[0]?imgs:await Promise.all(canvases.map(c=>mod.RawImage.fromURL(c.toDataURL("image/jpeg",0.9))));
  const inputs=await processor(raw);
  const out=await model(inputs);
  const h=out.last_hidden_state,[B,T,D]=h.dims,data=h.data;
  const res=[];
  for(let b=0;b<B;b++)res.push(l2normalize(data.slice(b*T*D,b*T*D+D)));
  return res;
}
// pts: [{x,y,frac?}] → [{emb, cropPPL, cropXPL}] ; urls: {ppl,xpl} (cualquiera puede faltar)
async function embedPoints(urls,pts,onProgress,batch=8){
  const imP=urls.ppl?await loadImageEl(urls.ppl):null,imX=urls.xpl?await loadImageEl(urls.xpl):null;
  const out=[];
  for(let i=0;i<pts.length;i+=batch){
    const chunk=pts.slice(i,i+batch);
    const cp=imP?chunk.map(p=>cropCanvas(imP,p.x,p.y,p.frac)):null;
    const cx=imX?chunk.map(p=>cropCanvas(imX,p.x,p.y,p.frac)):null;
    const ep=cp?await embedCanvases(cp):null,ex=cx?await embedCanvases(cx):null;
    chunk.forEach((p,k)=>out.push({emb:concatViews(ep&&ep[k],ex&&ex[k]),cropPPL:cp?cp[k].toDataURL("image/jpeg",0.85):null,cropXPL:cx?cx[k].toDataURL("image/jpeg",0.85):null}));
    onProgress?.(Math.min(1,(i+chunk.length)/pts.length));
  }
  return out;
}

// ── Modelo base preentrenado (vendor/modelo-base/, opcional) ──────────
async function loadBaseModel(base="vendor/modelo-base/"){
  try{
    const r=await fetch(base+"modelo.json");if(!r.ok)return null;
    const meta=await r.json();
    let examples=[];
    const[rb,rj]=await Promise.all([fetch(base+"ejemplos.bin"),fetch(base+"ejemplos.json")]);
    if(rb.ok&&rj.ok){
      const buf=new Float32Array(await rb.arrayBuffer()),labels=await rj.json();
      const lab=Array.isArray(labels)?labels:labels.etiquetas||[];
      examples=lab.map((label,i)=>({emb:buf.slice(i*DIM,(i+1)*DIM),label,group:"base",weight:0.5,base:true}));
    }
    return{meta,examples};
  }catch(e){return null;}
}

// ── Exportar / importar la biblioteca (.zip con JSZip global) ─────────
const f32ToB64=a=>{const u=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);let s="";for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s);};
const b64ToF32=b=>{const s=atob(b),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return new Float32Array(u.buffer);};
async function exportLibrary(){
  const JSZip=self.JSZip;if(!JSZip)throw new Error("JSZip no está disponible (revisa la conexión).");
  const ex=await getExamples(),zip=new JSZip();
  zip.file("biblioteca.json",JSON.stringify({formato:"cortes-ia-local/1",backbone:BACKBONE_ID,embed:"cls_l2_concat_ppl_xpl",ejemplos:ex.map(e=>({...e,emb:f32ToB64(e.emb)}))}));
  return zip.generateAsync({type:"blob",mimeType:"application/zip"});
}
async function importLibrary(file){
  const JSZip=self.JSZip;if(!JSZip)throw new Error("JSZip no está disponible (revisa la conexión).");
  const zip=await JSZip.loadAsync(file);
  const j=JSON.parse(await zip.file("biblioteca.json").async("string"));
  if(j.backbone!==BACKBONE_ID)throw new Error("La biblioteca se hizo con otro modelo base ("+j.backbone+").");
  const list=j.ejemplos.map(e=>({...e,emb:b64ToF32(e.emb)}));
  await putExamples(list);
  return list.length;
}

return{
  DIM,DIM_VIEW,BACKBONE_ID,CROP_FRAC,COMPONENT_CLASSES,ALTERATION_MINERALS,ALTERATION_RULES,ALT_EXCLUIR_POR_ROCA,
  norm,classKind,rng,l2normalize,concatViews,trainSoftmax,predictProba,fit,classify,margin,
  crossValidate,learningCurve,fitPowerLaw,nOptimo,predictErr,classStatus,estimateAlteration,
  putExamples,getExamples,deleteExamples,clearExamples,saveClassifier,loadClassifier,putMeta,getMeta,
  loadEmbedder,embedPoints,bboxOf,loadBaseModel,exportLibrary,importLibrary,
};
});
