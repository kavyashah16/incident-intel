import { useEffect, useRef } from "react";

import mark from "./mark.svg";

const paths = {
  external: "M5 19 19 5M5 5h14v14",
  play: "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM10 8l6 4-6 4Z",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z",
  hide: "M3 3l18 18M9 5.5Q17 3 22 12l-3 4m-4 2.5Q7 21 2 12l3-4",
  refresh: "M20 11a8 8 0 1 0-2.3 6.7M20 4v7h-7",
  search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 6 6",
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
  return <a href="#/" className="brand"><img src={mark} width="36" height="36" alt=""/>Incident Intel</a>;
}

export function Dialog({ title, onClose, children, variant }) {
  const dialog = useRef(null);
  useEffect(() => {
    const panel = dialog.current;
    panel.showModal();
    return () => panel.close();
  }, []);
  return <dialog ref={dialog} className={variant === "drawer" ? "dialog drawer" : "dialog"} aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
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
