"use client";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  licenseGrantSchema,
  accessGrantSchema,
} from "@/lib/software-validation";
import { softwareAction } from "@/app/(app)/software/actions";
import { FormPanel } from "@/components/forms/form-panel";
export function GrantPanel({
  kind,
  parentId,
  employees,
  available,
}: {
  kind: "licenses" | "accesses";
  parentId: string;
  employees: { id: string; firstName: string; lastName: string }[];
  available?: number;
}) {
  const router = useRouter(),
    schema = kind === "licenses" ? licenseGrantSchema : accessGrantSchema;
  type Fields = z.infer<typeof accessGrantSchema> & { subscriptionId?: string };
  const form = useForm<Fields>({
    resolver: zodResolver(schema) as Resolver<Fields>,
    defaultValues: {
      [kind === "licenses" ? "subscriptionId" : "accountId"]: parentId,
      employeeIds: [],
      ...(kind === "accesses" ? { role: null } : {}),
    },
  });
  return (
    <section className="rounded-2xl border bg-card p-5">
      <h2 className="text-lg font-semibold">
        {kind === "licenses" ? "Attribuer des licences" : "Accorder des accès"}
      </h2>
      <p className="my-3 text-sm text-muted-foreground">
        Sélectionnez un ou plusieurs employés. Le lot est accepté entièrement ou
        refusé.
        {available !== undefined ? ` ${available} siège(s) disponible(s).` : ""}
      </p>
      <FormPanel
        form={form}
        submitLabel="Attribuer la sélection"
        onSubmit={async (fields) => {
          const input =
            kind === "licenses"
              ? { subscriptionId: parentId, employeeIds: fields.employeeIds }
              : {
                  accountId: parentId,
                  employeeIds: fields.employeeIds,
                  role: fields.role,
                };
          const result = await softwareAction(
            kind === "licenses" ? "grantLicenses" : "grantAccesses",
            input,
          );
          if (!result.error) {
            form.setValue("employeeIds", []);
            router.refresh();
          }
          return result;
        }}
      >
        <fieldset className="max-h-64 space-y-2 overflow-y-auto rounded-lg border p-3">
          <legend className="text-sm">Employés</legend>
          {employees.map((e) => (
            <label key={e.id} className="flex items-center gap-3 py-1 text-sm">
              <input
                type="checkbox"
                value={e.id}
                {...form.register("employeeIds")}
              />
              {e.firstName} {e.lastName}
            </label>
          ))}
        </fieldset>
        <p role="alert" className="text-sm text-danger">
          {form.formState.errors.employeeIds?.message}
        </p>
        {kind === "accesses" && (
          <label className="block text-sm">
            Rôle sur la plateforme
            <input
              className="field mt-2"
              placeholder="Lecteur, éditeur…"
              {...form.register("role", {
                setValueAs: (v) => (v === "" ? null : v),
              })}
            />
          </label>
        )}
      </FormPanel>
    </section>
  );
}
