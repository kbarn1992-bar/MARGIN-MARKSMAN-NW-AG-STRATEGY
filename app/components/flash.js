export default function Flash({ sp }) {
  if (sp?.err) return <div className="notice err">{String(sp.err)}</div>;
  if (sp?.msg) return <div className="notice ok">{String(sp.msg)}</div>;
  return null;
}
