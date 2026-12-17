import { useEffect, useRef } from "react";
import mark from "./mark.svg";

// Draw in isometric coordinates so the traces, vias and chip stay aligned at every scale.
function draw(canvas, logo) {
  const ctx = canvas.getContext("2d");
  const { width } = canvas.getBoundingClientRect();
  if (!width) return;
  const scale = Math.min(3, window.devicePixelRatio * 1.4) * width / 640;
  canvas.width = Math.round(scale * 640);
  canvas.height = Math.round(scale * 490);
  ctx.scale(scale, scale);
  ctx.lineJoin = "round";
  const orange = "#ff571e";
  const ink = "#24262a";
  const point = (x, y, z = 0) => [323 + x - y, 349 + (x + y) * .52 - z];
  function trace(points, color, thickness = 1, fill = null) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
    if (color) { ctx.strokeStyle = color; ctx.lineWidth = thickness; ctx.stroke(); }
  }
  function dot([x,y], r, color) {
    ctx.beginPath(); ctx.arc(x,y,r,0,2*Math.PI); ctx.fillStyle = color; ctx.fill();
  }
  function surface(z,r,fill,stroke,weight = 1, x = 0,y = 0) {
    const p = (a,b) => point(x+a,y+b,z);
    const t = Math.min(r * .14, 8);
    trace([p(-r,-r+t),p(-r+t,-r),p(r-t,-r),p(r,-r+t),p(r,r-t),p(r-t,r),p(-r+t,r),p(-r,r-t)],stroke,weight,fill);
  }
  function plate(z,r,h,colors,stroke,x = 0,y = 0) {
    const p = (a,b,c) => point(x+a,y+b,c);
    const t = Math.min(r * .14, 8);
    const corners = [[-r,r-t],[-r+t,r],[r-t,r],[r,r-t],[r,-r+t],[r-t,-r]];
    for(let i=0;i<5;i++) {
      const a = corners[i], b = corners[i+1];
      trace([p(...a,z),p(...b,z),p(...b,z-h),p(...a,z-h)],stroke,.85,
        i === 1 ? colors[1] : i === 3 ? colors[2] : colors[3] ?? colors[1]);
    }
    surface(z,r,colors[0],stroke,1,x,y);
  }
  function cable(points, color, weight = 1) {
    trace(points.map(coords => point(...coords)),color,weight);
  }
  const silver = ["#ffffff","#dfe2e5","#b9bec5","#f4f5f6"];
  const graphite = ["#34363a","#25262a","#101114","#45474a"];
  const bright = ["#ff682e","#ff531a","#dd3808","#ff8c58"];

  // Faint drafting lines and small data packets moving through the circuit.
  for(let i=-9;i<=9;i++) {
    cable([[i*32,-410,104],[i*32,410,104]],"#e6e7e9",.65);
    cable([[-410,i*32,104],[410,i*32,104]],"#e6e7e9",.65);
    for(let j=-9;j<=9;j++) dot(point(i*32,j*32,104),1.05,"#c7c9cb");
  }
  const tracks = [
    [[-68,0],[-143,0],[-143,52],[-243,52]], [[-68,14],[-127,14],[-127,71],[-200,71],[-200,132]],
    [[-68,28],[-111,28],[-111,87],[-155,87]], [[-68,-18],[-162,-18],[-162,-60],[-210,-60]],
    [[0,-72],[0,-128],[58,-128],[58,-200],[157,-200]],
    [[20,-72],[20,-110],[72,-110],[72,-181],[151,-181]],
    [[-22,-72],[-22,-148],[-104,-148],[-104,-215]],
    [[68,-38],[111,-38],[111,-92],[188,-92]], [[68,-21],[130,-21],[130,-72],[241,-72]],
    [[68,-4],[147,-4],[147,-52],[201,-52],[201,-108]],
    [[-33,68],[-33,127],[-104,127],[-104,200]], [[-15,68],[-15,143],[-88,143],[-88,223]],
    [[3,68],[3,160],[-67,160],[-67,230]]
  ];
  tracks.forEach((coords,i) => {
    const color = [1,4,8,10].includes(i) ? orange : "#90969d";
    cable(coords.map(([a,b]) => [a,b,104]),color,1.25);
    const endpoint = point(...coords.at(-1),104);
    dot(endpoint,3.7,color); dot(endpoint,2,"#fff");
    dot(point(...coords[2],104),2.1,color);
  });
  for (const [x,y,r,c] of [[-200,71,9,bright],[-162,-45,6,graphite],[-91,127,7,bright],[58,-153,7,bright],[151,-72,8,bright],[111,-72,5,graphite],[-15,142,5,silver],[141,-181,5,silver]]) {
    plate(104+r*1.7,r,r*1.7,c,c===bright?"#de450f":"#797b81",x,y);
  }
  // Soft shadow on the base plane.
  ctx.save();
  ctx.filter = "blur(" + 12*scale + "px)";
  surface(-16,86,"#30313532");
  ctx.restore();
  plate(17,94,18,graphite,ink);
  for(let i=-81;i<84;i+=4) {
    cable([[i,94,2],[i,94,15]],"#686b70",.8);
    cable([[94,i,2],[94,i,15]],"#494b50",.8);
  }
  plate(25,94,8,silver,"#393d42");
  surface(26,86,"#f1f2f3","#afb3b9");
  for (const i of [-80,80]) for(const j of [-80,80]) dot(point(i,j,26),2.6,ink);
  for (const i of [-82,82]) for (const j of [-82,82]) {
    ctx.setLineDash([3,4]); cable([[i,j,26],[i,j,181]],"#989ca5",.9); ctx.setLineDash([]);
  }
  plate(73,89,11,["#fff","#e9eaec","#c7cbd1"],"#36383b");
  for(let i=-77;i<=77;i+=7) {
    cable([[-77,i,74],[77,i,74]],"#d2d6dd",.65);
    cable([[i,-77,74],[i,77,74]],"#d2d6dd",.65);
  }
  for(let i=-62;i<64;i+=7) {
    cable([[i,89,65],[i,89,70]],i%3 ? "#858a92" : orange,2);
    cable([[89,i,65],[89,i,70]],"#727881",2);
  }
  surface(74,68,"#ffede6",orange);
  for (const i of [-54,54]) for (const j of [-54,54]) {
    cable([[i,j,76],[i,j,155]],orange,1.6);
    dot(point(i,j,77),3,orange);
  }
  plate(122,77,15,bright,"#da410a");
  surface(123,70,"#ff7a42","#ffbca4");
  for(let i=-57;i<62;i+=6) {
    cable([[i,77,110],[i,77,119]],"#ffb08d",1.2);
    cable([[77,i,110],[77,i,119]],"#af3005",1.2);
  }
  plate(168,84,13,graphite,ink);
  for (let i=-65;i<=65;i+=6) {
    cable([[i,84,158],[i,84,166]],"#88898b",.85);
    cable([[84,i,158],[84,i,166]],"#5b5c5e",.85);
  }
  plate(180,84,12,silver,"#24272b");
  for (let i=-66;i<=66;i+=6) {
    cable([[i,84,171],[i,84,177]],"#838892",1.1);
    cable([[84,i,171],[84,i,177]],"#6a6f77",1.1);
  }
  surface(181,78,"#fafafa","#cbced2");
  surface(182,61,"#e1e3e6","#606366");
  for(const a of [-70,70]) for (const b of [-70,70]) {
    dot(point(a,b,182),3.5,"#42454a"); dot(point(a,b,182),2,"#d9dadd");
  }
  for(let i=-51;i<52;i+=6) {
    for(const s of [-1,1]) {
      cable([[i,55*s,183],[i,71*s,183]],"#a0a5ab",1.3);
      cable([[55*s,i,183],[71*s,i,183]],"#a0a5ab",1.3);
    }
  }
  plate(197,54,14,graphite,"#1a1b1c");
  surface(198,50,"#26272a","#55575c");
  ctx.save();
  ctx.transform(1,.52,-1,.52,...point(0,0,199));
  ctx.drawImage(logo,-30,-30,60,60);
  ctx.restore();
}

export function Engine() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const logo = new Image();
    const observer = new ResizeObserver(() => draw(canvas,logo));
    logo.onload = () => observer.observe(canvas);
    logo.src = mark;
    return () => { logo.onload = null; observer.disconnect(); };
  }, []);
  return <canvas ref={ref} width="640" height="490" className="engine" aria-hidden="true"/>;
}
