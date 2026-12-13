import { useId, type ReactNode } from "react";

export function SettingGroup({
  title,
  action,
  children,
  className = "",
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section className={`setting-group ${className}`} aria-labelledby={id}>
      <div className="setting-group-heading">
        <h2 id={id}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
