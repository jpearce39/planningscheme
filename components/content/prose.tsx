export function Prose({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-4 text-[0.9375rem] leading-relaxed [&_a]:underline [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-medium [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6">
      {children}
    </div>
  );
}

export function OperatorDetails({ name, url }: { name?: string; url?: string }) {
  if (!name && !url) {
    return <p className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm">The operator of this deployment has not yet published contact details (OPERATOR_NAME / OPERATOR_CONTACT_URL). Until they do, requests cannot be routed to them through this page.</p>;
  }
  return <p>This deployment is operated by {name ?? "its operator"}.{url && <> Contact: <a href={url} rel="noopener noreferrer">{url}</a>.</>}</p>;
}
