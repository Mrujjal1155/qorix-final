import { Snowflake } from "lucide-react";

/** Decorative only; this layer never intercepts dashboard controls. */
export function DashboardSnowfall() {
  return (
    <div className="dashboard-snowfall" aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => (
        <Snowflake key={index} className="dashboard-snowflake" />
      ))}
    </div>
  );
}