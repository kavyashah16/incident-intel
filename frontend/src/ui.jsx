import { useEffect, useRef } from "react";

const paths = {
  pulse: "M2 12h4l3-7 4 14 3-7h6",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  overview: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  errors: "M10.3 4.2 2.8 18a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0ZM12 9v4m0 4h.01",
  key: "M15 3a6 6 0 1 1-4.1 10.4L4 20v-4l5.6-5.6A6 6 0 0 1 15 3Zm2 5h.01",
  plus: "M12 5v14M5 12h14",
  down: "m6 9 6 6 6-6",
  close: "m6 6 12 12M18 6 6 18",
  copy: "M8 8h12v12H8zM4 16V4h12",
  check: "m4 12 5 5L20 6",
  out: "M10 17l5-5-5-5m5 5H3m10-8h7v16h-7",
  layers: "m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 5 9 5 9-5",
  code: "m8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16",
  spark: "M12 2c1 7 3 9 10 10-7 1-9 3-10 10-1-7-3-9-10-10 7-1 9-3 10-10Z",
  globe: "M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0Zm0 0h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z",
};

export function Icon({ name, size = 20 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

export function Brand() {
  return <a href="#/" className="brand"><span className="brand-mark"><Icon name="pulse" size={20} /></span>Incident<span>Intel</span></a>;
}

export function Dialog({ title, onClose, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const panel = dialog.current;
    panel.showModal();
    return () => panel.close();
  }, []);
  return <dialog ref={dialog} className="dialog" aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="panel-heading"><h2 id="dialog-title">{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button></div>
    {children}
  </dialog>;
}

export function Notice({ children, error = false }) {
  return children ? <p role={error ? "alert" : "status"} className={error ? "notice danger" : "notice"}>{children}</p> : null;
}

const number = new Intl.NumberFormat();
export const count = (value) => number.format(Number(value ?? 0));
export const date = (value) => new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export function Trend({ values = [], labels = [], preview = false }) {
  if (!values.length) return <div className="chart-placeholder">No error events in this period.</div>;
  const top = Math.max(...values, 1);
  const points = values.map((value, index) => [index * 640 / Math.max(values.length - 1, 1), 150 - (value / top) * 132]);
  const line = points.map((point) => point.join(",")).join(" ");
  const gradientId = preview ? "sample-fill" : "trend-fill";
  return <div className="trend">
    <div className="chart-scale" aria-hidden="true">{count(top)}<span>{count(Math.floor(top / 2))}</span><span>0</span></div>
    <div>
      <svg className="chart" role="img" aria-label={"Error event trend. " + values.map((value, index) => labels[index] + ": " + value).join(", ")} viewBox="0 0 640 150" preserveAspectRatio="none">
        <defs><linearGradient id={gradientId} x2="0" y2="1"><stop stopColor="#46d9b5" stopOpacity=".29"/><stop offset="1" stopColor="#46d9b5" stopOpacity="0"/></linearGradient></defs>
        <path d="M0 18H640M0 84H640M0 149H640" stroke="#27333a" strokeDasharray="4 5" />
        <polygon points={"0,150 " + line + " 640,150"} fill={"url(#" + gradientId + ")"} />
        <polyline points={line} fill="none" stroke="#54e2bf" strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="chart-labels">{[0, Math.floor((labels.length - 1) / 2), labels.length - 1].map((index) => <span key={index}>{labels[index]}</span>)}</div>
    </div>
  </div>;
}
