import { ActionForm } from "@/components/ui/action-form";
import { Input, Select } from "@/components/ui/form";
import type { ActionState } from "@/lib/actions";

/** Choose-an-action + reason form used across moderation queues. Reasons are stored in the moderation log. */
export function ModerationControl({ action, id, idName = "id", field = "action", options, reasonRequired, reasonLabel = "Reason (logged; shown to the author where relevant)", extra }: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  id: string;
  idName?: string;
  field?: string;
  options: [string, string][];
  reasonRequired?: boolean;
  reasonLabel?: string;
  extra?: React.ReactNode;
}) {
  const sid = `${field}-${id}`;
  return (
    <ActionForm action={action} submitLabel="Apply" size="xs" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name={idName} value={id} />
      <div className="space-y-0.5">
        <label htmlFor={sid} className="block text-xs text-muted-foreground">Action</label>
        <Select id={sid} name={field} className="h-7 w-auto text-xs">{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
      </div>
      <div className="min-w-48 flex-1 space-y-0.5">
        <label htmlFor={`${sid}-r`} className="block text-xs text-muted-foreground">{reasonLabel}</label>
        <Input id={`${sid}-r`} name="reason" className="h-7 text-xs" required={reasonRequired} maxLength={2000} />
      </div>
      {extra}
    </ActionForm>
  );
}
