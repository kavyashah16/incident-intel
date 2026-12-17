import { useEffect, useRef, useState } from "react";
import { count } from "./ui.jsx";

export function Trend({ rows, range }) {
  const ref = useRef(null);
  const [active, setActive] = useState(null);
  const max = Math.max(1,...rows.map(row => row.count));
  const step = 10 ** Math.floor(Math.log10(max));
  const top = Math.ceil(Math.ceil(max / step * 2) * step / 8) * 4;
  const format = new Intl.DateTimeFormat("en-GB", range === "24h"
    ? { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }
    : { month: "short", day: "numeric", timeZone: "UTC" });
  const labels = rows.map(row => format.format(new Date(row.start)));
  const last = rows.length - 1;
  const x = i => i / Math.max(1,last);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    function paint() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.ceil(w*ratio);
      canvas.height = Math.ceil(h*ratio);
      ctx.scale(ratio,ratio);
      ctx.beginPath();
      rows.forEach((row,i) => {
        const px = w * i / Math.max(1,rows.length-1);
        const py = h - (h-2) * row.count / top - 1;
        if (i) ctx.lineTo(px,py);
        else ctx.moveTo(px,py);
      });
      ctx.strokeStyle = "#ff5b21";
      ctx.lineWidth = 2.25;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.lineTo(w,h); ctx.lineTo(0,h);
      const fill = ctx.createLinearGradient(0,0,0,h);
      fill.addColorStop(0,"#ff6b2a52"); fill.addColorStop(1,"#ff6b2a04");
      ctx.fillStyle = fill;
      ctx.fill();
    }
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [rows,top]);
  function inspect(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    setActive(Math.max(0,Math.min(last,Math.round((event.clientX-bounds.left) / bounds.width * last))));
  }
  return <div className="trend">
    <div className="plot">
      {[0,1,2,3,4].map(i => <div key={i} className="gridline" style={{bottom: i*25+"%"}}><span>{count(top*i/4)}</span></div>)}
      <canvas ref={ref} tabIndex={0} aria-label={"Events in UTC. " + rows.map((row,i) => labels[i] + ", " + row.count).join(". ")}
        onPointerMove={inspect} onPointerDown={inspect} onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(last)} onBlur={() => setActive(null)}
        onKeyDown={event => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            setActive(Math.max(0,Math.min(last,(active ?? last) + (event.key === "ArrowLeft" ? -1 : 1))));
          }
        }}/>
      {rows[active] && <div className="cursor" style={{left:x(active)*100+"%"}}>
        <i style={{bottom:rows[active].count/top*100+"%"}}/>
        <output className={active > last/2 ? "flip" : ""}>{labels[active]} UTC<br/><strong>{count(rows[active].count)} events</strong></output>
      </div>}
    </div>
    <div className="axis">{Array.from({length:5},(_,i) => <span key={i}>{labels[Math.round(last*i/4)]}</span>)}</div>
  </div>;
}
