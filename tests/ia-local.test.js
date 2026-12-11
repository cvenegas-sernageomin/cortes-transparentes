// Pruebas de la parte matemática de ia-local.js (sin navegador): node tests/ia-local.test.js
const assert=require("assert");
const L=require("../ia-local.js");

// Datos sintéticos con forma de embeddings reales: 768 dims, L2 por vista.
// Cada clase tiene un centro; cada "corte" (grupo) agrega un desvío propio (como cambiar de microscopio).
function makeData({classes,perClassPerGroup,groups,sep,groupShift,seed}){
  const r=L.rng(seed);
  const gauss=()=>{let u=0,v=0;while(!u)u=r();while(!v)v=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
  const vec=s=>Float32Array.from({length:L.DIM_VIEW},()=>gauss()*s);
  const centers=classes.map(()=>[vec(1),vec(1)]);
  const shifts=[...Array(groups)].map(()=>[vec(groupShift),vec(groupShift)]);
  const ex=[];
  classes.forEach((label,ci)=>{
    for(let g=0;g<groups;g++)for(let k=0;k<perClassPerGroup;k++){
      const view=v=>L.l2normalize(Float32Array.from(centers[ci][v],(c,i)=>c*sep+shifts[g][v][i]+gauss()));
      ex.push({emb:L.concatViews(view(0),view(1)),label,group:"corte"+g});
    }
  });
  return ex;
}

(async()=>{
  let t=Date.now();
  // 1. Separables: alta exactitud dejando fuera un corte
  const sepEx=makeData({classes:["Cuarzo","Plagioclasa","Biotita","Clorita"],perClassPerGroup:15,groups:4,sep:0.6,groupShift:0.2,seed:1});
  const cv=await L.crossValidate(sepEx);
  console.log("CV separables:",cv.acc.toFixed(3),Object.fromEntries(Object.entries(cv.perClass).map(([k,v])=>[k,v.acc.toFixed(2)])),`${Date.now()-t} ms`);
  assert(cv.acc>0.9,"clases separables deberían superar 90 %");
  assert.strictEqual(cv.nFolds,4);

  // 2. Un solo corte → no se puede validar honestamente
  assert.strictEqual(await L.crossValidate(sepEx.filter(e=>e.group==="corte0")),null);

  // 3. Clasificador: top-3 ordenado y probabilidades que suman ~1
  const clf=L.fit(sepEx);
  const top=L.classify(clf,sepEx[0].emb,3);
  assert.strictEqual(top.length,3);
  assert(top[0].p>=top[1].p&&top[1].p>=top[2].p);
  const all=L.classify(clf,sepEx[0].emb,99).reduce((a,b)=>a+b.p,0);
  assert(Math.abs(all-1)<1e-6);
  assert.strictEqual(top[0].label,"Cuarzo");

  // 4. Curva de aprendizaje: el error baja con n y el piso es mayor en clases solapadas
  t=Date.now();
  const mixEx=makeData({classes:["Sanidina","Ortoclasa","Cuarzo","Biotita"],perClassPerGroup:20,groups:4,sep:0.5,groupShift:0.2,seed:3});
  // Sanidina y Ortoclasa casi iguales: mover Ortoclasa hacia Sanidina
  const sanid=mixEx.filter(e=>e.label==="Sanidina"),ort=mixEx.filter(e=>e.label==="Ortoclasa");
  ort.forEach((e,i)=>{const s=sanid[i%sanid.length].emb;e.emb=L.concatViews(L.l2normalize(Float32Array.from(e.emb.slice(0,384),(v,j)=>0.15*v+0.85*s[j])),L.l2normalize(Float32Array.from(e.emb.slice(384),(v,j)=>0.15*v+0.85*s[384+j])));});
  const curve=await L.learningCurve(mixEx,[],{ns:[2,3,5,8,12,20,30,45],repeats:2});
  for(const[c,pts]of Object.entries(curve)){
    const f=L.fitPowerLaw(pts);
    console.log(c.padEnd(10),pts.map(p=>`${p.n}:${p.err.toFixed(2)}`).join(" "),"→",f&&`eInf=${f.eInf.toFixed(3)} a=${f.a.toFixed(2)} b=${f.b.toFixed(2)} nÓpt=${L.nOptimo(f)}`);
  }
  console.log(`curva: ${Date.now()-t} ms`);
  const fq=L.fitPowerLaw(curve.Cuarzo),fs=L.fitPowerLaw(curve.Sanidina);
  assert(curve.Cuarzo[0].err>=curve.Cuarzo[curve.Cuarzo.length-1].err,"el error no debería subir con más ejemplos");
  assert(L.predictErr(fs,1000)>L.predictErr(fq,1000),"el piso de error de clases solapadas debe ser mayor");

  // 5. Ajuste de ley de potencia sobre datos exactos
  const exact=[2,4,8,16,32,64].map(n=>({n,err:0.05+0.6*Math.pow(n,-0.8),m:100}));
  const f=L.fitPowerLaw(exact);
  assert(Math.abs(f.b-0.8)<0.06&&Math.abs(f.eInf-0.05)<0.01,`ajuste exacto falló: ${JSON.stringify(f)}`);
  const nOpt=L.nOptimo(f);
  const slopeAt=n=>f.a*f.b*Math.pow(n,-f.b-1);
  assert(slopeAt(nOpt)<=0.001&&slopeAt(nOpt-1)>0.001,"nÓpt debe ser el primer n con pendiente < 0,001");
  console.log("ley de potencia exacta:",f,"nÓpt",nOpt);

  // 6. Estado de relevo
  assert.strictEqual(L.classStatus({n:40,nGroups:4,acc:0.92,nOpt:30}).estado,"local");
  assert.strictEqual(L.classStatus({n:10,nGroups:4,acc:0.92,nOpt:30}).estado,"ambos");
  assert.strictEqual(L.classStatus({n:40,nGroups:1,acc:null,nOpt:null}).estado,"api");
  assert.strictEqual(L.classStatus({n:40,nGroups:4,acc:0.4,nOpt:30}).estado,"api");

  // 7. Alteración desde el % modal
  const prop=L.estimateAlteration({"Plagioclasa":40,"Clorita":15,"Epidota":10,"Calcita":5,"Hornblenda":30});
  assert.strictEqual(prop.tipo,"Propilítica");
  assert.strictEqual(prop.intensidad,"moderada (25–50%)");
  const fil=L.estimateAlteration({"Cuarzo":30,"Sericita":45,"Pirita":5,"Feldespato potásico":20});
  assert.strictEqual(fil.tipo,"Fílica (cuarzo-sericita)");
  assert.strictEqual(fil.intensidad,"intensa (50–75%)"); // sericita 45 + pirita 5 = 50 %
  assert.strictEqual(L.estimateAlteration({"Cuarzo":50,"Plagioclasa":50}).tipo,"");
  // Revisión del geólogo: la sericita sola es sericitización, no fílica
  assert.strictEqual(L.estimateAlteration({"Plagioclasa":70,"Sericita":30}).tipo,"Sericitización");
  // cuarzo-alunita es argílica avanzada, no silicificación
  assert.strictEqual(L.estimateAlteration({"Cuarzo secundario":30,"Alunita":10,"Plagioclasa":60}).tipo,"Argílica avanzada");
  // en una caliza la calcita no es alteración; en un esquisto verde la clorita-epidota tampoco
  assert.strictEqual(L.estimateAlteration({"Calcita":90,"Cuarzo":10},"sedimentaria").tipo,"");
  assert.strictEqual(L.estimateAlteration({"Clorita":40,"Epidota":30,"Albita":30},"metamórfica").tipo,"");
  // los poros no diluyen la intensidad
  assert.strictEqual(L.estimateAlteration({"Plagioclasa":40,"Clorita":12,"Epidota":8,"Vesícula":40}).intensidad,"moderada (25–50%)"); // 20/60; contando huecos sería 20 % = débil
  assert.strictEqual(L.classKind("vidrio volcanico"),"componente");
  assert.strictEqual(L.classKind("Óxidos de Fe"),"alteracion");
  assert.strictEqual(L.classKind("Augita"),"primario");
  // plurales y calificativos (lista sedimentaria antigua y modelo base)
  for(const c of ["Bioclastos","Ooides","Peloides","Intraclastos","Fragmentos líticos volcánicos","Fragmento lítico metamórfico","Opaco","Vesículas"])
    assert.strictEqual(L.classKind(c),"componente",c);
  assert.strictEqual(L.classKind("Arcilla"),"alteracion");
  for(const c of ["Feldespato alcalino","Feldespato","Piroxeno","Anfíbol","Mica","Dolomita","Plagioclasa","Minerales pesados","Masa"])
    assert.strictEqual(L.classKind(c),"primario",c);

  console.log("\nOK: todas las pruebas pasaron");
})().catch(e=>{console.error(e);process.exit(1);});
