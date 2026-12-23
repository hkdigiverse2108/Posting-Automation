import type { ReactNode } from "react";
import { Brand, Net } from "../../modules/social/ui";
import { Check, Clapperboard } from "lucide-react";
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="login">
      <section className="hero">
        <Brand />
        <h1>
          Your content,
          <br />
          all in one place.
        </h1>
        <div className="sample" aria-hidden="true">
          <div className="bar">
            <b>Publishing schedule</b>
            <span className="weekbadge">This week</span>
          </div>
          <div className="dates">
            {"MTWTFSS".split("").map((d, i) => (
              <span key={i}>
                {d}
                <b>{i + 12}</b>
              </span>
            ))}
          </div>
          <div className="demoentry">
            <Net n="instagram" />
            <div>
              <b>Behind the scenes</b>
              <small>Reel · 10:30 AM</small>
            </div>
            <Clapperboard />
          </div>
          <div className="demoentry">
            <Net n="linkedin" />
            <div>
              <b>Product launch</b>
              <small>Image post · 2:00 PM</small>
            </div>
            <Check />
          </div>
        </div>
      </section>
      {children}
    </div>
  );
}
