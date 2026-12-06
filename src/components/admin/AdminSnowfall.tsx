import { Snowflake } from "lucide-react";

/** Decorative live-wallpaper snowfall; both layers ignore the pointer so admin controls stay usable. */
export function AdminSnowfall() {
  return (
    <>
      <div className="admin-snowfall admin-snowfall-back" aria-hidden="true">
        <div className="admin-snow-stage">
          <div className="admin-snow-layer admin-snow-far" />
          <div className="admin-snow-layer admin-snow-mid" />
          <div className="admin-snow-layer admin-snow-near" />
        </div>
      </div>
      <div className="admin-snowfall admin-snowfall-front" aria-hidden="true">
        <div className="admin-snow-stage">
          <div className="admin-snow-layer admin-snow-front" />
          {Array.from({ length: 8 }, (_, index) => (
            <Snowflake key={index} className="admin-snow-crystal" />
          ))}
        </div>
      </div>
    </>
  );
}
