"use client";
import { LuBoxes, LuChartNoAxesCombined, LuShieldCheck, LuTruck } from "react-icons/lu";
import { useApi } from "./api";
import { useTheme } from "./theme";

const FEATURES: [React.ReactNode, string, string][] = [
  [<LuBoxes key="a" />, "Products & inventory", "Manage your catalogue and stock in one place"],
  [<LuTruck key="b" />, "Orders & shipping", "Process, track and fulfil orders faster"],
  [<LuChartNoAxesCombined key="c" />, "Sales insights", "See what is selling, live"],
];

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  const { data } = useApi("/settings/public");
  useTheme(data);
  const name = data?.businessName || "Ryt2Buy";
  return (
    <main className="al-page">
      <span className="al-orb al-o1" /><span className="al-orb al-o2" />
      <div className="al-card">
        <aside className="al-side">
          <div className="al-badge"><LuShieldCheck /> Admin console</div>
          <h2>Run your store with confidence.</h2>
          <p>Everything you need to manage {name} — securely, from one dashboard.</p>
          <ul>
            {FEATURES.map(([ic, t, s]) => <li key={t}><span>{ic}</span><div><b>{t}</b><small>{s}</small></div></li>)}
          </ul>
          <small className="al-copy">© {new Date().getFullYear()} {name}</small>
        </aside>
        <section className="al-form">
          {data?.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.logo} alt={name} className="al-logo" />
          )}
          <h1>{title}</h1>
          <p className="al-sub">{subtitle || "Welcome back. Please enter your details."}</p>
          {children}
          <p className="al-foot"><LuShieldCheck /> Secured, encrypted connection</p>
        </section>
      </div>
    </main>
  );
}
